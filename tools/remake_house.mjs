// Re-makes a game house from its generated original.
//
//   node tools/remake_house.mjs <house1|house2> <original.glb> <out.glb> [atlas.png]
//
// The original (1.5 million triangles) is clean: straight trim, even planks, neat
// roof tiles. Shrinking it by merging triangles bent every one of those edges and
// smeared the paint over them. So nothing is shrunk here. Every part is laid out
// again at the place, size and depth it has in the original (house_sizes.mjs), with
// straight edges, and its colours are looked up in the original by rays. The walls'
// painted boards are pieces of their own (`_PAINT` = 1) that run on behind the white
// trim: a paint can only end where a real board covers it.
//
// The boards' picture is grey: how light each spot is against the plain paint
// (PLAIN = the paint itself), so the game can give the walls any colour.

import { readFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { SIZES } from './house_sizes.mjs';

const [key, src, out, atlasOut] = process.argv.slice(2);
const Z = SIZES[key];
if (!Z || !src || !out) {
  console.error('usage: node tools/remake_house.mjs <house1|house2> <original.glb> <out.glb> [atlas.png]');
  process.exit(1);
}
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** the boards' picture where a board has just its paint (linear light) */
const PLAIN = 0.7;
/** the picture's width (px) */
const ATLAS = 2048;
/** how much of the shade painted on the original's boards (under the gables, round the trim) is kept: the game's sun casts the real one */
const SHADING = 0.35;
/** the gaps between the boards, drawn this much wider than their picture (in the original they are real grooves as well) */
const GROOVE = 1.35;
/** soft edges on the boards (units) */
const BEVEL = 0.009;

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const lum = (r, g, b) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const median = (a) => {
  const s = a.filter(Number.isFinite).sort((p, q) => p - q);
  return s.length ? s[s.length >> 1] : NaN;
};
const rad = (d) => (d * Math.PI) / 180;

// ------------------------------------------------------------ the original

/** The original in the game's space (as models.ts and house.ts place it): front +z, base y = 0, its walls the footprint's width. */
async function readOriginal(file) {
  const root = (await io.readBinary(new Uint8Array(readFileSync(file)))).getRoot();
  const node = root.listNodes().find((n) => n.getMesh());
  const prim = node.getMesh().listPrimitives()[0];
  const m = node.getWorldMatrix();
  const P = prim.getAttribute('POSITION'), T = prim.getAttribute('TEXCOORD_0');
  const n = P.getCount();
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const v = [], t = [];
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    P.getElement(i, v);
    T.getElement(i, t);
    pos[i * 3] = -(m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
    pos[i * 3 + 1] = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
    pos[i * 3 + 2] = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12];
    uv.set(t, i * 2);
    y0 = Math.min(y0, pos[i * 3 + 1]);
    y1 = Math.max(y1, pos[i * 3 + 1]);
  }
  // the walls low down, under the eaves, set the size
  let s = Z.height / (y1 - y0);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = (pos[i * 3 + 1] - y0) * s;
    if (y < Z.height * 0.15 || y > Z.height * 0.35) continue;
    a0 = Math.min(a0, pos[i * 3]);
    a1 = Math.max(a1, pos[i * 3]);
    b0 = Math.min(b0, pos[i * 3 + 2]);
    b1 = Math.max(b1, pos[i * 3 + 2]);
  }
  s = (Z.width + 0.05) / (a1 - a0);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (pos[i * 3] - (a0 + a1) / 2) * s;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - y0) * s;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - (b0 + b1) / 2) * s;
  }
  const I = prim.getIndices();
  const idx = I ? Uint32Array.from({ length: I.getCount() }, (_, i) => I.getScalar(i)) : Uint32Array.from({ length: n }, (_, i) => i);
  const img = await sharp(Buffer.from(root.listTextures()[0].getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { pos, uv, idx, tex: { data: img.data, w: img.info.width, h: img.info.height } };
}

/** Rays into the original: the triangles in boxes of four along a space-filling curve, the boxes in pairs, and so on up. */
class Caster {
  constructor({ pos, uv, idx, tex }) {
    const n = idx.length / 3;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], pos[i]);
      hi[i % 3] = Math.max(hi[i % 3], pos[i]);
    }
    const spread = (x) => {
      let r = 0;
      for (let b = 0; b < 10; b++) if (x & (1 << b)) r += 2 ** (3 * b);
      return r;
    };
    const table = Float64Array.from({ length: 1024 }, (_, i) => spread(i));
    const keys = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      let code = 0;
      for (let c = 0; c < 3; c++) {
        const m = (pos[idx[k * 3] * 3 + c] + pos[idx[k * 3 + 1] * 3 + c] + pos[idx[k * 3 + 2] * 3 + c]) / 3;
        code += table[Math.min(1023, Math.floor(((m - lo[c]) / (hi[c] - lo[c] + 1e-9)) * 1024))] * 2 ** c;
      }
      keys[k] = code * 2 ** 21 + k;
    }
    keys.sort();
    this.n = n;
    this.t = new Float32Array(n * 9);
    this.uv = new Float32Array(n * 6);
    for (let q = 0; q < n; q++) {
      const k = keys[q] % 2 ** 21;
      for (let j = 0; j < 3; j++) {
        const v = idx[k * 3 + j];
        this.uv.set([uv[v * 2], uv[v * 2 + 1]], q * 6 + j * 2);
        for (let c = 0; c < 3; c++) this.t[q * 9 + j * 3 + c] = pos[v * 3 + c] - (j ? pos[idx[k * 3] * 3 + c] : 0);
      }
    }
    this.levels = [];
    let count = Math.ceil(n / 4);
    let box = new Float32Array(count * 6);
    for (let b = 0; b < count; b++) {
      for (let c = 0; c < 3; c++) {
        let a = Infinity, z = -Infinity;
        for (let q = b * 4; q < Math.min(n, b * 4 + 4); q++) {
          const p = this.t[q * 9 + c];
          for (const e of [p, p + this.t[q * 9 + 3 + c], p + this.t[q * 9 + 6 + c]]) {
            a = Math.min(a, e);
            z = Math.max(z, e);
          }
        }
        box[b * 6 + c] = a - 1e-6;
        box[b * 6 + 3 + c] = z + 1e-6;
      }
    }
    this.levels.push(box);
    while (count > 1) {
      const up = Math.ceil(count / 2);
      const nb = new Float32Array(up * 6);
      for (let b = 0; b < up; b++) for (let c = 0; c < 3; c++) {
        const o = Math.min(count - 1, b * 2 + 1);
        nb[b * 6 + c] = Math.min(box[b * 12 + c], box[o * 6 + c]);
        nb[b * 6 + 3 + c] = Math.max(box[b * 12 + 3 + c], box[o * 6 + 3 + c]);
      }
      this.levels.push(nb);
      box = nb;
      count = up;
    }
    this.tex = tex;
    this.stack = new Int32Array(256);
    this.rgb = [0, 0, 0];
  }

  /** The first surface facing a ray from p along the unit vector d, no further than `max`: how far, or -1. Its colour is left in `rgb`. */
  cast(p, d, max) {
    const { t, levels, stack } = this;
    const [ox, oy, oz] = p, [dx, dy, dz] = d;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let best = max, hit = -1, hu = 0, hv = 0, sp = 0;
    stack[sp++] = levels.length - 1;
    stack[sp++] = 0;
    while (sp) {
      const b = stack[--sp], l = stack[--sp];
      const B = levels[l], o = b * 6;
      let a0 = (B[o] - ox) * ix, a1 = (B[o + 3] - ox) * ix;
      let near = Math.min(a0, a1), far = Math.max(a0, a1);
      a0 = (B[o + 1] - oy) * iy; a1 = (B[o + 4] - oy) * iy;
      near = Math.max(near, Math.min(a0, a1)); far = Math.min(far, Math.max(a0, a1));
      a0 = (B[o + 2] - oz) * iz; a1 = (B[o + 5] - oz) * iz;
      near = Math.max(near, Math.min(a0, a1)); far = Math.min(far, Math.max(a0, a1));
      if (far < Math.max(0, near) || near > best) continue;
      if (l) {
        const c = b * 2, m = levels[l - 1].length / 6;
        if (c + 1 < m) { stack[sp++] = l - 1; stack[sp++] = c + 1; }
        stack[sp++] = l - 1; stack[sp++] = c;
        continue;
      }
      for (let q = b * 4, e = Math.min(this.n, q + 4); q < e; q++) {
        const i = q * 9;
        const e1x = t[i + 3], e1y = t[i + 4], e1z = t[i + 5], e2x = t[i + 6], e2y = t[i + 7], e2z = t[i + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det < 1e-14) continue; // facing away
        const sx = ox - t[i], sy = oy - t[i + 1], sz = oz - t[i + 2];
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const k = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (k < 0 || k >= best) continue;
        best = k; hit = q; hu = u; hv = v;
      }
    }
    if (hit < 0) return -1;
    const w = 1 - hu - hv, k = hit * 6, { data, w: W, h: H } = this.tex;
    const fx = (w * this.uv[k] + hu * this.uv[k + 2] + hv * this.uv[k + 4]) * W - 0.5, fy = (w * this.uv[k + 1] + hu * this.uv[k + 3] + hv * this.uv[k + 5]) * H - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    for (let c = 0; c < 3; c++) {
      const s = (x, y) => data[(clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)) * 4 + c];
      this.rgb[c] = (s(x0, y0) * (1 - tx) + s(x0 + 1, y0) * tx) * (1 - ty) + (s(x0, y0 + 1) * (1 - tx) + s(x0 + 1, y0 + 1) * tx) * ty;
    }
    return best;
  }
}

// ------------------------------------------------------------ pictures

/** Fill what is missing (weight 0) from what is around it: averages at ever coarser sizes, then back down. */
function fillIn(rgb, wt, w, h) {
  const L = [{ rgb, wt, w, h }];
  while (L.at(-1).w > 1 || L.at(-1).h > 1) {
    const a = L.at(-1), W = Math.ceil(a.w / 2), H = Math.ceil(a.h / 2);
    const r = new Float32Array(W * H * 3), k = new Float32Array(W * H);
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = y * a.w + x, o = (y >> 1) * W + (x >> 1);
      if (!a.wt[i]) continue;
      k[o] += a.wt[i];
      for (let c = 0; c < 3; c++) r[o * 3 + c] += a.rgb[i * 3 + c] * a.wt[i];
    }
    for (let o = 0; o < k.length; o++) if (k[o]) {
      for (let c = 0; c < 3; c++) r[o * 3 + c] /= k[o];
      k[o] = Math.min(1, k[o]);
    }
    L.push({ rgb: r, wt: k, w: W, h: H });
  }
  for (let l = L.length - 2; l >= 0; l--) {
    const a = L[l], b = L[l + 1];
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = y * a.w + x;
      if (a.wt[i]) continue;
      const fx = clamp((x + 0.5) / 2 - 0.5, 0, b.w - 1), fy = clamp((y + 0.5) / 2 - 0.5, 0, b.h - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(b.w - 1, x0 + 1), y1 = Math.min(b.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let c = 0; c < 3; c++) {
        const s = (X, Y) => b.rgb[(Y * b.w + X) * 3 + c];
        a.rgb[i * 3 + c] = (s(x0, y0) * (1 - tx) + s(x1, y0) * tx) * (1 - ty) + (s(x0, y1) * (1 - tx) + s(x1, y1) * tx) * ty;
      }
      a.wt[i] = 1;
    }
  }
}

/** Soften what is there (weight > 0) without reading what isn't. `channels` values a pixel. */
function soften(img, wt, w, h, sx, sy, channels = 3) {
  const pass = (src, k, step, len, n, stride, sigma) => {
    if (sigma <= 0) return [src, k];
    const r = Math.ceil(sigma * 2.5), g = Array.from({ length: r + 1 }, (_, i) => Math.exp((-i * i) / (2 * sigma * sigma)));
    const o = new Float32Array(src.length), ok = new Float32Array(k.length);
    for (let q = 0; q < n; q++) for (let i = 0; i < len; i++) {
      let sum = 0;
      const at = q * stride + i * step, acc = [0, 0, 0];
      for (let j = Math.max(0, i - r); j <= Math.min(len - 1, i + r); j++) {
        const p = q * stride + j * step, f = g[Math.abs(j - i)] * k[p];
        if (!f) continue;
        sum += f;
        for (let c = 0; c < channels; c++) acc[c] += src[p * channels + c] * f;
      }
      ok[at] = sum;
      if (sum) for (let c = 0; c < channels; c++) o[at * channels + c] = acc[c] / sum;
    }
    return [o, ok];
  };
  let [a, k] = pass(img, wt, 1, w, h, w, sx);
  [a, k] = pass(a, k, w, h, w, 1, sy);
  return [a, k];
}

const caster = new Caster(await readOriginal(src));

/** One rectangle of the model's picture. `places` say where a spot of it lies on the original (or null) and what to take there. */
const charts = [];
const named = new Map();
function chart(w, h, opts = {}, name = '') {
  if (name && named.has(name)) return named.get(name);
  const c = { w: Math.max(2, Math.round(w)), h: Math.max(2, Math.round(h)), places: [], x: 0, y: 0, rgb: null, ...opts };
  charts.push(c);
  if (name) named.set(name, c);
  return c;
}

/** what counts as each stuff's own colour in the original (what a ray brings back can be a smear of the neighbour's) */
const STUFF = {
  trim: (r, g, b) => b - r < 22 && r > 118 && r - b < 45,
  shade: (r, g, b) => b - r < 22 && r > 70 && r - b < 45,
  glass: (r, g, b) => r < 105 && b - r > 2 && b - r < 40,
  wood: (r, g, b) => r - b > 40,
  tile: (r, g, b) => r - b > 45,
  stone: (r, g, b) => Math.abs(b - r) < 26 && r < 192,
  metal: (r, g, b) => r - b < 62,
};

/** Each stuff's light differs from side to side in the original (it was painted lit from the front): bring every side to the front's. */
const gains = new Map();
function measureGains() {
  const got = new Map();
  for (const c of charts) for (const p of c.places) {
    if (!p.even || c.part) continue;
    const id = `${c.stuff}|${p.even}`;
    if (!got.has(id)) got.set(id, [[], [], []]);
    for (let t = 1; t < c.h; t += Math.max(1, c.h >> 3)) for (let s = 1; s < c.w; s += Math.max(1, c.w >> 5)) {
      const q = p.at(s, t);
      if (!q || caster.cast(q.p, q.d, q.max) < 0 || !STUFF[c.stuff](...caster.rgb)) continue;
      got.get(id).forEach((a, i) => a.push(caster.rgb[i]));
    }
  }
  const mids = new Map([...got].map(([id, a]) => [id, a.map(median)]));
  for (const [id, m] of mids) {
    const want = TARGET[id.split('|')[0]] ?? mids.get(`${id.split('|')[0]}|front`);
    if (want && m.every(Number.isFinite)) gains.set(id, want.map((x, i) => clamp(x / m[i], 0.6, 1.8)));
  }
  for (const [id, m] of mids) console.log(`  ${id}: ${m.map((x) => x?.toFixed(0)).join(',')}  x ${gains.get(id)?.map((x) => x.toFixed(2)).join(',')}`);
}
/** the same white trim, roof tiles and stones on both houses */
const TARGET = { trim: [231, 228, 219], shade: [172, 169, 161], tile: [231, 145, 86], stone: [148, 146, 138] };

function bake(c) {
  if (c.rgb) return;
  const { w, h } = c, ss = c.ss ?? 2, ok = STUFF[c.stuff];
  const rgb = new Float32Array(w * h * 3), wt = new Float32Array(w * h), far = new Float32Array(w * h);
  for (const p of c.places) {
    const g = (gains.get(`${c.stuff}|${p.even}`) ?? [1, 1, 1]).map((x) => x * (p.dim ?? 1));
    for (let t = 0; t < h; t++) for (let s = 0; s < w; s++) for (let j = 0; j < ss * ss; j++) {
      const q = p.at(s + ((j % ss) + 0.5) / ss, t + (Math.floor(j / ss) + 0.5) / ss);
      const at = q ? caster.cast(q.p, q.d, q.max) : -1;
      if (at < 0 || !ok(...caster.rgb)) continue;
      const i = t * w + s;
      wt[i]++;
      far[i] += at;
      for (let k = 0; k < 3; k++) rgb[i * 3 + k] += caster.rgb[k] * g[k];
    }
  }
  for (let i = 0; i < wt.length; i++) if (wt[i]) {
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] /= wt[i];
    far[i] /= wt[i];
    wt[i] = 1;
  }
  if (c.grooves) {
    // the joints are cut into the original, not painted on it: darken them here
    const r = Math.max(1, Math.round(c.grooves));
    const dark = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!wt[y * w + x]) continue;
      let near = Infinity;
      for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) if (wt[v * w + u] && far[v * w + u] < near) near = far[v * w + u];
      dark[y * w + x] = clamp((far[y * w + x] - near - 0.003) / 0.013, 0, 1) * 0.42;
    }
    for (let i = 0; i < wt.length; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] *= 1 - dark[i];
  }
  const got = wt.reduce((a, b) => a + b, 0) / wt.length;
  if (got < 0.03) {
    // nothing of it shows on the original (it lies behind something): the stuff's plain colour
    c.rgb = Float32Array.from({ length: w * h * 3 }, (_, i) => (TARGET[c.stuff] ?? [120, 120, 120])[i % 3]);
    return;
  }
  let a = rgb, k = wt;
  if (c.level) {
    const m = [0, 1, 2].map((q) => median([...wt.keys()].filter((i) => wt[i]).map((i) => rgb[i * 3 + q])));
    for (let i = 0; i < wt.length; i++) for (let q = 0; q < 3; q++) rgb[i * 3 + q] = c.level[q] * clamp(rgb[i * 3 + q] / m[q], 0.62, 1.12);
  }
  if (c.even) {
    // only what is small stays (joints, grain): the wide light and dark patches go
    const [slow] = soften(rgb, wt, w, h, c.even, c.even), m = [0, 1, 2].map((q) => median([...wt.keys()].filter((i) => wt[i]).map((i) => slow[i * 3 + q])));
    for (let i = 0; i < wt.length; i++) if (wt[i]) for (let q = 0; q < 3; q++) rgb[i * 3 + q] *= (m[q] / slow[i * 3 + q]) ** 0.85;
  }
  if (c.calm) {
    // white paint: its streaks and smears at half strength, none of them dark
    const m = [0, 1, 2].map((q) => median([...wt.keys()].filter((i) => wt[i]).map((i) => rgb[i * 3 + q])));
    for (let i = 0; i < wt.length; i++) if (wt[i]) for (let q = 0; q < 3; q++) rgb[i * 3 + q] = m[q] * clamp(1 + (rgb[i * 3 + q] / m[q] - 1) * (1 - c.calm), 0.93, 1.05);
  }
  if (c.shade) for (let i = 0; i < w * h; i++) for (let q = 0; q < 3; q++) rgb[i * 3 + q] *= c.shade[0] + ((c.shade[1] - c.shade[0]) * Math.floor(i / w)) / (h - 1);
  if (c.soft) {
    [a, k] = soften(rgb, wt, w, h, c.soft, c.soft);
    for (let i = 0; i < k.length; i++) k[i] = k[i] > 0.05 ? 1 : 0;
  }
  fillIn(a, k, w, h);
  c.rgb = a;
}

// ------------------------------------------------------------ the new model

const V = { pos: [], nor: [], st: [], chart: [], paint: [] };
/** what the game is told about a corner: 1 painted boards, 0.5 a small thing that casts no shadow, 0.25 a board always in another's shade, 0 anything else */
let flag = 0;
const I = [];
const vert = (p, n, c, s, t, paint = flag) => {
  V.pos.push(...p);
  V.nor.push(...n);
  V.st.push(clamp(s, 0, c.w), clamp(t, 0, c.h));
  V.chart.push(c);
  V.paint.push(paint);
  return V.chart.length - 1;
};
/** a triangle, turned to face the way its corners' normals point */
const tri = (a, b, c) => {
  const p = (i, k) => V.pos[i * 3 + k], n = (k) => V.nor[a * 3 + k] + V.nor[b * 3 + k] + V.nor[c * 3 + k];
  const u = [0, 1, 2].map((k) => p(b, k) - p(a, k)), v = [0, 1, 2].map((k) => p(c, k) - p(a, k));
  const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (Math.hypot(...f) < 1e-9) return;
  if (f[0] * n(0) + f[1] * n(1) + f[2] * n(2) < 0) I.push(a, c, b);
  else I.push(a, b, c);
};
const quad = (a, b, c, d) => {
  tri(a, b, c);
  tri(a, c, d);
};

/** four corners [place, normal, picture, s, t] of a flat facet: lit evenly, as the four normals' middle */
const facet = (...four) => {
  const n = [0, 1, 2].map((k) => four.reduce((s, v) => s + v[1][k], 0)), l = Math.hypot(...n), N = n.map((x) => x / l);
  quad(...four.map(([p, , c, s, t]) => vert(p, N, c, s, t)));
};

/** Directions on a flat face: O its origin, A along, Y up, D out. */
const frame = (O, A, Y, D) => {
  const dir = (a, y, d) => [0, 1, 2].map((k) => A[k] * a + Y[k] * y + D[k] * d);
  return { O, A, Y, D, dir, at: (a, y, d) => dir(a, y, d).map((x, k) => x + O[k]) };
};
const FRONT = frame([0, 0, Z.front], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
const BACK = frame([0, 0, -Z.back], [-1, 0, 0], [0, 1, 0], [0, 0, -1]);
const RIGHT = frame([Z.side, 0, 0], [0, 0, -1], [0, 1, 0], [1, 0, 0]);
const LEFT = frame([-Z.side, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0]);
const TOP = frame([0, 0, 0], [1, 0, 0], [0, 0, -1], [0, 1, 0]);

const rect = (a0, a1, y0, y1) => [[a0, y0], [a1, y0], [a1, y1], [a0, y1]];

/**
 * A flat piece with straight edges: `poly` (corners in the frame's a, y) from
 * depth d0 out to d1, its edges softened by a thin slanted strip.
 *   open(p, q)   an edge that needs no side (it meets another piece)
 *   faces(p, q)  a side wide enough to take its own colours from the original
 *   back         the far side shows too
 *   noFront      the front is left open
 *   name         a picture shared by every piece of that name (all windows alike)
 */
function piece(F, poly, d0, d1, stuff, even, o = {}) {
  let area = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  });
  if (area < 0) poly = [...poly].reverse();
  const n = poly.length, bevel = Math.min(o.bevel ?? BEVEL, (d1 - d0) * 0.45);
  const edges = poly.map((p, i) => {
    const q = poly[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    return { p, q, l, u, out: [u[1], -u[0]], open: !!o.open?.(p, q) };
  });
  const inner = poly.map((p, i) => {
    const a = edges[(i - 1 + n) % n], b = edges[i], ca = a.open ? 0 : bevel, cb = b.open ? 0 : bevel;
    const det = a.out[0] * b.out[1] - a.out[1] * b.out[0];
    if (Math.abs(det) < 1e-6) return [p[0] - b.out[0] * cb, p[1] - b.out[1] * cb];
    return [p[0] + (-ca * b.out[1] + cb * a.out[1]) / det, p[1] + (-cb * a.out[0] + ca * b.out[0]) / det];
  });
  // the picture lies along the longest edge
  const long = edges.reduce((a, b) => (b.l > a.l + 1e-6 ? b : a)).u;
  const X = Math.abs(long[0]) > 0.999 ? [1, 0] : Math.abs(long[1]) > 0.999 ? [1, 0] : long, Y = [-X[1], X[0]];
  const pq = (p) => [p[0] * X[0] + p[1] * X[1], p[0] * Y[0] + p[1] * Y[1]];
  const P = poly.map(pq), p0 = Math.min(...P.map((p) => p[0])), p1 = Math.max(...P.map((p) => p[0])), q0 = Math.min(...P.map((p) => p[1])), q1 = Math.max(...P.map((p) => p[1]));
  const ppu = o.ppu ?? 80, inset = o.inset ?? 0.012, reach = o.reach ?? [0.03, 0.03];
  const look = { stuff, soft: o.soft ?? 1, grooves: o.grooves, even: o.evened, calm: o.calm ?? (stuff === 'trim' || stuff === 'shade' ? 0.8 : 0), shade: o.shade };
  const c = o.chart ?? chart((p1 - p0) * ppu, (q1 - q0) * ppu, look, o.name);
  const st = (p) => {
    const [a, b] = pq(p);
    return [((a - p0) / (p1 - p0)) * c.w, ((q1 - b) / (q1 - q0)) * c.h];
  };
  const down = F.dir(0, 0, -1);
  c.places.push({
    even,
    at: (s, t) => {
      const a = p0 + (s / c.w) * (p1 - p0), b = q1 - (t / c.h) * (q1 - q0);
      const x = a * X[0] + b * Y[0], y = a * X[1] + b * Y[1];
      for (const e of edges) if ((e.p[0] - x) * e.out[0] + (e.p[1] - y) * e.out[1] < (e.open ? 0 : inset)) return null;
      if (o.not?.(x, y)) return null;
      return { p: F.at(x, y, d1 + reach[0]), d: down, max: reach[0] + reach[1] };
    },
  });
  // the front
  if (o.noFront) {
    // open: something else closes it
  } else if (o.hole) {
    const all = [...inner, ...o.hole], f = all.map((p) => vert(F.at(p[0], p[1], d1), F.D, c, ...st(p)));
    for (const t of THREE.ShapeUtils.triangulateShape(inner.map((p) => new THREE.Vector2(...p)), [o.hole.map((p) => new THREE.Vector2(...p))])) tri(f[t[0]], f[t[1]], f[t[2]]);
  } else {
    const f = inner.map((p) => vert(F.at(p[0], p[1], d1), F.D, c, ...st(p)));
    for (let i = 1; i + 1 < n; i++) tri(f[0], f[i], f[i + 1]);
  }
  if (o.back) {
    const f = poly.map((p) => vert(F.at(p[0], p[1], d0), F.dir(0, 0, -1), c, ...st(p)));
    for (let i = 1; i + 1 < n; i++) tri(f[0], f[i], f[i + 1]);
  }
  edges.forEach((e, i) => {
    if (e.open) return;
    const N = F.Y[1] === 1 && e.out[1] > 0.5 ? F.dir(e.out[0] * 0.8, e.out[1] * 0.8, 0.6) : F.dir(e.out[0], e.out[1], 0), a = inner[i], b = inner[(i + 1) % n], d = d1 - bevel;
    // (lit like the front: a light that changes across so thin a strip shows as a dotted line)
    if (bevel > 0) quad(vert(F.at(...a, d1), F.D, c, ...st(a)), vert(F.at(...b, d1), F.D, c, ...st(b)), vert(F.at(...e.q, d), F.D, c, ...st(e.q)), vert(F.at(...e.p, d), F.D, c, ...st(e.p)));
    if (o.faces?.(e.p, e.q)) {
      // its own colours, looked up from its own side
      const k = chart(e.l * ppu, (d - d0) * ppu, look);
      const inn = F.dir(-e.out[0], -e.out[1], 0);
      k.places.push({
        even: o.sideEven?.(e.p, e.q) ?? even,
        dim: o.dim,
        at: (s, t) => {
          const l = (s / k.w) * e.l, dep = d - (t / k.h) * (d - d0);
          if (l < inset || l > e.l - inset || o.notSide?.(F.at(e.p[0] + e.u[0] * l, e.p[1] + e.u[1] * l, dep))) return null;
          return { p: F.at(e.p[0] + e.u[0] * l + e.out[0] * reach[0], e.p[1] + e.u[1] * l + e.out[1] * reach[0], dep), d: inn, max: reach[0] + reach[1] };
        },
      });
      quad(vert(F.at(...e.p, d), N, k, 0, 0), vert(F.at(...e.q, d), N, k, k.w, 0), vert(F.at(...e.q, d0), N, k, k.w, k.h), vert(F.at(...e.p, d0), N, k, 0, k.h));
    } else quad(vert(F.at(...e.p, d), N, c, ...st(e.p)), vert(F.at(...e.q, d), N, c, ...st(e.q)), vert(F.at(...e.q, d0), N, c, ...st(e.q)), vert(F.at(...e.p, d0), N, c, ...st(e.p)));
  });
  return c;
}
const board = (F, r, d0, d1, stuff, even, o) => piece(F, rect(...r), d0, d1, stuff, even, o);

/** A frame of boards between two outlines with the same number of corners (mitred corners). */
function ring(F, outer, inner, d0, d1, stuff, even, o = {}) {
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
    const mitre = (p, q) => [[outer[i], inner[i]], [outer[j], inner[j]]].some(([a, b]) => (same(p, a) && same(q, b)) || (same(p, b) && same(q, a)));
    piece(F, [outer[i], outer[j], inner[j], inner[i]], d0, d1, stuff, even, { open: mitre, ...o });
  }
}

// ------------------------------------------------------------ the painted boards

/** What covers a wall's boards in the original, `m` wider all round (a spot there shows no board). */
function covered(w, m) {
  const W = Z.windows, has = [];
  const box = (a0, a1, y0, y1) => has.push((a, y) => a > a0 - m && a < a1 + m && y > y0 - m && y < y1 + m);
  for (const c of w.windows) for (const r of W.rows) box(c - W.head, c + W.head, r.sill[0], r.head[1]);
  box(-9, 9, Z.base.y[0] - 1, Z.base.y[1]);
  if (Z.band) box(-9, 9, ...Z.band.y);
  if (w.gable) box(-9, 9, ...Z.gableBand.y);
  box(-9, w.a0, -1, 9);
  box(w.a1, 9, -1, 9);
  if (w === walls.front) {
    box(-Z.door.head.a, Z.door.head.a, 0, Z.door.head.y[1]);
    const t = Z.triangle, k = t.half / (t.y[1] - t.y[0]);
    has.push((a, y) => y > t.y[0] - m && Math.abs(a) < (t.y[1] - y) * k + m * 1.5);
  }
  const eave = w === walls.front || w === walls.back ? Z.eaves - 0.09 : 0;
  has.push((a, y) => y > Math.max(eave, w.gable?.under(a) ?? 0) - m);
  return (a, y) => has.some((f) => f(a, y));
}

/**
 * The boards' picture for one wall. The original's gaps between the boards are
 * read as lines (where, how dark), each board's tone and the soft shading round
 * the trim as slow changes, and drawn again from those: the same boards, without
 * the smears and torn edges a copy would bring along.
 */
function siding(w) {
  const { F, a0, a1, y0, y1 } = w, PA = 320, PY = 72, W = Math.round((a1 - a0) * PA), H = Math.round((y1 - y0) * PY);
  const cover = covered(w, 0.016), into = F.dir(0, 0, -1);
  const L = new Float32Array(W * H).fill(NaN), hue = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = a0 + (i + 0.5) / PA, y = y1 - (j + 0.5) / PY;
    if (cover(a, y)) continue;
    if (caster.cast(F.at(a, y, 0.022), into, 0.05) < 0) continue;
    const [r, g, b] = caster.rgb;
    if (b - r < 0.13 * b) continue; // a smear of the trim
    L[j * W + i] = lum(r, g, b);
    if ((i * 7 + j * 13) % 11 === 0) hue.push([r, g, b, L[j * W + i]]);
  }
  const base = median(hue.map((h) => h[3]));
  const plain = hue.filter((h) => Math.abs(h[3] / base - 1) < 0.08);
  w.colour = [0, 1, 2].map((k) => median(plain.map((h) => h[k])));

  // the gaps: how much darker than the boards beside it each column is, storey by storey
  const near = Math.round(0.05 * PA);
  const storeys = w.storeys.map(([s0, s1]) => {
    const dark = new Float32Array(W), cnt = new Float32Array(W);
    for (let j = 0; j < H; j++) {
      const y = y1 - (j + 0.5) / PY;
      if (y < s0 || y > s1) continue;
      for (let i = 0; i < W; i++) {
        const v = L[j * W + i];
        if (!(v > 0)) continue;
        let top = 0;
        for (let q = Math.max(0, i - near); q <= Math.min(W - 1, i + near); q += 2) if (L[j * W + q] > top) top = L[j * W + q];
        dark[i] += Math.max(0, 1 - v / top);
        cnt[i]++;
      }
    }
    for (let i = 0; i < W; i++) dark[i] = cnt[i] > 5 ? dark[i] / cnt[i] : 0;
    const [sm] = soften(dark, new Float32Array(W).fill(1), W, 1, 0.007 * PA, 0, 1);
    const lines = [];
    const r = Math.round(0.055 * PA);
    for (let i = r; i < W - r; i++) {
      if (sm[i] < 0.16) continue;
      let peak = true;
      for (let q = i - r; q <= i + r; q++) if (sm[q] > sm[i] || (sm[q] === sm[i] && q < i)) peak = false;
      if (!peak) continue;
      let s = 0, k = 0;
      for (let q = i - (r >> 1); q <= i + (r >> 1); q++) {
        const f = Math.max(0, sm[q] - 0.06);
        s += f * (a0 + (q + 0.5) / PA);
        k += f;
      }
      lines.push(s / k);
    }
    return { s0, s1, lines };
  });
  // a gap's own shape: the original's gaps laid on top of each other
  const R = 0.05, N = 41, shape = Array.from({ length: N }, () => []);
  for (const { s0, s1, lines } of storeys) for (let j = 0; j < H; j += 2) {
    const y = y1 - (j + 0.5) / PY;
    if (y < s0 || y > s1) continue;
    for (const x of lines) {
      const c = Math.round((x - a0) * PA - 0.5), r = Math.round(0.02 * PA);
      let lo = Infinity, at = -1, hi = 0;
      for (let q = c - r; q <= c + r; q++) if (L[j * W + q] < lo) { lo = L[j * W + q]; at = q; }
      for (let q = c - 3 * r; q <= c + 3 * r; q++) if (L[j * W + q] > hi) hi = L[j * W + q];
      if (at < 0 || lo > hi * 0.6) continue;
      for (let k = 0; k < N; k++) {
        const v = L[j * W + at + Math.round((k / (N - 1) - 0.5) * 2 * R * PA)];
        if (v > 0) shape[k].push(v / hi);
      }
    }
  }
  const half = Array.from({ length: (N + 1) / 2 }, (_, k) => {
    const m = (N - 1) / 2;
    return (median(shape[m - k]) + median(shape[m + k])) / 2;
  });
  const rim = median(half.slice(-6));
  const gap = (d) => {
    const x = (Math.abs(d) / R / GROOVE) * (half.length - 1), i = Math.floor(x);
    return i >= half.length - 1 ? 1 : Math.min(1, (half[i] * (1 - x + i) + half[i + 1] * (x - i)) / rim);
  };
  const storeyAt = (y) => storeys.reduce((p, s) => (Math.abs(y - (s.s0 + s.s1) / 2) - (s.s1 - s.s0) / 2 < Math.abs(y - (p.s0 + p.s1) / 2) - (p.s1 - p.s0) / 2 ? s : p));
  for (const s of storeys) {
    // each board's tone, barely there
    s.tone = Array.from({ length: s.lines.length + 1 }, (_, k) => {
      const l = s.lines[k - 1] ?? a0, r = s.lines[k] ?? a1, v = [];
      for (let j = 0; j < H; j += 2) {
        const y = y1 - (j + 0.5) / PY;
        if (y < s.s0 || y > s.s1) continue;
        for (let i = Math.max(0, Math.round((l + 0.03 - a0) * PA)); i < Math.min(W, (r - 0.03 - a0) * PA); i += 3) if (L[j * W + i] > 0) v.push(L[j * W + i]);
      }
      return median(v);
    });
    const m = median(s.tone);
    s.tone = s.tone.map((t) => (Number.isFinite(t) ? clamp(t / m, 0.95, 1.05) : 1));
  }
  // the shading that is left once gaps and tones are taken out
  const rest = new Float32Array(W * H), wt = new Float32Array(W * H);
  const lineNear = (s, a) => s.lines.reduce((p, x) => (Math.abs(x - a) < Math.abs(p - a) ? x : p), 99);
  for (let j = 0; j < H; j++) {
    const s = storeyAt(y1 - (j + 0.5) / PY);
    for (let i = 0; i < W; i++) {
      const v = L[j * W + i], a = a0 + (i + 0.5) / PA;
      if (!(v > 0) || Math.abs(lineNear(s, a) - a) < 0.022) continue;
      rest[j * W + i] = v / base / s.tone[s.lines.filter((x) => x < a).length];
      wt[j * W + i] = 1;
    }
  }
  let [slow, k] = soften(rest, wt, W, H, 0.045 * PA, 0.04 * PY, 1);
  const three = new Float32Array(W * H * 3), kk = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    three[i * 3] = slow[i];
    kk[i] = k[i] > 0.3 ? 1 : 0;
  }
  fillIn(three, kk, W, H);

  // drawn again
  const pa = 210, py = 44, c = chart((a1 - a0) * pa, (y1 - y0) * py, { stuff: 'boards' });
  c.rgb = new Float32Array(c.w * c.h * 3);
  for (let t = 0; t < c.h; t++) for (let s = 0; s < c.w; s++) {
    const y = y1 - ((t + 0.5) / c.h) * (y1 - y0), S = storeyAt(y);
    let v = 0;
    for (let q = 0; q < 4; q++) {
      const a = a0 + ((s + (q + 0.5) / 4) / c.w) * (a1 - a0);
      v += gap(lineNear(S, a) - a) * S.tone[S.lines.filter((x) => x < a).length];
    }
    const i = clamp(Math.floor(((s + 0.5) / c.w) * W), 0, W - 1), j = clamp(Math.floor(((t + 0.5) / c.h) * H), 0, H - 1);
    const m = (v / 4) * clamp(three[(j * W + i) * 3], 0.5, 1.12) ** SHADING;
    c.rgb.fill(gam(clamp(m * PLAIN, 0, 1)) * 255, (t * c.w + s) * 3, (t * c.w + s) * 3 + 3);
  }
  console.log(`  ${w.name}: paint ${w.colour.map((x) => x.toFixed(0))}, gap ${half.map((x) => x.toFixed(2)).filter((_, i) => i % 3 === 0).join(' ')}, boards ${storeys.map((s) => s.lines.length + 1).join('/')}`);
  return c;
}

const T = (deg) => Math.tan(rad(deg));
/** under the gable boards: how high the wall shows at `a` */
const underOf = (g, mid) => (a) => g.top - (g.w[2] + (g.lath?.w ?? 0)) / Math.cos(rad(g.deg)) - Math.abs(a - mid) * T(g.deg);
const lower = [Z.base.y[1], Z.band ? Z.band.y[0] : Z.gableBand.y[0]];
const upper = Z.band ? [[Z.band.y[1], Z.gableBand.y[0]]] : [];
const loft = [Z.gableBand.y[1], 9];
const walls = {
  front: { name: 'front', F: FRONT, a0: -Z.posts.inner - 0.03, a1: Z.posts.inner + 0.03, windows: Z.windows.front, gable: { mid: 0, under: underOf(Z.dormer, 0) }, storeys: [lower, ...upper, loft] },
  back: { name: 'back', F: BACK, a0: -Z.posts.inner - 0.03, a1: Z.posts.inner + 0.03, windows: Z.windows.back, storeys: [lower, ...upper] },
  right: { name: 'right', F: RIGHT, a0: -Z.posts.frontIn - 0.03, a1: -Z.posts.backIn + 0.03, windows: Z.windows.ends.map((z) => -z), gable: { mid: -Z.mid, under: underOf(Z.gable, -Z.mid) }, storeys: [lower, ...upper, loft] },
  left: { name: 'left', F: LEFT, a0: Z.posts.backIn - 0.03, a1: Z.posts.frontIn + 0.03, windows: Z.windows.ends, gable: { mid: Z.mid, under: underOf(Z.gable, Z.mid) }, storeys: [lower, ...upper, loft] },
};

for (const w of Object.values(walls)) {
  // the wall itself, from behind the base board to behind the boards along the roof
  const g = w.gable, wide = w === walls.front, y0 = Z.base.y[0] - 0.004, eave = Z.eaves + 0.02;
  const up = g ? (a) => g.under(a) + 0.075 : () => eave;
  let outline;
  if (!g) outline = rect(w.a0, w.a1, y0, eave);
  else {
    const k = T(wide ? Z.dormer.deg : Z.gable.deg), peak = up(g.mid), side = Math.max(eave, 0);
    const cut = (peak - side) / k; // how far from the middle the slope comes down to the eaves
    const a = Math.max(w.a0, g.mid - cut), b = Math.min(w.a1, g.mid + cut);
    outline = [[w.a0, y0], [w.a1, y0], [w.a1, Math.min(side, up(w.a1) > side ? up(w.a1) : side)], [b, up(b)], [g.mid, peak], [a, up(a)], [w.a0, Math.min(side, up(w.a0) > side ? up(w.a0) : side)]];
    outline = outline.filter((p, i) => i === 0 || Math.hypot(p[0] - outline[i - 1][0], p[1] - outline[i - 1][1]) > 1e-6);
  }
  w.y0 = y0;
  w.y1 = Math.max(...outline.map((p) => p[1]));
  const holes = [], W = Z.windows, m = 0.02;
  // (no two openings on one line: the cutting drops corners that lie along an edge, which leaves pinholes there)
  for (const c of w.windows) for (const r of W.rows) {
    const e = m + 0.0013 * holes.length;
    holes.push(rect(c - W.inner - e, c + W.inner + e, r.sill[1] - e, r.head[0] + e));
  }
  if (wide) holes.push(rect(-Z.door.side[0] - m, Z.door.side[0] + m, y0 + 0.006, Z.door.y[1] + m));
  const c = siding(w), at = (p) => vert(w.F.at(p[0], p[1], 0), w.F.D, c, ((p[0] - w.a0) / (w.a1 - w.a0)) * c.w, ((w.y1 - p[1]) / (w.y1 - w.y0)) * c.h, 1);
  const v2 = (p) => new THREE.Vector2(...p), ids = [...outline, ...holes.flat()].map(at);
  const cut = THREE.ShapeUtils.triangulateShape(outline.map(v2), holes.map((h) => h.map(v2)));
  for (const t of cut) tri(ids[t[0]], ids[t[1]], ids[t[2]]);
  // every edge inside the wall belongs to two triangles, or there is a crack along it
  const uses = new Map();
  for (const t of cut) for (let i = 0; i < 3; i++) {
    const e = [t[i], t[(i + 1) % 3]].sort((p, q) => p - q).join();
    uses.set(e, (uses.get(e) ?? 0) + 1);
  }
  const single = [...uses.values()].filter((n) => n === 1).length, rim = outline.length + holes.flat().length;
  if (single !== rim) throw new Error(`${w.name} wall: ${single} open edges, not ${rim}`);
}

// ------------------------------------------------------------ the white trim

const { posts: K } = Z;
// a post on every corner: one square post, showing on both of its walls
for (const s of [-1, 1]) {
  const outerEdge = (F, a) => (p, q) => Math.abs(p[0] - a) < 1e-9 && Math.abs(q[0] - a) < 1e-9, ends = (p, q) => Math.abs(p[1] - q[1]) < 1e-9;
  const [f0, f1] = s > 0 ? [K.inner, K.outer] : [-K.outer, -K.inner];
  board(FRONT, [f0, f1, ...K.y], K.frontIn - Z.front, K.front - Z.front, 'trim', 'front', { back: true, open: ends, faces: outerEdge(FRONT, s * K.outer), sideEven: () => (s > 0 ? 'right' : 'left') });
  board(BACK, [f0, f1, ...K.y], -K.backIn - Z.back, -K.back - Z.back, 'trim', 'back', { back: true, open: ends, faces: outerEdge(BACK, -s * K.outer), sideEven: () => (s > 0 ? 'left' : 'right') });
}
const flatEnds = (p, q) => Math.abs(p[0] - q[0]) < 1e-9;
for (const w of Object.values(walls)) {
  const { F, name } = w, front = w === walls.front, a0 = w.a0 + 0.03, a1 = w.a1 - 0.03, W = Z.windows;
  flag = 0.5;
  // base boards (the front's stop at the door), the band between the floors, the band under the gable
  const runs = front ? [[a0, -Z.door.side[1]], [Z.door.side[1], a1]] : [[a0, a1]];
  for (const r of runs) board(F, [...r, ...Z.base.y], 0, Z.base.d, 'trim', name, { open: flatEnds });
  if (Z.band) board(F, [a0, a1, ...Z.band.y], 0, Z.band.d, 'trim', name, { open: flatEnds });
  if (w.gable) {
    const h = front ? [-Z.gableBand.front, Z.gableBand.front] : [a0, a1];
    board(F, [...h, ...Z.gableBand.y], 0, Z.gableBand.d, 'trim', name, { open: flatEnds, not: (a, y) => y > w.gable.under(a) - 0.02 });
  }
  // windows: every one the same boards
  for (const c of w.windows) for (const r of W.rows) {
    board(F, [c - W.head, c + W.head, ...r.head], 0, W.d.head, 'trim', name, { name: 'window head' });
    board(F, [c - W.sill, c + W.sill, ...r.sill], 0, W.d.sill, 'trim', name, { name: 'window sill' });
    board(F, [c - W.outer, c - W.inner, r.sill[1], r.head[0]], W.d.glass, W.d.side, 'trim', name, { name: 'window left', open: (p, q) => !flatEnds(p, q) });
    board(F, [c + W.inner, c + W.outer, r.sill[1], r.head[0]], W.d.glass, W.d.side, 'trim', name, { name: 'window right', open: (p, q) => !flatEnds(p, q) });
    sash(F, c, r, name);
  }
  flag = 0;
}

/** The bars between a window's four panes, the panes behind them. */
function sash(F, c, r, even) {
  const W = Z.windows, y0 = r.sill[1], y1 = r.head[0], a0 = -W.inner, a1 = W.inner, [i0, i1] = W.pane, ppu = 110;
  const k = chart((a1 - a0) * ppu, (y1 - y0) * ppu, { stuff: 'trim', soft: 0.8 }, 'window bars');
  const g = chart((a1 - a0) * 70, (y1 - y0) * 70, { stuff: 'glass', soft: 1.6 }, 'window glass');
  const inPane = (a, y, m) => Math.abs(a) > i0 + m && Math.abs(a) < i1 - m && r.panes.some(([p0, p1]) => y > p0 + m && y < p1 - m);
  const spot = (h, s, t) => [a0 + (s / h.w) * (a1 - a0), y1 - (t / h.h) * (y1 - y0)];
  const into = F.dir(0, 0, -1);
  k.places.push({ even, at: (s, t) => {
    const [a, y] = spot(k, s, t);
    return inPane(a, y, -0.008) ? null : { p: F.at(c + a, y, 0.025), d: into, max: 0.05 };
  } });
  g.places.push({ even: '', at: (s, t) => {
    const [a, y] = spot(g, s, t);
    return inPane(a, y, 0.016) ? { p: F.at(c + a, y, 0.03), d: into, max: 0.1 } : null;
  } });
  const st = (h, a, y) => [((a - a0) / (a1 - a0)) * h.w, ((y1 - y) / (y1 - y0)) * h.h];
  const flat = (b0, b1, z0, z1, d, h) => quad(...[[b0, z0], [b1, z0], [b1, z1], [b0, z1]].map(([a, y]) => vert(F.at(c + a, y, d), F.D, h, ...st(h, a, y))));
  flat(a0, a1, y0, y1, W.d.glass, g);
  const [[l0, l1], [u0, u1]] = r.panes;
  flat(a0, -i1, y0, y1, 0, k);
  flat(i1, a1, y0, y1, 0, k);
  for (const [z0, z1] of [[y0, l0], [l1, u0], [u1, y1]]) flat(-i1, i1, z0, z1, 0, k);
  for (const [z0, z1] of r.panes) flat(-i0, i0, z0, z1, 0, k);
  // the bars' own thickness
  for (const [z0, z1] of r.panes) for (const [b0, b1] of [[-i1, -i0], [i0, i1]]) {
    const side = (p, q, n) => {
      const N = F.dir(...n, 0);
      quad(...[[p, 0], [q, 0], [q, W.d.glass], [p, W.d.glass]].map(([x, d]) => vert(F.at(c + x[0], x[1], d), N, k, ...st(k, x[0], x[1]))));
    };
    side([b0, z0], [b1, z0], [0, 1]);
    side([b0, z1], [b1, z1], [0, -1]);
    side([b0, z0], [b0, z1], [1, 0]);
    side([b1, z0], [b1, z1], [-1, 0]);
  }
}

// the door: its frame, the planks, the diamond window, the handle
flag = 0.5;
{
  const D = Z.door, F = FRONT;
  for (const s of [-1, 1]) board(F, [Math.min(s * D.side[0], s * D.side[1]), Math.max(s * D.side[0], s * D.side[1]), ...D.y], 0, D.d, 'trim', 'front', { open: (p, q) => !flatEnds(p, q) });
  board(F, [-D.head.a, D.head.a, ...D.head.y], 0, D.head.d, 'trim', 'front');
  const dia = (r) => [[0, D.diamond.y - r], [r, D.diamond.y], [0, D.diamond.y + r], [-r, D.diamond.y]];
  const inDia = (a, y, r) => Math.abs(a) + Math.abs(y - D.diamond.y) < r;
  const onHandle = (a, y) => D.handle.some((h) => Math.abs(a - h.a) < h.w + 0.03 && Math.abs(y - h.y) < h.h + 0.035);
  const { side: [half], y: [d0, d1] } = D;
  // the planks straight from the original (its diamond and handle left out: they are pieces of their own)
  board(F, [-half - 0.004, half + 0.004, d0, d1 + 0.004], -0.05, 0, 'wood', '', { ppu: 200, soft: 0.55, inset: 0.012, bevel: 0, evened: 26, open: () => true, not: (a, y) => inDia(a, y, D.diamond.outer + 0.012) || onHandle(a, y) });
  ring(F, dia(D.diamond.outer), dia(D.diamond.inner), 0, 0.03, 'wood', '', { ppu: 160, soft: 0.8, inset: 0.012, bevel: 0.007 });
  piece(F, dia(D.diamond.inner + 0.01), -0.05, 0.004, 'glass', '', { ppu: 90, soft: 1.4, inset: 0.024, bevel: 0, open: () => true, reach: [0.03, 0.05] });
  for (const h of D.handle) {
    const p = h.round ? Array.from({ length: 10 }, (_, i) => [h.a + Math.cos((i / 10) * 2 * Math.PI) * h.w, h.y + Math.sin((i / 10) * 2 * Math.PI) * h.h]) : rect(h.a - h.w, h.a + h.w, h.y - h.h, h.y + h.h);
    const o = { ppu: 120, soft: 0.8, inset: 0.006, bevel: Math.min(0.012, h.w * 0.4), reach: [0.06, 0.09] };
    if (h.round && h.d > 0.05) {
      piece(F, p.map(([a, y]) => [h.a + (a - h.a) * 0.55, h.y + (y - h.y) * 0.55]), 0, h.d - 0.04, 'metal', '', { ...o, bevel: 0 });
      piece(F, p, h.d - 0.045, h.d, 'metal', '', { ...o, bevel: 0.018, back: true });
    } else piece(F, h.round ? p : [[h.a - h.w * 0.7, h.y - h.h], [h.a + h.w * 0.7, h.y - h.h], [h.a + h.w * 1.2, h.y + h.h], [h.a - h.w * 1.2, h.y + h.h]], 0, h.d, 'metal', '', { ...o, bevel: 0.004 });
  }
}

// the little window in the dormer: a frame, a thinner one inside it, two panes and the bar between them
{
  const { y: [y0, y1], half, d, inner: n, pane: p, bar } = Z.triangle, F = FRONT;
  const tri3 = (a, b, h) => [[-h, a], [h, a], [0, b]];
  const inside = (a, y, m) => {
    const k = p.half / (p.y[1] - p.y[0]);
    return y > p.y[0] + m && Math.abs(a) < (p.y[1] - y) * k - m * 1.4 && Math.abs(a) > bar / 1 + m;
  };
  ring(F, tri3(y0, y1, half), tri3(n.y[0], n.y[1], n.half), 0, d, 'trim', 'front', { inset: 0.012 });
  ring(F, tri3(n.y[0] - 0.01, n.y[1] + 0.012, n.half + 0.02), tri3(p.y[0], p.y[1], p.half), 0, n.d, 'trim', 'front', { inset: 0.012, bevel: 0.004 });
  const top = p.y[0] + (p.y[1] - p.y[0]) * (1 - bar / p.half);
  board(F, [-bar, bar, p.y[0] - 0.005, top + 0.01], 0, n.d, 'trim', 'front', { inset: 0.008, open: (a, b) => !flatEnds(a, b), bevel: 0.004 });
  piece(F, tri3(p.y[0] - 0.01, p.y[1] + 0.015, p.half + 0.015), -0.05, 0.004, 'glass', '', { ppu: 90, soft: 1.6, inset: 0, bevel: 0, open: () => true, reach: [0.03, 0.1], not: (a, y) => !inside(a, y, 0.012) });
}

flag = 0;

/** The white boards up the two slopes of a gable: an outer one, one behind and below it, and (on the ends) a lath on the wall. */
function gableBoards(F, mid, g, even) {
  const inLong = g.inLong ?? g.long;
  const c = Math.cos(rad(g.deg)), n = Math.sin(rad(g.deg));
  for (const s of [-1, 1]) {
    const at = (w, l) => [mid + s * (l * c - w * n), g.top - l * n - w * c], apex = (w) => [mid, g.top - w / c];
    const band = (w0, w1, l) => [apex(w0), at(w0, l), at(w1, l), apex(w1)];
    const mitre = (p, q) => Math.abs(p[0] - mid) < 1e-9 && Math.abs(q[0] - mid) < 1e-9;
    piece(F, band(g.w[0], g.w[1], g.long), g.d[0][0], g.d[0][1], 'trim', `${even} gable`, { open: mitre, back: true, dim: 0.88, faces: (p, q) => !mitre(p, q) && Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5 && p[1] + q[1] > 2 * (g.top - (g.w[1] * 0.5) / c) - Math.abs(p[0] + q[0] - 2 * mid) * T(g.deg) });
    flag = 0.25;
    piece(F, band(g.w[1] - 0.004, g.w[2], inLong), g.d[1][0], g.d[1][1], 'shade', `${even} gable`, { open: mitre, inset: 0.014 });
    if (g.lath) piece(F, band(g.w[2] - 0.004, g.w[2] + g.lath.w, inLong - 0.1), 0, g.lath.d, 'shade', `${even} gable`, { open: mitre, inset: 0.006, bevel: 0.005 });
    flag = 0;
  }
}
gableBoards(FRONT, 0, Z.dormer, 'front');
gableBoards(RIGHT, -Z.mid, Z.gable, 'right');
gableBoards(LEFT, Z.mid, Z.gable, 'left');

// the board under the eaves, front (it stops at the dormer) and back
for (const [F, even, runs] of [[FRONT, 'front', [[-1, 1]].flatMap(() => { const x = (Z.dormer.top - Z.dormer.w[2] / Math.cos(rad(Z.dormer.deg)) - Z.eaves) / T(Z.dormer.deg) + 0.06; return [[-Z.roof.half, -x], [x, Z.roof.half]]; })], [BACK, 'back', [[-Z.roof.half, Z.roof.half]]]]) {
  for (const [r0, r1] of runs) for (let i = 0; i + 1 < Z.eave.length; i++) {
    const [p, q] = [Z.eave[i], Z.eave[i + 1]], l = Math.hypot(p[0] - q[0], p[1] - q[1]);
    const up = F.dir(0, (p[1] - q[1]) / l, (p[0] - q[0]) / l), out = F.dir(0, -(p[0] - q[0]) / l, (p[1] - q[1]) / l);
    const G = frame(F.at(0, q[1], q[0]), F.A, up, out);
    board(G, [r0, r1, 0, l], -0.02, 0, 'shade', `${even} eave`, { ppu: 60, shade: i ? [1, 0.9] : [0.5, 0.72], inset: 0.006, bevel: 0, open: () => true, reach: [0.02, 0.03] });
  }
}

// ------------------------------------------------------------ the roof

/** how far below its crest a tile is, `t` (0..1) of the way across it */
const dip = (t) => {
  const p = Z.roof.profile, x = clamp(Math.abs(t - 0.5) * 2, 0, 1) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x));
  return p[i] * (1 - x + i) + p[i + 1] * (x - i);
};
const ACROSS = [0, 0.12, 0.3, 0.7, 0.88, 1];

/** A row's end: how a tile's lower edge looks from below it, the mean of all of them. */
const lip = chart(28, 8, { stuff: 'tile', soft: 0.7, part: true, shade: [0.92, 0.5] }), eaveLip = chart(28, 8, { stuff: 'tile', soft: 0.7, part: true, shade: [0.95, 0.68] });

/**
 * One slope's tiles. F: A along the eaves, Y up the slope, D out of it; `edges`
 * the tiles' sides; rows end at `rows`, each lying a little over the next. `seen`
 * gives the stretch of a row that isn't under another roof.
 */
function tiles(F, edges, { rows, tilt, from }, even, seen) {
  const u0 = edges[0], u1 = edges.at(-1), v0 = from, v1 = rows.at(-1), ppu = 150;
  const c = chart((u1 - u0) * ppu, (v0 - v1) * ppu, { stuff: 'tile' }), into = F.dir(0, 0, -1);
  c.places.push({ even, at: (s, t) => ({ p: F.at(u0 + (s / c.w) * (u1 - u0), v0 - (t / c.h) * (v0 - v1), 0.07), d: into, max: 0.2 }) });
  const st = (u, v) => [((u - u0) / (u1 - u0)) * c.w, ((v0 - v) / (v0 - v1)) * c.h];
  rows.forEach((end, r) => {
    const ends = r === rows.length - 1 ? eaveLip : lip; // the last row's go down to the roof's own board
    const start = r ? rows[r - 1] + 0.007 : from, rise = (tilt[1] - tilt[0]) / (rows[0] - rows[1]);
    const h0 = r ? tilt[0] : tilt[1] - rise * (from - end), h1 = tilt[1];
    for (let k = 0; k + 1 < edges.length; k++) {
      const a = edges[k], b = edges[k + 1], w = b - a;
      if (w > 0.2 && r < rows.length) lipSpots.push({ F, a, w, end, h: h1, even });
      for (const [s0, s1] of seen(start, end)) {
        const t0 = clamp((s0 - a) / w, 0, 1), t1 = clamp((s1 - a) / w, 0, 1);
        if (t1 - t0 < 0.02) continue;
        const ts = [t0, ...ACROSS.filter((t) => t > t0 + 0.02 && t < t1 - 0.02), t1];
        let prev = null;
        for (const t of ts) {
          const u = a + w * t, e = 0.05, slope = (dip(Math.min(1, t + e)) - dip(Math.max(0, t - e))) / ((Math.min(1, t + e) - Math.max(0, t - e)) * w);
          const n = [-slope, rise, 1], l = Math.hypot(...n), N = F.dir(...n.map((x) => x / l)), y = dip(t);
          const unit = (v) => v.map((x) => x / Math.hypot(...v)), M0 = unit(F.dir(-slope * 0.7, -0.55, 0.85)), M1 = unit(F.dir(-slope * 0.35, -0.95, 0.2));
          const now = [
            vert(F.at(u, start, h0 + y), N, c, ...st(u, start)),
            vert(F.at(u, end, h1 + y), N, c, ...st(u, end)),
            vert(F.at(u, end, h1 + y), M0, ends, t * lip.w, 0),
            vert(F.at(u, end + 0.007, r === rows.length - 1 ? -0.088 : tilt[0] + y - 0.004), M1, ends, t * lip.w, lip.h),
          ];
          if (prev) {
            quad(prev[0], now[0], now[1], prev[1]);
            quad(prev[2], now[2], now[3], prev[3]);
          }
          prev = now;
        }
      }
    }
  });
}
const lipSpots = [];
/** a plain sheet under a slope's tiles, facing down: corners in the slope's own (u, v) */
function under(F, corners) {
  const N = F.dir(0, 0, -1), c = chart(4, 4, { stuff: 'shade' }, 'under the roof');
  c.rgb ??= Float32Array.from({ length: c.w * c.h * 3 }, (_, i) => TARGET.shade[i % 3] * 0.8);
  quad(...corners.map(([u, v]) => vert(F.at(u, v, -0.088), N, c, 2, 2)));
}
const R = Z.roof, c0 = Math.cos(rad(R.deg)), n0 = Math.sin(rad(R.deg));
const SLOPES = {
  front: frame([0, R.top, Z.mid], [1, 0, 0], [0, n0, -c0], [0, c0, n0]),
  back: frame([0, R.top, Z.mid], [-1, 0, 0], [0, n0, c0], [0, c0, -n0]),
};
const Q = Z.dormerRoof, c1 = Math.cos(rad(Q.deg)), n1 = Math.sin(rad(Q.deg));
{
  // the front slope runs in under the dormer's roof
  const hid = (v) => (Q.top - (R.top + v * n0)) / T(Q.deg) - 0.05;
  tiles(SLOPES.front, [-R.half, ...R.front.valleys, R.half], { ...R.front, from: R.from }, 'front', (v) => (hid(v) > 0 ? [[-9, -hid(v)], [hid(v), 9]] : [[-9, 9]]));
  tiles(SLOPES.back, [-R.half, ...R.back.valleys, R.half], { ...R.back, from: R.from }, 'back', () => [[-9, 9]]);
  // the dormer's two slopes run back into the front slope
  const into = (v) => (R.top - (Q.top + v * n1)) / T(R.deg) + Z.mid - 0.05;
  const right = frame([0, Q.top, 0], [0, 0, -1], [-c1, n1, 0], [n1, c1, 0]), left = frame([0, Q.top, 0], [0, 0, 1], [c1, n1, 0], [-n1, c1, 0]);
  const z = [Q.front, ...Q.valleys];
  tiles(right, z.map((x) => -x), Q, 'right', (v) => [[-9, -into(v)]]);
  tiles(left, [...z].reverse(), Q, 'left', (v) => [[into(v), 9]]);
  const v0 = -0.1, end = (o) => o.rows.at(-1) + 0.007, h = R.half;
  under(SLOPES.back, [[-h, v0], [h, v0], [h, end(R.back)], [-h, end(R.back)]]);
  // the front one leaves out the dormer's front
  const x = hid(end(R.front)) + 0.12, stop = (Z.mid - Z.front + 0.06) / c0;
  for (const s of [-1, 1]) under(SLOPES.front, [[s * x, v0], [s * h, v0], [s * h, end(R.front)], [s * x, end(R.front)]]);
  under(SLOPES.front, [[-x, v0], [x, v0], [x, stop], [-x, stop]]);
  for (const [F, s] of [[right, -1], [left, 1]]) under(F, [[s * into(v0), v0], [s * Q.front, v0], [s * Q.front, end(Q)], [s * into(end(Q)), end(Q)]]);
}
{
  // the tiles' ends, seen from down the slope
  const take = lipSpots.filter((_, i) => i % 3 === 0);
  for (const { F, a, w, end, h, even } of take) for (const c of [lip, eaveLip]) c.places.push({ even, at: (s, t) => {
    const x = s / lip.w;
    return { p: F.at(a + w * x, end - 0.03, h + dip(x) - 0.004 - (t / lip.h) * 0.03), d: F.dir(0, 1, 0), max: 0.05 };
  } });
}

/** The round caps along a ridge, each lying over the next: `F`: A along the ridge, Y up, D across it. */
function caps(F, ends, { half, y: [foot, shoulder, top], rise }, even) {
  const prof = [[-1, foot], ...[-1, -0.62, 0, 0.62, 1].map((x) => [x, shoulder + (top - shoulder) * Math.sqrt(Math.max(0, 1 - x * x))]), [1, foot]];
  const len = [0];
  for (let i = 1; i < prof.length; i++) len.push(len[i - 1] + Math.hypot((prof[i][0] - prof[i - 1][0]) * half, prof[i][1] - prof[i - 1][1]));
  const lo = Math.min(ends[0], ends.at(-1)), hi = Math.max(ends[0], ends.at(-1)), ppu = 110, all = len.at(-1);
  const c = chart((hi - lo) * ppu, all * ppu, { stuff: 'tile', soft: 0.5, even: 10, level: TARGET.tile });
  const spot = (q) => {
    let i = 1;
    while (i < prof.length - 1 && q > len[i]) i++;
    const f = (q - len[i - 1]) / (len[i] - len[i - 1]), dx = (prof[i][0] - prof[i - 1][0]) * half, dy = prof[i][1] - prof[i - 1][1], l = Math.hypot(dx, dy);
    return { d: prof[i - 1][0] * half + dx * f, y: prof[i - 1][1] + dy * f, n: [0, dx / l, -dy / l] };
  };
  c.places.push({ even, at: (s, t) => {
    const g = spot((t / c.h) * all), n = F.dir(...g.n), p = F.at(lo + (s / c.w) * (hi - lo), g.y + rise / 2, g.d);
    return { p: p.map((x, k) => x + n[k] * 0.05), d: n.map((x) => -x), max: 0.1 };
  } });
  const st = (a, q) => [((a - lo) / (hi - lo)) * c.w, (q / all) * c.h];
  const smooth = (i) => {
    // the sides upright, the top round
    if (i === 0 || i === prof.length - 1) return [0, 0, i ? 1 : -1];
    const x = prof[i][0], n = [0, half * Math.sqrt(Math.max(0.05, 1 - x * x)), (x * (top - shoulder))], l = Math.hypot(...n);
    return [0, n[1] / l, n[2] / l];
  };
  for (let e = 0; e + 1 < ends.length; e++) {
    const [a, b] = [ends[e], ends[e + 1]], s = Math.sign(b - a);
    const at = (x, i, high) => F.at(x, prof[i][1] + (i === 0 || i === prof.length - 1 ? 0 : high ? rise : 0), prof[i][0] * (half + (high ? 0.006 : 0)));
    for (let i = 0; i + 1 < prof.length; i++) {
      const side = i === 0 || i === prof.length - 2, n = side ? [0, 0, i ? 1 : -1] : null;
      const N = (j) => F.dir(...(n ?? smooth(j)));
      quad(vert(at(a, i, false), N(i), c, ...st(a, len[i])), vert(at(b, i, true), N(i), c, ...st(b, len[i])), vert(at(b, i + 1, true), N(i + 1), c, ...st(b, len[i + 1])), vert(at(a, i + 1, false), N(i + 1), c, ...st(a, len[i + 1])));
    }
    // the end that stands proud of the next cap
    const N = F.dir(s, 0, 0), f = prof.map((_, i) => vert(at(b, i, true), N, c, ...st(b - s * 0.02, len[i])));
    for (let i = 1; i + 1 < f.length; i++) tri(f[0], f[i], f[i + 1]);
  }
}
{
  const along = frame([0, 0, Z.mid], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  caps(along, Z.ridge.ends, Z.ridge, 'front');
  caps(along, Z.ridge.ends.map((x) => -x), Z.ridge, 'front');
  caps(frame([0, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0]), Z.dormerRidge.ends, Z.dormerRidge, 'front');
}

// ------------------------------------------------------------ stone

/**
 * The foundation's stones on a wall between a0 and a1, up to y = top: every hump
 * of the original that a groove parts from the others. Each as an outline of a
 * few straight edges and how far it stands out.
 */
function stones(F, a0, a1, top) {
  const ppu = 220, w = Math.round((a1 - a0) * ppu), h = Math.round(top * ppu), into = F.dir(0, 0, -1), from = 0.17;
  const d = new Float32Array(w * h).fill(-1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const t = caster.cast(F.at(a0 + (i + 0.5) / ppu, top - (j + 0.5) / ppu, from), into, from + 0.05);
    if (t >= 0 && STUFF.stone(...caster.rgb)) d[j * w + i] = from - t;
  }
  // from the highest spot down: a spot joins the hump beside it; where two humps meet, the smaller joins the bigger unless it stands clear of the pass between them
  const order = Uint32Array.from({ length: w * h }, (_, i) => i).filter((i) => d[i] > 0.012).sort((p, q) => d[q] - d[p]);
  const up = new Int32Array(w * h).fill(-1);
  const root = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (const i of order) {
    const x = i % w, y = (i - x) / w, near = new Set();
    for (const [u, v] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (u >= 0 && v >= 0 && u < w && v < h && up[v * w + u] >= 0) near.add(root(v * w + u));
    if (!near.size) {
      up[i] = i;
      continue;
    }
    const [big, ...rest] = [...near].sort((p, q) => d[q] - d[p]);
    up[i] = big;
    for (const r of rest) if (d[r] - d[i] < 0.011) up[r] = big;
  }
  const humps = new Map();
  for (const i of order) {
    const r = root(i);
    if (!humps.has(r)) humps.set(r, []);
    humps.get(r).push(i);
  }
  const found = [];
  for (const spots of humps.values()) {
    if (spots.length < 0.005 * ppu * ppu) continue;
    const mid = d[spots[Math.floor(spots.length * 0.35)]];
    // its outline: the straight-edged shape round all that isn't groove
    const P = spots.filter((i) => d[i] > mid - 0.03).map((i) => [a0 + ((i % w) + 0.5) / ppu, top - (Math.floor(i / w) + 0.5) / ppu]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const half = (pts) => {
      const o = [];
      for (const p of pts) {
        while (o.length > 1 && cross(o.at(-2), o.at(-1), p) <= 0) o.pop();
        o.push(p);
      }
      return o.slice(0, -1);
    };
    const shape = [...half(P), ...half(P.reverse())];
    // fewer corners: the ones that matter least go first
    while (shape.length > 5) {
      const n = shape.length, loss = shape.map((p, i) => cross(shape[(i - 1 + n) % n], p, shape[(i + 1) % n]) / 2), k = loss.indexOf(Math.min(...loss));
      if (n <= 9 && loss[k] > 0.00012) break;
      shape.splice(k, 1);
    }
    found.push({ shape, depth: clamp(mid, 0.05, 0.13) });
  }
  return found;
}

/** A block of stone standing on the ground, its edges rounded, its colours from the original's own sides and top. `skip` names sides nothing sees. */
function block([x0, x1], [z0, z1], y1, r, skip = [], joints = []) {
  const ppu = 165, h = Math.SQRT1_2, look = { stuff: 'stone', soft: 0.6, even: 12, level: TARGET.stone };
  const top = chart((x1 - x0) * ppu, (z1 - z0) * ppu, look);
  top.places.push({ at: (s, t) => {
    const x = x0 + (s / top.w) * (x1 - x0), z = z0 + (t / top.h) * (z1 - z0);
    return Math.min(x - x0, x1 - x, z - z0, z1 - z) < 0.02 ? null : { p: [x, y1 + 0.05, z], d: [0, -1, 0], max: 0.09 };
  } });
  const onTop = (p) => [((p[0] - x0) / (x1 - x0)) * top.w, ((p[2] - z0) / (z1 - z0)) * top.h];
  for (const [even, F, a0, a1] of [
    ['front', frame([0, 0, z1], [1, 0, 0], [0, 1, 0], [0, 0, 1]), x0, x1],
    ['back', frame([0, 0, z0], [-1, 0, 0], [0, 1, 0], [0, 0, -1]), -x1, -x0],
    ['right', frame([x1, 0, 0], [0, 0, -1], [0, 1, 0], [1, 0, 0]), -z1, -z0],
    ['left', frame([x0, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0]), z0, z1],
  ]) {
    const joint = joints.includes(even), c = skip.includes(even) ? null : chart(joint ? 4 : (a1 - a0) * ppu, joint ? 4 : y1 * ppu, look), into = F.dir(0, 0, -1);
    if (joint) c.rgb = Float32Array.from({ length: c.w * c.h * 3 }, (_, i) => TARGET.stone[i % 3] * 0.7);
    else c?.places.push({ at: (s, t) => {
      const a = a0 + (s / c.w) * (a1 - a0), y = y1 - (t / c.h) * y1;
      return Math.min(a - a0, a1 - a, y1 - y) < 0.012 ? null : { p: F.at(a, y, 0.05), d: into, max: 0.12 };
    } });
    // round the corner to the left, along the side, round the corner to the right; upright, then leaning in at the top
    const cols = [[a0 + r, -h], [a0 + r, 0], [a1 - r, 0], [a1 - r, h]].map(([a, sin]) => [0, h, 1].map((up) => {
      const flat = Math.sqrt(1 - up * up), n = [sin * flat, up, Math.sqrt(1 - sin * sin) * flat];
      return { a: a + n[0] * r, y: y1 - r + n[1] * r, d: -r + n[2] * r, n: F.dir(...n) };
    }));
    for (let i = 0; i < 3; i++) {
      const [p, q] = [cols[i], cols[i + 1]];
      if (c) {
        const v = (o, y = o.y) => [F.at(o.a, y, o.d), o.n, c, ((o.a - a0) / (a1 - a0)) * c.w, ((y1 - y) / y1) * c.h];
        facet(v(p[0], 0), v(q[0], 0), v(q[0]), v(p[0]));
        facet(v(p[0]), v(q[0]), v(q[1]), v(p[1]));
      }
      const v = (o) => {
        const at = F.at(o.a, o.y, o.d);
        return [at, o.n, top, ...onTop(at)];
      };
      facet(v(p[1]), v(q[1]), v(q[2]), v(p[2]));
    }
  }
  quad(...[[x0 + r, z0 + r], [x1 - r, z0 + r], [x1 - r, z1 - r], [x0 + r, z1 - r]].map(([x, z]) => vert([x, y1, z], [0, 1, 0], top, ...onTop([x, 0, z]))));
}

{
  const o = { ppu: 165, soft: 0.6, inset: 0.004, bevel: 0.022, reach: [0.05, 0.07] };
  const S = Z.stone, C = S.corner;
  const ends = [C.zf[0], C.zb[0]];
  let many = 0;
  flag = 0.5;
  for (const w of Object.values(walls)) {
    const wide = w === walls.front || w === walls.back, r = wide ? [-C.a[0] - 0.02, C.a[0] + 0.02] : w === walls.right ? [-ends[0] - 0.02, -ends[1] + 0.02] : [ends[1] - 0.02, ends[0] + 0.02];
    // the ground the stones are set in, then the stones
    const c = board(w.F, [...r, 0, S.y - 0.01], 0, 0.025, 'stone', w.name, { ...o, soft: 0.5, inset: 0.014, bevel: 0, open: (p, q) => !(p[1] > 0.01 && q[1] > 0.01), reach: [0.15, 0.03] });
    const st = (a, y) => [((a - r[0]) / (r[1] - r[0])) * c.w, ((S.y - 0.01 - y) / (S.y - 0.01)) * c.h];
    const step = w === walls.front ? Z.steps[0].x.at(-1) : 0;
    for (const [a0, a1] of step ? [[r[0], -step + 0.02], [step - 0.02, r[1]]] : [r]) for (const { shape, depth } of stones(w.F, a0, a1, S.y + 0.02)) {
      many++;
      // a flat face, its edges rounded off all the way down to the ground
      const n = shape.length, e = shape.map((p, i) => {
        const q = shape[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
      });
      const corner = shape.map((p, i) => {
        const a = e[(i - 1 + n) % n], b = e[i], k = 1 + a[0] * b[0] + a[1] * b[1];
        return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
      });
      const ring = (inset, d, tilt) => shape.map((p, i) => {
        const m = corner[i], l = Math.hypot(...m), a = p[0] - m[0] * inset, y = p[1] - m[1] * inset;
        return [w.F.at(a, y, d), w.F.dir((m[0] / l) * tilt, (m[1] / l) * tilt, Math.sqrt(1 - tilt * tilt)), c, ...st(a, y)];
      });
      const low = ring(0, 0.02, 0.94), mid = ring(0.007, depth - 0.02, 0.75), high = ring(0.027, depth, 0);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        facet(low[i], low[j], mid[j], mid[i]);
        facet(mid[i], mid[j], high[j], high[i]);
      }
      const face = high.map((v) => vert(...v));
      for (let i = 1; i + 1 < n; i++) tri(face[0], face[i], face[i + 1]);
    }
  }
  flag = 0;
  console.log(`  ${many} foundation stones`);
  // the four corner stones
  for (const s of [-1, 1]) for (const [z0, z1] of [C.zf, C.zb]) block(s > 0 ? C.a : [-C.a[1], -C.a[0]], [Math.min(z0, z1), Math.max(z0, z1)], S.y + 0.006, 0.042);
  // the doorstep, stone by stone
  for (const [i, t] of Z.steps.entries()) for (let k = 0; k + 1 < t.x.length; k++) {
    const [dz, dy] = [[0, 0.003], [0.008, -0.003], [-0.006, 0.004]][(k + i) % 3];
    block([t.x[k], t.x[k + 1]], [i ? Z.steps[i - 1].z - 0.04 : Z.front - 0.03, t.z + dz], t.y + dy, 0.026, ['back'], [...(k ? ['left'] : []), ...(k + 2 < t.x.length ? ['right'] : [])]);
  }
  // the chimney: its bricks, its cap and the hole in it
  const H = Z.chimney, onRoof = (p) => p[1] < R.top - Math.abs(p[2] - Z.mid) * T(R.deg) + 0.03;
  const side = (p, q) => (flatEnds(p, q) ? 'chimney side' : 'chimney face');
  piece(TOP, rect(...H.x, -H.z[1], -H.z[0]), H.y[0], H.y[1], 'stone', 'chimney face', { ...o, noFront: true, grooves: 5, evened: 14, bevel: 0.008, faces: () => true, notSide: onRoof, sideEven: side });
  const hole = rect(...H.hole.x, -H.hole.z[1], -H.hole.z[0]);
  const cap = piece(TOP, rect(...H.cap.x, -H.cap.z[1], -H.cap.z[0]), ...H.cap.y, 'stone', 'chimney face', { ...o, bevel: 0.014, back: true, faces: () => true, hole, sideEven: side, not: (a, y) => a > H.hole.x[0] - 0.02 && a < H.hole.x[1] + 0.02 && y > -H.hole.z[1] - 0.02 && y < -H.hole.z[0] + 0.02 });
  // down the hole: from the cap's stone into the dark
  const soot = chart(4, 32, { stuff: 'stone' });
  soot.rgb = Float32Array.from({ length: soot.w * soot.h * 3 }, (_, i) => {
    const t = Math.floor(i / 3 / soot.w) / (soot.h - 1);
    return TARGET.stone[i % 3] * (0.85 - 0.62 * Math.min(1, t * 1.4));
  });
  const top = H.cap.y[1], deep = H.hole.y;
  hole.forEach((p, i) => {
    const q = hole[(i + 1) % 4], l = Math.hypot(q[0] - p[0], q[1] - p[1]), N = TOP.dir(-(q[1] - p[1]) / l, (q[0] - p[0]) / l, 0);
    quad(vert(TOP.at(...p, top), N, soot, 2, 0), vert(TOP.at(...q, top), N, soot, 2, 0), vert(TOP.at(...q, deep), N, soot, 2, soot.h), vert(TOP.at(...p, deep), N, soot, 2, soot.h));
  });
  quad(...hole.map((p) => vert(TOP.at(...p, deep), TOP.D, soot, 2, soot.h)));
}

// ------------------------------------------------------------ the picture and the file

for (let i = 0; i < I.length; i += 3) if (V.chart[I[i]] !== V.chart[I[i + 1]] || V.chart[I[i]] !== V.chart[I[i + 2]]) throw new Error(`a triangle across two pictures near ${V.pos.slice(I[i] * 3, I[i] * 3 + 3).map((x) => x.toFixed(2))}`);
const t0 = performance.now();
console.log(`${key}: ${I.length / 3} triangles, ${V.chart.length} corners, ${charts.length} pictures`);
measureGains();
for (const c of charts) bake(c);

// rows of pictures, tallest first, each with its edge carried on round it
const PAD = 5;
const order = [...charts].sort((a, b) => b.h - a.h || b.w - a.w);
const shelves = [];
let total = 0;
for (const c of order) {
  const w = c.w + PAD * 2, h = c.h + PAD * 2;
  let s = shelves.find((q) => q.used + w <= ATLAS && h <= q.h);
  if (!s) {
    s = { y: total, h, used: 0 };
    total += h;
    shelves.push(s);
  }
  c.x = s.used + PAD;
  c.y = s.y + PAD;
  s.used += w;
}
const AH = Math.ceil(total / 4) * 4;
const img = Buffer.alloc(ATLAS * AH * 3, 128);
for (const c of charts) for (let y = -PAD; y < c.h + PAD; y++) for (let x = -PAD; x < c.w + PAD; x++) {
  const i = (clamp(y, 0, c.h - 1) * c.w + clamp(x, 0, c.w - 1)) * 3, o = ((c.y + y) * ATLAS + c.x + x) * 3;
  for (let k = 0; k < 3; k++) img[o + k] = clamp(Math.round(c.rgb[i + k]), 0, 255);
}
const raw = { raw: { width: ATLAS, height: AH, channels: 3 } };
if (atlasOut) await sharp(img, raw).png().toFile(atlasOut);
const webp = await sharp(img, raw).webp({ quality: 90, effort: 6, smartSubsample: true }).toBuffer();

const n = V.chart.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
for (let i = 0; i < n; i++) {
  // back to the original's own directions (its front is +x), so the manifest's turn still fits
  pos.set([V.pos[i * 3 + 2], V.pos[i * 3 + 1], -V.pos[i * 3]], i * 3);
  const N = [V.nor[i * 3 + 2], V.nor[i * 3 + 1], -V.nor[i * 3]], l = Math.hypot(...N);
  nor.set(N.map((x) => x / l), i * 3);
  const c = V.chart[i];
  uv.set([(c.x + V.st[i * 2]) / ATLAS, (c.y + V.st[i * 2 + 1]) / AH], i * 2);
}
const doc = new Document();
const buffer = doc.createBuffer();
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const hex = `#${walls.front.colour.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
const mat = doc
  .createMaterial('house')
  .setMetallicFactor(0)
  .setRoughnessFactor(0.9)
  .setBaseColorTexture(doc.createTexture('house').setImage(new Uint8Array(webp)).setMimeType('image/webp'))
  .setExtras({ siding: hex, plain: PLAIN });
const prim = doc
  .createPrimitive()
  .setAttribute('POSITION', acc('VEC3', pos))
  .setAttribute('NORMAL', acc('VEC3', nor))
  .setAttribute('TEXCOORD_0', acc('VEC2', uv))
  .setAttribute('_PAINT', acc('SCALAR', new Float32Array(V.paint)))
  .setIndices(acc('SCALAR', new Uint32Array(I)))
  .setMaterial(mat);
doc.createScene().addChild(doc.createNode('house').setMesh(doc.createMesh('house').addPrimitive(prim)));
const { EXTTextureWebP } = await import('@gltf-transform/extensions');
doc.createExtension(EXTTextureWebP).setRequired(true);
await doc.transform(weld(), prune({ keepAttributes: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 14, quantizeGeneric: 8 }));
await io.write(out, doc);
console.log(`${key}: picture ${ATLAS}x${AH} ${(webp.length / 1024).toFixed(0)}KB, file ${(readFileSync(out).length / 1024).toFixed(0)}KB, boards ${hex}`);

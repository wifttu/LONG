// Puts the wardrobe's generated originals (hats, backpacks, masks, things round the neck) onto the player, many at a
// time and mostly by itself: it measures each one, works out how it sits and what its colours should be, and makes the
// small game model. What it cannot see by itself is in wearfit.mjs. (The first ones were laid on by hand: remake_wear.mjs.)
//
//   node tools/fit_wear.mjs <originals' folder> <results' folder> <slot_id>… [--draft] [--pictures <folder>] [--tones <file.json>]
//
// --draft: only laid on, with its own picture, to see how it sits (quick). --pictures: the pictures the originals were
// made from (<slot_id>.png); their colours are read once and kept in the --tones file.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { Caster } from './original.mjs';
import { bake, filter, io, shrink, split, unwrap, weldPlaces, write } from './remake.mjs';
import { BALL, EDGE, SPINE, inBall, onHead, ofHead } from './wearspace.mjs';
import { lab, labHex, rgbOf, hexOf } from './wearcolour.mjs';
import { flat } from './wearflat.mjs';
import { ADD } from './wearadds.mjs';
import { FIT } from './wearfit.mjs';
import { dome } from './wearkit.mjs';
import { clip, paintParts } from './wearparts.mjs';

const argv = process.argv.slice(2),
  opt = (n) => (argv.includes(n) ? argv.splice(argv.indexOf(n), 2)[1] : undefined),
  flag = (n) => argv.includes(n) && !!argv.splice(argv.indexOf(n), 1);
const draft = flag('--draft'),
  pictures = opt('--pictures'),
  tonesFile = opt('--tones'),
  [from, to, ...things] = argv;
if (!things.length) {
  console.error('usage: node tools/fit_wear.mjs <originals> <results> <slot_id>… [--draft] [--pictures <folder>] [--tones <file.json>]');
  process.exit(1);
}
mkdirSync(to, { recursive: true });
const say = console.log;
console.log = () => {}; // (the steps shared with the other tools tell of every one of them)

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN);

// ---------------------------------------------------------------- reading an original
/** One or more originals as one: corners, their places in one picture, triangles. */
async function read(list) {
  const pos = [], uv = [], idx = [], imgs = [];
  for (const { file, turn, scale = 1, move = [0, 0, 0], keep, mirror, half, slice: by } of list) {
    const root = (await io.readBinary(new Uint8Array(readFileSync(file)))).getRoot(),
      prim = root.listMeshes()[0].listPrimitives()[0],
      whole = { P: Float32Array.from(prim.getAttribute('POSITION').getArray()), UV: prim.getAttribute('TEXCOORD_0').getArray(), idx: prim.getIndices().getArray() },
      { P, UV: U, idx: I } = half ? clip(whole, { at: [0, 0, 0], up: [half, 0, 0] }) : by ? clip(whole, by) : whole;
    const img = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const s = Array.isArray(scale) ? scale : [scale, scale, scale], r = turned(turn);
    for (let i = 0; i < P.length; i += 3) {
      const q = r([P[i], P[i + 1], P[i + 2]]);
      for (let k = 0; k < 3; k++) P[i + k] = q[k] * s[k] + move[k];
    }
    for (const flip of mirror === 'both' || half ? [false, true] : [!!mirror]) {
      const at = pos.length / 3;
      for (let i = 0; i < P.length; i += 3) pos.push(flip ? -P[i] : P[i], P[i + 1], P[i + 2]);
      for (let i = 0; i < U.length; i += 2) uv.push(U[i], U[i + 1], imgs.length);
      const swap = flip !== s[0] * s[1] * s[2] < 0;
      for (let t = 0; t < I.length; t += 3) {
        if (keep && !keep([0, 1, 2].map((k) => (P[I[t] * 3 + k] + P[I[t + 1] * 3 + k] + P[I[t + 2] * 3 + k]) / 3))) continue;
        idx.push(I[t] + at, I[t + (swap ? 2 : 1)] + at, I[t + (swap ? 1 : 2)] + at);
      }
    }
    imgs.push(img);
  }
  // the pictures under one another
  const w = Math.max(...imgs.map((i) => i.info.width)), h = imgs.reduce((s, i) => s + i.info.height, 0), data = Buffer.alloc(w * h * 4, 255), tops = [];
  let y = 0;
  for (const i of imgs) {
    for (let r = 0; r < i.info.height; r++) i.data.copy(data, (y + r) * w * 4, r * i.info.width * 4, (r + 1) * i.info.width * 4);
    tops.push(y);
    y += i.info.height;
  }
  const UV = new Float32Array((uv.length / 3) * 2);
  for (let i = 0, j = 0; i < uv.length; i += 3, j += 2) {
    const im = imgs[uv[i + 2]].info;
    UV[j] = (clamp(uv[i], 0, 1) * im.width) / w;
    UV[j + 1] = (tops[uv[i + 2]] + clamp(uv[i + 1], 0, 1) * im.height) / h;
  }
  return { P: Float32Array.from(pos), UV, idx: Uint32Array.from(idx), tex: { data, w, h } };
}

/** a turn by degrees about x, then y, then z */
function turned(t) {
  if (!t) return (p) => p;
  const [a, b, c] = t.map((d) => (d * Math.PI) / 180), [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return ([x, y, z]) => {
    [y, z] = [y * ca - z * sa, y * sa + z * ca];
    [x, z] = [x * cb + z * sb, z * cb - x * sb];
    return [x * cc - y * sc, x * sc + y * cc, z];
  };
}

const boxOf = (P, idx) => {
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
  const see = (i) => {
    lo[i % 3] = Math.min(lo[i % 3], P[i]);
    hi[i % 3] = Math.max(hi[i % 3], P[i]);
  };
  // (corners that no triangle uses don't count)
  if (idx) for (const v of idx) for (let k = 0; k < 3; k++) see(v * 3 + k);
  else for (let i = 0; i < P.length; i++) see(i);
  return { lo, hi, size: hi.map((v, k) => v - lo[k]), mid: hi.map((v, k) => (v + lo[k]) / 2) };
};

// ---------------------------------------------------------------- measuring a hat
const DIRS = 48;
/** the lines where a level plane cuts the triangles */
function slice(P, idx, h) {
  const out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], up = v.map((i) => P[i + 1] > h);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const q = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      if (up[k] === up[(k + 1) % 3]) continue;
      const f = (h - P[a + 1]) / (P[b + 1] - P[a + 1]);
      q.push(P[a] + (P[b] - P[a]) * f, P[a + 2] + (P[b + 2] - P[a + 2]) * f);
    }
    out.push(q);
  }
  return out;
}
/** how far it is from (cx, cz) to the first wall in each direction (0: to the front), and to the last */
function walls(segs, cx, cz) {
  const near = new Float64Array(DIRS).fill(Infinity), far = new Float64Array(DIRS);
  for (const [x0, z0, x1, z1] of segs) {
    const ax = x0 - cx, az = z0 - cz, bx = x1 - cx, bz = z1 - cz;
    let a = Math.atan2(ax, az), b = Math.atan2(bx, bz), d = b - a;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    if (d < 0) { a += d; d = -d; }
    const step = (2 * Math.PI) / DIRS;
    for (let k = Math.ceil(a / step - 1e-9); k * step <= a + d + 1e-9; k++) {
      const s = Math.sin(k * step), c = Math.cos(k * step), ex = bx - ax, ez = bz - az, det = ez * s - ex * c;
      if (Math.abs(det) < 1e-12) continue;
      const r = (ax * -ez + az * ex) / -det;
      if (!(r > 1e-6)) continue;
      const i = ((k % DIRS) + DIRS) % DIRS;
      near[i] = Math.min(near[i], r);
      far[i] = Math.max(far[i], r);
    }
  }
  return { near, far };
}
const about = (r, deg, wide) => {
  const got = [];
  for (let i = 0; i < DIRS; i++) {
    let d = Math.abs((i * 360) / DIRS - deg) % 360;
    if (d > 180) d = 360 - d;
    if (d <= wide && Number.isFinite(r[i])) got.push(r[i]);
  }
  return got;
};

/** Where a hat's opening is: its middle, its lowest closed level, and its half widths a little above it. */
function opening(P, idx, set) {
  const b = boxOf(P, idx), H = b.size[1], N = 40;
  let cx = set.axis?.[0] ?? b.mid[0], cz = set.axis?.[1] ?? b.mid[2];
  const level = (k) => b.lo[1] + ((k + 0.5) / N) * H, cuts = Array.from({ length: N }, (_, k) => slice(P, idx, level(k)));
  const cover = (r) => r.near.reduce((s, v) => s + (Number.isFinite(v) ? 1 : 0), 0) / DIRS;
  let at = 0;
  for (let round = 0; round < 6; round++) {
    at = 0;
    for (let k = 0; k < N * 0.6; k++) if (cover(walls(cuts[k], cx, cz)) >= (set.closed ?? 0.75)) { at = k; break; }
    const w = walls(cuts[Math.min(N - 1, at + 2)], cx, cz), [r, l, f, k] = [90, 270, 0, 180].map((d) => median(about(w.near, d, 25)));
    if (!set.axis) {
      if (Number.isFinite(r + l)) cx += ((r - l) / 2) * 0.8;
      if (Number.isFinite(f + k)) cz += ((f - k) / 2) * 0.8;
    }
  }
  const mid = Math.min(N - 1, at + (set.above ?? 2)), w = walls(cuts[mid], cx, cz);
  const side = (d) => median(about(w.near, d, 25));
  return { cx, cz, rim: level(at) - (0.5 / N) * H, rx: (side(90) + side(270)) / 2, rz: (side(0) + side(180)) / 2, back: side(180), front: side(0), box: b, cuts, level, N, cover: cover(w) };
}

// ---------------------------------------------------------------- how each kind of thing sits
/** Gives the way from the (turned) original onto the bone, and notes for its cutting. */
function sit(name, set, P, idx) {
  const slot = name.split('_')[0], kind = set.kind ?? (slot === 'hat' ? 'cap' : slot), b = boxOf(P, idx);
  const S = set.size ?? 1;
  if (kind === 'cap') {
    const o = opening(P, idx, set), want = set.want ?? 1.07;
    let sx = want / o.rx, sz = want / o.rz;
    // (a shallow one is deepened, but not more than this)
    const most = set.deep ?? 1.45;
    sz = clamp(sz, sx * 0.8, sx * most);
    const s = Math.min(sx, sz) * 0.5 + sx * 0.5;
    let sy = s * 0.94;
    const tall = b.hi[1] - o.rim, cap = set.tall ?? 1.95;
    if (tall * sy > cap - EDGE) sy = Math.max((cap - EDGE) / tall, sy * 0.72);
    [sx, sy, sz] = [sx * S * (set.w ?? 1), sy * S * (set.h ?? 1), sz * S * (set.d ?? 1)];
    const y0 = EDGE - 0.05 + (set.y ?? 0);
    return {
      note: `opening ${(o.rx * 2).toFixed(2)} x ${(o.rz * 2).toFixed(2)}, closed ${(o.cover * 100).toFixed(0)}%, scale ${sx.toFixed(2)} ${sy.toFixed(2)} ${sz.toFixed(2)}`,
      place: ([x, y, z]) => onHead([(x - o.cx) * sx + (set.x ?? 0), y0 + (y - o.rim) * sy, (z - o.cz) * sz + (set.z ?? 0)], set.tip ?? 1),
    };
  }
  if (kind === 'hood') {
    // round the whole head, its front open: measured at the sides and at the back, half way up
    const o = opening(P, idx, { ...set, closed: set.closed ?? 0.5 });
    let rx = 0, cz = o.cz, at = 0;
    for (let k = Math.floor(o.N * 0.2); k < o.N * 0.75; k++) {
      const w = walls(o.cuts[k], o.cx, cz), r = (median(about(w.near, 90, 20)) + median(about(w.near, 270, 20))) / 2;
      if (r > rx) { rx = r; at = k; }
    }
    const want = set.want ?? 1.08, sx = (want / rx) * S * (set.w ?? 1), sz0 = sx * (BALL.r[0] / BALL.r[2]) * (set.d ?? 1);
    const back = median(about(walls(o.cuts[at], o.cx, cz).near, 180, 25));
    cz = cz - back + want / sz0;
    // its ceiling over the middle of the head
    let ceil = b.hi[1];
    for (let k = at; k < o.N; k++) {
      const w = walls(o.cuts[k], o.cx, cz);
      if (median([...w.near].filter(Number.isFinite)) < rx * 0.35) { ceil = o.level(k); break; }
    }
    const sy0 = sx * (BALL.r[0] / BALL.r[1]) * (set.h ?? 1), y1 = 1.08 + (set.y ?? 0);
    return {
      note: `hood ${(rx * 2).toFixed(2)} wide at ${o.level(at).toFixed(2)}, ceiling ${ceil.toFixed(2)}, scale ${sx.toFixed(2)} ${sy0.toFixed(2)} ${sz0.toFixed(2)}, down to ${((b.lo[1] - ceil) * sy0 + y1).toFixed(2)}`,
      place: ([x, y, z]) => onHead([(x - o.cx) * sx + (set.x ?? 0), y1 + (y - ceil) * sy0, (z - cz) * sz0 + (set.z ?? 0)], set.tip ?? 0.25),
    };
  }
  if (kind === 'ring') {
    // sits on the hair as it is, like a crown
    const o = opening(P, idx, { closed: 0.6, ...set }), want = set.want ?? 0.86, sx = (want / o.rx) * S * (set.w ?? 1), sz = clamp(want / o.rz, sx * 0.75, sx * (set.deep ?? 1.4)) * S * (set.d ?? 1), sy = Math.min(sx, sz) * (set.h ?? 1);
    return {
      note: `ring ${(o.rx * 2).toFixed(2)} x ${(o.rz * 2).toFixed(2)}, scale ${sx.toFixed(2)} ${sy.toFixed(2)} ${sz.toFixed(2)}`,
      place: ([x, y, z]) => onHead([(x - o.cx) * sx + (set.x ?? 0), 0.6 + (set.y ?? 0) + (y - b.lo[1]) * sy, (z - o.cz) * sz + (set.z ?? 0)], set.tip ?? 0.4),
    };
  }
  if (kind === 'top') {
    // only stands on the head: how wide it is, and where its foot is
    const s = ((set.want ?? 1.6) / b.size[0]) * S, [sx, sy, sz] = [s * (set.w ?? 1), s * (set.h ?? 1), s * (set.d ?? 1)];
    return {
      note: `on top, scale ${s.toFixed(2)}`,
      place: ([x, y, z]) => onHead([(x - b.mid[0]) * sx + (set.x ?? 0), 0.8 + (set.y ?? 0) + (y - b.lo[1]) * sy, (z - b.mid[2]) * sz + (set.z ?? 0)], set.tip ?? 0.6),
    };
  }
  if (kind === 'set') {
    // laid on by hand: s: how much bigger; from -> to: this place goes there (in head sizes); ys: or heights piece by piece, [here, there] from below
    const [sx, sy, sz] = (Array.isArray(set.s) ? set.s : [set.s, set.s * 0.94, set.s]).map((v) => v * S), [fx, fy, fz] = set.from ?? [b.mid[0], b.lo[1], b.mid[2]], [tx, ty, tz] = set.to ?? [0, EDGE - 0.05, 0];
    const Y = (y) => {
      if (!set.ys) return ty + (y - fy) * sy;
      const t = set.ys;
      let i = 0;
      while (i < t.length - 2 && y > t[i + 1][0]) i++;
      return t[i][1] + ((y - t[i][0]) * (t[i + 1][1] - t[i][1])) / (t[i + 1][0] - t[i][0]);
    };
    return { note: `by hand`, place: ([x, y, z]) => onHead([tx + (x - fx) * sx, Y(y), tz + (z - fz) * sz], set.tip ?? 1) };
  }
  if (kind === 'wing') {
    const s = (set.wide ?? 0.92) * S, [sx, sy] = [s / b.size[0], (s / b.size[0]) * (set.h ?? 1)];
    return {
      note: `${s.toFixed(2)} wide, ${(b.size[1] * sy).toFixed(2)} high`,
      place: ([x, y, z]) => {
        const X = (x - b.mid[0]) * sx, a = Math.abs(X), back = (set.sweep ?? 0.34) * a ** 1.25;
        return [-X * (1 - 0.12 * a), 0.4 + (set.y ?? 0) - SPINE + (y - b.mid[1]) * sy, -0.112 + (set.sink ?? 0.004) - (z - b.lo[2]) * sx * (set.d ?? 1) - back];
      },
    };
  }
  if (kind === 'pack') {
    const s = Math.min((set.wide ?? 0.36) / b.size[0], (set.high ?? 0.37) / b.size[1]) * S, sz = Math.max(Math.min(s, (set.thick ?? 0.2) / b.size[2]), s * 0.55) * (set.d ?? 1), [sx, sy] = [s * (set.w ?? 1), s * (set.h ?? 1)];
    return {
      note: `${(b.size[0] * sx).toFixed(3)} wide, ${(b.size[1] * sy).toFixed(3)} high, ${(b.size[2] * sz).toFixed(3)} deep`,
      // (its front looks away from the wearer)
      place: ([x, y, z]) => {
        const t = ((set.tilt ?? 0) * Math.PI) / 180, X = (x - b.mid[0]) * sx, Y = (y - b.mid[1]) * sy;
        return [-(X * Math.cos(t) - Y * Math.sin(t)) + (set.x ?? 0), 0.35 + (set.y ?? 0) - SPINE + X * Math.sin(t) + Y * Math.cos(t), -0.112 + (set.sink ?? 0.012) - (z - b.lo[2]) * sz];
      },
    };
  }
  if (kind === 'face') {
    const s = ((set.wide ?? 0.36) / b.size[0]) * S, [sx, sy, sz] = [s * (set.w ?? 1), s * (set.h ?? 1), s * (set.d ?? 1)], y0 = set.y ?? 0.2;
    return {
      note: `${(b.size[0] * sx).toFixed(3)} wide, ${(b.size[1] * sy).toFixed(3)} high`,
      // bent round the face: across it by the way along the skin, off it by how thick it is there
      place: ([x, y, z]) => {
        const X = (x - b.mid[0]) * sx + (set.x ?? 0), Y = y0 + (y - b.mid[1]) * sy, out = (z - (set.behind ?? b.lo[2])) * sz + (set.z ?? 0), bend = set.bend ?? 1;
        const hug = set.hug ?? 0.8, v = clamp((Y - BALL.c[1]) / 0.215, -hug, hug), flat = Math.sqrt(1 - v * v * 0.9), th = (X / (0.24 * flat)) * bend;
        if (bend === 0) return [X, Y, BALL.c[2] + 0.225 * Math.sqrt(Math.max(0, 1 - v * v)) + out];
        const r = 1.0;
        return [Math.sin(th) * (0.24 * flat * r + out) / 1 + (X - (0.24 * flat * th) / bend), Y, Math.cos(th) * (0.225 * flat * r + out)];
      },
    };
  }
  if (kind === 'mask') {
    // keeps its own shape: laid on so that its face lies just off the player's (off: how far)
    const s = ((set.wide ?? 0.42) / b.size[0]) * S, [sx, sy, sz] = [s * (set.w ?? 1), s * (set.h ?? 1), s * (set.d ?? 1)], y0 = set.y ?? 0.2, t = ((set.lean ?? 0) * Math.PI) / 180;
    const at = ([x, y, z]) => { const [X, Y, Z] = [(x - b.mid[0]) * sx + (set.x ?? 0), (y - b.mid[1]) * sy, (z - b.mid[2]) * sz]; return [X, y0 + Y * Math.cos(t) - Z * Math.sin(t), Z * Math.cos(t) + Y * Math.sin(t)]; };
    const N = 40, out = new Float64Array(N * N).fill(-9), C = 0.012;
    for (let q = 0; q < idx.length; q += 3) {
      const v = [0, 1, 2].map((k) => at([P[idx[q + k] * 3], P[idx[q + k] * 3 + 1], P[idx[q + k] * 3 + 2]]));
      for (const [u, w] of [[1 / 3, 1 / 3], [0.05, 0.05], [0.9, 0.05], [0.05, 0.9]]) { const c = [0, 1, 2].map((k) => v[0][k] * (1 - u - w) + v[1][k] * u + v[2][k] * w), i = Math.floor(c[0] / C) + N / 2, j = Math.floor((c[1] - BALL.c[1]) / C) + N / 2; if (i >= 0 && j >= 0 && i < N && j < N) out[j * N + i] = Math.max(out[j * N + i], c[2]); }
    }
    const gaps = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [X, Y] = [(i + 0.5 - N / 2) * C, (j + 0.5 - N / 2) * C], r = (X / 0.24) ** 2 + (Y / 0.215) ** 2;
      if (r < 0.62 && out[j * N + i] > -8) gaps.push(0.225 * Math.sqrt(1 - r) * (Y > 0.06 ? 1.06 : 1) - out[j * N + i]);
    }
    gaps.sort((p, q) => p - q);
    const go = (gaps[Math.floor(gaps.length * 0.97)] ?? 0) + (set.off ?? 0.012);
    return { note: `mask ${(b.size[0] * sx).toFixed(3)} wide, ${(b.size[1] * sy).toFixed(3)} high`, place: (p) => { const q = at(p); return [q[0], q[1], q[2] + go]; } };
  }
  if (kind === 'chest') {
    // hangs on the chest: its top at y (from the feet), leaning on the belly
    const s = Math.min((set.wide ?? 0.12) / b.size[0], (set.high ?? 0.13) / b.size[1]) * S, sz = s * (set.d ?? 1), t = ((set.lean ?? 9) * Math.PI) / 180, a = ((set.tilt ?? 0) * Math.PI) / 180, cx = b.mid[0] + (set.hang ?? 0) * b.size[0];
    return {
      note: `${(b.size[0] * s).toFixed(3)} wide, ${(b.size[1] * s).toFixed(3)} high, ${(b.size[2] * sz).toFixed(3)} deep`,
      place: ([x, y, z]) => {
        const X0 = (x - cx) * s, Y0 = (y - b.hi[1]) * s, X = X0 * Math.cos(a) - Y0 * Math.sin(a), Y = X0 * Math.sin(a) + Y0 * Math.cos(a), Z = (z - b.lo[2]) * sz;
        return [X + (set.x ?? 0), (set.y ?? 0.4) - SPINE + Y * Math.cos(t) + Z * Math.sin(t), (set.z ?? 0.139) - Y * Math.sin(t) + Z * Math.cos(t)];
      },
    };
  }
  // (only parts that are given on the bone itself)
  if (kind === 'bone') return { note: 'code-built', place: (p) => p };
  if (kind === 'neck' && set.s) {
    // laid on by hand: this place of it (from) goes there (to, from the feet)
    const t = ((set.lean ?? 8) * Math.PI) / 180, [sx, sy, sz] = Array.isArray(set.s) ? set.s : [set.s, set.s, set.s], [fx, fy, fz] = set.from ?? b.mid, [tx, ty, tz] = set.to ?? [0, 0.465, 0];
    return { note: `by hand, ${(b.size[0] * sx).toFixed(3)} wide`, place: ([x, y, z]) => { const [X, Y, Z] = [(x - fx) * sx, (y - fy) * sy, (z - fz) * sz]; return [tx + X, ty - SPINE + Y * Math.cos(t) - Z * Math.sin(t), tz + Z * Math.cos(t) + Y * Math.sin(t)]; } };
  }
  if (kind === 'neck') {
    const o = opening(P, idx, { closed: 0.5, ...set }), want = set.want ?? 0.1, sx = (want / o.rx) * S * (set.w ?? 1), sz = clamp((want * 0.92) / o.rz, sx * 0.6, sx * 1.6) * (set.d ?? 1), sy = Math.min(sx, sz) * (set.h ?? 1), t = ((set.lean ?? 8) * Math.PI) / 180;
    return {
      note: `ring ${(o.rx * 2).toFixed(2)} x ${(o.rz * 2).toFixed(2)}, scale ${sx.toFixed(3)} ${sy.toFixed(3)} ${sz.toFixed(3)}, ${(b.size[0] * sx).toFixed(3)} wide`,
      place: ([x, y, z]) => {
        const X = (x - o.cx) * sx + (set.x ?? 0), Y = (y - b.mid[1]) * sy, Z = (z - o.cz) * sz;
        return [X, 0.465 + (set.y ?? 0) - SPINE + Y * Math.cos(t) - Z * Math.sin(t), Z * Math.cos(t) + Y * Math.sin(t) + (set.z ?? 0)];
      },
    };
  }
  throw new Error(`${name}: what is "${kind}"?`);
}

// ---------------------------------------------------------------- colours
/** how the originals' colours (dark and strong) look in the pictures: greys and colours */
const LIGHT = {
  grey: [[0, 0.17], [0.14, 0.235], [0.25, 0.37], [0.4, 0.58], [0.5, 0.7], [0.62, 0.86], [0.72, 0.955], [0.85, 0.98], [1, 0.995]],
  full: [[0, 0.24], [0.15, 0.4], [0.24, 0.5], [0.35, 0.56], [0.44, 0.61], [0.52, 0.67], [0.6, 0.755], [0.68, 0.82], [0.8, 0.91], [0.9, 0.955], [1, 0.99]],
};
const along = (t, x) => {
  let i = 0;
  while (i < t.length - 2 && x > t[i + 1][0]) i++;
  const [[x0, y0], [x1, y1]] = [t[i], t[i + 1]];
  return y0 + ((y1 - y0) * clamp(x - x0, 0, x1 - x0)) / (x1 - x0);
};
function guess([L, a, b]) {
  const C = Math.hypot(a, b), h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, k = smooth(0.02, 0.07, C);
  // greens, blues and violets are much softer in the pictures than in the originals
  const soft = h < 20 ? 0.92 : h < 75 ? 0.95 : h < 105 ? 1.0 : h < 135 ? 0.88 : h < 175 ? 0.72 : h < 300 ? 0.62 : h < 340 ? 0.7 : 0.85;
  const C2 = C < 0.02 ? C * 0.7 : Math.min(C * soft, 0.19);
  return [along(LIGHT.grey, L) * (1 - k) + along(LIGHT.full, L) * k, (a / (C || 1)) * C2, (b / (C || 1)) * C2];
}

/** The colours an original is made of: [middle, share of its skin], the biggest first. */
function clusters(o, tris) {
  const { data, w, h } = o.tex, S = [];
  let area = 0;
  const A = [];
  for (const t of tris) {
    const [a, b, c] = [o.idx[t] * 3, o.idx[t + 1] * 3, o.idx[t + 2] * 3], P = o.P, u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    A.push(Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2);
    area += A.at(-1);
  }
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  tris.forEach((t, n) => {
    for (let q = (A[n] / area) * 30000 + rnd(); q >= 1; q--) {
      let u = rnd(), v = rnd();
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const g = 1 - u - v, x = g * o.UV[o.idx[t] * 2] + u * o.UV[o.idx[t + 1] * 2] + v * o.UV[o.idx[t + 2] * 2], y = g * o.UV[o.idx[t] * 2 + 1] + u * o.UV[o.idx[t + 1] * 2 + 1] + v * o.UV[o.idx[t + 2] * 2 + 1];
      const i = (Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))) * 4;
      S.push(lab(data[i], data[i + 1], data[i + 2]));
    }
  });
  const K = 0.45, far = (p, q) => Math.hypot((p[0] - q[0]) * K, p[1] - q[1], p[2] - q[2]);
  // in cells first, then the middles
  const cells = new Map();
  for (const s of S) {
    const k = `${Math.round(s[0] * 18)},${Math.round(s[1] * 40)},${Math.round(s[2] * 40)}`, c = cells.get(k) ?? [0, 0, 0, 0];
    for (let i = 0; i < 3; i++) c[i] += s[i];
    c[3]++;
    cells.set(k, c);
  }
  const pts = [...cells.values()].map((c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3] / S.length]).sort((a, b) => b[3] - a[3]);
  let mids = [pts[0].slice(0, 3)];
  while (mids.length < 12) {
    let best = 0, p = null;
    for (const q of pts) {
      if (q[3] < 0.0006) continue;
      const d = Math.min(...mids.map((m) => far(m, q))) * Math.min(1, (q[3] / 0.004) ** 0.35);
      if (d > best) { best = d; p = q; }
    }
    if (!p || best < 0.05) break;
    mids.push(p.slice(0, 3));
  }
  let share = [];
  for (let n = 0; n < 14; n++) {
    const sum = mids.map(() => [0, 0, 0, 0]);
    for (const q of pts) {
      let b = 0, bd = 9;
      mids.forEach((m, i) => { const d = far(m, q); if (d < bd) { bd = d; b = i; } });
      for (let i = 0; i < 3; i++) sum[b][i] += q[i] * q[3];
      sum[b][3] += q[3];
    }
    mids = mids.map((m, i) => (sum[i][3] ? sum[i].slice(0, 3).map((v) => v / sum[i][3]) : m));
    share = sum.map((s) => s[3]);
  }
  // those that are the same to the eye become one
  let list = mids.map((m, i) => [m, share[i]]).filter(([, s]) => s > 0.0025);
  for (;;) {
    let best = [0.052, -1, -1];
    list.forEach(([m], i) => list.forEach(([q], j) => { if (j > i) { const d = far(m, q); if (d < best[0]) best = [d, i, j]; } }));
    if (best[1] < 0) break;
    const [, i, j] = best, [a, sa] = list[i], [b2, sb] = list[j];
    list[i] = [a.map((v, k) => (v * sa + b2[k] * sb) / (sa + sb)), sa + sb];
    list.splice(j, 1);
  }
  return list.sort((a, b2) => b2[1] - a[1]);
}

/** What the picture an original was made from says about its colours: seen the same way, patch by patch. */
async function fromPicture(file, o, cl) {
  const { data: pic, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), PW = info.width, PH = info.height, bg = [pic[0], pic[1], pic[2]], N = 150;
  const on = new Uint8Array(PW * PH);
  let [x0, x1, y0, y1] = [1e9, -1, 1e9, -1];
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const i = (y * PW + x) * 3;
    if (Math.max(Math.abs(pic[i] - bg[0]), Math.abs(pic[i + 1] - bg[1]), Math.abs(pic[i + 2] - bg[2])) > 16) { on[y * PW + x] = 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const { P, UV, idx: I, tex } = o;
  let best = null;
  for (const pitch of [0, 0.2]) for (const yaw of [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), Q = new Float32Array(P.length);
    let [a0, a1, b0, b1] = [9, -9, 9, -9];
    for (let i = 0; i < P.length; i += 3) { const X = P[i] * cy - P[i + 2] * sy, Z = P[i] * sy + P[i + 2] * cy, Y = P[i + 1] * cp - Z * sp; Q[i] = X; Q[i + 1] = -Y; Q[i + 2] = P[i + 1] * sp + Z * cp; a0 = Math.min(a0, X); a1 = Math.max(a1, X); b0 = Math.min(b0, -Y); b1 = Math.max(b1, -Y); }
    const zb = new Float32Array(N * N).fill(-9e9), id = new Int8Array(N * N).fill(-1);
    for (let i = 0; i < Q.length; i += 3) { Q[i] = ((Q[i] - a0) / (a1 - a0)) * N; Q[i + 1] = ((Q[i + 1] - b0) / (b1 - b0)) * N; }
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3, ax = Q[a], ay = Q[a + 1], bx = Q[b], by = Q[b + 1], dx = Q[d], dy = Q[d + 1], det = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay);
      if (Math.abs(det) < 1e-9) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, dy) - 0.5)); y <= Math.min(N - 1, Math.floor(Math.max(ay, by, dy) - 0.5)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, dx) - 0.5)); x <= Math.min(N - 1, Math.floor(Math.max(ax, bx, dx) - 0.5)); x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, u = (px * (dy - ay) - (dx - ax) * py) / det, w = ((bx - ax) * py - px * (by - ay)) / det;
        if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
        const z = Q[a + 2] + (Q[b + 2] - Q[a + 2]) * u + (Q[d + 2] - Q[a + 2]) * w, q = y * N + x;
        if (z <= zb[q]) continue;
        zb[q] = z;
        const k = 1 - u - w, i = (Math.min(tex.h - 1, Math.floor((k * UV[I[t] * 2 + 1] + u * UV[I[t + 1] * 2 + 1] + w * UV[I[t + 2] * 2 + 1]) * tex.h)) * tex.w + Math.min(tex.w - 1, Math.floor((k * UV[I[t] * 2] + u * UV[I[t + 1] * 2] + w * UV[I[t + 2] * 2]) * tex.w))) * 4, c = lab(tex.data[i], tex.data[i + 1], tex.data[i + 2]);
        let bd = 9;
        cl.forEach(([m], n) => { const e = Math.hypot((m[0] - c[0]) * 0.45, m[1] - c[1], m[2] - c[2]); if (e < bd) { bd = e; id[q] = n; } });
      }
    }
    let both = 0, any = 0, diff = 0;
    const got = cl.map(() => []);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const q = y * N + x, qx = Math.min(PW - 1, Math.round(x0 + ((x + 0.5) / N) * (x1 - x0))), qy = Math.min(PH - 1, Math.round(y0 + ((y + 0.5) / N) * (y1 - y0))), p = on[qy * PW + qx];
      if (p || id[q] >= 0) any++;
      if (!p || id[q] < 0) continue;
      both++;
      const i = (qy * PW + qx) * 3, c = lab(pic[i], pic[i + 1], pic[i + 2]), g = guess(cl[id[q]][0]);
      diff += Math.hypot(c[1] - g[1], c[2] - g[2]);
      let clean = x > 1 && y > 1 && x < N - 2 && y < N - 2;
      for (let dy = -2; clean && dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (id[q + dy * N + dx] !== id[q]) { clean = false; break; }
      if (clean) got[id[q]].push(c);
    }
    const score = both / any - 3 * (diff / Math.max(1, both)) - Math.abs(Math.log((a1 - a0) / (b1 - b0) / ((x1 - x0) / (y1 - y0))));
    if (!best || score > best.score) best = { score, got };
  }
  return best.got.map((list, n) => {
    const g = guess(cl[n][0]);
    if (list.length < 40) return null;
    const Ls = list.map((c) => c[0]).sort((a, b) => a - b), lo = Ls[Math.floor(Ls.length * 0.4)], hi = Ls[Math.floor(Ls.length * 0.92)], lit = list.filter((c) => c[0] >= lo && c[0] <= hi);
    const c = [Ls[Math.floor(Ls.length * 0.72)] + 0.012, median(lit.map((v) => v[1])), median(lit.map((v) => v[2]))];
    const [C, G] = [Math.hypot(c[1], c[2]), Math.hypot(g[1], g[2])];
    // (another part of the picture lay there)
    if (Math.abs(c[0] - g[0]) > 0.24 || Math.hypot(c[1] - g[1], c[2] - g[2]) > 0.05 + 0.45 * G) return null;
    const k = C > 0.03 ? 1.06 : 1;
    return [clamp(c[0], 0.16, 0.99), c[1] * k, c[2] * k];
  });
}

/** The original's picture in the colours it should have: each colour goes where its nearest ones go, light and shade become softer. */
function repaint(tex, tones) {
  const T = tones.map((t) => ({ f: t.from, to: t.to, keep: t.keep ?? 0.62 })), N = 64, lut = new Float32Array(N ** 3 * 3), done = new Uint8Array(N ** 3), out = Buffer.from(tex.data);
  for (let i = 0; i < out.length; i += 4) {
    const key = ((tex.data[i] >> 2) * N + (tex.data[i + 1] >> 2)) * N + (tex.data[i + 2] >> 2);
    if (!done[key]) {
      done[key] = 1;
      const q = lab((tex.data[i] & 252) + 2, (tex.data[i + 1] & 252) + 2, (tex.data[i + 2] & 252) + 2);
      const d = T.map(({ f }) => ((q[1] - f[1]) ** 2 + (q[2] - f[2]) ** 2 + 0.16 * (q[0] - f[0]) ** 2) / (2 * 0.026 ** 2)), best = Math.min(...d);
      let sum = 0;
      const c = [0, 0, 0];
      T.forEach(({ f, to: t, keep }, n) => {
        const w = Math.exp(best - d[n]);
        sum += w;
        c[0] += w * (t[0] + (q[0] - f[0]) * keep);
        for (const k of [1, 2]) c[k] += w * (t[k] + (q[k] - f[k]) * 0.5);
      });
      const mine = c.map((v) => v / sum), near = Math.sqrt(best * 2) * 0.026, k = smooth(0.06, 0.115, near), g = guess(q);
      const rgb = rgbOf(mine.map((v, n) => v + (g[n] - v) * k));
      for (let n = 0; n < 3; n++) lut[key * 3 + n] = rgb[n];
    }
    for (let n = 0; n < 3; n++) out[i + n] = Math.round(lut[key * 3 + n]);
  }
  return { ...tex, data: out };
}

// ---------------------------------------------------------------- one thing after another
const known = tonesFile && existsSync(tonesFile) ? JSON.parse(readFileSync(tonesFile, 'utf8')) : {};
const told = {};
for (const name of things) {
  try {
    await make(name);
  } catch (e) {
    say(`${name}: ${e.stack}`);
  }
}
if (tonesFile && pictures) {
  // (others may have written in the meantime)
  const now = existsSync(tonesFile) ? JSON.parse(readFileSync(tonesFile, 'utf8')) : {};
  writeFileSync(tonesFile, JSON.stringify(Object.fromEntries(Object.entries({ ...now, ...told }).sort()), null, 0).replace(/\},"/g, '},\n"'));
}

/** Beside each model: the colours it is made of (the biggest first, with their shares) and how high a hat reaches. */
function note(name, tones, top) {
  writeFileSync(join(to, `${name}.json`), JSON.stringify({ tones: tones.map(([c, share]) => [c, +share.toFixed(3)]), ...(top ? { top: +top.toFixed(3) } : {}) }));
}

/** A thing made straight from its picture: no colours to work out, no new picture to paint. */
async function makeFlat(name, set) {
  const T0 = performance.now(), f = await flat(join(pictures, `${set.flat.picture ?? name}.png`), set.flat), n = f.W * f.H, data = Buffer.alloc(n * 4, 255);
  spreadOut(f.rgb, f.wt, f.W, f.H);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(f.rgb[i * 3 + k]);
  let o = { P: f.P, UV: f.UV, idx: f.idx, tex: { data, w: f.W, h: f.H } };
  if (set.pre) for (let i = 0; i < o.P.length; i += 3) o.P.set(set.pre([o.P[i], o.P[i + 1], o.P[i + 2]]), i);
  const add = set.add ?? ADD[name], own = o;
  if (add) o = paintParts(o, add());
  const s = sit(name, set, set.bone ? own.P : o.P, set.bone ? own.idx : o.idx), pos = new Float32Array(o.P.length), key = (p, i) => `${Math.round(p[i] * 2e4)},${Math.round(p[i + 1] * 2e4)},${Math.round(p[i + 2] * 2e4)}`;
  for (let i = 0; i < pos.length; i += 3) pos.set(set.bone && i >= own.P.length ? [o.P[i], o.P[i + 1], o.P[i + 2]] : s.place([o.P[i], o.P[i + 1], o.P[i + 2]]), i);
  const whole = weldPlaces(pos, o.idx), nor = new Map(), uv = new Map(), sum = new Float64Array(whole.pos.length), { pos: p, idx: I } = whole;
  for (let t = 0; t < I.length; t += 3) {
    const [a, c, d] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], u = [0, 1, 2].map((k) => p[c + k] - p[a + k]), v = [0, 1, 2].map((k) => p[d + k] - p[a + k]), m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const q of [a, c, d]) for (let k = 0; k < 3; k++) sum[q + k] += m[k];
  }
  for (let i = 0; i < p.length; i += 3) { const l = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1; nor.set(key(p, i), [sum[i] / l, sum[i + 1] / l, sum[i + 2] / l]); }
  for (let i = 0; i < pos.length; i += 3) uv.set(key(pos, i), [o.UV[(i / 3) * 2] * o.tex.w, o.UV[(i / 3) * 2 + 1] * o.tex.h]);
  const thin = shrink(whole, Math.min(set.tris ?? 1500, I.length / 3), set.error ?? 0.01, 0.12, []), N = new Float32Array(thin.pos.length), U = new Float32Array((thin.pos.length / 3) * 2);
  for (let i = 0; i < N.length; i += 3) { N.set(nor.get(key(thin.pos, i)) ?? [0, 1, 0], i); U.set(uv.get(key(thin.pos, i)) ?? [0, 0], (i / 3) * 2); }
  const file = join(to, `${name}.glb`), rgb = new Float32Array(o.tex.w * o.tex.h * 3);
  for (let i = 0; i < o.tex.w * o.tex.h; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = o.tex.data[i * 4 + k];
  await write(file, { pos: thin.pos, nor: N, uv: U, idx: thin.idx, W: o.tex.w, H: o.tex.h }, { rgb, wt: new Float32Array(o.tex.w * o.tex.h).fill(1) }, set.quality ?? 84, undefined, undefined, { turned: false });
  const b = boxOf(thin.pos);
  note(name, clusters(own, [...Array(own.idx.length / 3).keys()].map((t) => t * 3)).filter(([, share]) => share > 0.006).map(([m, share]) => [hexOf(m), share]));
  say(`${name}: ${s.note}; ${b.lo.map((v) => v.toFixed(3))} to ${b.hi.map((v) => v.toFixed(3))}\n    ${thin.idx.length / 3} triangles, picture ${o.tex.w} x ${o.tex.h}, ${(readFileSync(file).length / 1024).toFixed(0)}KB, ${((performance.now() - T0) / 1000).toFixed(1)}s`);
}
/** the colours at a picture's edge go on outwards, so that no dark line of the ground shows at the rim */
function spreadOut(rgb, wt, w, h) {
  let edge = [];
  const near = (i) => [i % w ? i - 1 : -1, (i + 1) % w ? i + 1 : -1, i - w, i + w].filter((q) => q >= 0 && q < w * h);
  for (let i = 0; i < w * h; i++) if (!wt[i] && near(i).some((q) => wt[q])) edge.push(i);
  while (edge.length) {
    const got = edge.map((i) => { const c = [0, 0, 0]; let n = 0; for (const q of near(i)) if (wt[q] === 1) { n++; for (let k = 0; k < 3; k++) c[k] += rgb[q * 3 + k]; } return n ? c.map((v) => v / n) : null; });
    const next = new Set();
    edge.forEach((i, j) => { if (got[j]) { for (let k = 0; k < 3; k++) rgb[i * 3 + k] = got[j][k]; wt[i] = 1; } });
    for (const i of edge) for (const q of near(i)) if (!wt[q]) next.add(q);
    edge = [...next];
  }
}

async function make(name) {
  if (FIT[name]?.flat) return makeFlat(name, FIT[name]);
  const T0 = performance.now(), set = FIT[name] ?? {}, main = join(from, `${set.file ?? name}.glb`);
  const list = [...(set.file === null ? [] : [{ file: main, turn: set.turn, keep: set.keep, mirror: set.mirror, half: set.half }]), ...(set.also ?? []).map((a) => ({ ...a, file: join(from, `${a.file}.glb`) }))];
  let o = set.mesh ? set.mesh() : list.length ? await read(list) : { P: new Float32Array(0), UV: new Float32Array(0), idx: new Uint32Array(0), tex: { data: Buffer.alloc(64 * 8 * 4, 255), w: 64, h: 8 } };
  if (set.level && list.length) o = clip(o, set.level);
  if (set.pre) for (let i = 0; i < o.P.length; i += 3) o.P.set(set.pre([o.P[i], o.P[i + 1], o.P[i + 2]]), i);
  const on = name.startsWith('hat') || name.startsWith('face') ? 'head' : 'back', slot = name.split('_')[0];

  // its colours
  const all = [];
  for (let t = 0; t < o.idx.length; t += 3) all.push(t);
  const cl = all.length && !set.mesh ? clusters(o, all) : [];
  let seen = known[name]?.picture;
  if (!seen && all.length && set.file !== null && pictures && existsSync(join(pictures, `${name}.png`))) seen = (await fromPicture(join(pictures, `${name}.png`), set.turn || set.also || set.pre ? await read([{ file: main }]) : o, cl)).map((c) => c && c.map((v) => +v.toFixed(3)));
  const tones = cl.map(([m, share], i) => ({ from: m, to: seen?.[i] && seen.length === cl.length ? seen[i] : guess(m), share, by: seen?.[i] ? 'picture' : 'guess' }));
  for (const [f, t, keep] of set.tones ?? []) {
    // what is said by hand comes first
    const c = labHex(f), n = tones.reduce((b, q, i) => { const d = Math.hypot((q.from[0] - c[0]) * 0.45, q.from[1] - c[1], q.from[2] - c[2]); return d < b[0] ? [d, i] : b; }, [0.05, -1])[1];
    if (n >= 0) Object.assign(tones[n], { to: labHex(t), keep: keep ?? tones[n].keep, by: 'hand' });
    else tones.push({ from: c, to: labHex(t), keep, share: 0, by: 'hand' });
  }
  told[name] = { ...(seen ? { picture: seen } : {}) };
  if (cl.length) o.tex = repaint(o.tex, tones);
  const add = set.add ?? ADD[name], own = o;
  if (add && !set.plain) o = paintParts(o, add());

  // onto the bone
  // (form: its shape changed a little on the way; its colours and its measures are read before)
  const s = sit(name, set, set.bone ? own.P : o.P, set.bone ? own.idx : o.idx), form = set.form ?? ((p) => p), pos = new Float32Array(o.P.length);
  for (let i = 0; i < pos.length; i += 3) pos.set(set.bone && i >= own.P.length ? [o.P[i], o.P[i + 1], o.P[i + 2]] : s.place(form([o.P[i], o.P[i + 1], o.P[i + 2]])), i);
  let idx = o.idx;
  if (set.calm) calm(pos, idx, o, ...[set.calm].flat());
  if (set.less) idx = Uint32Array.from([...Array(idx.length / 3).keys()].map((t) => t * 3).flatMap((t) => (!((set.bone || set.own) && t >= own.idx.length) && set.less([0, 1, 2].map((k) => (o.P[idx[t] * 3 + k] + o.P[idx[t + 1] * 3 + k] + o.P[idx[t + 2] * 3 + k]) / 3)) ? [] : [idx[t], idx[t + 1], idx[t + 2]])));
  if (set.bits) idx = bigPieces(o.P, idx, set.bits);
  if (set.seen) {
    // (by place: the corners are split along the seams of the picture)
    const { at } = places(pos), first = new Map([...at].map((p, i) => [p, i])), by = idx.map((i) => first.get(at[i])), see = split({ pos, idx: by }, { lowest: -0.5, rings: set.seen })[0].idx, name3 = (I, t) => I.slice(t, t + 3).join(), stays = new Set();
    for (let t = 0; t < see.length; t += 3) stays.add(name3(see, t));
    idx = Uint32Array.from([...idx.keys()].filter((i) => stays.has(name3(by, i - (i % 3)))).map((i) => idx[i]));
  }
  const room = set.room ?? (slot === 'hat' && !['ring', 'top'].includes(set.kind) && !set.open ? 1.05 : slot === 'face' ? 1.0 : 0);
  let grown = 0;
  if (slot === 'hat' && room) grown = swell(pos, idx, room);
  const b = boxOf(pos);
  const text = `${name}: ${s.note}; ${grown > 0.005 ? `let out ${(grown * 100).toFixed(0)}%; ` : ''}${b.lo.map((v) => v.toFixed(3))} to ${b.hi.map((v) => v.toFixed(3))}`;
  const colours = tones.filter((t) => t.share > 0.004 || t.by === 'hand').map((t) => `${hexOf(t.from)}>${hexOf(t.to)}${{ picture: '', guess: '?', hand: '!' }[t.by]} ${(t.share * 100).toFixed(0)}%`).join('  ');

  const whole = weldPlaces(pos, idx), up = (p) => ofHead(p, set.tip ?? 1)[1];
  const lining = (c, n) => inBall(c) < (set.lined ?? 1.1) && up(c) > EDGE - 0.03 && [0, 1, 2].reduce((q, k) => q + n[k] * (c[k] - BALL.c[k]), 0) < 0;
  const sunk = set.sunk ?? (['ring', 'top'].includes(set.kind) || set.open ? 0.9 : 0.96);
  const inHead = (c) => slot === 'face' && Math.hypot(c[0] / 0.24, (c[1] - 0.23) / 0.215, c[2] / 0.225) < 0.965;
  const kept = filter(whole, (c, n) => (slot === 'face' ? !inHead(c) : on !== 'head' || (inBall(c) > sunk && !(slot === 'hat' && set.lined !== 0 && lining(c, n)))) && !set.cut?.(c, n));
  // soft normals of the whole, by place
  const key = (p, i) => `${Math.round(p[i] * 2e4)},${Math.round(p[i + 1] * 2e4)},${Math.round(p[i + 2] * 2e4)}`, normals = new Map();
  {
    const { pos: p, idx: I } = whole, sum = new Float64Array(p.length);
    for (let f = 0; f < I.length; f += 3) {
      const [a, c, d] = [I[f] * 3, I[f + 1] * 3, I[f + 2] * 3], u = [0, 1, 2].map((k) => p[c + k] - p[a + k]), v = [0, 1, 2].map((k) => p[d + k] - p[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const q of [a, c, d]) for (let k = 0; k < 3; k++) sum[q + k] += n[k];
    }
    for (let i = 0; i < p.length; i += 3) { const l = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1; normals.set(key(p, i), [sum[i] / l, sum[i + 1] / l, sum[i + 2] / l]); }
  }
  const { MeshoptSimplifier } = await import('meshoptimizer');
  if (draft) {
    // the original's own corners and picture, only thinner and smaller
    const at = new Map();
    for (let i = 0; i < pos.length; i += 3) at.set(i / 3, key(pos, i));
    const inKept = new Set();
    for (let t = 0; t < kept.idx.length; t += 3) inKept.add([0, 1, 2].map((k) => key(kept.pos, kept.idx[t + k] * 3)).sort().join('|'));
    const I2 = [];
    for (let t = 0; t < idx.length; t += 3) if (inKept.has([at.get(idx[t]), at.get(idx[t + 1]), at.get(idx[t + 2])].sort().join('|'))) I2.push(idx[t], idx[t + 1], idx[t + 2]);
    const nor = new Float32Array(pos.length);
    for (let i = 0; i < nor.length; i += 3) nor.set(normals.get(key(pos, i)) ?? [0, 1, 0], i);
    const [thin] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(I2), pos, 3, nor, 3, [0.2, 0.2, 0.2], null, 7000 * 3, 0.02, ['Permissive', 'Prune']);
    const W = 512, H = Math.round((512 * o.tex.h) / o.tex.w), px = await sharp(o.tex.data, { raw: { width: o.tex.w, height: o.tex.h, channels: 4 } }).removeAlpha().resize(W, H).raw().toBuffer();
    await write(join(to, `${name}.glb`), { pos, nor, uv: o.UV.map((v, i) => v * (i % 2 ? H : W)), idx: thin, W, H }, { rgb: Float32Array.from(px), wt: new Float32Array(W * H).fill(1) }, 80, undefined, undefined, { turned: false });
    say(`${text}\n    ${colours}\n    ${thin.length / 3} triangles, ${((performance.now() - T0) / 1000).toFixed(1)}s`);
    return;
  }
  let thin = shrink(kept, Math.min(set.tris ?? 2600, kept.idx.length / 3), set.error ?? 0.02, 0.3, add ? [] : ['Prune']);
  let nor = new Float32Array(thin.pos.length);
  for (let i = 0; i < nor.length; i += 3) nor.set(normals.get(key(thin.pos, i)) ?? [0, 1, 0], i);
  for (let n = 0; n < (set.round ?? 1); n++) [thin, nor] = rounder(thin, nor, set.above);
  // what shows through a hat's openings (eyes, a mouth) instead of the hair
  let all3 = { pos, idx }, under = 0;
  if (set.inner) {
    const [c, R = 1.018, low = EDGE + 0.12] = [set.inner].flat(), g = dome(R, low, 26, 8), p = g.attributes.position, n = thin.pos.length / 3, P = [...thin.pos], N = [...nor], I = [...thin.idx], was = o.P.length;
    under = R;
    for (let i = 0; i < p.count; i++) {
      const q = onHead([p.getX(i), p.getY(i), p.getZ(i)], set.tip ?? 1), v = [0, 1, 2].map((k) => q[k] - BALL.c[k]), l = Math.hypot(...v);
      p.setXYZ(i, ...q);
      P.push(...q);
      N.push(...v.map((x) => x / l));
    }
    for (const i of g.index.array) I.push(n + i);
    thin = { pos: Float32Array.from(P), idx: Uint32Array.from(I) };
    nor = Float32Array.from(N);
    o = paintParts(o, [{ g, c }]);
    all3 = { pos: Float32Array.from([...pos, ...o.P.slice(was)]), idx: Uint32Array.from([...idx, ...[...g.index.array].map((i) => i + was / 3)]) };
  }
  let side = set.side ?? 384, U;
  for (let dots = 700; ; ) {
    U = unwrap({ pos: thin.pos, nor, idx: thin.idx }, dots, { padding: 4 });
    const big = Math.max(U.W, U.H);
    if (big <= side) break;
    dots *= Math.min(0.97, ((side - 40) / (big - 40)) * 0.99);
    // (so many small pieces that their edges alone fill it)
    if (dots < 160) { side += 64; dots = 420; }
  }
  const baked = bake(U, new Caster({ ...all3, uv: Float32Array.from(o.UV), tex: o.tex }), { ss: 2, reach: [0.002, 0.006, 0.015, 0.04] });
  if (slot === 'hat' && room) clearOf(U, 1.035, (p) => up(p) > EDGE - 0.02, under);
  const file = join(to, `${name}.glb`);
  await write(file, U, baked, 86, undefined, undefined, { turned: false });
  const h = boxOf(U.pos), parts = add && !set.plain ? add().map((q) => q.c).filter(Boolean) : [];
  note(name, [...tones.filter((t) => t.share > 0.004 || (t.by === 'hand' && t.share)).map((t) => [hexOf(t.to), t.share]), ...[...new Set(parts)].map((c) => [c, 0])], slot === 'hat' ? h.hi[1] : undefined);
  say(`${text}\n    ${colours}\n    ${U.idx.length / 3} triangles, ${(readFileSync(file).length / 1024).toFixed(0)}KB${slot === 'hat' ? `, top ${h.hi[1].toFixed(3)}` : ''}, ${((performance.now() - T0) / 1000).toFixed(1)}s`);
}

/** each corner's place (the originals' corners are split along the seams of their picture), and how many places there are */
function places(P) {
  const ids = new Map(), at = new Int32Array(P.length / 3);
  for (let i = 0; i < at.length; i++) {
    const k = [0, 1, 2].map((q) => Math.round(P[i * 3 + q] * 2e4)).join();
    if (!ids.has(k)) ids.set(k, ids.size);
    at[i] = ids.get(k);
  }
  return { at, n: ids.size };
}

/** The triangles without the loose pieces that are nowhere as long as `least`. */
function bigPieces(P, idx, least) {
  const { at, n } = places(P), up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) up[root(at[idx[t]])] = root(at[idx[t + k]]);
  const box = new Map();
  for (const i of idx) {
    const r = root(at[i]), b = box.get(r) ?? box.set(r, [9e9, 9e9, 9e9, -9e9, -9e9, -9e9]).get(r);
    for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], P[i * 3 + k]); b[k + 3] = Math.max(b[k + 3], P[i * 3 + k]); }
  }
  const big = (i) => { const b = box.get(root(at[i])); return Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) >= least; };
  return idx.filter((_, i) => big(idx[i - (i % 3)]));
}

/** Small bumps (grains of rice) are smoothed out: this often each corner goes to and fro between where it is and the middle of those beside it. where: how much of that, by its place in the original and its colour (0..1 each). */
function calm(pos, idx, { P, UV, tex }, rounds, where = () => 1) {
  const { at, n } = places(P), beside = Array.from({ length: n }, () => new Set()), one = new Int32Array(n);
  at.forEach((a, i) => (one[a] = i));
  const sides = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const [a, b] = [at[idx[t + k]], at[idx[t + ((k + 1) % 3)]]], key = Math.min(a, b) * n + Math.max(a, b); beside[a].add(b); beside[b].add(a); sides.set(key, (sides.get(key) ?? 0) + 1); }
  // (where it ends it is evened out along its end only)
  const ends = Array.from({ length: n }, () => null);
  for (const [key, faces] of sides) if (faces === 1) { const [a, b] = [Math.floor(key / n), key % n]; (ends[a] ??= new Set()).add(b); (ends[b] ??= new Set()).add(a); }
  ends.forEach((e, a) => e && (beside[a] = e));
  const how = Array.from(one, (i) => {
    const q = (Math.min(tex.h - 1, Math.floor(UV[i * 2 + 1] * tex.h)) * tex.w + Math.min(tex.w - 1, Math.floor(UV[i * 2] * tex.w))) * 4;
    return where([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], [tex.data[q] / 255, tex.data[q + 1] / 255, tex.data[q + 2] / 255]);
  });
  let now = Float64Array.from({ length: n * 3 }, (_, i) => pos[one[Math.floor(i / 3)] * 3 + (i % 3)]);
  for (let r = 0; r < rounds; r++) {
    const next = now.slice(), by = r % 2 ? -0.52 : 0.5;
    for (let a = 0; a < n; a++) {
      if (!how[a] || !beside[a].size) continue;
      for (let k = 0; k < 3; k++) { let s = 0; for (const b of beside[a]) s += now[b * 3 + k]; next[a * 3 + k] += (s / beside[a].size - now[a * 3 + k]) * by * how[a]; }
    }
    now = next;
  }
  at.forEach((a, i) => { for (let k = 0; k < 3; k++) pos[i * 3 + k] = now[a * 3 + k]; });
}

/** Where a hat's outside would sink into the hair it is let out, a whole patch at a time, so its shape stays. Gives how far. */
function swell(pos, idx, least) {
  const AW = 72, AH = 36, far = new Float64Array(AW * AH), at = (i) => [0, 1, 2].map((k) => (pos[i + k] - BALL.c[k]) / BALL.r[k]);
  const cell = ([x, y, z], r) => [((Math.atan2(x, z) / Math.PI + 1) / 2) * AW, (Math.acos(clamp(y / r, -1, 1)) / Math.PI) * AH];
  const put = (v) => { const r = Math.hypot(...v), [a, h] = cell(v, r), i = Math.min(AH - 1, Math.floor(h)) * AW + (Math.floor(a) % AW); far[i] = Math.max(far[i], r); };
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [at(idx[t] * 3), at(idx[t + 1] * 3), at(idx[t + 2] * 3)];
    for (const [u, v] of [[1 / 3, 1 / 3], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8]]) put([0, 1, 2].map((k) => a[k] * (1 - u - v) + b[k] * u + c[k] * v));
  }
  // (what lies deep inside is a floor or a lining: that is cut away, not let out)
  let grow = far.map((r) => (r > 0.7 ? Math.max(1, least / r) : 1));
  const most = Math.max(...grow);
  if (most < 1.001) return 0;
  for (let n = 0; n < 3; n++) {
    const g = grow.slice();
    for (let h = 0; h < AH; h++) for (let a = 0; a < AW; a++) {
      let s = 0, w = 0;
      for (let dh = -1; dh <= 1; dh++) for (let da = -1; da <= 1; da++) { const H = h + dh; if (H < 0 || H >= AH) continue; const k = (dh ? 1 : 2) * (da ? 1 : 2); s += g[H * AW + ((a + da + AW) % AW)] * k; w += k; }
      grow[h * AW + a] = Math.max(s / w, far[h * AW + a] > 0.7 ? Math.max(1, (least - 0.03) / far[h * AW + a]) : 1);
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    const v = at(i), r = Math.hypot(...v);
    if (r > 1.5 || r < 0.6) continue;
    const [a, h] = cell(v, r), a0 = Math.floor(a - 0.5), h0 = Math.floor(h - 0.5), fa = a - 0.5 - a0, fh = h - 0.5 - h0;
    const g = (x, y) => grow[clamp(y, 0, AH - 1) * AW + ((x + AW) % AW)];
    let f = (g(a0, h0) * (1 - fa) + g(a0 + 1, h0) * fa) * (1 - fh) + (g(a0, h0 + 1) * (1 - fa) + g(a0 + 1, h0 + 1) * fa) * fh;
    f = 1 + (f - 1) * smooth(1.5, 1.2, r);
    for (let k = 0; k < 3; k++) pos[i + k] = BALL.c[k] + v[k] * f * BALL.r[k];
  }
  return most - 1;
}

/** What is still in the hair once a hat was made small (the wall right above a wide rim, a long flat face across the curve) goes out of it. */
function clearOf({ pos, nor, idx }, least, over, under) {
  const ids = new Map(), id = [], P = [], N = [];
  for (let i = 0; i < pos.length; i += 3) {
    const k = [0, 1, 2].map((q) => Math.round(pos[i + q] * 2e4)).join();
    if (!ids.has(k)) { ids.set(k, P.length); P.push([pos[i], pos[i + 1], pos[i + 2]]); N.push([nor[i], nor[i + 1], nor[i + 2]]); }
    id.push(ids.get(k));
  }
  const from = (p) => [0, 1, 2].map((k) => p[k] - BALL.c[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const inner = P.map((p) => under && Math.abs(inBall(p) - under) < 2e-4);
  const free = P.map((p, i) => !inner[i] && over(p) && inBall(p) < 1.35 && dot(N[i], from(p)) > 0.1 * Math.hypot(...from(p)));
  for (let n = 0; n < 16; n++) {
    const go = new Float64Array(P.length);
    for (let t = 0; t < idx.length; t += 3) {
      const v = [id[idx[t]], id[idx[t + 1]], id[idx[t + 2]]], [a, b, c] = v.map((i) => P[i]), mid = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
      const u = [0, 1, 2].map((k) => b[k] - a[k]), w = [0, 1, 2].map((k) => c[k] - a[k]);
      if (v.every((i) => inner[i]) || !over(mid) || dot([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], from(mid)) <= 0) continue;
      for (const m of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]]) {
        const r = inBall([0, 1, 2].map((k) => a[k] * m[0] + b[k] * m[1] + c[k] * m[2]));
        if (r < least) m.forEach((x, q) => { if (x) go[v[q]] = Math.max(go[v[q]], least / r - 1); });
      }
    }
    let most = 0;
    go.forEach((g, i) => { if (g && free[i]) { P[i] = from(P[i]).map((x, k) => BALL.c[k] + x * (1 + g)); most = Math.max(most, g); } });
    if (most < 0.002) break;
  }
  id.forEach((p, i) => pos.set(P[p], i * 3));
}

/** Big round parts come out with corners: a long edge well inside the curve is split, its middle goes out onto the curve. */
function rounder({ pos: p, idx: I }, nor, above) {
  const N = p.length / 3, mids = new Map(), P2 = [...p], N2 = [...nor], out = [], at = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mid = (i, j) => {
    const k = i < j ? i * N + j : j * N + i;
    if (mids.has(k)) return mids.get(k);
    const [a, b, na, nb] = [at(p, i), at(p, j), at(nor, i), at(nor, j)], m = a.map((v, q) => (v + b[q]) / 2), da = dot([0, 1, 2].map((q) => m[q] - a[q]), na), db = dot([0, 1, 2].map((q) => m[q] - b[q]), nb);
    const go = [0, 1, 2].map((q) => -0.375 * (da * na[q] + db * nb[q])), far = Math.hypot(...go), turn = dot(na, nb);
    let id = -1;
    // (not across a fold)
    if (far > 0.0016 && turn > 0.55 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.03 && !(m[1] < above)) {
      const n = [0, 1, 2].map((q) => na[q] + nb[q]), l = Math.hypot(...n);
      id = P2.length / 3;
      P2.push(...m.map((v, q) => v + go[q]));
      N2.push(...n.map((v) => v / l));
    }
    mids.set(k, id);
    return id;
  };
  for (let f = 0; f < I.length; f += 3) {
    let v = [I[f], I[f + 1], I[f + 2]], m = [mid(v[0], v[1]), mid(v[1], v[2]), mid(v[2], v[0])];
    const cut = m.filter((x) => x >= 0).length;
    if (!cut) { out.push(...v); continue; }
    if (cut === 3) { out.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]); continue; }
    while (!(m[0] >= 0 && m[2] < 0)) { v = [v[1], v[2], v[0]]; m = [m[1], m[2], m[0]]; }
    if (cut === 1) out.push(v[0], m[0], v[2], m[0], v[1], v[2]);
    else out.push(m[0], v[1], m[1], v[0], m[0], m[1], v[0], m[1], v[2]);
  }
  return [{ pos: Float32Array.from(P2), idx: Uint32Array.from(out) }, Float32Array.from(N2)];
}

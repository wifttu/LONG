// Lays the riding reindeer's leather saddle on the back of every other animal that can be ridden.
//
//   node tools/fit_saddles.mjs
//
// The saddle is cut out of tools/art/saddled_reindeer.glb (made by remake_mount.mjs). Every spot of
// it knows how far off the reindeer's back it lies, how far along the body and how far round it; it is
// laid as far off the other back, over the smooth outline of its fur. Writes
//   public/assets/models/saddles.json   the saddle on each back (loaded when someone rides)
//   public/assets/models/saddle.webp    its picture
//   src/client/three/mounts.json        how tall each animal is ridden and where its rider sits

import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { io, lap, read } from './remake.mjs';

await MeshoptDecoder.ready;
io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const MODELS = 'public/assets/models/',
  SADDLED = process.env.SADDLED ?? 'tools/art/saddled_reindeer.glb';
/**
 * Each model (units: its own height). tall: how tall it stands when ridden (tiles); at: the saddle's middle
 * along the body (0 the middle, + towards the head); size: the saddle's size against the reindeer's, in tiles;
 * mid: the height of the line it goes round; round: how far down the sides it reaches (1: as on the reindeer).
 */
const ANIMALS = {
  reindeer: { tall: 1.105, at: -0.0915, size: 1, mid: 0.425, round: 1 },
  snow_reindeer: { tall: 1.21, at: -0.115, size: 1, mid: 0.4, round: 1 },
  hare: { tall: 1.25, at: -0.115, size: 1, mid: 0.31, round: 1 },
  fox: { tall: 1.15, at: -0.05, size: 1, mid: 0.38, round: 1 },
  goat: { tall: 1.12, at: -0.122, size: 1, mid: 0.4, round: 1 },
  boar: { tall: 0.95, at: -0.22, size: 1.1, mid: 0.55, round: 0.85 },
  lynx: { tall: 1.05, at: -0.02, size: 1, mid: 0.46, round: 1 },
  wolverine: { tall: 0.84, at: -0.15, size: 1.1, mid: 0.62, round: 0.8 },
  wolf: { tall: 1.05, at: -0.13, size: 1, mid: 0.5, round: 1 },
  moose: { tall: 1.5, at: -0.135, size: 1.05, mid: 0.38, round: 1 },
  bear: { tall: 1.2, at: -0.15, size: 1.2, mid: 0.56, round: 0.8 },
};

// ---------------------------------------------------------------- shapes
/** The triangles of a model that `keep` wants, as corner places. */
const triangles = (m, keep = () => true) => {
  const out = [];
  for (let t = 0; t < m.idx.length; t += 3) {
    const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    if (keep(v)) out.push(v.map((i) => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]));
  }
  return out;
};
/**
 * How far the skin is from the line along the body at height `mid`, looking out at angle `a` (0 straight up)
 * in the plane across it at x: where the body ends, with the tufts that lie on it, but not the antlers over it.
 */
const skin = (tris, mid, a) => {
  const dy = Math.cos(a),
    dz = Math.sin(a),
    hits = [];
  for (const { p, q, n } of tris) {
    // p, q: where the triangle's edges cross the plane
    const ay = p[0] - mid,
      az = p[1],
      by = q[0] - mid,
      bz = q[1],
      den = (by - ay) * dz - (bz - az) * dy;
    if (Math.abs(den) < 1e-12) continue;
    const s = (az * dy - ay * dz) / den;
    if (s < 0 || s > 1) continue;
    const r = (ay + s * (by - ay)) * dy + (az + s * (bz - az)) * dz;
    if (r > 0) hits.push([r, n[0] * dy + n[1] * dz > 0 ? -1 : 1]);
  }
  hits.sort((x, y) => x[0] - y[0]);
  let depth = 1,
    out = 0;
  for (const [r, d] of hits) {
    if (depth <= 0 && r > out + 0.03) break;
    depth += d;
    if (depth <= 0 || d < 0) out = r;
  }
  return out;
};
const cut = (tris, x) => {
  const out = [];
  for (const t of tris) {
    const c = [];
    for (let j = 0; j < 3; j++) {
      const a = t[j],
        b = t[(j + 1) % 3];
      if (a[0] < x === b[0] < x) continue;
      const s = (x - a[0]) / (b[0] - a[0]);
      c.push([a[1] + s * (b[1] - a[1]), a[2] + s * (b[2] - a[2])]);
    }
    if (c.length < 2) continue;
    const u = t[1].map((v, k) => v - t[0][k]),
      w = t[2].map((v, k) => v - t[0][k]);
    out.push({ p: c[0], q: c[1], n: [u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]] });
  }
  return out;
};
const DX = 0.01,
  DA = 0.04,
  AMAX = 3;
/** The smooth outline of a back round x0 (+- reach): a function of the place along it and the angle round it. */
const outline = (tris, mid, x0, reach, press) => {
  const nx = Math.round((reach * 2) / DX) + 1,
    na = Math.round((AMAX * 2) / DA) + 1;
  let g = new Float64Array(nx * na);
  for (let i = 0; i < nx; i++) {
    const c = cut(tris, x0 - reach + i * DX + 1e-5);
    for (let j = 0; j < na; j++) g[i * na + j] = skin(c, mid, -AMAX + j * DA);
  }
  const raw = g;
  const pass = (src, rx, ra, f) => {
    const out = new Float64Array(src.length);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < na; j++) {
        let s = 0,
          w = 0,
          top = 0;
        for (let di = -rx; di <= rx; di++)
          for (let dj = -ra; dj <= ra; dj++) {
            const v = src[Math.min(nx - 1, Math.max(0, i + di)) * na + Math.min(na - 1, Math.max(0, j + dj))],
              k = Math.exp(-2 * ((di / (rx + 0.5)) ** 2 + (dj / (ra + 0.5)) ** 2));
            s += v * k;
            w += k;
            top = Math.max(top, v);
          }
        out[i * na + j] = f === 'top' ? top : s / w;
      }
    return out;
  };
  // up to the tops of the tufts round about (part of the way: the saddle presses the fur down), then evened out
  const mean = pass(g, 3, 3, 'mean'),
    top = pass(g, 3, 3, 'top');
  g = pass(mean.map((v, i) => v + (top[i] - v) * press), 4, 4, 'mean');
  const at = (grid) => (x, a) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0 + reach) / DX)),
      fa = Math.min(na - 1.001, Math.max(0, (a + AMAX) / DA)),
      i = Math.floor(fx),
      j = Math.floor(fa),
      u = fx - i,
      v = fa - j,
      k = i * na + j;
    return (grid[k] * (1 - v) + grid[k + 1] * v) * (1 - u) + (grid[k + na] * (1 - v) + grid[k + na + 1] * v) * u;
  };
  return Object.assign(at(g), { raw: at(raw) });
};

// ---------------------------------------------------------------- the saddle, on the reindeer
const elk = await read(SADDLED, 1);
for (let i = 0; i < elk.uv.length; i++) elk.uv[i] /= 65535;
const leather = (v) => v.every((i) => elk.uv[i * 2] > 0.5);
const E = ANIMALS.reindeer,
  REACH = 0.24,
  elkBack = outline(triangles(elk, (v) => !leather(v)), E.mid, E.at, REACH, 0.5);
/** its corners (each place with its spot of the picture once), and its triangles */
const corners = [],
  faces = [],
  seen = new Map();
for (let t = 0; t < elk.idx.length; t += 3) {
  const v = [elk.idx[t], elk.idx[t + 1], elk.idx[t + 2]];
  if (!leather(v)) continue;
  for (const i of v) {
    const p = [elk.pos[i * 3], elk.pos[i * 3 + 1], elk.pos[i * 3 + 2]],
      uv = [elk.uv[i * 2] * 2 - 1, elk.uv[i * 2 + 1]],
      k = [...p, ...uv].map((x) => Math.round(x * 4096)).join();
    if (!seen.has(k)) {
      const a = Math.atan2(p[2], p[1] - E.mid),
        r = Math.hypot(p[2], p[1] - E.mid);
      seen.set(k, corners.length);
      corners.push({ p, uv, x: p[0] - E.at, a, off: r - elkBack(p[0], a) });
    }
    faces.push(seen.get(k));
  }
}
lap(`the saddle: ${faces.length / 3} triangles, ${corners.length} corners`);

// ---------------------------------------------------------------- on every back
const b64 = (arr) => Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
const on = {},
  seats = {};
for (const [key, m] of Object.entries(ANIMALS)) {
  const own = key === 'reindeer',
    model = own ? null : await read(`${MODELS}${key}.glb`, 1),
    k = (m.size * E.tall) / m.tall,
    back = own ? elkBack : outline(triangles(model), m.mid, m.at, REACH * Math.max(1, k), 0.5);
  const pos = new Int16Array(corners.length * 3);
  let seat = 0,
    n = 0;
  corners.forEach((c, i) => {
    let p = c.p;
    if (!own) {
      const x = m.at + c.x * k,
        a = c.a * m.round,
        r = back(x, a) + c.off * k;
      p = [x, m.mid + Math.cos(a) * r, Math.sin(a) * r];
    }
    // the rig's way round: head to +z, up +y
    pos.set([-p[2], p[1], p[0]].map((v) => Math.round(v * 16384)), i * 3);
    // the seat: the hollow of the saddle, right in its middle
    if (Math.abs(c.x) < 0.035 && Math.abs(c.a) < 0.3 && c.off > 0.004) {
      seat += p[1];
      n++;
    }
  });
  // half the body's width a little below the seat: how far apart the rider's legs go
  const y = seat / n;
  let half = 0;
  for (let a = 0.2; a < 1.8; a += 0.05) for (const s of [1, -1]) {
    const r = back(m.at, a * s),
      h = m.mid + Math.cos(a) * r;
    if (h > y - 0.14 / m.tall && h < y - 0.02 / m.tall) half = Math.max(half, Math.sin(a) * r);
  }
  on[key] = b64(pos);
  seats[key] = { tall: m.tall, seat: [+(y * m.tall).toFixed(3), +(m.at * m.tall).toFixed(3)], half: +(half * m.tall).toFixed(3) };
  lap(`${key.padEnd(14)} back ${(y * m.tall).toFixed(2)} half ${(half * m.tall).toFixed(2)} (${n} corners of the seat)`);
}
const uv = new Uint16Array(corners.length * 2);
corners.forEach((c, i) => uv.set(c.uv.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 65535)), i * 2));
writeFileSync(`${MODELS}saddles.json`, JSON.stringify({ uv: b64(uv), idx: b64(new Uint16Array(faces)), on }) + '\n');
writeFileSync('src/client/three/mounts.json', JSON.stringify(seats, null, 1).replace(/\[\s+([^\]]+?)\s+\]/g, (_, s) => `[${s.replace(/\s+/g, ' ')}]`).replace(/\{\s+("tall[^}]+?)\s+\}/g, (_, s) => `{ ${s.replace(/\s+/g, ' ')} }`) + '\n');

// ---------------------------------------------------------------- the picture: the saddle's half, plain where nothing of the saddle is
const { w, h, data } = elk.tex,
  W = w / 2,
  used = new Uint8Array(W * h);
for (let t = 0; t < faces.length; t += 3) {
  const q = [0, 1, 2].map((j) => corners[faces[t + j]].uv.map((v, c) => v * (c ? h : W)));
  const lo = [0, 1].map((c) => Math.floor(Math.min(...q.map((p) => p[c])) - 3)),
    hi = [0, 1].map((c) => Math.ceil(Math.max(...q.map((p) => p[c])) + 3));
  for (let y = Math.max(0, lo[1]); y < Math.min(h, hi[1]); y++) for (let x = Math.max(0, lo[0]); x < Math.min(W, hi[0]); x++) used[y * W + x] = 1;
}
const mean = [0, 0, 0];
let count = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) if (used[y * W + x]) {
  for (let c = 0; c < 3; c++) mean[c] += data[(y * w + W + x) * 4 + c];
  count++;
}
const img = Buffer.alloc(W * h * 3);
for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) img[(y * W + x) * 3 + c] = used[y * W + x] ? data[(y * w + W + x) * 4 + c] : mean[c] / count;
const picture = await sharp(img, { raw: { width: W, height: h, channels: 3 } }).webp({ quality: 88 }).toBuffer();
writeFileSync(`${MODELS}saddle.webp`, picture);
lap(`picture ${W}x${h}, ${((count / W / h) * 100).toFixed(0)}% used, ${(picture.length / 1024).toFixed(0)} KB; shapes ${(readFileSync(`${MODELS}saddles.json`).length / 1024).toFixed(0)} KB`);
process.exit(0);

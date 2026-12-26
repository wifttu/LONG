// Makes the wardrobe's clothes that are a model of their own from two flat pictures of them: from the front and
// from behind, on the bare body with its arms out (tools/preview/outfitdoll.html; its two pictures cut out square).
//
//   node tools/remake_outfit.mjs <outfit> <front.png> <back.png> <out.glb> [picture.png]
//
// The body is round and smooth, as wide at every height as the pictures show it; what lies on it (fleece, a belt,
// buttons) is puffed up out of it, tone by tone. Lines drawn inside the figure stay, its outline is left to the game.
// How each outfit is read and painted is in outfits.mjs. The file holds a coat, one sleeve and one trouser leg where
// they are on the body, and a picture whose fourth value says which of the look's colours a dot takes
// (src/client/three/suitmodel.ts reads it). The game's files are public/assets/models/wear_outfit_<id>.glb.

import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { OUTFITS } from './outfits.mjs';
import { write } from './remake.mjs';

await MeshoptSimplifier.ready;
const [name, front, behind, out, picture] = process.argv.slice(2),
  C = OUTFITS[name];
if (!C || !out) {
  console.error('node tools/remake_outfit.mjs <outfit> <front.png> <back.png> <out.glb> [picture.png]');
  process.exit(1);
}
const TAU = Math.PI * 2,
  INK = '#3a2a22';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  mix = (a, b, t) => a + (b - a) * t;
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** [lightness, green-red, blue-yellow], even to the eye */
function lab(c) {
  const [r, g, b] = c.map((v) => lin(v / 255)),
    l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** where a picture on plain grey shows the figure */
function maskOf({ data, w, h }, near = 14) {
  const bg = [data[24], data[25], data[26]],
    m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    m[i] = Math.max(Math.abs(data[i * 4] - bg[0]), Math.abs(data[i * 4 + 1] - bg[1]), Math.abs(data[i * 4 + 2] - bg[2])) > near ? 1 : 0;
  return m;
}
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len = (a) => Math.hypot(...a),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const median = (l) => {
  const s = [...l].sort((a, b) => a - b);
  return s[s.length >> 1];
};
/** For every dot the nearest one that is (1): its place and how far off it is. wide: the picture goes round; row: how much further off a row is than a column. */
function nearest(is, w, h, { wide = false, row = 1 } = {}) {
  const from = new Int32Array(w * h).fill(-1),
    D = new Float32Array(w * h).fill(1e9),
    up = new Int32Array(w * h).fill(-1),
    rr = row * row;
  for (let x = 0; x < w; x++) {
    let y0 = -1;
    for (let y = 0; y < h; y++) {
      if (is[y * w + x]) y0 = y;
      up[y * w + x] = y0;
    }
    y0 = -1;
    for (let y = h - 1; y >= 0; y--) {
      if (is[y * w + x]) y0 = y;
      const u = up[y * w + x];
      if (y0 >= 0 && (u < 0 || y0 - y < y - u)) up[y * w + x] = y0;
    }
  }
  const pad = wide ? w >> 1 : 0,
    n = w + 2 * pad,
    at = new Int32Array(n),
    z = new Float64Array(n + 1);
  for (let y = 0; y < h; y++) {
    let k = -1;
    const f = (q) => {
      const x = wide ? (q - pad + w) % w : q;
      return (up[y * w + x] - y) ** 2 * rr;
    };
    for (let q = 0; q < n; q++) {
      const x = wide ? (q - pad + w) % w : q;
      if (up[y * w + x] < 0) continue;
      const fq = f(q) + q * q;
      let s = -Infinity;
      while (k >= 0) {
        const v = at[k];
        s = (fq - f(v) - v * v) / (2 * (q - v));
        if (s > z[k]) break;
        k--;
      }
      k++;
      at[k] = q;
      z[k] = k ? s : -Infinity;
      z[k + 1] = Infinity;
    }
    if (k < 0) continue;
    for (let x = 0, j = 0; x < w; x++) {
      const q = x + pad;
      while (z[j + 1] < q) j++;
      const v = at[j],
        X = wide ? (v - pad + w) % w : v;
      from[y * w + x] = up[y * w + X] * w + X;
      D[y * w + x] = Math.sqrt((q - v) ** 2 + f(v));
    }
  }
  return { from, D };
}

// ------------------------------------------------ the pictures: what every dot is
const tones = [...C.tones, { id: 'ink', to: INK, keep: 0 }].map((t) => ({ ...t, at: t.seen?.map((h) => lab(hex(h))), goal: lab(hex(t.to)) })),
  INKED = tones.length - 1;
// (a picture's dot on the body and back: about 1120 dots are the player's height, the middle of the picture is 0.268 up)
const toUnit = (X, Y, back) => [((X - 453.5) / 1115.5) * (back ? -1 : 1), 0.268 - (Y - 453.5) / 1124.5],
  toPix = (x, y, back) => [453.5 + (back ? -x : x) * 1115.5, 453.5 - (y - 0.268) * 1124.5];
const lines = C.lines.map((h) => lab(hex(h)));
const pics = {};
for (const side of ['front', 'back']) {
  const img = await sharp(side === 'back' ? behind : front)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    d = img.data,
    W = img.info.width,
    H = img.info.height,
    N = W * H,
    back = side === 'back';
  // the figure: what the outside cannot reach
  const m0 = maskOf({ data: d, w: W, h: H }),
    out = new Uint8Array(N),
    q = [];
  for (let x = 0; x < W; x++) q.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) q.push(y * W, y * W + W - 1);
  while (q.length) {
    const i = q.pop();
    if (out[i] || m0[i]) continue;
    out[i] = 1;
    const x = i % W,
      y = (i / W) | 0;
    if (x) q.push(i - 1);
    if (x < W - 1) q.push(i + 1);
    if (y) q.push(i - W);
    if (y < H - 1) q.push(i + W);
  }
  const deep = nearest(out, W, H).D,
    kind = new Int16Array(N).fill(-1),
    L = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    if (out[i]) continue;
    const c = lab([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
    L.set(c, i * 3);
    let best = 9e9;
    const see = (a, k, lw) => {
      const e = lw * (c[0] - a[0]) ** 2 + 1.4 * ((c[1] - a[1]) ** 2 + (c[2] - a[2]) ** 2);
      if (e < best) {
        best = e;
        kind[i] = k;
      }
    };
    tones.forEach((t, k) => t.at?.forEach((a) => see(a, k, t.lw ?? 0.7)));
    for (const a of lines) see(a, INKED, 0.7);
  }
  // dark things are only things where they are thick; else they are lines
  tones.forEach((t, k) => {
    if (!t.thick) return;
    const dark = kind.map((v, i) => (v === k || (v === INKED && L[i * 3] < 0.4) ? 1 : 0)),
      core = nearest(
        dark.map((v) => 1 - v),
        W,
        H,
      ).D.map((v, i) => (dark[i] && v > t.thick ? 1 : 0)),
      near = nearest(core, W, H).D;
    for (let i = 0; i < N; i++) if (dark[i]) kind[i] = near[i] <= t.thick + 1 ? k : INKED;
    if (t.edge) {
      const e = nearest(
        kind.map((v) => (v === k ? 1 : 0)),
        W,
        H,
      ).D;
      for (let i = 0; i < N; i++) if (kind[i] === INKED && e[i] <= t.edge) kind[i] = k;
    }
  });
  // specks take after what is round them
  {
    const seen = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (seen[i] || kind[i] < 0) continue;
      const k = kind[i],
        all = [i];
      seen[i] = 1;
      for (let n = 0; n < all.length; n++) {
        const j = all[n],
          x = j % W;
        for (const o of [x ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W])
          if (o >= 0 && o < N && !seen[o] && kind[o] === k) {
            seen[o] = 1;
            all.push(o);
          }
      }
      if (all.length < (tones[k].least ?? 90)) for (const j of all) kind[j] = -2;
    }
  }
  // the outline goes, and lines in places where there should be none
  for (let i = 0; i < N; i++) {
    if (out[i]) continue;
    const [x, y] = toUnit((i % W) + 0.5, ((i / W) | 0) + 0.5, back);
    if (kind[i] >= 0 && C.rename) {
      const r = C.rename(tones[kind[i]].id, x, y, back);
      if (r) kind[i] = tones.findIndex((t) => t.id === r);
    }
    if (deep[i] <= (C.outline ?? 8) || (kind[i] === INKED && C.noLine?.(x, y, back)) || (kind[i] >= 0 && C.not?.(tones[kind[i]].id, x, y, back))) kind[i] = -2;
  }
  for (const s of C.spots ?? [])
    if (s.back === back)
      for (let i = 0; i < N; i++) {
        const [x, y] = toUnit((i % W) + 0.5, ((i / W) | 0) + 0.5, back),
          e = Math.hypot(x - s.x, y - s.y);
        if (e < s.r) kind[i] = tones.findIndex((t) => t.id === s.tone);
        else if (s.ring && e < s.r + s.ring) kind[i] = INKED;
      }
  const f = nearest(
      kind.map((v) => (v >= 0 && v !== INKED ? 1 : 0)),
      W,
      H,
    ),
    full = kind.slice(),
    rgb = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) {
    if (kind[i] < 0) full[i] = kind[f.from[i]];
    const j = kind[i] === INKED ? i : f.from[i];
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = d[j * 4 + c];
  }
  // light and shade of each tone, without the brush strokes
  const light = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const j = kind[i] >= 0 && kind[i] !== INKED ? i : f.from[i],
      k = full[i] === INKED ? full[j] : full[i],
      t = tones[k];
    if (!t.at) continue;
    for (let c = 0; c < 3; c++) light[i * 3 + c] = L[j * 3 + c] - t.at[0][c];
  }
  pics[side] = { W, H, kind, full, light, out, deep, rgb };
}
const inside = (x, y, back) => {
  const P = pics[back ? 'back' : 'front'],
    [X, Y] = toPix(x, y, back),
    i = clamp(Math.floor(Y), 0, P.H - 1) * P.W + clamp(Math.floor(X), 0, P.W - 1);
  return !P.out[i];
};
const LINE = C.line ?? 0.0035; // half the drawn outline is not cloth
/** how far the figure goes from a place in a direction */
const reach = (x, y, dx, dy, back, most = 0.3) => {
  let r = 0;
  while (r < most && inside(x + dx * r, y + dy * r, back)) r += 0.0004;
  return r;
};

// ------------------------------------------------ measures of the coat and the limbs
const T = { top: 0.5, hem: 0.175, arms: [0.342, 0.494], deep: 0.84, roll: 0.024, ...C.coat },
  STEP = 0.0025,
  N = 192;
const rowsY = Math.round((T.top - T.hem) / STEP) + 1,
  yOf = (r) => T.top - r * STEP;
const wide = new Float32Array(rowsY).fill(NaN);
for (let r = 0; r < rowsY; r++) {
  const y = Math.max(yOf(r), T.hem + T.roll);
  if (y > T.arms[0] && y < T.arms[1]) continue;
  const l = [];
  for (const back of [false, true]) for (const s of [-1, 1]) l.push(reach(0, y, s, 0, back));
  wide[r] = median(l) - LINE;
}
{
  let last = -1;
  for (let r = 0; r < rowsY; r++)
    if (!Number.isNaN(wide[r])) {
      if (last >= 0 && r - last > 1)
        for (let q = last + 1; q < r; q++) {
          const t = (q - last) / (r - last);
          wide[q] = mix(wide[last], wide[r], t) + (T.shoulder ?? 0.008) * Math.sin(Math.PI * t);
        }
      last = r;
    }
  const a = wide.findIndex((v) => !Number.isNaN(v));
  for (let r = 0; r < a; r++) wide[r] = wide[a];
  for (let r = last + 1; r < rowsY; r++) wide[r] = wide[last];
}
for (let r = 0; r < rowsY; r++) {
  const d = T.hem + T.roll - yOf(r);
  if (d > 0) wide[r] -= T.roll - Math.sqrt(Math.max(0, T.roll ** 2 - d * d));
}
if (T.width) for (let r = 0; r < rowsY; r++) wide[r] = T.width(yOf(r), wide[r]);
const A = { from: 0.072, to: 0.156, fat: 1.04, straight: 0.11, ...C.arm };
const armAxis = () => {
  let p = [0.128, 0.44],
    d = [Math.sin(0.95), -Math.cos(0.95)];
  for (let n = 0; n < 4; n++) {
    const mids = [];
    for (let i = 0; i <= 20; i++) {
      const s = mix(0.055, A.straight, i / 20),
        c = [p[0] + d[0] * s, p[1] + d[1] * s];
      for (const back of [false, true]) {
        const u = reach(c[0], c[1], -d[1], d[0], back, 0.09),
          v = reach(c[0], c[1], d[1], -d[0], back, 0.09);
        mids.push([s, [c[0] - (d[1] * (u - v)) / 2, c[1] + (d[0] * (u - v)) / 2]]);
      }
    }
    const ms = mids.reduce((a, [s]) => a + s, 0) / mids.length,
      mp = [0, 1].map((k) => mids.reduce((a, [, q]) => a + q[k], 0) / mids.length),
      v = mids.reduce((a, [s]) => a + (s - ms) ** 2, 0),
      sl = [0, 1].map((k) => mids.reduce((a, [s, q]) => a + (s - ms) * (q[k] - mp[k]), 0) / v),
      l = Math.hypot(...sl);
    d = sl.map((x) => x / l);
    p = [mp[0] - d[0] * ms, mp[1] - d[1] * ms];
  } // s = 0 beside the shoulder joint
  const back = (p[0] - 0.128) * d[0] + (p[1] - 0.445) * d[1];
  return { p: [p[0] - d[0] * back, p[1] - d[1] * back], d };
};
const arm = armAxis(),
  rArm = (s) => {
    if (A.width) return A.width(s);
    const c = [arm.p[0] + arm.d[0] * s, arm.p[1] + arm.d[1] * s],
      l = [];
    for (const b of [false, true]) l.push((reach(c[0], c[1], -arm.d[1], arm.d[0], b, 0.1) + reach(c[0], c[1], arm.d[1], -arm.d[0], b, 0.1)) / 2);
    return (l[0] + l[1]) / 2 - LINE;
  };
const G = { sole: -0.009, boot: 0.108, fat: 1, ...C.leg };
const legAt = (y0) => {
  const y = Math.max(y0, G.straight ?? -1),
    l = [],
    m = [];
  for (const b of [false, true]) {
    const x0 = 0.075,
      u = reach(x0, y, 1, 0, b, 0.1),
      v = reach(x0, y, -1, 0, b, 0.1);
    l.push((u + v) / 2);
    m.push(x0 + (u - v) / 2);
  }
  const r = (l[0] + l[1]) / 2 - LINE;
  return { r: G.width ? G.width(y, r) : r, x: G.width ? 0.075 : (m[0] + m[1]) / 2 };
};
console.log(
  name,
  'arm from',
  arm.p.map((v) => v.toFixed(3)).join(' '),
  'way',
  arm.d.map((v) => v.toFixed(3)).join(' '),
  '| sleeve',
  [0.05, 0.07, 0.09, 0.11, 0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18].map((s) => `${s}:${(rArm(s) * 1000).toFixed(0)}`).join(' '),
);
console.log(
  'coat',
  [0.5, 0.48, 0.46, 0.42, 0.38, 0.34, 0.32, 0.3, 0.28, 0.26, 0.24, 0.22, 0.2, 0.18]
    .map((y) => `${y}:${(wide[Math.round((T.top - y) / STEP)] * 1000).toFixed(0)}`)
    .join(' '),
);
console.log(
  'leg',
  [0.16, 0.15, 0.14, 0.13, 0.12, 0.11, 0.1, 0.09, 0.08, 0.07, 0.05, 0.03, 0.01]
    .map((y) => {
      const q = legAt(y);
      return `${y}:${(q.r * 1000).toFixed(0)}@${(q.x * 1000).toFixed(0)}`;
    })
    .join(' '),
);

// How much the picture's level lines (a belt, a hem) rise to the sides, by height: they are to lie level on the body.
const BINS = 20,
  SIDE = C.side ?? 0.9,
  risesOf = (back) =>
    (C.level ?? [])
      .map(([y, over, under]) => {
        const bins = Array.from({ length: BINS + 1 }, () => []),
          o = tones.findIndex((t) => t.id === over),
          u = tones.findIndex((t) => t.id === under),
          w = wide[clamp(Math.round((T.top - y) / STEP), 0, rowsY - 1)];
        {
          const P = pics[back ? 'back' : 'front'],
            edge = (x) => {
              const [X, Y] = toPix(x, y, back),
                c = Math.floor(X);
              for (let d = 0; d < 48; d++)
                for (const j of [Math.floor(Y) + d, Math.floor(Y) - d])
                  if (P.full[(j - 5) * P.W + c] === o && P.full[(j + 5) * P.W + c] === u) return 0.268 - (j + 0.5 - 453.5) / 1124.5;
              return NaN;
            };
          const mid = [];
          for (let k = -0.35; k <= 0.35; k += 0.02) {
            const e = edge(k * w);
            if (!Number.isNaN(e)) mid.push(e);
          }
          if (!mid.length) return [y, bins.map(() => 0)];
          const m = median(mid);
          for (let k = 0; k <= SIDE + 0.01; k += 0.005)
            for (const q of [-1, 1]) {
              const e = edge(q * k * w);
              if (!Number.isNaN(e)) bins[Math.min(BINS, Math.round((k / SIDE) * BINS))].push(e - m);
            }
        }
        const table = bins.map((l) => (l.length > 1 ? median(l) : NaN));
        table[0] = 0;
        for (let i = 1; i <= BINS; i++)
          if (Number.isNaN(table[i])) {
            let j = i;
            while (j <= BINS && Number.isNaN(table[j])) j++;
            table[i] = j <= BINS ? mix(table[i - 1], table[j], 1 / (j - i + 1)) : table[i - 1] + (table[i - 1] - table[Math.max(0, i - 3)]) / 2;
          }
        for (let q = 0; q < 4; q++) {
          const t = table.slice();
          for (let i = 1; i < BINS; i++) table[i] = t[i] * 0.5 + (t[i - 1] + t[i + 1]) * 0.25;
        }
        return [y, table];
      })
      .sort((a, b) => b[0] - a[0]),
  RISES = [risesOf(false), risesOf(true)];
for (const back of [0, 1])
  for (const [y, t] of RISES[back])
    console.log(
      ['front', 'back'][back],
      'rises at',
      y,
      t
        .filter((_, i) => i % 4 === 0)
        .map((v) => (v * 1000).toFixed(1))
        .join(' '),
    );
const rise = (y, k, back) => {
  const rises = RISES[+back];
  if (!rises.length) return 0;
  const f = clamp(k / SIDE, 0, 1) * BINS,
    i = Math.min(BINS - 1, Math.floor(f)),
    at = (t) => mix(t[i], t[i + 1], f - i),
    L0 = T.level0 ?? 0.45;
  if (y >= rises[0][0]) return at(rises[0][1]) * clamp((L0 - y) / (L0 - rises[0][0]), 0, 1);
  for (let n = 1; n < rises.length; n++)
    if (y >= rises[n][0]) return mix(at(rises[n - 1][1]), at(rises[n][1]), (rises[n - 1][0] - y) / (rises[n - 1][0] - rises[n][0]));
  return at(rises.at(-1)[1]);
};

// ------------------------------------------------ the parts
// (rows of { at: where each column's corner is without anything on it, out: the way out there, see: where it is in the picture, or tone: plain })
const parts = [],
  turn = (c, n) => (c / n) * TAU - Math.PI;
{
  const place = (t, a, y) => [Math.sin(t) * a, y, Math.cos(t) * a * T.deep],
    way = (t) => {
      const v = [Math.sin(t) * T.deep, 0, Math.cos(t)],
        l = len(v);
      return v.map((x) => x / l);
    };
  const rows = [],
    dark = { tone: T.inside ?? tones[0].id, shade: -0.22 },
    end = wide[rowsY - 1],
    u = T.under ?? 0.007;
  rows.push(
    { r: () => 0.0005, y: T.top - 0.032, ...dark },
    { r: () => wide[0] * 0.7, y: T.top - 0.02, ...dark },
    { r: () => wide[0] * 0.92, y: T.top - 0.003, ...dark },
  );
  for (let r = 0; r < rowsY; r++) rows.push({ r: () => wide[r], y: yOf(r), see: true, wear: r });
  if (T.hemAt) {
    const up = T.hemFrom - 0.02,
      at = wide[Math.round((T.top - up) / STEP)];
    rows.push(
      { r: () => end - 0.004, y: T.hem - 0.0005, same: true, wear: rowsY - 1 },
      { r: () => end - 0.008, y: T.hem + 0.002, ...dark },
      { r: () => at - 0.013, y: up, level: true, ...dark },
      { r: () => 0.0005, y: up + 0.003, level: true, ...dark },
    );
  } else
    rows.push(
      { r: () => end - u, y: T.hem - u * 0.1, same: true, wear: rowsY - 1 },
      { r: () => end - u * 2.2, y: T.hem + u * 0.3, ...dark },
      { r: () => end * 0.55, y: T.hem + 0.004, ...dark },
      { r: () => 0.0005, y: T.hem + 0.006, ...dark },
    );
  const low = (y, t) => (T.hemAt && y < T.hemFrom ? T.hemFrom - ((T.hemFrom - y) * (T.hemFrom - T.hemAt(t))) / (T.hemFrom - T.hem) : y);
  parts.push({
    id: 'coat',
    cols: N,
    box: T.box ?? [0, 0, 1, 2 / 3],
    bone: T.bone ?? 'skirt',
    rows: rows.map((R) => ({
      ...R,
      low,
      at: (c) => place(turn(c, N), R.r(), R.level ? R.y : low(R.y, turn(c, N))),
      out: (c) => way(turn(c, N)),
      pic:
        R.see &&
        ((c) => {
          const t = turn(c, N),
            y = low(R.y, t);
          return { x: Math.sin(t) * wide[R.wear], y: y + rise(y, Math.abs(Math.sin(t)), Math.cos(t) < 0), back: Math.cos(t) < 0, side: Math.abs(Math.sin(t)) };
        }),
    })),
  });
}
{
  // the sleeve of the character's left arm (+x), hanging as the bone does
  const cols = 72,
    REST = 0.32,
    d1 = [Math.sin(REST), -Math.cos(REST), 0],
    u1 = [Math.cos(REST), Math.sin(REST), 0],
    J = [0.128, 0.445, 0],
    r0 = rArm(A.from) * A.fat,
    rows = [],
    dark = { tone: A.inside ?? tones[0].id, shade: -0.22 };
  const dir = (c) => {
    const t = turn(c, cols);
    return [u1[0] * Math.sin(t), u1[1] * Math.sin(t), Math.cos(t)];
  };
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * (Math.PI / 2);
    rows.push({ s: -Math.cos(a) * r0, r: Math.max(0.0005, Math.sin(a) * r0), from: A.from, plain: true });
  }
  for (let s = 0; s < A.from - 1e-6; s += 0.005) rows.push({ s, r: r0, from: Math.max(s, 0.045), plain: s < 0.046 });
  for (let s = A.from; s <= A.to + 1e-6; s += STEP) rows.push({ s, r: rArm(s) * A.fat, from: s, ink: A.end !== false && s > A.to - 0.0015 });
  const e = rows.at(-1).r;
  rows.push(
    { s: A.to + 0.003, r: e * 0.95, same: true, ink: A.end !== false },
    { s: A.to + 0.0042, r: e * 0.82, same: true, ink: A.end !== false },
    { s: A.to - 0.002, r: e * 0.62, ...dark },
    { s: A.to - 0.004, r: 0.0005, ...dark },
  );
  const rad = (s) => rArm(s);
  parts.push({
    id: 'arm',
    cols,
    box: A.box ?? [0, 2 / 3, 0.5, 1],
    bone: 'arm',
    rows: rows.map((R) => ({
      ...R,
      at: (c) => add(add(J, d1, R.s), dir(c), R.r),
      out: dir,
      pic:
        R.from !== undefined &&
        ((c) => {
          const t = turn(c, cols),
            q = Math.sin(t) * rad(R.from);
          return {
            x: arm.p[0] + arm.d[0] * R.from - arm.d[1] * q,
            y: arm.p[1] + arm.d[1] * R.from + arm.d[0] * q,
            back: Math.cos(t) < 0,
            side: Math.abs(Math.sin(t)),
          };
        }),
    })),
  });
}
{
  // the leg of the same side, from the hip down to the shoe
  const cols = 72,
    X = 0.066,
    hip = 0.2,
    k = hip / (hip - G.sole),
    ys = (y) => (y - G.sole) * k,
    rows = [],
    y0 = 0.168,
    r0 = legAt(y0 - 0.006).r * G.fat,
    dark = { tone: G.inside ?? tones[0].id, shade: -0.22 };
  const dir = (c) => {
    const t = turn(c, cols);
    return [Math.sin(t), 0, Math.cos(t)];
  };
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    rows.push({ y: ys(y0) + Math.cos(a) * r0 * 0.8, r: Math.max(0.0005, Math.sin(a) * r0), from: y0 - 0.006, plain: true });
  }
  for (let y = y0; y >= G.boot - 1e-6; y -= STEP) {
    const q = legAt(Math.min(y, y0 - 0.006));
    rows.push({ y: ys(y), r: q.r * G.fat, from: Math.min(y, y0 - 0.006), mid: q.x, ink: G.end !== false && y < G.boot + 0.0015 });
  }
  const e = rows.at(-1);
  rows.push(
    { y: e.y - 0.003, r: e.r * 0.94, same: true, ink: G.end !== false },
    { y: e.y - 0.004, r: e.r * 0.8, same: true, ink: G.end !== false },
    { y: e.y + 0.002, r: 0.0005, ...dark },
  );
  parts.push({
    id: 'leg',
    cols,
    box: G.box ?? [0.5, 2 / 3, 1, 1],
    bone: 'leg',
    rows: rows.map((R) => ({
      ...R,
      at: (c) => add([X, R.y, 0], dir(c), R.r),
      out: dir,
      pic:
        R.from !== undefined &&
        ((c) => {
          const t = turn(c, cols),
            q = legAt(R.from);
          return { x: q.x + Math.sin(t) * q.r, y: R.from, back: Math.cos(t) < 0, side: Math.abs(Math.sin(t)) };
        }),
    })),
  });
}

// ------------------------------------------------ colours of each part, laid out flat: rows down, round it across
const W = 768,
  H = 576,
  SS = 2,
  rgb = new Float32Array(W * H * 3),
  dye = new Uint8Array(W * H),
  DYES = ['top', 'accent', 'pants', 'shoes'];
const rgbOf = ([L, A, B]) => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3,
    m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3,
    s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => clamp(gam(Math.max(0, v)) * 255, 0, 255));
};
const kindOf = (id) => tones.findIndex((t) => t.id === id);
const pos = [],
  uv = [],
  nor = [],
  idx = [],
  groups = [],
  ends = {};
for (const P of parts) {
  const nR = P.rows.length,
    nC = P.cols,
    PAD = 6,
    x0 = Math.round(P.box[0] * W) + PAD,
    y0 = Math.round(P.box[1] * H) + PAD,
    x1 = Math.round(P.box[2] * W) - PAD,
    y1 = Math.round(P.box[3] * H) - PAD,
    w = (x1 - x0) * SS,
    h = (y1 - y0) * SS;
  const base = P.rows.map((R) => Array.from({ length: nC }, (_, c) => R.at(c)));
  // rows as far apart as on the body, the plain ones pressed together
  const far = [0];
  for (let r = 1; r < nR; r++) {
    let s = 0;
    for (let c = 0; c < nC; c += 4) s += len(add(base[r][c], base[r - 1][c], -1));
    far.push(far[r - 1] + (s / Math.ceil(nC / 4)) * (P.rows[r].tone && P.rows[r - 1].tone ? 0.1 : 1) + 1e-6);
  }
  const v = far.map((x) => x / far[nR - 1]);
  const turnOf = base.map((row) => row.reduce((q, p, c) => q + len(add(p, row[(c + 1) % nC], -1)), 0));
  const kind = new Int16Array(w * h).fill(-1),
    hidden = new Uint8Array(w * h),
    ringed = new Uint8Array(w * h),
    drawn = new Uint8Array(w * h),
    exact = new Uint8Array(w * h),
    light = new Float32Array(w * h * 3),
    pic = P.rows.map((R) => (R.pic ? Array.from({ length: nC }, (_, c) => R.pic(c)) : null));
  for (let y = 0, r = 0; y < h; y++) {
    const V = (y + 0.5) / h;
    while (r < nR - 2 && v[r + 1] < V) r++;
    const f = clamp((V - v[r]) / (v[r + 1] - v[r]), 0, 1),
      R = P.rows[f < 0.5 ? r : r + 1];
    let a = f < 0.5 ? r : r + 1;
    if (R.same) while (!pic[a]) a--;
    const A = pic[r] && !R.same ? pic[r] : pic[a],
      B = pic[r + 1] && !R.same ? pic[r + 1] : pic[a];
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (R.ink) ringed[i] = 1;
      if (R.tone) {
        hidden[i] = kindOf(R.tone) + 1;
        continue;
      }
      const fc = ((x + 0.5) / w) * nC,
        c = Math.floor(fc),
        t = fc - c,
        at = (Q, k) => Q[(((c + k) % nC) + nC) % nC],
        e = at(t < 0.5 ? A : A, t < 0.5 ? 0 : 1),
        X = mix(mix(at(A, 0).x, at(A, 1).x, t), mix(at(B, 0).x, at(B, 1).x, t), f),
        Y = mix(mix(at(A, 0).y, at(A, 1).y, t), mix(at(B, 0).y, at(B, 1).y, t), f);
      const Q = pics[e.back ? 'back' : 'front'],
        [u, q] = toPix(X, Y, e.back),
        j = clamp(Math.floor(q), 0, Q.H - 1) * Q.W + clamp(Math.floor(u), 0, Q.W - 1),
        k = Q.kind[j];
      if (k < 0 || tones[k].id === 'peg' || e.side > (tones[k].side ?? SIDE)) continue;
      if (R.plain && (k === INKED || tones[k].small)) continue;
      kind[i] = k;
      if (C.force) {
        const g = C.force(P.id, X, R.y ?? R.s, e.side, e.back, tones[k].id);
        if (g) kind[i] = kindOf(g);
      }
      if (!R.plain) for (let n = 0; n < 3; n++) light[i * 3 + n] = Q.light[j * 3 + n];
    }
  }
  const whereIs = (x, row) => {
    const V = (row + 0.5) / h;
    let r = 0;
    while (r < nR - 2 && v[r + 1] < V) r++;
    const f = clamp((V - v[r]) / (v[r + 1] - v[r]), 0, 1),
      t = ((x + 0.5) / w) * TAU - Math.PI,
      at = (R) => (R.low && !R.level ? R.low(R.y, t) : (R.s ?? R.from ?? R.y));
    return [t, mix(at(P.rows[r]), at(P.rows[r + 1]), f), !!hidden[row * w + x]];
  };
  C.paint?.(P.id, {
    kind,
    light,
    w,
    h,
    v,
    dot: h / far[nR - 1],
    rows: P.rows,
    kindOf,
    INKED,
    y: (Y) => {
      let r = 1;
      const at = (q) => P.rows[q].y ?? -P.rows[q].s;
      while (r < nR - 1 && (P.rows[r].tone || at(r) > Y)) r++;
      const a = at(r - 1),
        b = at(r);
      return mix(v[r - 1], v[r], P.rows[r - 1].tone || a <= b ? 1 : clamp((a - Y) / (a - b), 0, 1)) * h;
    },
    height: (row) => {
      let r = 1;
      while (r < nR - 1 && v[r] * h < row) r++;
      const at = (q) => P.rows[q].y ?? -P.rows[q].s;
      return mix(at(r - 1), at(r), clamp((row / h - v[r - 1]) / (v[r] - v[r - 1]), 0, 1));
    },
    turn: (Y) => {
      let r = 0;
      const at = (q) => P.rows[q].y ?? -P.rows[q].s;
      while (r < nR - 1 && (P.rows[r].tone || at(r) > Y)) r++;
      return w / turnOf[r];
    },
    where: whereIs,
    hidden,
    drawn,
    exact,
    tones,
  });
  // where the pictures do not show it (the sides, the outline): what is beside it in the same row
  const soft = new Uint8Array(w * h),
    lined = Float32Array.from(kind, (k) => (k === INKED ? 1 : 0)),
    box = (a, R) => {
      const o = new Float32Array(w * h),
        t = new Float32Array(w * h),
        n = 2 * R + 1;
      for (let y = 0; y < h; y++) {
        let v = 0;
        for (let i = -R; i <= R; i++) v += a[y * w + (((i % w) + w) % w)];
        for (let x = 0; x < w; x++) {
          t[y * w + x] = v / n;
          v += a[y * w + ((x + R + 1) % w)] - a[y * w + ((x - R + w) % w)];
        }
      }
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let i = -R; i <= R; i++) v += t[clamp(i, 0, h - 1) * w + x];
        for (let y = 0; y < h; y++) {
          o[y * w + x] = v / n;
          v += t[clamp(y + R + 1, 0, h - 1) * w + x] - t[clamp(y - R, 0, h - 1) * w + x];
        }
      }
      return o;
    };
  {
    const n = nearest(
      kind.map((k) => (k >= 0 && k !== INKED && !tones[k].small ? 1 : 0)),
      w,
      h,
      { wide: true, row: 2.5 },
    );
    for (let i = 0; i < w * h; i++)
      if (kind[i] < 0) {
        const j = n.from[i];
        kind[i] = kind[j];
        soft[i] = 1;
        for (let c = 0; c < 3; c++) light[i * 3 + c] = light[j * 3 + c];
      }
  }
  const dotLen = far[nR - 1] / h,
    turnLen = base.reduce((a, row, r) => (P.rows[r].tone ? a : a.concat(row.reduce((q, p, c) => q + len(add(p, row[(c + 1) % nC], -1)), 0))), []),
    dotWide = median(turnLen) / w,
    METRIC = { wide: true, row: dotLen / dotWide };
  // the big shapes with rounded-off borders, then the small ones on them; each border the picture has a line along gets one, everywhere as wide
  const bigOf = nearest(
      kind.map((k) => (k !== INKED && !tones[k].small ? 1 : 0)),
      w,
      h,
      METRIC,
    ).from,
    big = kind.map((k, i) => kind[bigOf[i]]),
    here = tones.map((_, k) => k).filter((k) => k !== INKED && kind.includes(k)),
    R0 = Math.round((C.round ?? 0.0035) / dotLen);
  {
    const top = new Float32Array(w * h).fill(-1),
      was = big.slice();
    for (const k of here)
      if (!tones[k].small) {
        const m = box(
          box(
            box(
              Float32Array.from(was, (q) => (q === k ? 1 : 0)),
              R0,
            ),
            R0,
          ),
          R0,
        );
        for (let i = 0; i < w * h; i++)
          if (m[i] > top[i] && !exact[i]) {
            top[i] = m[i];
            big[i] = k;
          }
      }
  }
  if ((C.bands ?? ['arm', 'leg']).includes(P.id))
    for (let y = 0; y < h; y++) {
      const n = {};
      for (let x = 0; x < w; x++) n[big[y * w + x]] = (n[big[y * w + x]] ?? 0) + 1;
      const k = +Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
      big.fill(k, y * w, y * w + w);
    }
  const anyOf = nearest(
      kind.map((k) => (k !== INKED ? 1 : 0)),
      w,
      h,
      METRIC,
    ).from,
    flat = big.slice();
  for (const k of here)
    if (tones[k].small) {
      const m = box(
        box(
          Float32Array.from(anyOf, (j) => (kind[j] === k ? 1 : 0)),
          1,
        ),
        1,
      );
      for (let i = 0; i < w * h; i++) if (m[i] > 0.5) flat[i] = k;
    }
  const HALF = C.thin ?? 0.0031,
    near = box(lined, Math.max(2, Math.round(0.004 / dotLen))),
    edge = new Uint8Array(w * h),
    pairs = new Map(),
    small = (k) => !!tones[k].small;
  const borders = (f) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        for (const j of [y * w + ((x + 1) % w), y < h - 1 ? i + w : i])
          if (big[i] !== big[j]) f(i, j, Math.min(big[i], big[j]) * 99 + Math.max(big[i], big[j]));
      }
  };
  borders((i, _, p) => {
    if (soft[i]) return;
    const q = pairs.get(p) ?? [0, 0];
    q[0]++;
    if (near[i] > 0.12) q[1]++;
    pairs.set(p, q);
  });
  const listed = (l, p) =>
    (l ?? []).some(([a, b]) => {
      const u = kindOf(a),
        v = kindOf(b);
      return p === Math.min(u, v) * 99 + Math.max(u, v);
    });
  borders((i, j, p) => {
    const [n, l] = pairs.get(p) ?? [1, 0];
    if ((l > n * 0.4 || listed(C.always, p)) && !listed(C.never, p) && !small(flat[i]) && !small(flat[j])) edge[i] = edge[j] = 1;
  });
  // (round small things, and inside one tone, the picture's own lines stay, a little smoothed)
  const toEdge = nearest(edge, w, h, METRIC).D,
    own = box(
      box(
        Float32Array.from(lined, (v, i) => (v && toEdge[i] * dotWide > HALF * 2 && !(C.bands ?? ['arm', 'leg']).includes(P.id) ? 1 : 0)),
        1,
      ),
      1,
    ),
    ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = toEdge[i] * dotWide < HALF || own[i] > (C.own ?? 0.45) || ringed[i] || drawn[i] ? 1 : 0;
  {
    const seen = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (seen[i] || !ink[i]) continue;
      const all = [i];
      seen[i] = 1;
      for (let n = 0; n < all.length; n++) {
        const j = all[n],
          x = j % w,
          y = (j / w) | 0;
        for (const o of [y * w + ((x + 1) % w), y * w + ((x + w - 1) % w), y ? j - w : j, y < h - 1 ? j + w : j])
          if (ink[o] && !seen[o]) {
            seen[o] = 1;
            all.push(o);
          }
      }
      if (all.length * dotLen * dotWide < (C.leastLine ?? 0.00012)) for (const j of all) ink[j] = 0;
    }
  }
  // light and shade of each tone, evened out: big soft shades stay, strokes go; most of all where it was filled in
  {
    const src = nearest(
        Float32Array.from(kind, (k, i) => (k === flat[i] ? 1 : 0)),
        w,
        h,
        METRIC,
      ).from,
      was = light.slice();
    for (let i = 0; i < w * h; i++)
      if (kind[i] !== flat[i]) {
        let j = src[i];
        for (let q = 1; kind[j] !== flat[i] && q < 60; q++)
          j = [i + q, i - q, i + q * w, i - q * w].find((o) => o >= 0 && o < w * h && kind[o] === flat[i]) ?? j;
        for (let c = 0; c < 3; c++) light[i * 3 + c] = kind[j] === flat[i] ? was[j * 3 + c] : 0;
      }
    for (const [R, all] of [
      [24, false],
      [C.even ?? 7, true],
    ])
      for (const k of here) {
        const m = Float32Array.from(flat, (q) => (q === k ? 1 : 0)),
          n = box(box(m, R), R);
        for (let c = 0; c < 3; c++) {
          const s = box(
            box(
              m.map((g, i) => g * light[i * 3 + c]),
              R,
            ),
            R,
          );
          for (let i = 0; i < w * h; i++) if (m[i] && (all || soft[i])) light[i * 3 + c] = s[i] / n[i];
        }
      }
  }
  for (let i = 0; i < w * h; i++)
    if (hidden[i]) {
      kind[i] = flat[i] = hidden[i] - 1;
      light.set([P.rows.find((R) => R.tone).shade, 0, 0], i * 3);
    } else kind[i] = ink[i] ? INKED : flat[i];
  // how far each dot stands out: every tone is puffed up from its edges inward (lines lie in the edge)
  const puff = new Float32Array(w * h);
  tones.forEach((t, k) => {
    if (!t.puff || !here.includes(k)) return;
    const [high, over] = t.puff,
      D = nearest(
        flat.map((q) => (q !== k && !t.with?.includes(tones[q].id) ? 1 : 0)),
        w,
        h,
        METRIC,
      ).D;
    for (let i = 0; i < w * h; i++)
      if (flat[i] === k) {
        const e = clamp((D[i] * dotWide) / over, 0, 1);
        puff[i] = high * Math.sqrt(1 - (1 - e) ** 2) * (t.swell ? t.swell(...whereIs(i % w, (i / w) | 0)) : 1);
      }
  });
  const hC = nC,
    up = P.rows.map((R, r) =>
      Float32Array.from({ length: hC }, (_, c) => {
        if (R.tone) return 0;
        let s = 0,
          n = 0;
        const y = v[r] * h,
          x = (c / nC) * w;
        for (let j = -5; j <= 5; j += 2)
          for (let i = -5; i <= 5; i += 2) {
            const g = Math.exp(-(i * i + j * j) / 14);
            s += g * puff[clamp(Math.floor(y + j), 0, h - 1) * w + (((Math.floor(x + i) % w) + w) % w)];
            n += g;
          }
        return s / n;
      }),
    );
  // (as wide as the picture shows it: what stands out at the sides is part of that width)
  const slim = P.rows.map((R, r) => {
    let s = 0,
      n = 0;
    for (let c = 0; c < nC; c++) {
      const g = Math.abs(P.id === 'arm' ? Math.sin(turn(c, nC)) : Math.sin(turn(c, nC)));
      if (g > 0.96) {
        s += up[r][c];
        n++;
      }
    }
    return s / n;
  });
  for (let q = 0; q < 3; q++) {
    const o = slim.slice();
    for (let r = 1; r < nR - 1; r++) slim[r] = o[r] * 0.5 + (o[r - 1] + o[r + 1]) * 0.25;
  }
  const pts = base.map((row, r) => row.map((p, c) => (P.rows[r].tone ? p : add(p, P.rows[r].out(c), up[r][c] - slim[r]))));

  for (let Y = -PAD; Y < y1 - y0 + PAD; Y++)
    for (let X = -PAD; X < x1 - x0 + PAD; X++) {
      const o = (y0 + Y) * W + x0 + X,
        x = (X + x1 - x0) % (x1 - x0),
        y = clamp(Y, 0, y1 - y0 - 1),
        col = [0, 0, 0],
        n = {};
      for (let j = 0; j < SS; j++)
        for (let k = 0; k < SS; k++) {
          const i = (y * SS + j) * w + x * SS + k,
            t = tones[kind[i]],
            s = t.keep ?? 0.4,
            q = rgbOf([clamp(t.goal[0] + light[i * 3] * s, 0, 1), t.goal[1] + light[i * 3 + 1] * s * 0.5, t.goal[2] + light[i * 3 + 2] * s * 0.5]);
          for (let c = 0; c < 3; c++) col[c] += lin(q[c] / 255);
          const g = kind[i] === INKED ? '' : ((typeof t.dye === 'object' ? t.dye[P.id] : t.dye) ?? '');
          if (g) n[g] = (n[g] ?? 0) + 1;
        }
      for (let c = 0; c < 3; c++) rgb[o * 3 + c] = gam(col[c] / SS / SS) * 255;
      const [most] = Object.entries(n).sort((a, b) => b[1] - a[1]);
      dye[o] = most ? DYES.indexOf(most[0]) * 10 + Math.round((most[1] / SS / SS) * 9) : 0;
    }

  // ---------------------------------------------- the net, thinned out where it is flat
  const p = [],
    q = [],
    I = [],
    NC = nC + 1;
  for (let r = 0; r < nR; r++)
    for (let c = 0; c <= nC; c++) {
      p.push(...pts[r][c % nC]);
      q.push((x0 + (c / nC) * (x1 - x0)) / W, (y0 + v[r] * (y1 - y0)) / H);
    }
  const out = P.rows.findLastIndex((R) => R.see || (R.from !== undefined && !R.same)); // (the last row of the outside)
  for (let r = 0; r + 1 < nR; r++)
    for (let c = 0; c < nC; c++) {
      const a = r * NC + c,
        b = a + 1,
        d = a + NC,
        e = d + 1;
      I.push(a, d, b, b, d, e);
    }
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    vol += dot(p.slice(a, a + 3), cross(p.slice(b, b + 3), p.slice(c, c + 3)));
  }
  if (vol < 0) for (let t = 0; t < I.length; t += 3) [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
  const n = normals(p, I, nR, NC),
    plain = normals(base.flatMap((row) => [...row, row[0]]).flat(), I, nR, NC); // (the light falls mostly on the round body, a little on what lies on it)
  for (let i = 0; i < n.length; i += 3) {
    const k = C.relief ?? 0.16,
      m = [0, 1, 2].map((c) => mix(plain[i + c], n[i + c], k)),
      l = len(m) || 1;
    for (let c = 0; c < 3; c++) n[i + c] = m[c] / l;
  }
  const at = new Float32Array((p.length / 3) * 5);
  for (let i = 0; i < p.length / 3; i++) {
    at.set(n.subarray(i * 3, i * 3 + 3), i * 5);
    at[i * 5 + 3] = q[i * 2];
    at[i * 5 + 4] = q[i * 2 + 1];
  }
  const lock = new Uint8Array(p.length / 3);
  for (let c = 0; c <= nC; c += T.hemAt || P.id !== 'coat' ? 6 : 12) lock[out * NC + c] = 1; // (its end stays round, or pointed)
  const most = { coat: 2000, arm: 420, leg: 360, ...C.tris }[P.id],
    outside = I.slice(0, out * nC * 6);
  const [thin0, err] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(outside),
    new Float32Array(p),
    3,
    at,
    5,
    C.weights ?? [0.35, 0.35, 0.35, 0.4, 0.4],
    lock,
    Math.round(most * (P.id === 'coat' ? (T.hemAt ? 0.72 : 0.9) : 0.8)) * 3,
    0.05,
    [],
  );
  const left = [...new Set(thin0)]
      .filter((i) => Math.floor(i / NC) === out)
      .map((i) => i % NC)
      .sort((a, b) => a - b),
    thin = [...thin0];
  if (left[0] !== 0 || left.at(-1) !== nC) throw new Error('the end of ' + P.id + ' is open');
  const turned = outside[0] === 0 && outside[1] === NC;
  for (let r = out; r + 1 < nR; r++)
    for (let k = 0; k + 1 < left.length; k++) {
      const a = r * NC + left[k],
        b = r * NC + left[k + 1],
        d = a + NC,
        e = b + NC;
      thin.push(...(turned ? [a, d, b, b, d, e] : [a, b, d, b, e, d]));
    }
  ends[P.id] = (y0 + v[out] * (y1 - y0)) / H;
  const map = new Map(),
    g0 = pos.length / 3,
    start = idx.length;
  for (const i of thin) {
    if (!map.has(i)) {
      map.set(i, g0 + map.size);
      pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
      uv.push(q[i * 2], q[i * 2 + 1]);
    }
    idx.push(map.get(i));
  }
  groups.push({ id: P.id, start, count: idx.length - start, first: g0, verts: map.size });
  console.log(
    P.id,
    `${(1 / dotLen).toFixed(0)} rows and ${(1 / dotWide).toFixed(0)} columns of dots each unit,`,
    I.length / 3,
    '->',
    thin.length / 3,
    'triangles (the end of',
    left.length - 1,
    'corners), off by',
    (err * 100).toFixed(2) + '%',
  );
}
function normals(p, I, nR, NC) {
  const n = new Float32Array(p.length);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3],
      u = [0, 1, 2].map((k) => p[b + k] - p[a + k]),
      v = [0, 1, 2].map((k) => p[c + k] - p[a + k]),
      x = cross(u, v);
    for (const o of [a, b, c]) for (let k = 0; k < 3; k++) n[o + k] += x[k];
  }
  for (let r = 0; r < nR; r++) {
    const a = r * NC * 3,
      b = (r * NC + NC - 1) * 3;
    for (let k = 0; k < 3; k++) n[a + k] = n[b + k] = n[a + k] + n[b + k];
  }
  for (const r of [0, nR - 1]) {
    const s = [0, 0, 0];
    for (let c = 0; c < NC; c++) for (let k = 0; k < 3; k++) s[k] += n[(r * NC + c) * 3 + k];
    for (let c = 0; c < NC; c++) for (let k = 0; k < 3; k++) n[(r * NC + c) * 3 + k] = s[k];
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    for (let k = 0; k < 3; k++) n[i + k] /= l;
  }
  return n;
}

// ------------------------------------------------ the file
const dyes = DYES.map((d) => tones.find((t) => (typeof t.dye === 'object' ? Object.values(t.dye).includes(d) : t.dye === d))?.to ?? null);
await write(
  out,
  { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv.map((v, i) => v * (i % 2 ? H : W))), idx: new Uint32Array(idx), W, H },
  { rgb, wt: new Float32Array(W * H).fill(1) },
  90,
  picture,
  null,
  {
    turned: false,
    marks: dye.map((v) => 255 - v),
    notes: { rooms: Object.fromEntries(parts.map((P) => [P.id, P.box])), ends, ...(T.hemAt && { pointed: true }), dyes },
  },
);

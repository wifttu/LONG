// A flat thing (wings, a mask, a surfboard, a medal) made straight from its picture: the shape is cut out just inside its
// painted line, puffed up towards the middle, and the picture itself lies on both sides, sharp. For tools/fit_wear.mjs.
import sharp from 'sharp';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** how far each dot is from the nearest one that is not in `on` (dots) */
function distance(on, W, H) {
  const INF = 1e12, d = new Float64Array(W * H), line = (f, n) => {
    const v = new Int32Array(n), z = new Float64Array(n + 1), out = new Float64Array(n);
    let k = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      for (;;) {
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        if (s <= z[k] && k > 0) k--;
        else break;
      }
      if (s <= z[k]) { v[0] = q; k = 0; z[1] = INF; continue; }
      v[++k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    for (let q = 0, j = 0; q < n; q++) {
      while (z[j + 1] < q) j++;
      out[q] = (q - v[j]) ** 2 + f[v[j]];
    }
    return out;
  };
  for (let i = 0; i < W * H; i++) d[i] = on[i] ? INF : 0;
  const col = new Float64Array(H), row = new Float64Array(W);
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) col[y] = d[y * W + x]; const o = line(col, H); for (let y = 0; y < H; y++) d[y * W + x] = o[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) row[x] = d[y * W + x]; const o = line(row, W); for (let x = 0; x < W; x++) d[y * W + x] = Math.sqrt(o[x]); }
  return d;
}
function blur(a, W, H, s) {
  if (!(s > 0)) return a;
  const R = Math.ceil(s * 2.5), k = Array.from({ length: R * 2 + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * s * s))), sum = k.reduce((p, q) => p + q), t = new Float64Array(W * H), o = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let i = -R; i <= R; i++) v += k[i + R] * a[y * W + clamp(x + i, 0, W - 1)]; t[y * W + x] = v / sum; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let i = -R; i <= R; i++) v += k[i + R] * t[clamp(y + i, 0, H - 1) * W + x]; o[y * W + x] = v / sum; }
  return o;
}
/** connected pieces of `on`: a number for each dot, and how big each piece is */
function pieces(on, W, H) {
  const id = new Int32Array(W * H).fill(-1), size = [], st = [];
  for (let i = 0; i < W * H; i++) {
    if (!on[i] || id[i] >= 0) continue;
    const n = size.length;
    size.push(0);
    st.push(i);
    id[i] = n;
    while (st.length) {
      const q = st.pop(), x = q % W;
      size[n]++;
      for (const e of [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, q - W, q + W]) if (e >= 0 && e < W * H && on[e] && id[e] < 0) { id[e] = n; st.push(e); }
    }
  }
  return { id, size };
}

/**
 * cell: the part of the picture it is in [x, y, w, h].  edge: how thick its painted line is (dots of the picture).
 * thick, round: how thick it is in the middle and how far from the edge it is still rising (its longer side is 1).
 * holes: what shows the ground through it and is bigger than this many dots is cut out.  half: only its right side is
 * used, for both sides.  least: pieces smaller than this share of the biggest are left out.  grid: how fine.
 * less(x, y): dots that are not part of it (0 to 1 from the picture's top left).
 */
export async function flat(file, { cell, side = 448, edge = 5, thick = 0.1, round = 0.07, holes = 0, half = false, least = 0.004, grid = 150, soft = 1.4, near = 7, less, middle, lift = 0.012 } = {}) {
  let im = sharp(file).removeAlpha();
  if (cell) im = im.extract({ left: cell[0], top: cell[1], width: cell[2], height: cell[3] });
  const { data: px, info } = await im.raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height;
  // the ground: from the picture's edge inwards, as long as the colour hardly changes from dot to dot
  const ground = new Uint8Array(W * H), st = [], ring = [];
  for (let x = 0; x < W; x += 3) ring.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += 3) ring.push(y * W, y * W + W - 1);
  const mid = [0, 1, 2].map((k) => ring.map((i) => px[i * 3 + k]).sort((a, b) => a - b)[ring.length >> 1]), grey = (i) => [px[i * 3] - mid[0], px[i * 3 + 1] - mid[1], px[i * 3 + 2] - mid[2]];
  const like = (i) => { const [r, g, b] = grey(i), m = (r + g + b) / 3; return m > -78 && m < 26 && Math.max(Math.abs(r - m), Math.abs(g - m), Math.abs(b - m)) < 9; };
  for (const i of ring) if (!ground[i]) { ground[i] = 1; st.push(i); }
  while (st.length) {
    const q = st.pop(), x = q % W;
    for (const e of [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, q - W, q + W]) {
      if (e < 0 || e >= W * H || ground[e] || !like(e)) continue;
      if (Math.max(Math.abs(px[e * 3] - px[q * 3]), Math.abs(px[e * 3 + 1] - px[q * 3 + 1]), Math.abs(px[e * 3 + 2] - px[q * 3 + 2])) > near) continue;
      ground[e] = 1;
      st.push(e);
    }
  }
  const on = Uint8Array.from(ground, (g) => 1 - g);
  if (holes) {
    const flatGround = Uint8Array.from(on, (v, i) => { const [r, g, b] = grey(i); return v && Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) < 13 ? 1 : 0; }), p = pieces(flatGround, W, H);
    for (let i = 0; i < W * H; i++) if (p.id[i] >= 0 && p.size[p.id[i]] > holes) on[i] = 0;
  }
  if (less) for (let i = 0; i < W * H; i++) if (on[i] && less((i % W) / W, Math.floor(i / W) / H)) on[i] = 0;
  {
    // (a hole of a few dots in it is only noise)
    const p = pieces(Uint8Array.from(on, (v) => 1 - v), W, H);
    for (let i = 0; i < W * H; i++) if (p.id[i] >= 0 && p.size[p.id[i]] < 60) on[i] = 1;
    const q = pieces(on, W, H), big = Math.max(...q.size);
    for (let i = 0; i < W * H; i++) if (q.id[i] >= 0 && q.size[q.id[i]] < big * least) on[i] = 0;
  }
  const inside = distance(on, W, H), out = distance(Uint8Array.from(on, (v) => 1 - v), W, H), f = blur(Float64Array.from(inside, (v, i) => (on[i] ? v - 0.5 : 0.5 - out[i])), W, H, soft).map((v) => v - edge);
  let [x0, x1, y0, y1] = [1e9, -1, 1e9, -1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f[y * W + x] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = middle !== undefined ? middle * W : (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, long = Math.max(x1 - x0, y1 - y0) + 1, step = long / grid, R = round * long;
  const at = (x, y) => { const X = clamp(x - 0.5, 0, W - 1.001), Y = clamp(y - 0.5, 0, H - 1.001), a = Math.floor(X), b = Math.floor(Y), u = X - a, v = Y - b; return (f[b * W + a] * (1 - u) + f[b * W + a + 1] * u) * (1 - v) + (f[(b + 1) * W + a] * (1 - u) + f[(b + 1) * W + a + 1] * u) * v; };

  // the shape in small squares, those at its edge cut along it
  const xs = Math.ceil((x1 - cx + 4) / step), x_ = half ? 0 : -Math.ceil((cx - x0 + 4) / step), ys = Math.ceil((y1 - cy + 4) / step), y_ = -Math.ceil((cy - y0 + 4) / step), NX = xs - x_ + 1;
  const val = new Float64Array(NX * (ys - y_ + 1));
  for (let j = y_; j <= ys; j++) for (let i = x_; i <= xs; i++) val[(j - y_) * NX + i - x_] = at(cx + i * step, cy + j * step);
  const P = [], D = [], idx = [], ids = new Map();
  const height = (d) => { const t = 1 - clamp(d / R, 0, 1); return (thick / 2) * Math.sqrt(Math.max(0, 1 - t * t)); };
  const corner = (key, x, y, d, s) => {
    const k = d <= 1e-9 ? key : `${key}${s}`;
    if (!ids.has(k)) { ids.set(k, P.length / 3); P.push(x / long, -y / long, d <= 1e-9 ? 0 : s * height(d)); D.push(x + cx, y + cy); }
    return ids.get(k);
  };
  for (let j = y_; j < ys; j++) for (let i = x_; i < xs; i++) {
    const c = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]], v = c.map(([a, b]) => val[(b - y_) * NX + a - x_]);
    if (v.every((q) => q <= 0)) continue;
    const loop = [];
    for (let k = 0; k < 4; k++) {
      const [a, b] = [c[k], c[(k + 1) % 4]], [p, q] = [v[k], v[(k + 1) % 4]];
      if (p > 0) loop.push([`${a}|`, a[0] * step, a[1] * step, p]);
      if (p > 0 !== q > 0) { const t = clamp(p / (p - q), 0.02, 0.98), key = a[0] + a[1] * 1e4 < b[0] + b[1] * 1e4 ? `${a}:${b}` : `${b}:${a}`; loop.push([key, (a[0] + (b[0] - a[0]) * t) * step, (a[1] + (b[1] - a[1]) * t) * step, 0]); }
    }
    for (const s of [1, -1]) {
      const n = loop.map(([k, x, y, d]) => corner(k, x, y, d, s));
      for (let k = 1; k < n.length - 1; k++) idx.push(n[0], n[s > 0 ? k : k + 1], n[s > 0 ? k + 1 : k]);
    }
  }
  if (half) {
    // (the same dots of the picture for its other side; what lies in the middle belongs to both)
    const n = P.length / 3, twin = new Int32Array(n), I = idx.slice();
    for (let i = 0; i < n; i++) { if (Math.abs(P[i * 3]) < 1e-9) { twin[i] = i; continue; } twin[i] = P.length / 3; P.push(-P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); D.push(D[i * 2], D[i * 2 + 1]); }
    for (let t = 0; t < I.length; t += 3) idx.push(twin[I[t]], twin[I[t + 2]], twin[I[t + 1]]);
  }

  // its picture: only what lies inside, a little lighter (the game's own light comes on top)
  const bx = Math.max(0, Math.floor((half ? cx : x0) - 3)), by = Math.max(0, Math.floor(y0 - 3)), bw = Math.min(W, Math.ceil(x1 + 4)) - bx, bh = Math.min(H, Math.ceil(y1 + 4)) - by, k = Math.min(1, side / Math.max(bw, bh)), TW = Math.max(8, Math.round(bw * k)), TH = Math.max(8, Math.round(bh * k));
  const rgb = new Float32Array(TW * TH * 3), wt = new Float32Array(TW * TH);
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const sx = bx + ((x + 0.5) / TW) * bw, sy = by + ((y + 0.5) / TH) * bh, r = Math.max(0.5, 0.5 / k), i = y * TW + x;
    let n = 0;
    for (let v = Math.floor(sy - r); v <= sy + r; v++) for (let u = Math.floor(sx - r); u <= sx + r; u++) {
      if (u < 0 || v < 0 || u >= W || v >= H || f[v * W + u] <= 0.2) continue;
      n++;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] += px[(v * W + u) * 3 + c];
    }
    if (n) { wt[i] = 1; for (let c = 0; c < 3; c++) rgb[i * 3 + c] = clamp((rgb[i * 3 + c] / n) * (1 + lift), 0, 255); }
  }
  const UV = new Float32Array(D.length);
  for (let i = 0; i < D.length; i += 2) { UV[i] = clamp((D[i] - bx) / bw, 0.001, 0.999); UV[i + 1] = clamp((D[i + 1] - by) / bh, 0.001, 0.999); }
  return { P: Float32Array.from(P), UV, idx: Uint32Array.from(idx), rgb, wt, W: TW, H: TH };
}

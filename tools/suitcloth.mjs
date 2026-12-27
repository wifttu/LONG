// What the tools for the wardrobe's costumes share (remake_outfit.mjs, wrap_outfit.mjs): colours even to the eye, how
// far each dot of a picture is from others, and the net of a round part, thinned out where it is flat.

import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  mix = (a, b, t) => a + (b - a) * t;
export const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** [lightness, green-red, blue-yellow], even to the eye */
export function lab(c) {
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
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** where a picture on plain grey shows the figure */
export function maskOf({ data, w, h }, near = 14) {
  const bg = [data[24], data[25], data[26]],
    m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    m[i] = Math.max(Math.abs(data[i * 4] - bg[0]), Math.abs(data[i * 4 + 1] - bg[1]), Math.abs(data[i * 4 + 2] - bg[2])) > near ? 1 : 0;
  return m;
}
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len = (a) => Math.hypot(...a),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const median = (l) => {
  const s = [...l].sort((a, b) => a - b);
  return s[s.length >> 1];
};
/** For every dot the nearest one that is (1): its place and how far off it is. wide: the picture goes round; row: how much further off a row is than a column. */
export function nearest(is, w, h, { wide = false, row = 1 } = {}) {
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
/** ... and back: [red, green, blue], each 0 to 255 */
export const rgbOf = ([L, A, B]) => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3,
    m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3,
    s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => clamp(gam(Math.max(0, v)) * 255, 0, 255));
};

/**
 * The net of a part turned round an axis (a coat, a sleeve, a trouser leg), thinned out where it is flat, added to `to`.
 * P: { id, cols, rows }, a row with a `tone` (or `same`) belongs to what closes the part's end; pts, base: where the corners
 * are with and without what lies on the cloth; v: how far down in its room of the picture each row is; room: that room, in
 * dots of a W x H picture; tris: how many faces are to be left of its outside; step: every how many corners of its end stay;
 * relief: how much of the light falls on what lies on the cloth.
 */
export function net(to, P, { pts, base, v, room: [x0, y0, x1, y1], W, H, tris, step = 6, relief = 0.16, weights = [0.35, 0.35, 0.35, 0.4, 0.4] }) {
  const nR = P.rows.length,
    nC = P.cols;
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
  // (which way round its faces go: by the room they close in, seen from the part's own middle; its ends may be open)
  let vol = 0;
  const mid = [0, 1, 2].map((k) => p.reduce((s, x, i) => (i % 3 === k ? s + x : s), 0) / (p.length / 3));
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((i) => mid.map((m, k) => p[i * 3 + k] - m));
    vol += dot(a, cross(b, c));
  }
  if (vol < 0) for (let t = 0; t < I.length; t += 3) [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
  const n = normals(p, I, nR, NC),
    plain = normals(base.flatMap((row) => [...row, row[0]]).flat(), I, nR, NC); // (the light falls mostly on the round body, a little on what lies on it)
  for (let i = 0; i < n.length; i += 3) {
    const k = relief,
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
  for (let c = 0; c <= nC; c += step) lock[out * NC + c] = 1; // (its end stays round, or pointed)
  const outside = I.slice(0, out * nC * 6);
  const [thin0, err] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(outside),
    new Float32Array(p),
    3,
    at,
    5,
    weights,
    lock,
    tris * 3,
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
  to.ends[P.id] = (y0 + v[out] * (y1 - y0)) / H;
  const map = new Map(),
    g0 = to.pos.length / 3;
  for (const i of thin) {
    if (!map.has(i)) {
      map.set(i, g0 + map.size);
      to.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      to.nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
      to.uv.push(q[i * 2], q[i * 2 + 1]);
    }
    to.idx.push(map.get(i));
  }
  return { was: I.length / 3, is: thin.length / 3, corners: left.length - 1, off: err };
}
/** the ways out of a net of nR rows and NC columns (its first and last column are the same place) */
export function normals(p, I, nR, NC) {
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

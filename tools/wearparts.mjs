// Code-built parts joined to a generated original, and clean cuts through one (for tools/fit_wear.mjs).
import { labHex, rgbOf } from './wearcolour.mjs';

/** The parts' corners and triangles after the original's, their colours in rows under its picture: each row goes from the colour's deep shade to its light. */
export function paintParts(o, parts) {
  const W = o.tex.w, ROW = Math.max(8, Math.ceil(W / 64)), colours = [...new Set(parts.map((p) => p.c))], H = o.tex.h + ROW * colours.length, data = Buffer.alloc(W * H * 4, 255);
  o.tex.data.copy(data, 0, 0, W * o.tex.h * 4);
  colours.forEach((hex, n) => {
    const [L, a, b] = labHex(hex);
    for (let x = 0; x < W; x++) {
      const t = (x / (W - 1)) * 2 - 1, rgb = rgbOf(t < 0 ? [L + t * 0.17, a * (1 + t * -0.05), b * (1 + t * -0.05)] : [L + (Math.min(0.995, L + 0.09) - L) * t, a * (1 - t * 0.15), b * (1 - t * 0.15)]);
      for (let y = 0; y < ROW; y++) for (let k = 0; k < 3; k++) data[((o.tex.h + n * ROW + y) * W + x) * 4 + k] = Math.round(rgb[k]);
    }
  });
  const pos = [...o.P], uv = [], idx = [...o.idx];
  for (let i = 0; i < o.UV.length; i += 2) uv.push(o.UV[i], (o.UV[i + 1] * o.tex.h) / H);
  for (const { g, c, s } of parts) {
    const at = pos.length / 3, p = g.attributes.position, v = (o.tex.h + (colours.indexOf(c) + 0.5) * ROW) / H;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      const q = s ? (typeof s === 'function' ? s(p.getX(i), p.getY(i), p.getZ(i)) : s[i]) : 0.5;
      uv.push(0.01 + 0.98 * Math.min(1, Math.max(0, q)), v);
    }
    for (const i of g.index.array) idx.push(at + i);
  }
  return { P: Float32Array.from(pos), UV: Float32Array.from(uv), idx: Uint32Array.from(idx), tex: { data, w: W, h: H } };
}

/** What lies under a plane is cut off, along a clean line. plane: a place on it and the way up, [x, y, z] each. */
export function clip(o, { at, up }) {
  const { P, UV, idx } = o, l = Math.hypot(...up), n = up.map((v) => v / l), side = (i) => (P[i * 3] - at[0]) * n[0] + (P[i * 3 + 1] - at[1]) * n[1] + (P[i * 3 + 2] - at[2]) * n[2];
  const pos = [...P], uv = [...UV], out = [], mids = new Map();
  const mid = (a, b) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!mids.has(k)) {
      const [da, db] = [side(a), side(b)], f = da / (da - db);
      mids.set(k, pos.length / 3);
      for (let q = 0; q < 3; q++) pos.push(P[a * 3 + q] + (P[b * 3 + q] - P[a * 3 + q]) * f);
      for (let q = 0; q < 2; q++) uv.push(UV[a * 2 + q] + (UV[b * 2 + q] - UV[a * 2 + q]) * f);
    }
    return mids.get(k);
  };
  for (let t = 0; t < idx.length; t += 3) {
    let v = [idx[t], idx[t + 1], idx[t + 2]];
    const inside = v.map((i) => side(i) >= 0), c = inside.filter(Boolean).length;
    if (c === 3) out.push(...v);
    else if (c) {
      const lone = inside.findIndex((x) => x === (c === 1));
      v = [v[lone], v[(lone + 1) % 3], v[(lone + 2) % 3]];
      const [a, b] = [mid(v[0], v[1]), mid(v[0], v[2])];
      if (c === 1) out.push(v[0], a, b);
      else out.push(a, v[1], v[2], a, v[2], b);
    }
  }
  return { ...o, P: Float32Array.from(pos), UV: Float32Array.from(uv), idx: Uint32Array.from(out) };
}

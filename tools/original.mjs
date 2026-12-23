// Reading a generated original (1.5 million triangles) and looking up its colours by
// rays: shared by the tools that make a game model again from one.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Rays into the original: the triangles in boxes of four along a space-filling curve, the boxes in pairs, and so on up. */
export class Caster {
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

/** Fill what is missing (weight 0) from what is around it: averages at ever coarser sizes, then back down. */
export function fillIn(rgb, wt, w, h) {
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

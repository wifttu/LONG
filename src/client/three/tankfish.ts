// A live fish for the display tank, made 3D from its own painted item picture.
//
// The picture's outline is puffed up into a body: each point is as thick as the
// roundest part of the outline it sits in, so the middle is plump and the fins and
// tail stay thin, with the picture painted on both sides. The body is laid out
// straight along the fish's own line (eels are drawn coiled and get uncoiled), so a
// travelling wave can bend it as it swims: a fish beats its tail, an eel ripples its
// whole length, a ray waves its wings. A crab or an axolotl is drawn from the front:
// it keeps facing the glass and potters about on the sand.

import * as THREE from 'three';

type Mode = 'fish' | 'eel' | 'ray' | 'front';

interface Spec {
  mode: Mode;
  /** the fish's line in its 128px picture, nose first; left out, it is worked out from the outline */
  line?: number[][];
  /** length in the tank (world units; the water is 0.84 wide, 0.42 deep) — a front-drawn one: its width */
  len: number;
  /** how round the body is across (1: as thick as it is tall) */
  round: number;
  /** along a bent line: how far out to each side of it the body may reach (picture pixels) */
  reach?: number;
  /** its picture glows: the pale, strongly tinted haze joined to the outside is no part of it */
  halo?: boolean;
  /** a soft light of its own */
  glow?: number;
}

// eels are drawn coiled in an S: their line through the picture, nose first
const S_LINE = [[6.5, 109.5], [24.2, 95.6], [32.3, 90.6], [40.5, 85.8], [49.3, 82.1], [58.6, 80.2], [68.1, 79.4], [77.7, 78.8], [87.0, 76.9], [96.2, 74.6], [102.9, 68.2], [103.8, 58.8], [100.4, 49.9], [92.7, 44.6], [83.5, 42.2], [74.0, 41.0], [64.5, 40.0], [56.1, 36.4], [57.2, 27.5], [64.7, 21.9], [74.1, 20.3], [83.6, 19.8], [93.1, 20.6], [108.4, 22.9]];
const EELS: Record<string, number[][]> = {
  eel: S_LINE,
  oarfish: S_LINE,
  loach: [[9.9, 112.2], [19.7, 98.6], [27.9, 93.5], [36.1, 88.1], [44.8, 83.7], [54.1, 81.0], [63.7, 80.0], [73.4, 79.0], [83.0, 77.4], [92.6, 75.7], [101.1, 71.3], [104.1, 62.2], [101.8, 52.8], [95.2, 45.9], [86.0, 42.9], [76.4, 41.2], [66.7, 40.2], [57.3, 38.2], [55.3, 29.7], [62.0, 23.0], [71.5, 20.8], [81.2, 20.0], [90.8, 21.0], [108.4, 23.3]],
};
// the swordfish is drawn leaping, its body arched down to the tail: its line, bill first
const SWORD_LINE = [[2, 22], [16, 31], [30, 40], [44, 47], [58, 52], [72, 55], [86, 59], [98, 64], [106, 72], [110, 82], [108, 92], [102, 100], [95, 108], [89, 116]];
const BIG = new Set(['tuna', 'swordfish', 'salmon_shark', 'greenland_shark']);

function specOf(id: string): Spec {
  if (EELS[id]) return { mode: 'eel', line: EELS[id], len: 0.4, round: 0.8, reach: 24 };
  // a ray lies flat: its line runs from the front of the disc back to where the tail starts
  if (id === 'stingray') return { mode: 'ray', line: [[18, 112], [88, 56]], len: 0.3, round: 0.32 };
  if (id === 'cave_crab') return { mode: 'front', len: 0.2, round: 0.5 };
  if (id === 'axolotl') return { mode: 'front', len: 0.21, round: 0.65 };
  if (id === 'swordfish') return { mode: 'fish', line: SWORD_LINE, len: 0.32, round: 0.5, reach: 40 };
  // the misty grouper's picture glows: the fish is only what is inside the glow, and it gives off a little light
  if (id === 'misty_grouper') return { mode: 'fish', len: 0.27, round: 0.5, halo: true, glow: 0x8a5cd6 };
  return { mode: 'fish', len: BIG.has(id) ? 0.3 : 0.27, round: 0.5 };
}

// ---------------------------------------------------------------- the body, from the picture
const N = 128;

/** Distance from each pixel inside the outline to the nearest pixel outside it (exact, two passes). */
function distanceInside(inside: Uint8Array): Float32Array {
  const grid = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) grid[i] = inside[i] ? 1e9 : 0;
  const f = new Float64Array(N);
  const d = new Float64Array(N);
  const z = new Float64Array(N + 1);
  const v = new Int32Array(N);
  const pass = (at: (q: number) => number) => {
    for (let q = 0; q < N; q++) f[q] = grid[at(q)];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < N; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < N; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
    for (let q = 0; q < N; q++) grid[at(q)] = d[q];
  };
  for (let x = 0; x < N; x++) pass((q) => q * N + x);
  for (let y = 0; y < N; y++) pass((q) => y * N + q);
  const out = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) out[i] = inside[i] ? Math.sqrt(grid[i]) - 0.5 : 0;
  return out;
}

/**
 * Half the thickness at each pixel: a point lies in round parts of the outline (the
 * biggest circle that fits there and covers it); across that circle the body is a
 * rounded lens, so it is thick in the middle and comes to a soft edge.
 */
function thicknessMap(inside: Uint8Array, dist: Float32Array): Float32Array {
  const wide = new Float32Array(dist);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      const r = dist[i];
      if (r < 1) continue;
      // only the middle line of each part (a pixel no nearer the edge than its neighbours) paints its circle
      let ridge = true;
      for (let dy = -1; dy <= 1 && ridge; dy++) for (let dx = -1; dx <= 1; dx++) if (dist[i + dy * N + dx] > r + 0.3) ridge = false;
      if (!ridge) continue;
      const R = Math.ceil(r);
      for (let yy = Math.max(0, y - R); yy <= Math.min(N - 1, y + R); yy++) {
        for (let xx = Math.max(0, x - R); xx <= Math.min(N - 1, x + R); xx++) {
          const j = yy * N + xx;
          if (inside[j] && (xx - x) ** 2 + (yy - y) ** 2 <= r * r && wide[j] < r) wide[j] = r;
        }
      }
    }
  }
  let h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (!inside[i]) continue;
    const a = Math.max(wide[i], dist[i]);
    const d = Math.min(dist[i], a);
    h[i] = Math.sqrt(Math.max(0, d * (2 * a - d)));
  }
  // smooth it twice so the grid never shows
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float32Array(N * N);
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        const i = y * N + x;
        if (!inside[i]) continue;
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += h[i + dy * N + dx];
        o[i] = s / 9;
      }
    }
    h = o;
  }
  return h;
}

/** Bilinear look-up of a map at picture point (x, y). */
function sample(m: Float32Array, x: number, y: number): number {
  if (x < 0 || y < 0 || x > N - 1.001 || y > N - 1.001) return 0;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * N + x0;
  return (m[i] * (1 - fx) + m[i + 1] * fx) * (1 - fy) + (m[i + N] * (1 - fx) + m[i + N + 1] * fx) * fy;
}

/**
 * A line through the picture, resampled evenly and eased round its sharpest corners
 * (`ease` points each way): points, directions and the length along it.
 */
function resample(line: number[][], n: number, ease = 0) {
  const seg = [0];
  for (let i = 1; i < line.length; i++) seg.push(seg[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = seg[seg.length - 1];
  let pts: { x: number; y: number; dx: number; dy: number }[] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const t = (k / n) * total;
    while (j < line.length - 2 && seg[j + 1] < t) j++;
    const f = (t - seg[j]) / Math.max(1e-6, seg[j + 1] - seg[j]);
    const x = line[j][0] + (line[j + 1][0] - line[j][0]) * f;
    const y = line[j][1] + (line[j + 1][1] - line[j][1]) * f;
    pts.push({ x, y, dx: 0, dy: 0 });
  }
  if (ease > 0) {
    pts = pts.map((p, k) => {
      const r = Math.min(ease, k, n - k);
      let x = 0, y = 0;
      for (let q = k - r; q <= k + r; q++) { x += pts[q].x; y += pts[q].y; }
      return { x: x / (2 * r + 1), y: y / (2 * r + 1), dx: 0, dy: 0 };
    });
  }
  for (let k = 0; k <= n; k++) {
    const a = pts[Math.max(0, k - 2)];
    const b = pts[Math.min(n, k + 2)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    pts[k].dx = (b.x - a.x) / l;
    pts[k].dy = (b.y - a.y) / l;
  }
  return { pts, total };
}

/**
 * How sharply the line bends at each point, towards its +w side (1 / the radius; less
 * than 0 when it bends the other way). Looking further than the radius into a bend
 * would fold the body back over itself.
 */
function bends(pts: { dx: number; dy: number }[], step: number): Float32Array {
  const n = pts.length - 1;
  const out = new Float32Array(n + 1);
  for (let k = 0; k <= n; k++) {
    const a = pts[Math.max(0, k - 2)], b = pts[Math.min(n, k + 2)];
    const ds = (Math.min(n, k + 2) - Math.max(0, k - 2)) * step;
    // the turn of the direction, measured along this point's +w side (dy, -dx)
    out[k] = ((b.dx - a.dx) * pts[k].dy - (b.dy - a.dy) * pts[k].dx) / ds;
  }
  return out;
}

/** Evens out a run of widths: a running median (drops one-off spikes), then a running mean `ease` each way. */
function smoothRun(v: Float32Array, ease = 3) {
  const n = v.length;
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const win: number[] = [];
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) win.push(v[j]);
    win.sort((x, y) => x - y);
    m[i] = win[win.length >> 1];
  }
  for (let i = 0; i < n; i++) {
    let sum = 0, c = 0;
    for (let j = Math.max(0, i - ease); j <= Math.min(n - 1, i + ease); j++) { sum += m[j]; c++; }
    v[i] = sum / c;
  }
}

/**
 * The picture as a texture whose see-through parts carry the colour of the fish beside
 * them, so a cut edge never shows a dark rim (and a body built a little wider than the
 * picture, an eel's, finds its own colour there). `solid`: no see-through at all.
 */
function paintTexture(px: Uint8ClampedArray, alpha: Float32Array, solid: boolean): THREE.DataTexture {
  const col = new Float32Array(N * N * 3);
  const known = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (alpha[i] < 0.5) continue;
    known[i] = 1;
    for (let c = 0; c < 3; c++) col[i * 3 + c] = px[i * 4 + c];
  }
  // grow the colours outwards a ring at a time
  for (let ring = 0; ring < 12; ring++) {
    const grew: number[] = [];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (known[i]) continue;
        let n = 0, r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
            const j = yy * N + xx;
            if (!known[j]) continue;
            n++;
            r += col[j * 3];
            g += col[j * 3 + 1];
            b += col[j * 3 + 2];
          }
        }
        if (!n) continue;
        col[i * 3] = r / n;
        col[i * 3 + 1] = g / n;
        col[i * 3 + 2] = b / n;
        grew.push(i);
      }
    }
    if (!grew.length) break;
    for (const i of grew) known[i] = 1;
  }
  // rows bottom up, as a data texture lies
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const o = ((N - 1 - y) * N + x) * 4;
      data[o] = col[i * 3];
      data[o + 1] = col[i * 3 + 1];
      data[o + 2] = col[i * 3 + 2];
      data[o + 3] = solid ? 255 : Math.round(alpha[i] * 255);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

export interface FishBody {
  geo: THREE.BufferGeometry;
  tex: THREE.Texture;
  spec: Spec;
  /** the body's extent in its own space (for keeping it inside the glass and on the sand) */
  box: THREE.Box3;
}

const bodies = new Map<string, FishBody>();

/** The 3D body of a fish from its picture: cell `index` of the icon sheet `img`. */
export function fishBody(id: string, img: HTMLImageElement, index: number, cols: number, cell: number): FishBody {
  const have = bodies.get(id);
  if (have) return have;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, (index % cols) * cell, Math.floor(index / cols) * cell, cell, cell, 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data;
  const spec = specOf(id);
  // how solid each pixel is (the fish is what is more than half)
  const alpha = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) alpha[i] = px[i * 4 + 3] / 255;
  if (spec.halo) {
    // the glow round it: pale, strongly tinted pixels reached from the outside
    const glowy = (i: number) => {
      const r = px[i * 4] / 255, gg = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
      const hi = Math.max(r, gg, b), lo = Math.min(r, gg, b);
      const l = (hi + lo) / 2;
      const sat = hi === lo ? 0 : (hi - lo) / (l > 0.5 ? 2 - hi - lo : hi + lo);
      return l > 0.7 && sat > 0.4;
    };
    const out = new Uint8Array(N * N);
    const todo: number[] = [];
    for (let i = 0; i < N * N; i++) if (alpha[i] < 0.5) { out[i] = 1; todo.push(i); }
    while (todo.length) {
      const i = todo.pop()!;
      const x = i % N, y = (i / N) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
        if (j < 0 || out[j] || !glowy(j)) continue;
        out[j] = 1;
        todo.push(j);
      }
    }
    for (let i = 0; i < N * N; i++) if (out[i]) alpha[i] *= 0.4;
    // and the specks of it left on their own
    const seen = new Uint8Array(N * N);
    for (let i0 = 0; i0 < N * N; i0++) {
      if (seen[i0] || alpha[i0] <= 0.5) continue;
      const part = [i0];
      seen[i0] = 1;
      for (let q = 0; q < part.length; q++) {
        const i = part[q], x = i % N, y = (i / N) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
          if (j < 0 || seen[j] || alpha[j] <= 0.5) continue;
          seen[j] = 1;
          part.push(j);
        }
      }
      if (part.length < 60) for (const i of part) alpha[i] *= 0.4;
    }
  }
  const inside = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) inside[i] = alpha[i] > 0.5 ? 1 : 0;
  const dist = distanceInside(inside);
  const thick = thicknessMap(inside, dist);

  // the grid of points the body is made of: where each looks in the picture, its place
  // along the body (s) and across it (w, picture pixels), how solid it is (a), half its
  // thickness (h, picture pixels), and whether it is shown at all (v: 0 where the picture
  // there belongs to another part of the fish)
  type Pt = { px: number; py: number; s: number; w: number; a: number; h: number; v: number };
  const grid: Pt[][] = [];
  let lenPx = 1;
  let wMax = 1;
  if (spec.mode === 'front') {
    // drawn from the front: the picture as it is, on a 2px grid
    let x0 = N, x1 = 0;
    for (let i = 0; i < N * N; i++) if (inside[i]) { x0 = Math.min(x0, i % N); x1 = Math.max(x1, i % N); }
    lenPx = Math.max(1, x1 - x0);
    for (let i = 0; i <= 64; i++) {
      const col: Pt[] = [];
      for (let j = 0; j <= 64; j++) col.push({ px: i * 2, py: j * 2, s: 0, w: 0, a: sample(alpha, i * 2, j * 2), h: sample(thick, i * 2, j * 2), v: 1 });
      grid.push(col);
    }
  } else if (spec.mode === 'eel') {
    // uncoil it: walk along its line, measure how far the body reaches to each side, and
    // build a smooth round body to that outline, painted from the picture
    const NS = 120;
    const NW = 16;
    const W = spec.reach ?? 24;
    const { pts, total } = resample(spec.line!, NS, 3);
    const bend = bends(pts, total / NS);
    lenPx = total;
    const up = new Float32Array(NS + 1);
    const dn = new Float32Array(NS + 1);
    for (let k = 0; k <= NS; k++) {
      const p = pts[k];
      const at = (w: number) => sample(alpha, p.x + p.dy * w, p.y - p.dx * w);
      if (at(0) <= 0.5) continue;
      // no further into a bend than its middle
      const far = (side: number) => (bend[k] * side > 0 ? Math.min(W, 0.9 / Math.abs(bend[k])) : W);
      const fu = far(1), fd = far(-1);
      for (let w = 0.5; w <= fu && at(w) > 0.5; w += 0.5) up[k] = w + 0.5;
      for (let w = 0.5; w <= fd && at(-w) > 0.5; w += 0.5) dn[k] = w + 0.5;
    }
    smoothRun(up, 7);
    smoothRun(dn, 7);
    for (let k = 0; k <= NS; k++) wMax = Math.max(wMax, up[k], dn[k]);
    for (let k = 0; k <= NS; k++) {
      const p = pts[k];
      const col: Pt[] = [];
      for (let j = 0; j <= NW; j++) {
        const w = -dn[k] + ((up[k] + dn[k]) * j) / NW;
        const h = Math.sqrt(Math.max(0, (up[k] - w) * (w + dn[k])));
        col.push({ px: p.x + p.dy * w, py: p.y - p.dx * w, s: k / NS, w, a: 1, h, v: 1 });
      }
      grid.push(col);
    }
  } else if (spec.line && spec.line.length > 2) {
    // a fish drawn bent: walk along its line and look straight out to each side; what
    // belongs to it is what joins its line through the picture
    const NS = 120;
    const W = spec.reach ?? 30;
    const NW = Math.ceil((2 * W) / 1.4);
    const { pts, total } = resample(spec.line, NS, 2);
    const bend = bends(pts, total / NS);
    lenPx = total;
    wMax = W;
    // how solid the picture is at each point (-1: too far into a bend, where it would fold back over itself)
    const at = new Float32Array((NS + 1) * (NW + 1));
    for (let k = 0; k <= NS; k++) {
      for (let j = 0; j <= NW; j++) {
        const w = -W + (2 * W * j) / NW;
        at[k * (NW + 1) + j] = w * bend[k] > 0 && Math.abs(w * bend[k]) > 0.9 ? -1 : sample(alpha, pts[k].x + pts[k].dy * w, pts[k].y - pts[k].dx * w);
      }
    }
    const own = new Uint8Array((NS + 1) * (NW + 1));
    const todo: number[] = [];
    const mid = Math.round(NW / 2);
    for (let k = 0; k <= NS; k++) todo.push(k * (NW + 1) + mid);
    while (todo.length) {
      const q = todo.pop()!;
      if (own[q] || at[q] <= 0.5) continue;
      own[q] = 1;
      const k = Math.floor(q / (NW + 1)), j = q % (NW + 1);
      if (k > 0) todo.push(q - (NW + 1));
      if (k < NS) todo.push(q + (NW + 1));
      if (j > 0) todo.push(q - 1);
      if (j < NW) todo.push(q + 1);
    }
    for (let k = 0; k <= NS; k++) {
      const p = pts[k];
      const col: Pt[] = [];
      for (let j = 0; j <= NW; j++) {
        const q = k * (NW + 1) + j;
        const w = -W + (2 * W * j) / NW;
        const x = p.x + p.dy * w, y = p.y - p.dx * w;
        col.push({ px: x, py: y, s: k / NS, w, a: own[q] ? at[q] : 0, h: own[q] ? sample(thick, x, y) : 0, v: own[q] || (at[q] >= 0 && at[q] <= 0.5) ? 1 : 0 });
      }
      grid.push(col);
    }
  } else {
    // a straight fish: along its own line, from the nose back to the tip of the tail
    let ux: number, uy: number, cx: number, cy: number;
    if (spec.line) {
      const [a, b] = spec.line;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      ux = (b[0] - a[0]) / l;
      uy = (b[1] - a[1]) / l;
      cx = a[0];
      cy = a[1];
    } else {
      // the body's main line, weighting the plump middle over the fins; the nose is on the left
      let sw = 0, mx = 0, my = 0;
      for (let i = 0; i < N * N; i++) if (inside[i]) { const w = dist[i] ** 2; sw += w; mx += w * (i % N); my += w * ((i / N) | 0); }
      mx /= sw;
      my /= sw;
      let sxx = 0, sxy = 0, syy = 0;
      for (let i = 0; i < N * N; i++) {
        if (!inside[i]) continue;
        const w = dist[i] ** 2, x = (i % N) - mx, y = ((i / N) | 0) - my;
        sxx += w * x * x;
        sxy += w * x * y;
        syy += w * y * y;
      }
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      ux = Math.cos(ang);
      uy = Math.sin(ang);
      if (ux < 0) { ux = -ux; uy = -uy; }
      cx = mx;
      cy = my;
    }
    // up across the body (towards the back of the fish, up in the picture)
    const vx = uy, vy = -ux;
    let t0 = 1e9, t1 = -1e9, w0 = 1e9, w1 = -1e9;
    for (let i = 0; i < N * N; i++) {
      if (!inside[i]) continue;
      const x = (i % N) - cx, y = ((i / N) | 0) - cy;
      const t = x * ux + y * uy, w = x * vx + y * vy;
      t0 = Math.min(t0, t); t1 = Math.max(t1, t);
      w0 = Math.min(w0, w); w1 = Math.max(w1, w);
    }
    t0 -= 1.5; t1 += 1.5; w0 -= 2; w1 += 2;
    lenPx = t1 - t0;
    wMax = Math.max(-w0, w1);
    const NS = 72;
    const NW = Math.max(12, Math.ceil((w1 - w0) / 1.6));
    for (let i = 0; i <= NS; i++) {
      const t = t0 + ((t1 - t0) * i) / NS;
      const col: Pt[] = [];
      for (let j = 0; j <= NW; j++) {
        const w = w0 + ((w1 - w0) * j) / NW;
        const x = cx + ux * t + vx * w, y = cy + uy * t + vy * w;
        col.push({ px: x, py: y, s: i / NS, w, a: sample(alpha, x, y), h: sample(thick, x, y), v: 1 });
      }
      grid.push(col);
    }
  }

  // vertices: one face of the body, then the other
  const k = spec.len / lenPx; // picture pixels to world
  const ni = grid.length, nj = grid[0].length;
  const nv = ni * nj;
  const pos = new Float32Array(nv * 2 * 3);
  const uv = new Float32Array(nv * 2 * 2);
  const aS = new Float32Array(nv * 2);
  const aW = new Float32Array(nv * 2);
  const aV = new Float32Array(nv * 2);
  let fx0 = N, fy0 = N, fx1 = 0, fy1 = 0;
  if (spec.mode === 'front') for (let i = 0; i < N * N; i++) if (inside[i]) { fx0 = Math.min(fx0, i % N); fx1 = Math.max(fx1, i % N); fy0 = Math.min(fy0, (i / N) | 0); fy1 = Math.max(fy1, (i / N) | 0); }
  const fcx = (fx0 + fx1) / 2, fcy = (fy0 + fy1) / 2;
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const p = grid[i][j];
      const n = i * nj + j;
      const h = p.h * k * spec.round;
      for (let side = 0; side < 2; side++) {
        const m = n + side * nv;
        const z = side ? -h : h;
        let X: number, Y: number, Z: number;
        if (spec.mode === 'front') {
          X = (p.px - fcx) * k;
          Y = -(p.py - fcy) * k;
          Z = z;
        } else if (spec.mode === 'ray') {
          X = (0.5 - p.s) * spec.len;
          Y = z;
          Z = p.w * k;
        } else {
          X = (0.5 - p.s) * spec.len;
          Y = p.w * k;
          Z = z;
        }
        pos[m * 3] = X;
        pos[m * 3 + 1] = Y;
        pos[m * 3 + 2] = Z;
        // texel middles: pixel x spans x-0.5..x+0.5 of the picture's coordinates
        uv[m * 2] = (p.px + 0.5) / N;
        uv[m * 2 + 1] = 1 - (p.py + 0.5) / N;
        aS[m] = p.s;
        aW[m] = p.w / wMax;
        aV[m] = p.v;
      }
    }
  }
  // the faces: only cells that touch the fish (its own edge is cut exactly by the picture's alpha)
  const idx: number[] = [];
  // the grid runs nose to tail (-x) and up across the body: facing out along +z (+y for a ray) takes the other turn
  const flip = spec.mode !== 'ray';
  const solid = spec.mode === 'eel';
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < nj - 1; j++) {
      const q00 = i * nj + j, q10 = (i + 1) * nj + j, q01 = i * nj + j + 1, q11 = (i + 1) * nj + j + 1;
      const c = [grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]];
      if (!solid && Math.max(c[0].a, c[1].a, c[2].a, c[3].a) < 0.05) continue;
      for (let side = 0; side < 2; side++) {
        const b = side * nv;
        const f = flip !== (side === 1);
        if (!f) idx.push(q00 + b, q10 + b, q11 + b, q00 + b, q11 + b, q01 + b);
        else idx.push(q00 + b, q11 + b, q10 + b, q00 + b, q01 + b, q11 + b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
  geo.setAttribute('aW', new THREE.BufferAttribute(aW, 1));
  geo.setAttribute('aV', new THREE.BufferAttribute(aV, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // the box of what is actually drawn
  const box = new THREE.Box3();
  const tmp = new THREE.Vector3();
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      if (grid[i][j].a < 0.5) continue;
      const n = i * nj + j;
      for (let side = 0; side < 2; side++) box.expandByPoint(tmp.fromArray(pos, (n + side * nv) * 3));
    }
  }
  const tex = paintTexture(px, alpha, solid);
  const body = { geo, tex, spec, box };
  bodies.set(id, body);
  return body;
}

// ---------------------------------------------------------------- swimming
const WAVE: Record<Mode, string> = {
  // a fish beats its tail: the wave grows towards the tail, and the body curves into a turn
  fish: /* glsl */ `
    float env = uEnv + (1.0 - uEnv) * smoothstep(0.05, 1.0, aS);
    float bendAt = aS - 0.3;
    transformed.z += (sin(uPhase - aS * uK) * uAmp * env + uBend * bendAt * abs(bendAt)) * uLen;`,
  // an eel ripples its whole length
  eel: /* glsl */ `
    float env = uEnv + (1.0 - uEnv) * aS;
    float bendAt = aS - 0.3;
    transformed.z += (sin(uPhase - aS * uK) * uAmp * env + uBend * bendAt * abs(bendAt)) * uLen;`,
  // a ray waves its wings, front to back
  ray: /* glsl */ `
    transformed.y += sin(uPhase - aS * uK) * uAmp * uLen * pow(abs(aW), 1.6);`,
  front: '',
};

function fishMaterial(body: FishBody, u: Record<string, THREE.IUniform>): THREE.MeshLambertMaterial {
  const solid = body.spec.mode === 'eel';
  const m = new THREE.MeshLambertMaterial({ map: body.tex, alphaTest: solid ? 0 : 0.5 });
  if (body.spec.glow !== undefined) {
    m.emissive.setHex(body.spec.glow);
    m.emissiveIntensity = 0.35;
  }
  const mode = body.spec.mode;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aS;\nattribute float aW;\nattribute float aV;\nvarying float vV;\nuniform float uPhase, uAmp, uBend, uK, uLen, uEnv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvV = aV;' + WAVE[mode]);
    // where the picture belongs to another part of the fish, it is not shown
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vV;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vV;');
  };
  m.customProgramCacheKey = () => 'tankfish-' + mode + (solid ? '-solid' : '');
  return m;
}

/** The water inside the tank, in the tank's own space (it faces +z). */
const WATER = { x: 0.42, y0: 0.64, y1: 1.06, z: 0.21 };

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * One fish swimming about a tank. Its body comes once the icon sheet is in
 * (`build`); `update` moves it every frame the tank is on screen.
 */
export class TankFish {
  readonly obj = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private mat: THREE.MeshLambertMaterial | null = null;
  private spec: Spec;
  private u = { uPhase: { value: 0 }, uAmp: { value: 0.05 }, uBend: { value: 0 }, uK: { value: 5 }, uLen: { value: 0.27 }, uEnv: { value: 0.1 } };
  private rnd: () => number;
  private pos = new THREE.Vector3();
  private target = new THREE.Vector3();
  private yaw = 0;
  private yawRate = 0;
  private pitch = 0;
  private speed = 0;
  private want = 0.08;
  private t = 0;
  private until = 0;
  private resting = false;
  // the room it has: where its middle may go
  private lo = new THREE.Vector3();
  private hi = new THREE.Vector3();
  private sway = 0;
  /** half its length (its reach when it noses up or down) */
  private half = 0.1;

  constructor(readonly id: string, seed: number) {
    this.spec = specOf(id);
    this.rnd = rng(seed * 7919 + 13);
    this.u.uLen.value = this.spec.len;
    const m = this.spec.mode;
    this.u.uK.value = m === 'eel' ? Math.PI * 2 * 1.15 : m === 'ray' ? Math.PI * 2 * 0.55 : Math.PI * 2 * 0.8;
    this.u.uEnv.value = m === 'eel' ? 0.45 : 0.08;
    this.yaw = this.rnd() < 0.5 ? 0 : Math.PI;
    this.obj.rotation.order = 'YZX';
  }

  /** Make the body (once the icon sheet has loaded). */
  build(img: HTMLImageElement, index: number, cols: number, cell: number) {
    if (this.mesh) return;
    const body = fishBody(this.id, img, index, cols, cell);
    this.mat = fishMaterial(body, this.u);
    this.mesh = new THREE.Mesh(body.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.obj.add(this.mesh);
    // room to swim: the water less the fish's own reach (it turns in the depth of the tank)
    const b = body.box;
    const half = Math.max(-b.min.x, b.max.x);
    this.half = half;
    if (this.spec.mode === 'front') {
      this.lo.set(-WATER.x + half + 0.03, WATER.y0 - b.min.y + 0.004, -0.08);
      this.hi.set(WATER.x - half - 0.03, WATER.y0 - b.min.y + (this.id === 'axolotl' ? 0.16 : 0.004), 0.05);
    } else {
      const up = this.spec.mode === 'ray' ? Math.max(b.max.y, -b.min.y) : Math.max(b.max.y, -b.min.y);
      const turnZ = Math.max(0, WATER.z - half * 0.92 - 0.01);
      this.lo.set(-WATER.x + half + 0.02, WATER.y0 + up + 0.025, -turnZ);
      this.hi.set(WATER.x - half - 0.02, WATER.y1 - up - 0.03, turnZ);
      if (this.spec.mode === 'ray') this.hi.y = Math.min(this.hi.y, this.lo.y + 0.1);
      if (this.hi.y < this.lo.y) this.hi.y = this.lo.y;
    }
    this.pos.set(this.lo.x + (this.hi.x - this.lo.x) * this.rnd(), (this.lo.y + this.hi.y) / 2, 0);
    this.pick();
    this.update(0);
  }

  private pick() {
    const r = this.rnd;
    const lo = this.lo, hi = this.hi;
    this.resting = !this.resting && r() < (this.spec.mode === 'front' ? 0.45 : 0.2);
    if (this.resting) {
      this.target.copy(this.pos);
      this.until = this.t + 1.2 + r() * 2.4;
      return;
    }
    // mostly a long swim across to the far side
    let x = lo.x + (hi.x - lo.x) * r();
    if (Math.abs(x - this.pos.x) < (hi.x - lo.x) * 0.45) x = this.pos.x > (lo.x + hi.x) / 2 ? lo.x + (hi.x - lo.x) * r() * 0.35 : hi.x - (hi.x - lo.x) * r() * 0.35;
    this.target.set(x, lo.y + (hi.y - lo.y) * r(), lo.z + (hi.z - lo.z) * r());
    const m = this.spec.mode;
    const cruise = m === 'front' ? 0.035 + r() * 0.025 : m === 'ray' ? 0.05 + r() * 0.03 : m === 'eel' ? 0.06 + r() * 0.04 : 0.06 + r() * 0.06;
    this.want = m === 'fish' && r() < 0.12 ? 0.2 : cruise; // now and then a dart
    this.until = this.t + 7;
  }

  update(dt: number) {
    if (!this.mesh) return;
    this.t += dt;
    if (this.spec.mode === 'front') return this.potter(dt);
    const p = this.pos;
    const dx = this.target.x - p.x, dy = this.target.y - p.y, dz = this.target.z - p.z;
    const flat = Math.hypot(dx, dz);
    if (this.t > this.until || (!this.resting && Math.hypot(flat, dy) < 0.03)) this.pick();
    // turn towards where it is going (a fish noses forward: +x of its body)
    let turn = 0;
    if (!this.resting && flat > 0.01) {
      const d = wrap(Math.atan2(-dz, dx) - this.yaw);
      const max = (this.spec.mode === 'eel' ? 1.8 : this.spec.mode === 'ray' ? 1.2 : 2.6) * dt;
      turn = Math.max(-max, Math.min(max, d));
      this.yaw = wrap(this.yaw + turn);
    }
    this.yawRate += ((dt > 0 ? turn / dt : 0) - this.yawRate) * Math.min(1, dt * 6);
    const wantPitch = this.resting ? 0 : Math.max(-0.3, Math.min(0.3, Math.atan2(dy, Math.max(0.05, flat)) * 0.8));
    this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 2);
    // speed: easing off to turn and to arrive, all but still at rest
    const facing = Math.cos(wrap(Math.atan2(-dz, dx) - this.yaw));
    const v = this.resting ? 0.006 : this.want * Math.max(0.25, facing) * Math.min(1, 0.3 + flat / 0.1);
    this.speed += (v - this.speed) * Math.min(1, dt * (v > this.speed ? 1.6 : 2.4));
    const c = Math.cos(this.pitch);
    p.x += Math.cos(this.yaw) * c * this.speed * dt;
    p.z += -Math.sin(this.yaw) * c * this.speed * dt;
    p.y += Math.sin(this.pitch) * this.speed * dt;
    const before = p.clone();
    p.clamp(this.lo, this.hi);
    // nosing up or down, its head or tail reaches further: keep that in the water too
    const tip = this.half * Math.abs(Math.sin(this.pitch));
    p.y = Math.max(this.lo.y + tip, Math.min(this.hi.y - tip, p.y));
    if (p.distanceToSquared(before) > 1e-8 && !this.resting && this.t > this.until - 6.5) this.pick();
    // the wave along the body
    const bl = this.speed / this.spec.len; // body lengths a second
    const m = this.spec.mode;
    const freq = m === 'ray' ? 0.55 + bl * 0.8 : m === 'eel' ? 0.8 + bl * 1.6 : 1.1 + bl * 2.6;
    this.u.uPhase.value = (this.u.uPhase.value + dt * Math.PI * 2 * freq) % (Math.PI * 200);
    const amp = m === 'ray' ? 0.1 + bl * 0.05 : m === 'eel' ? 0.05 + Math.min(0.04, bl * 0.08) : 0.03 + Math.min(0.07, bl * 0.11);
    this.u.uAmp.value += (amp + Math.min(0.04, Math.abs(this.yawRate) * 0.012) - this.u.uAmp.value) * Math.min(1, dt * 3);
    const bend = Math.max(-0.7, Math.min(0.7, this.yawRate * (m === 'eel' ? 0.3 : 0.2)));
    this.u.uBend.value += (bend - this.u.uBend.value) * Math.min(1, dt * 5);
    // a ray banks a little into its turns
    const roll = m === 'ray' ? -this.yawRate * 0.08 : 0;
    this.obj.position.copy(p);
    if (m === 'fish' || m === 'eel') this.obj.position.y += Math.sin(this.t * 1.7 + this.id.length) * 0.004;
    this.obj.rotation.set(roll, this.yaw, this.pitch);
  }

  /** A crab or an axolotl: sideways along the sand, facing the glass, with rests. */
  private potter(dt: number) {
    const p = this.pos;
    if (this.t > this.until) this.pick();
    const dx = this.target.x - p.x;
    const walking = !this.resting && Math.abs(dx) > 0.005;
    const v = walking ? Math.sign(dx) * Math.min(this.want, Math.abs(dx) * 3) : 0;
    this.speed += (v - this.speed) * Math.min(1, dt * 4);
    p.x += this.speed * dt;
    const axo = this.id === 'axolotl';
    if (axo) p.y += (this.target.y - p.y) * Math.min(1, dt * 0.8);
    p.z += (this.target.z - p.z) * Math.min(1, dt * 0.8);
    p.clamp(this.lo, this.hi);
    const moving = Math.abs(this.speed) > 0.008;
    this.sway += dt * (moving ? 14 : 1.2);
    const bob = axo ? Math.sin(this.t * 1.4) * 0.006 : moving ? Math.abs(Math.sin(this.sway)) * 0.005 : 0;
    this.obj.position.set(p.x, p.y + bob, p.z);
    // a little sway, mostly facing the glass; a turn towards the way it goes
    const lean = Math.max(-0.3, Math.min(0.3, this.speed * (axo ? 6 : 3)));
    this.obj.rotation.set(0, lean + Math.sin(this.t * 0.6 + this.id.length) * 0.12, moving ? Math.sin(this.sway) * 0.04 : 0);
  }

  dispose() {
    this.mat?.dispose();
  }
}

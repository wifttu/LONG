// Re-makes the game's greenhouse from its generated original.
//
//   node tools/remake_greenhouse.mjs <original.glb> <out.glb> [picture.png]
//
// The original's glass was a white picture on closed walls, and its bars were bent.
// The bars, the floor and the planters are laid out again, straight, at the places and
// sizes they have in the original and in its paint. The bushes are the original's own
// (its clean inner side and a mirror image of it). The panes are really see-through:
// a second mesh with corner colours, drawn by `Model.glass` in models.ts.

import { Caster } from './original.mjs';
import { bake, corners, lap, read, shrink, unwrap, weldPlaces, write } from './remake.mjs';

const [src, out, png] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/remake_greenhouse.mjs <original.glb> <out.glb> [picture.png]');
  process.exit(1);
}
/** the picture's dots along one tile, and the triangles of one side of a bush */
const DOTS = 120,
  BUSH = 1500;
const o = await read(src, 2.4),
  caster = new Caster(o);
lap('read');
const sub = (a, b) => a.map((v, k) => v - b[k]),
  add = (a, b) => a.map((v, k) => v + b[k]),
  mul = (a, s) => a.map((v) => v * s),
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len = (a) => Math.hypot(...a),
  unit = (a) => mul(a, 1 / (len(a) || 1)),
  X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// ---- patches of the picture: flat pieces laid out far away, each painted from a place on the original
const ref = { pos: [], nor: [], idx: [] },
  patches = [];
/** a w x h patch; `at(u, v)` gives its colour source: {p, n} on the original, or a colour */
const patch = (w, h, at, paint) => {
  const x0 = 100 + patches.length * 40,
    i = ref.pos.length / 3;
  ref.pos.push(x0, 0, 0, x0 + w, 0, 0, x0 + w, h, 0, x0, h, 0);
  for (let k = 0; k < 4; k++) ref.nor.push(0, 0, 1);
  ref.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  patches.push({ x0, w, h, at, paint, i });
  return patches.length - 1;
};

// ---- the pieces of the building: corners with a patch and a place on it
const M = { pos: [], nor: [], ref: [], idx: [] };
const quad = (P, uv, pa, want) => {
  let n = X(sub(P[1], P[0]), sub(P[2], P[0]));
  if (len(n) < 1e-9) n = X(sub(P[2], P[0]), sub(P[3], P[0]));
  n = unit(n);
  const flip = want && dot(n, want) < 0;
  if (flip) {
    P = [...P].reverse();
    uv = [...uv].reverse();
    n = mul(n, -1);
  }
  const i = M.pos.length / 3;
  P.forEach((p, k) => {
    M.pos.push(...p);
    M.nor.push(...n);
    M.ref.push([pa, uv[k][0], uv[k][1]]);
  });
  for (let k = 2; k < P.length; k++) M.idx.push(i, i + k - 1, i + k);
};
/** a bar between two four-cornered ends, its long edges cut off; the paint runs along it */
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bar = (S, E, { cut = 0.011, caps = true, pa = FRAME, hi = [0, 1, 0] } = {}) => {
  const ring = (Q) =>
    Q.flatMap((q, k) => {
      const a = Q[(k + 3) % 4],
        b = Q[(k + 1) % 4];
      return [add(q, mul(unit(sub(a, q)), cut)), add(q, mul(unit(sub(b, q)), cut))];
    });
  const A = ring(S),
    B = ring(E),
    mid = mul(add(S.reduce(add), E.reduce(add)), 1 / 8),
    L = len(sub(E[0], S[0])),
    v0 = rnd() * Math.max(0, 1 - L / 1.3),
    v1 = Math.min(1, v0 + L / 1.3);
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8,
      P = [A[k], A[j], B[j], B[k]],
      c = mul(P.reduce(add), 0.25),
      want = sub(c, mid),
      w = add(want, mul(unit(sub(E[0], S[0])), -dot(want, unit(sub(E[0], S[0])))));
    if (k % 2) {
      const up = dot(sub(A[j], A[k]), hi) >= 0 ? [0.1, 0.9] : [0.9, 0.1];
      quad(
        P,
        [
          [up[1], v0],
          [up[0], v0],
          [up[0], v1],
          [up[1], v1],
        ],
        pa,
        w,
      );
    } // a side
    else
      quad(
        P,
        [
          [0.02, v0],
          [0.04, v0],
          [0.04, v1],
          [0.02, v1],
        ],
        pa,
        w,
      ); // the dark cut edge
  }
  if (caps)
    for (const [Q, d] of [
      [A, sub(S[0], E[0])],
      [B, sub(E[0], S[0])],
    ])
      quad(
        Q,
        Q.map((_, k) => [0.56, 0.4 + 0.01 * k]),
        pa,
        d,
      );
};
const box = (x0, x1, y0, y1, z0, z1, axis, opt) => {
  const c = {
      x: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], x1 - x0, 0],
      y: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], y1 - y0, 1],
      z: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], z1 - z0, 2],
    }[axis],
    S = c.slice(0, 4),
    d = [0, 0, 0];
  d[c[5]] = c[4];
  bar(
    S,
    S.map((p) => add(p, d)),
    opt,
  );
};

// the paint of the original's front left corner post, lit side; a little higher than wide so it stays sharp
const FRAME = patch(
  0.2,
  1.7,
  (u, v) => ({ p: [-1.112 + 0.088 * u, 0.13 + 1.32 * v, 1.18], n: [0, 0, 1] }),
  (c) => c.map((x, i) => Math.min(235, x * [0.98, 1.03, 1][i])),
);
const both = (f) => {
    f(1);
    f(-1);
  },
  side = (s, a, b) => (s > 0 ? [a, b] : [-b, -a]);
box(-1.118, 1.118, 0, 0.095, 1.075, 1.188, 'x');
box(-1.118, 1.118, 0, 0.095, -1.244, -1.13, 'x'); // base, front and back
box(-1.114, 1.114, 1.5, 1.592, 1.085, 1.188, 'x');
box(-1.114, 1.114, 1.5, 1.592, -1.244, -1.14, 'x'); // beams over them
both((s) => {
  box(...side(s, 1.0, 1.112), 0, 0.09, -1.2, 1.15, 'z', { caps: false }); // base, sides
  box(...side(s, 1.0, 1.124), 1.5, 1.612, -1.24, 1.182, 'z'); // eaves
  box(...side(s, 1.015, 1.106), 0.085, 1.51, 1.07, 1.178, 'y', { caps: false, hi: [-1, 0, 0] });
  box(...side(s, 1.015, 1.106), 0.085, 1.51, -1.234, -1.125, 'y', { caps: false, hi: [-1, 0, 0] }); // corners
  box(...side(s, 1.0, 1.1), 0.085, 1.51, -0.085, 0.045, 'y', { caps: false, hi: [0, 0, 1] }); // middle of the sides
  box(...side(s, 0.412, 0.506), 0.085, 1.51, 1.085, 1.184, 'y', { caps: false, hi: [-1, 0, 0] }); // door posts
  box(...side(s, 0.345, 0.414), 0.09, 1.5, 1.1, 1.166, 'y', { caps: false, hi: [-1, 0, 0] }); // the door's own frame
  box(...side(s, 0.358, 0.45), 1.58, 2.0, 1.085, 1.156, 'y', { caps: false, hi: [-1, 0, 0] }); // gable
  for (const [z0, z1] of [
    [1.05, 1.193],
    [-0.09, 0.05],
    [-1.249, -1.1],
  ]) {
    // roof
    const top = (x) => 2.398 - 0.716 * x,
      at = (x) => [
        [s * x, top(x) - 0.12, z0],
        [s * x, top(x), z0],
        [s * x, top(x), z1],
        [s * x, top(x) - 0.12, z1],
      ];
    bar(at(0), at(1.13), { caps: true });
  }
});
box(-0.41, 0.41, 0.085, 0.14, 1.1, 1.163, 'x', { caps: false });
box(-0.41, 0.41, 1.43, 1.505, 1.1, 1.163, 'x', { caps: false }); // door rails
for (const [a, b] of [
  [-0.512, -0.428],
  [-0.05, 0.034],
  [0.418, 0.505],
])
  box(a, b, 0.085, 1.51, -1.226, -1.13, 'y', { caps: false, hi: [-1, 0, 0] }); // back
box(-0.062, 0.062, 2.29, 2.4, -1.252, 1.197, 'z', { cut: 0.024 }); // ridge
// the handle
const HANDLE = patch(0.12, 0.6, (u, v) => ({ p: [0.316 + 0.05 * u, 0.655 + 0.26 * v, 1.25], n: [0, 0, 1] }));
box(0.314, 0.368, 0.65, 0.92, 1.16, 1.243, 'y', { pa: HANDLE, cut: 0.009, hi: [-1, 0, 0] });
box(0.314, 0.368, 0.65, 0.92, 1.03, 1.1, 'y', { pa: HANDLE, cut: 0.009, hi: [-1, 0, 0] });

// the floor: boards across, in the wood of the boxes, paler
const hash = (n) => {
  const s = Math.sin(n * 91.7) * 43758.5;
  return s - Math.floor(s);
};
const FLOOR = patch(2.04, 2.23, null, (u, v) => {
  const n = Math.floor(v * 9),
    f = v * 9 - n,
    k = 0.92 + 0.12 * hash(n + 1) + 0.03 * Math.sin(u * 40 + n * 5) + 0.02 * Math.sin(u * 97 + v * 300),
    line = f < 0.05 || f > 0.97 ? 0.62 : f < 0.12 ? 1.05 : 1;
  return [214, 190, 150].map((c) => c * k * line);
});
quad(
  [
    [-1.02, 0.083, 1.09],
    [1.02, 0.083, 1.09],
    [1.02, 0.083, -1.14],
    [-1.02, 0.083, -1.14],
  ],
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  FLOOR,
  [0, 1, 0],
);

// ---- the planters: straight boxes in the paint of the original's
const warm = (g) => (c) => {
  const l = (c[0] + c[1] + c[2]) / 3;
  return mix([l * 1.33, l * 1.02, l * 0.68], c, 0.6).map((x) => Math.min(240, x * g));
};
const LONG = patch(2.02, 0.28, (u, v) => ({ p: [0.45, 0.1 + 0.245 * v, 0.96 - 1.92 * u], n: [-1, 0, 0] }), warm(1.5)),
  END = patch(0.55, 0.28, (u, v) => ({ p: [0.54 + 0.42 * u, 0.115 + 0.22 * v, 0.99], n: [0, 0, 1] }), warm(1.02));
const RIM = patch(1, 0.05, null, (u, v) => [226, 176, 116].map((c) => c * (0.95 + 0.05 * Math.sin(u * 60)))),
  SOIL = patch(0.5, 0.5, null, (u, v) => [104, 74, 48].map((c) => c * (0.85 + 0.3 * hash(Math.floor(u * 14) + 31 * Math.floor(v * 14)))));
const planter = (T, N) => {
  const q = (P, uv, pa, want) => quad(P.map(T), uv, pa, N(want)),
    x0 = 0.45,
    x1 = 1.0,
    y0 = 0.083,
    y1 = 0.36,
    z0 = -1.02,
    z1 = 1.0,
    r = 0.045,
    U = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
  q(
    [
      [x0, y0, z1],
      [x0, y0, z0],
      [x0, y1, z0],
      [x0, y1, z1],
    ],
    U,
    LONG,
    [-1, 0, 0],
  );
  q(
    [
      [x1, y0, z0],
      [x1, y0, z1],
      [x1, y1, z1],
      [x1, y1, z0],
    ],
    U,
    LONG,
    [1, 0, 0],
  );
  q(
    [
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ],
    U,
    END,
    [0, 0, 1],
  );
  q(
    [
      [x1, y0, z0],
      [x0, y0, z0],
      [x0, y1, z0],
      [x1, y1, z0],
    ],
    U,
    END,
    [0, 0, -1],
  );
  const O = [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
    I = [
      [x0 + r, z0 + r],
      [x1 - r, z0 + r],
      [x1 - r, z1 - r],
      [x0 + r, z1 - r],
    ];
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    q(
      [
        [O[k][0], y1, O[k][1]],
        [O[j][0], y1, O[j][1]],
        [I[j][0], y1, I[j][1]],
        [I[k][0], y1, I[k][1]],
      ],
      U,
      RIM,
      [0, 1, 0],
    );
  }
  q(
    I.map(([x, z]) => [x, y1 - 0.02, z]),
    U,
    SOIL,
    [0, 1, 0],
  );
};
planter(
  (p) => p,
  (n) => n,
);
planter(
  ([x, y, z]) => [-x, y, -z],
  ([x, y, z]) => [-x, y, -z],
);

// ---- the bush: the original's inner side, half as deep, and its mirror image behind it
/** The original's own bush (its inner side), cut free from the glass and the frame. */
function hedge(o, tris) {
  const { pos: P, uv, idx, tex } = o,
    keep = [];
  const at = (u, v) => {
    const x = Math.min(tex.w - 1, Math.max(0, Math.floor(u * tex.w))),
      y = Math.min(tex.h - 1, Math.max(0, Math.floor(v * tex.h))),
      i = (y * tex.w + x) * 4;
    return [tex.data[i], tex.data[i + 1], tex.data[i + 2]];
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t],
      b = idx[t + 1],
      c = idx[t + 2],
      x = (P[a * 3] + P[b * 3] + P[c * 3]) / 3;
    if (x < 0.4 || x > 1.036) continue;
    const y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3;
    if (y < 0.34 || y > 1.45) continue;
    const z = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3;
    if (z < -1.05 || z > 1.1) continue;
    if (x > 0.985 && z > -0.1 && z < 0.06 && y > 1.0) continue; // the side post
    if (x > 0.96 && (z > 1.03 || z < -1.09)) continue; // corner posts
    const k = at((uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3, (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3);
    if (Math.min(...k) > 150 && y > 0.9) continue; // glass
    if (y < 0.42 && k[0] > k[1] + 14 && k[0] < 175) continue; // the wood of the box
    if (Math.max(...k) < 62) continue; // black lines of the frame
    keep.push(a, b, c);
  }
  const w = weldPlaces(P, new Uint32Array(keep)),
    n = w.pos.length / 3,
    par = new Uint32Array(n).map((_, i) => i);
  const find = (q) => {
    while (par[q] !== q) {
      par[q] = par[par[q]];
      q = par[q];
    }
    return q;
  };
  for (let t = 0; t < w.idx.length; t += 3)
    for (const j of [1, 2]) {
      const p = find(w.idx[t]),
        q = find(w.idx[t + j]);
      if (p !== q) par[q] = p;
    }
  const cnt = new Map();
  for (let t = 0; t < w.idx.length; t += 3) {
    const r = find(w.idx[t]);
    cnt.set(r, (cnt.get(r) ?? 0) + 1);
  }
  const big = [];
  for (let t = 0; t < w.idx.length; t += 3) if (cnt.get(find(w.idx[t])) > 700) big.push(w.idx[t], w.idx[t + 1], w.idx[t + 2]);
  lap(
    `bush: ${keep.length / 3} triangles, ${cnt.size} pieces, kept ${big.length / 3}: ${[...cnt.values()]
      .sort((p, q) => q - p)
      .slice(0, 12)
      .join(' ')}`,
  );
  return shrink(weldPlaces(w.pos, new Uint32Array(big)), tris, 0.05, 0.1);
}
const H = corners(hedge(o, BUSH), 60),
  nH = H.pos.length / 3,
  lift = [0, 400];
const all = { pos: [...ref.pos], nor: [...ref.nor], idx: [...ref.idx] },
  first = [];
for (const y of lift) {
  const i = all.pos.length / 3;
  first.push(all.idx.length);
  for (let k = 0; k < nH; k++) {
    all.pos.push(H.pos[k * 3], H.pos[k * 3 + 1] + y, H.pos[k * 3 + 2]);
    all.nor.push(H.nor[k * 3], H.nor[k * 3 + 1], H.nor[k * 3 + 2]);
  }
  for (const v of H.idx) all.idx.push(v + i);
}
const U = unwrap({ pos: new Float32Array(all.pos), nor: new Float32Array(all.nor), idx: new Uint32Array(all.idx) }, DOTS);
const leaf = (c, pink) => {
  let [r, g, b] = c;
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  if (r > g * 1.25 && r > 120) {
    if (pink) return [Math.min(246, 40 + r * 0.92), 62 + g * 0.6, Math.min(214, 128 + b * 0.75)];
    return [Math.min(250, r * 1.08), g * 0.92, b * 0.8];
  } // fruit, or flowers
  if (r > b * 1.35 && b > g * 1.1) return [Math.min(246, 60 + r * 1.05), 40 + g * 1.0, Math.min(214, 60 + b * 1.05)]; // the pink ones
  const k = 1.34,
    s = 1.35;
  r = l + (r - l) * s;
  g = l + (g - l) * s;
  b = l + (b - l) * s;
  return [r * k * 0.86, Math.min(235, g * k * 1.04), b * k * 0.86].map((x) => Math.max(12, x));
};
const C = bake(U, caster, {
  ss: 2,
  own: ([x, y]) => {
    if (x < 50) return null;
    const p = patches[Math.floor((x - 100) / 40)];
    if (p.at) return null;
    return p.paint(Math.min(1, Math.max(0, (x - p.x0) / p.w)), Math.min(1, Math.max(0, y / p.h)));
  },
  from: ([x, y, z], n) => {
    if (x > 50) {
      const p = patches[Math.floor((x - 100) / 40)];
      return p.at(Math.min(1, Math.max(0, (x - p.x0) / p.w)), Math.min(1, Math.max(0, y / p.h)));
    }
    return y > 200 ? { p: [x, y - 400, z], n } : null;
  },
  paint: (c, [x, y]) => {
    if (x > 50) {
      const p = patches[Math.floor((x - 100) / 40)];
      return p.paint ? p.paint(c) : c;
    }
    return leaf(c, y > 200);
  },
});
// everything put together
const F = { pos: [], nor: [], uv: [], idx: [] };
const spot = patches.map((p) => {
  const t = (p.i / 2) * 3,
    k = [0, 1, 2, 5].map((j) => U.idx[t + j]),
    P = (j) => [U.uv[k[j] * 2], U.uv[k[j] * 2 + 1]];
  return [P(0), P(1), P(3)];
}); // corners (0,0) (1,0) (0,1)
M.ref.forEach(([pa, u, v], i) => {
  const [a, b, c] = spot[pa];
  F.pos.push(...M.pos.slice(i * 3, i * 3 + 3));
  F.nor.push(...M.nor.slice(i * 3, i * 3 + 3));
  F.uv.push(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v);
});
F.idx.push(...M.idx);
const bush = (which, T, N, flip) => {
  const from = first[which],
    ids = U.idx.slice(from, from + H.idx.length),
    map = new Map();
  for (let t = 0; t < ids.length; t += 3) {
    const tri = [ids[t], ids[t + 1], ids[t + 2]].map((v) => {
      if (!map.has(v)) {
        map.set(v, F.pos.length / 3);
        const y = which ? 400 : 0;
        F.pos.push(...T([U.pos[v * 3], U.pos[v * 3 + 1] - y, U.pos[v * 3 + 2]]));
        F.nor.push(...unit(N([U.nor[v * 3], U.nor[v * 3 + 1], U.nor[v * 3 + 2]], [U.pos[v * 3]])));
        F.uv.push(U.uv[v * 2], U.uv[v * 2 + 1]);
      }
      return map.get(v);
    });
    F.idx.push(...(flip ? [tri[0], tri[2], tri[1]] : tri));
  }
};
const near = (x) => Math.min(1, Math.max(0.03, (1.045 - x) / 0.595)),
  deep = (x) => 0.725 - 0.285 * Math.pow(near(x), 0.6),
  slope = (x) => (0.285 * 0.6 * Math.pow(near(x), -0.4)) / 0.595,
  inn = ([x, y, z]) => [deep(x), y, Math.min(z * 0.965, 1.055)],
  nIn = ([x, y, z], [px]) => [x / slope(px), y, z],
  outer = (p) => {
    const r = inn(p);
    return [1.45 - r[0], r[1], r[2]];
  },
  nOut = (n, p) => {
    const r = nIn(n, p);
    return [-r[0], r[1], r[2]];
  },
  turn = (f) => (p, at) => {
    const r = f(p, at);
    return [-r[0], r[1], -r[2]];
  };
bush(1, inn, nIn, false);
bush(1, outer, nOut, true);
bush(0, turn(inn), turn(nIn), false);
bush(0, turn(outer), turn(nOut), true);

// ---- the glass: one pane per opening, with two pale streaks across it
const G = { pos: [], nor: [], rgba: [], idx: [] };
const poly = (P, n, c) => {
  if (dot(X(sub(P[1], P[0]), sub(P[2], P[0])), n) < 0) P = [...P].reverse();
  const i = G.pos.length / 3;
  for (const p of P) {
    G.pos.push(...p);
    G.nor.push(...n);
    G.rgba.push(...c);
  }
  for (let k = 2; k < P.length; k++) G.idx.push(i, i + k - 1, i + k);
};
const clip = (P, f) => {
  const o = [];
  for (let k = 0; k < P.length; k++) {
    const a = P[k],
      b = P[(k + 1) % P.length],
      fa = f(a),
      fb = f(b);
    if (fa >= 0) o.push(a);
    if (fa >= 0 !== fb >= 0) o.push(mix(a, b, fa / (fa - fb)));
  }
  return o;
};
const pane = (P, n, { base = [205, 232, 236, 40], shine = [255, 255, 255, 78] } = {}) => {
  poly(P, n, base);
  poly([...P].reverse(), mul(n, -1), base);
  const up = unit(sub([0, 1, 0], mul(n, n[1]))),
    along = X(up, n),
    d = unit(add(along, mul(up, 0.9))),
    t = (p) => dot(p, X(d, n)),
    T = P.map(t),
    a = Math.min(...T),
    b = Math.max(...T);
  for (const [f, w] of [
    [0.36, 0.13],
    [0.55, 0.05],
  ]) {
    const lo = a + (b - a) * f,
      hi = lo + (b - a) * w,
      Q = clip(
        clip(P, (p) => t(p) - lo),
        (p) => hi - t(p),
      );
    if (Q.length > 2)
      poly(
        Q.map((p) => add(p, mul(n, 0.004))),
        n,
        shine,
      );
  }
};
both((s) => {
  for (const [z0, z1] of [
    [-1.13, -0.08],
    [0.04, 1.08],
  ]) {
    pane(
      [
        [s * 1.055, 0.09, z0],
        [s * 1.055, 0.09, z1],
        [s * 1.055, 1.505, z1],
        [s * 1.055, 1.505, z0],
      ],
      [s, 0, 0],
    );
    const y = (x) => 2.33 - 0.716 * x;
    pane(
      [
        [s * 0.05, y(0.05), z0 + 0.03],
        [s * 0.05, y(0.05), z1 - 0.02],
        [s * 1.03, y(1.03), z1 - 0.02],
        [s * 1.03, y(1.03), z0 + 0.03],
      ],
      unit([s * 0.716, 1, 0]),
      { base: [205, 232, 236, 48] },
    );
  }
  pane(
    [
      [s * 0.5, 0.09, 1.13],
      [s * 1.02, 0.09, 1.13],
      [s * 1.02, 1.505, 1.13],
      [s * 0.5, 1.505, 1.13],
    ],
    [0, 0, 1],
  );
  pane(
    [
      [s * 0.445, 1.585, 1.12],
      [s * 1.0, 1.585, 1.12],
      [s * 0.445, 1.96, 1.12],
    ],
    [0, 0, 1],
  );
});
pane(
  [
    [-0.35, 0.13, 1.13],
    [0.35, 0.13, 1.13],
    [0.35, 1.44, 1.13],
    [-0.35, 1.44, 1.13],
  ],
  [0, 0, 1],
);
pane(
  [
    [-0.36, 1.585, 1.12],
    [0.36, 1.585, 1.12],
    [0.36, 2.02, 1.12],
    [0, 2.28, 1.12],
    [-0.36, 2.02, 1.12],
  ],
  [0, 0, 1],
);
for (const [a, b] of [
  [-1.02, -0.51],
  [-0.43, -0.05],
  [0.03, 0.42],
  [0.5, 1.02],
])
  pane(
    [
      [b, 0.09, -1.17],
      [a, 0.09, -1.17],
      [a, 1.505, -1.17],
      [b, 1.505, -1.17],
    ],
    [0, 0, -1],
  );
pane(
  [
    [1.0, 1.585, -1.17],
    [-1.0, 1.585, -1.17],
    [0, 2.29, -1.17],
  ],
  [0, 0, -1],
);
lap(`frame ${M.idx.length / 3}, bush ${(F.idx.length - M.idx.length) / 3}, glass ${G.idx.length / 3} triangles`);
await write(out, { pos: new Float32Array(F.pos), nor: new Float32Array(F.nor), uv: new Float32Array(F.uv), idx: new Uint32Array(F.idx), W: U.W, H: U.H }, C, 90, png, {
  pos: new Float32Array(G.pos),
  nor: new Float32Array(G.nor),
  rgba: new Uint8Array(G.rgba),
  idx: new Uint32Array(G.idx),
});

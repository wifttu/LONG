// Code-built parts for what is worn on the face and round the neck: cords, chains, beads and ribbons that carry a
// pendant, straps, beaks. Given on the bone itself (`bone: true` in wearfit.mjs): on the head in the head's space, round
// the neck in heights from the feet, moved down onto the spine at the end.
import { THREE, V, ball, band, cord, horn, join, made, part, put, smooth, stick, TAU, PI } from './wearkit.mjs';
import { SPINE } from './wearspace.mjs';

/** round the neck things are given in heights from the feet */
const low = (list) => list.map((p) => ({ ...p, g: p.g.translate(0, -SPINE, 0) }));

/** A place on a cord round the neck; t: -1 to 1, 0 in front, where it hangs down by `drop`; wide: how far it stands off. */
const round = (t, { drop = 0.07, wide = 0, deep = 0.032, sharp = 1.3, top = 0.483 } = {}) => {
  const th = t * PI, f = Math.max(0, Math.cos(th));
  return V(Math.sin(th) * (0.108 + wide + 0.02 * f), top - drop * f ** sharp, Math.cos(th) * (0.102 + wide * 0.8) + deep * f);
};
const path = (o, n = 40) => Array.from({ length: n }, (_, i) => round((i / n) * 2 - 1, o));
/** the same with its two halves coming to a point in front, like a ribbon with a medal; s: 0 behind to 1 in front */
const vee = (k, s, { drop = 0.075, out = 0 } = {}) => {
  const a = Math.min(1, s / 0.55), b = Math.max(0, (s - 0.55) / 0.45), th = PI - a * PI * 0.62, side = V(Math.sin(th) * 0.112, 0.485 - 0.004 * a, Math.cos(th) * 0.106);
  const end = V(0.004, 0.485 - drop, 0.142), p = side.lerp(end, b ** 1.05);
  p.z += 0.022 * Math.sin(b * PI) + out;
  p.x = (p.x + 0.018 * Math.sin(b * PI)) * k;
  return p;
};
const ribbon = (c, { wide = 0.026, thick = 0.0022, out = 0, drop, stripe, edge } = {}) => {
  const list = [], one = (w, th, off, col, shift = 0) => [-1, 1].map((k) => {
    const pts = Array.from({ length: 15 }, (_, i) => vee(k, i / 14, { drop, out: off }));
    return part(band(pts, w, th, { across: (t) => { const s = smooth(0.5, 0.75, t); return [k * -0.7 * s, 1 - 0.3 * s, 0]; }, n: 34 }).translate(0, shift, 0), col);
  });
  list.push(...one(wide, thick, out, c));
  if (stripe) list.push(...one(wide * 0.36, thick * 0.8, out + 0.0016, stripe));
  if (edge) for (const s of [-1, 1]) list.push(...one(wide * 0.16, thick * 0.8, out + 0.0014, edge, s * wide * 0.3));
  return list;
};
/** beads side by side on a cord */
const beads = (c, { n = 22, r = 0.0115, from = 0, big = () => 1, col = () => c, ...o } = {}) => {
  // (the same way along it from one to the next)
  const N = 400, pts = Array.from({ length: N + 1 }, (_, i) => round((i / N) * 2 - 1, o)), len = [0];
  for (let i = 1; i <= N; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const list = new Map();
  for (let i = 0; i < n; i++) {
    const want = ((i + 0.5) / n) * len[N];
    if (Math.abs(want / len[N] - 0.5) * 2 < from) continue;
    const j = len.findIndex((v) => v >= want), p = pts[j], k = col(i, n), g = ball(r * big(i, n), [1, 1, 1], 11, 8).translate(p.x, p.y, p.z);
    if (!list.has(k)) list.set(k, []);
    list.get(k).push(g);
  }
  return [...list].map(([k, gs]) => { const g = join(gs), s = shine(gs); return part(g, k, s); });
};
/** each ball bright above and deep below */
const shine = (gs) => gs.flatMap((g) => { g.computeBoundingBox(); const { min, max } = g.boundingBox, p = g.attributes.position; return Array.from({ length: p.count }, (_, i) => 0.34 + 0.6 * ((p.getY(i) - min.y) / (max.y - min.y))); });
/** links, every other one turned */
const chain = (c, { n = 22, r = 0.0118, thick = 0.0054, long = 1.5, ...o } = {}) => {
  const N = 400, pts = Array.from({ length: N + 1 }, (_, i) => round((i / N) * 2 - 1, o)), len = [0], gs = [];
  for (let i = 1; i <= N; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  for (let i = 0; i < n; i++) {
    const j = Math.min(N - 1, Math.max(1, len.findIndex((v) => v >= ((i + 0.5) / n) * len[N]))), p = pts[j], dir = pts[j + 1].clone().sub(pts[j - 1]).normalize();
    const out = V(p.x, 0.02, p.z).normalize(), side = dir.clone().cross(out).normalize(), up = side.clone().cross(dir).normalize(), g = new THREE.TorusGeometry(r, thick, 6, 13).scale(long, 1, 1);
    g.rotateX(i % 2 ? 0.62 : -0.62);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(dir, side, up.negate())).translate(p.x, p.y, p.z);
    gs.push(g);
  }
  return part(join(gs), c, shine(gs));
};
const loop = (c, r = 0.0045, o = {}) => part(cord(path(o, 36), r, { closed: true, n: 72, sides: 7 }), c);
/** two strands twisted round one another */
const twist = (a, b, r = 0.0042, o = {}) => [0, 1].map((k) => {
  const pts = Array.from({ length: 132 }, (_, i) => {
    const t = (i / 132) * 2 - 1, p = round(t, o), q = round(t + 0.004, o), dir = q.sub(p).normalize(), out = V(p.x, 0, p.z).normalize(), up = dir.clone().cross(out).normalize(), w = (i / 132) * TAU * 19 + k * PI;
    return p.addScaledVector(out, Math.cos(w) * r * 0.62).addScaledVector(up, Math.sin(w) * r * 0.62);
  });
  return part(cord(pts, r * 0.78, { closed: true, n: 190, sides: 5 }), k ? b : a);
});
/** a strap from the neck down to a thing on the chest: to: its end on the character's left */
const strap = (c, to, { wide = 0.016, thick = 0.0024 } = {}) => [-1, 1].map((k) => {
  const pts = [V(0, 0.486, -0.108), V(k * 0.07, 0.487, -0.083), V(k * 0.112, 0.486, -0.012), V(k * 0.106, 0.474, 0.062), V(k * (0.6 * 0.1 + 0.4 * to[0]), 0.45, 0.118), V(k * to[0], (0.43 + to[1]) / 2, (0.132 + to[2]) / 2 + 0.002), V(k * to[0], to[1], to[2])];
  return part(band(pts, wide, thick, { across: (t) => { const s = smooth(0.45, 0.8, t); return [k * s, 1 - 0.75 * s, 0.1 * s]; }, n: 36 }), c);
});

/** A body made of cross-sections: at(t) gives its middle, half width, half height and how square it is there. */
const loft = (at, nu = 28, nv = 22) => {
  const pos = [], idx = [];
  for (let i = 0; i <= nv; i++) {
    const { c, w, h, k = 1, up = [0, 1, 0] } = at(i / nv);
    for (let j = 0; j < nu; j++) {
      const a = (j / nu) * TAU, X = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** k * w, Y = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** k * h;
      pos.push(c[0] + X, c[1] + Y * up[1], c[2] + Y * up[2]);
    }
  }
  for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) { const a = i * nu + j, b = i * nu + ((j + 1) % nu); idx.push(a, b, a + nu, b, b + nu, a + nu); }
  return made(pos, idx);
};
const mix = (t, list) => { const x = Math.min(0.9999, Math.max(0, t)) * (list.length - 1), i = Math.floor(x), f = x - i, [a, b] = [list[i], list[i + 1]], k = f * f * (3 - 2 * f); return a + (b - a) * k; };

export const NECKS = {
  // ------------------------------------------------------------ on the face (the head's own space)
  face_duckbill() {
    const Y = 0.163, top = loft((t) => ({ c: [0, Y + mix(t, [0.014, 0.012, 0.004, 0.002, 0.006]) , 0.2 + t * 0.165], w: mix(t, [0.07, 0.066, 0.068, 0.079, 0.07]) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2.2)), h: mix(t, [0.04, 0.034, 0.02, 0.0135, 0.012]) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.86) / 0.14) ** 2)), k: 0.9 }));
    const under = loft((t) => ({ c: [0, Y - mix(t, [0.022, 0.03, 0.036, 0.04, 0.043]), 0.2 + t * 0.138], w: mix(t, [0.056, 0.056, 0.06, 0.066, 0.058]) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2.2)), h: mix(t, [0.018, 0.015, 0.012, 0.01, 0.009]) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.86) / 0.14) ** 2)), k: 0.9 }));
    const mouth = loft((t) => ({ c: [0, Y - 0.012 - 0.006 * t, 0.2 + t * 0.105], w: mix(t, [0.058, 0.057, 0.058, 0.055]) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.7) / 0.3) ** 2)), h: 0.02 - 0.006 * t }), 20, 10);
    const lit = (g, y0, y1) => { const p = g.attributes.position, s = []; for (let i = 0; i < p.count; i++) s.push(0.12 + 0.72 * smooth(y0, y1, p.getY(i) + (p.getZ(i) - 0.2) * 0.12)); return s; };
    const holes = [-1, 1].map((k) => put(ball(0.0075, [0.6, 0.5, 1.2], 10, 8), [k * 0.024, Y + 0.0375, 0.25], [18, 0, 0]));
    return [{ g: top, c: '#ffa326', s: lit(top, Y - 0.02, Y + 0.05) }, { g: under, c: '#f58a1f', s: lit(under, Y - 0.06, Y - 0.01) }, part(mouth, '#b8433a'), part(join(holes), '#a85f1c')];
  },
  face_groucho() {
    // its arms, back to the ears
    return [part(join([-1, 1].map((k) => cord([V(k * 0.168, 0.212, 0.165), V(k * 0.205, 0.214, 0.12), V(k * 0.246, 0.213, 0.05), V(k * 0.254, 0.206, -0.02)], 0.0068, { n: 16, sides: 7 }))), '#474544')];
  },

  // ------------------------------------------------------------ round the neck (heights from the feet)
  neck_snood() {
    // a big wooden button
    const at = [0.052, 0.443, 0.158], turn = [-6, 18, 0], disc = put(new THREE.CylinderGeometry(0.0235, 0.0235, 0.009, 24).rotateX(PI / 2), at, turn), rim = put(new THREE.TorusGeometry(0.0205, 0.0042, 8, 24), at, turn).translate(0.0015, 0, 0.005), cross = [45, -45].map((d) => put(cord([[-0.0085, 0, 0], [0, 0, 0.002], [0.0085, 0, 0]], 0.0017, { n: 8, sides: 5 }).rotateZ((d * PI) / 180), at, turn).translate(0.0017, 0, 0.0062));
    return low([part(disc, '#8a5a36'), part(rim, '#a9744a'), part(join(cross), '#f0c25e')]);
  },
  neck_goldmedal: () => low(ribbon('#4c86d4', { wide: 0.032, stripe: '#fbfaf5' })),
  neck_goldkey: () => low(ribbon('#a06cc8', { wide: 0.028 })),
  neck_pretzel: () => low(ribbon('#e8645c', { wide: 0.03, edge: '#fdf3ea' })),
  neck_clockchain: () => low([chain('#f0bc48')]),
  neck_goldchain: () => low([chain('#f0bc48', { n: 17, r: 0.0152, thick: 0.007, long: 1.5, wide: 0.006 })]),
  neck_heartgem: () => low(beads('#f3c254', { n: 26, r: 0.0125 })),
  neck_pearls: () => low(beads('#f7efe6', { n: 19, r: 0.0172, wide: 0.004 })),
  neck_sharktooth: () => low([loop('#8a5638', 0.0048), ...beads('#d9ab74', { n: 34, r: 0.0118, from: 0, big: (i, n) => ([2.5, 3.5, 4.5].includes(Math.abs(i - (n - 1) / 2)) ? 1 : 0.01), col: (i, n) => (Math.abs(i - (n - 1) / 2) === 3.5 ? '#b06a3c' : '#ecd2a4') })]),
  neck_fishbone: () => low([loop('#3fa39a', 0.0052), ...beads('#4a92cf', { n: 26, r: 0.0165, big: (i, n) => (Math.abs(i - (n - 1) / 2) === 3.5 ? 1 : 0.01) })]),
  neck_cookietag: () => low(twist('#e8584e', '#fff6ec')),
  neck_whistle: () => low([loop('#f6c93c', 0.0055)]),
  neck_compass: () => low([loop('#8a5038', 0.0052)]),
  neck_horn: () => low([...[-1, 1].map((k) => part(cord(Array.from({ length: 13 }, (_, i) => vee(k, i / 12, { drop: 0.085 })), 0.0055, { n: 40, sides: 7 }), '#d8473f'))]),
  neck_minicam: () => low(strap('#94603a', [0.062, 0.402, 0.15])),
  neck_binoculars: () => low(strap('#3a3a3c', [0.05, 0.392, 0.158])),
  neck_chestbow: () => low([part(band(Array.from({ length: 30 }, (_, i) => { const th = (i / 30) * TAU; return V(Math.sin(th) * 0.121, 0.475 + 0.004 * Math.cos(th), Math.cos(th) * 0.11 - 0.008); }), 0.026, 0.003, { across: [0, 1, 0], closed: true, n: 60 }), '#ef8fae')]),
};
/** A knitted collar: a round tube with rows of stitches drawn on it (with its own picture: for `mesh` in wearfit.mjs). */
export const knitted = ({ c = [[120, 78, 20], [222, 164, 58], [250, 210, 116]], cols = 44, rows = 9 } = {}) => {
  const NU = 132, NV = 30, W = 1056, H = 288, P = [], UV = [], idx = [], data = Buffer.alloc(W * H * 4, 255);
  // its outline from the inside at the top, over the edge, out and down, and back in
  const line = new THREE.CatmullRomCurve3([[0.098, 0.47], [0.104, 0.497], [0.121, 0.508], [0.141, 0.5], [0.16, 0.474], [0.168, 0.446], [0.162, 0.42], [0.143, 0.411], [0.122, 0.42]].map(([r, y]) => V(r, y, 0)));
  const stitch = (u, v) => {
    const x = ((u * cols) % 1) - 0.5, k = v * rows + Math.abs(x) * 1.15, y = k - Math.floor(k) - 0.5, side = Math.min(1, Math.min(Math.abs(x), 0.5 - Math.abs(x)) / 0.14);
    return Math.cos(y * PI) ** 0.7 * (0.35 + 0.65 * side);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = stitch((x + 0.5) / W, (y + 0.5) / H), t = q * 0.86 + 0.08 * Math.sin((x / W) * TAU * cols * 6 + y * 0.9), [a, b, f] = t < 0.5 ? [c[0], c[1], t * 2] : [c[1], c[2], t * 2 - 1];
    for (let k = 0; k < 3; k++) data[(y * W + x) * 4 + k] = Math.round(a[k] + (b[k] - a[k]) * f);
  }
  for (let i = 0; i <= NV; i++) for (let j = 0; j <= NU; j++) {
    const q = line.getPointAt(i / NV), a = (j / NU) * TAU, wave = 1 + 0.018 * Math.sin(a * 5 + 1) + 0.012 * Math.sin(a * 11), r = q.x * (i > 6 ? wave : 1);
    P.push(Math.sin(a) * r * (1 + 0.16 * smooth(3, 14, i)), q.y - SPINE - 0.014 * Math.cos(a) * (q.x / 0.16) + 0.026 * Math.sin(a) ** 2 * smooth(6, 20, i), Math.cos(a) * r * 0.94 + 0.004); // (it lies on the shoulders)
    UV.push(Math.min(0.9995, Math.max(0.0005, j / NU)), Math.min(0.998, Math.max(0.002, i / NV)));
  }
  for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) { const a = i * (NU + 1) + j, b = a + NU + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  return { P: Float32Array.from(P), UV: Float32Array.from(UV), idx: Uint32Array.from(idx), tex: { data, w: W, h: H } };
};
export { band, chain, cord, horn, loft, loop, low, ribbon, round, shine, stick, twist };

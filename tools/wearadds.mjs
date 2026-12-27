// What is built in code for the wardrobe's things and joined to their generated originals by tools/fit_wear.mjs:
// what an original lacks (popcorn in its bucket, eggs in the nest) or, where it could not be used, the whole thing.
// Everything is in the original's own space (after its turn), or in head sizes where the thing is built whole.
import { NECKS } from './wearnecks.mjs';
import { V, ball, band, brick, byHeight, cord, cut, dice, dome, horn, join, lathe, leaf, lumps, made, onBall, part, plate, put, ring, shapeOf, smooth, spread, star, stick, PI, TAU, THREE } from './wearkit.mjs';

/** a sauce poured over a round top: r: how wide, y: how high, drips: how far it runs down at some turns [degrees, how far, how wide] */
const poured = (r, y, drips, { rz = r, over = 0.014, base = 0.05, up = 0.02, c }) => {
  const NU = 96, NV = 14, pos = [], idx = [], s = [];
  const down = (a) => drips.reduce((m, [t, far, w]) => { const d = Math.abs(((a - t + 540) % 360) - 180) / w; return Math.max(m, far * Math.max(0, 1 - d * d) ** 0.7); }, base * (0.8 + 0.2 * Math.sin(a * 0.09)));
  for (let i = 0; i <= NV; i++) for (let j = 0; j < NU; j++) {
    const a = (j / NU) * 360, t = i / NV, x = Math.sin((a * PI) / 180), z = Math.cos((a * PI) / 180);
    if (t < 0.5) { const k = t * 2; pos.push(x * r * k, y + up * (1 - k * k * 0.5), z * rz * k); s.push(0.62); }
    else {
      const k = (t - 0.5) * 2, d = down(a) * k, bulge = over * (1 + 0.9 * Math.sin(PI * Math.min(1, k * 1.02)) + 0.6 * smooth(0.6, 0.95, k) * (k < 1 ? 1 : 0)) * (k === 1 ? 0.1 : 1);
      pos.push(x * (r + bulge), y + up * 0.5 - d, z * (rz + bulge));
      s.push(0.62 - 0.35 * smooth(0.75, 1, k));
    }
  }
  for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) { const a = i * NU + j, b = i * NU + ((j + 1) % NU); idx.push(a, a + NU, b, b, a + NU, b + NU); }
  return part(made(pos, idx), c, s);
};
/** whipped cream: a soft spiral hill */
const cream = (r, high, at, c = '#fff8ea') => {
  const pts = [], N = 40;
  for (let i = 0; i <= N; i++) { const t = i / N, a = t * TAU * 2.6; pts.push([Math.cos(a) * r * 0.62 * (1 - t) ** 0.8, t * high * 0.86, Math.sin(a) * r * 0.62 * (1 - t) ** 0.8]); }
  const g = horn(pts, (t) => r * (0.4 - 0.3 * t) * (t > 0.96 ? 0.5 : 1), 12, 70);
  return part(put(g, at), c, byHeight(g, 0.3, 0.85));
};
/** a flower with round petals, facing +z */
const bloom = (r, c, mid, n = 5) => {
  const list = [];
  for (let i = 0; i < n; i++) list.push(put(ball(r * 0.5, [0.8, 1, 0.3], 12, 8), [0, r * 0.52, 0], [0, 0, 0]).rotateZ((i / n) * TAU));
  return [[join(list), c], [ball(r * 0.27, [1, 1, 0.6], 12, 8).translate(0, 0, r * 0.12), mid]];
};
const eyes = (list, r, c = '#241b1c') => [part(join(list.map(([x, y, z]) => ball(r, [1, 1.1, 0.8], 12, 9).translate(x, y, z))), c), part(join(list.map(([x, y, z]) => ball(r * 0.34, [1, 1, 0.6], 8, 6).translate(x + r * 0.28, y + r * 0.42, z + r * 0.62))), '#fffdf8', () => 1)];

/** a bow of ribbon: loops to both sides, a knot and two tails; r: how far a loop reaches */
const bow = (r, c, at = [0, 0, 0], turn = [0, 0, 0], { tails = 0.9, wide = 0.55, deep = c } = {}) => {
  const loops = [-1, 1].map((k) => band([[0, 0, 0], [k * r * 0.42, r * 0.34, 0], [k * r * 0.88, r * 0.5, 0], [k * r * 1.02, r * 0.2, 0], [k * r * 0.76, -r * 0.1, 0], [k * r * 0.36, -r * 0.08, 0], [0, 0, 0]], (t) => r * wide * (0.45 + 0.55 * Math.sin(PI * t)), r * 0.05, { n: 34 }));
  const ends = tails ? [-1, 1].map((k) => band([[0, 0, r * 0.06], [k * r * 0.24, -r * 0.24 * tails, r * 0.16], [k * r * 0.46, -r * 0.62 * tails, r * 0.12], [k * r * 0.62, -r * tails, r * 0.16]], (t) => r * (0.2 + 0.14 * t), r * 0.05, { across: [1, 0.35 * k, 0], n: 16 })) : [];
  const o = [part(put(join(loops), at, turn), c, null), part(put(ball(r * 0.19, [1, 1, 1.15], 16, 12), at, turn), deep)];
  o[0].s = byHeight(o[0].g, 0.3, 0.72);
  if (ends.length) o.push(part(put(join(ends), at, turn), deep));
  return o;
};
/** one end of a bone, along +y from the origin */
const boneEnd = (r, len) => join([stick([0, -0.05, 0], [0, len, 0], r * 0.62, r * 0.56, 14), ball(r, [1, 0.95, 0.9], 16, 12).translate(-r * 0.78, len + r * 0.35, 0), ball(r, [1, 0.95, 0.9], 16, 12).translate(r * 0.78, len + r * 0.35, 0)]);
/** two eyes, a smile and pink cheeks on something that faces +z: w: how far apart, z(x, y): its front there */
const smile = (y, w, r, z, { eye = '#241b1c', line = eye, cheek = '#f2a08f', low = 0.55 } = {}) => {
  const at = (x, v, out = 0) => [x, v, z(x, v) + out], o = [part(join([-1, 1].map((k) => ball(r, [0.9, 1.1, 0.45], 12, 9).translate(...at(k * w, y, r * 0.1)))), eye), part(join([-1, 1].map((k) => ball(r * 0.34, [1, 1, 0.5], 8, 6).translate(...at(k * w + r * 0.28, y + r * 0.42, r * 0.5)))), '#fffdf8', () => 1)];
  o.push(part(cord([-1, -0.5, 0, 0.5, 1].map((k) => at(k * w * 0.42, y - r * (low + 1.0 * (1 - k * k)), r * 0.1)), r * 0.2, { n: 14, sides: 6 }), line));
  if (cheek) o.push(part(join([-1, 1].map((k) => ball(r * 0.95, [1.25, 0.75, 0.22], 12, 8).translate(...at(k * w * 1.55, y - r * 0.95, 0)))), cheek));
  return o;
};
/** a heap of popcorn on something square (or round) */
const popped = (sx, sy, sz, y, square, seed = 11) => {
  const at = spread(46, 0.0, seed, 0.7).map((p, i) => Object.assign(p, { w: 0.85 + ((i * 37) % 10) * 0.04 })), r = (d) => { const l = Math.hypot(d.x, d.z);
    if (l < 1e-6) return 1;
    const [a, b] = [Math.abs(d.x / l), Math.abs(d.z / l)]; return 1 + (((a ** 5 + b ** 5) ** -0.2 - 1) * square) * smooth(1, 0.5, d.y); };
  const { g, s } = lumps({ r, at, wide: 0.29, high: 0.24, low: 0.0, nu: 104, nv: 36 });
  put(g, [0, y, 0], [0, 0, 0], [sx, sy, sz]);
  const d = dice(4), hearts = at.filter((_, i) => i % 3 === 0).map((p) => { const k = r(p) * 1.13; return put(ball(0.034, [1.2, 0.8, 1], 9, 7), [p.x * sx * k + (d() - 0.5) * 0.04, y + p.y * sy * k, p.z * sz * k]); });
  return [part(g, '#fbeec8', s.map((v) => -0.25 + v * 1.45)), part(join(hearts), '#efc05c')];
};
/** something wrapped in paper, its two ends twisted */
const sweet = (r, c, at, turn = [0, 0, 0]) => part(put(join([ball(r, [1.1, 0.85, 0.85], 14, 10), ...[-1, 1].map((k) => put(new THREE.ConeGeometry(r * 0.62, r * 0.8, 10, 1, true), [k * r * 1.42, 0, 0], [0, 0, k * 90]))]), at, turn), c);

export const ADD = {
  ...NECKS,
  // ---------------------------------------------------------------- hats
  hat_pineapple: () => {
    // its crown of leaves, in rings: the outer ones lean out, the inner ones stand up
    const rings = [[9, 0.1, 0.3, 0.07, 62, 0.25], [8, 0.085, 0.36, 0.066, 38, 0.262], [6, 0.05, 0.4, 0.06, 17, 0.27], [3, 0.018, 0.4, 0.052, 5, 0.27]], greens = ['#5f9640', '#6fa84a', '#83bb58', '#93c965'];
    return rings.map(([n, r, len, wide, lean, y], k) => {
      const g = join([...Array(n).keys()].map((i) => leaf(len, wide, -0.14, 0.022).rotateX((lean * PI) / 180).translate(0, 0, r).rotateY(((i + 0.5 * (k % 2)) / n) * TAU).translate(0, y, 0)));
      return part(g, greens[k], byHeight(g, 0.2, 0.75));
    });
  },
  hat_ramen: () => {
    const sticks = [[0.02, 0.0], [0.1, 0.05]].map(([dx, dz]) => stick([dx, 0.22, 0.12 + dz], [0.62 + dx, 0.66 + dz, -0.3 + dz], 0.017, 0.024, 10));
    // noodles, lifted by them
    const up = [-0.05, -0.02, 0.01, 0.04, 0.07].map((x, i) => cord([[x * 1.6 + 0.02, 0.2, 0.06 + 0.02 * (i % 2)], [x * 1.1 + 0.1, 0.33, 0.05], [0.17 + x * 0.6, 0.39 + 0.015 * i, 0.02], [0.25 + x * 0.4, 0.33, -0.01 - 0.01 * i], [0.24 + x, 0.2, -0.04]], 0.017, { n: 22, sides: 8 }));
    return [part(join(sticks), '#b98450', (x, y) => 0.3 + y * 0.6), part(join(up), '#f3d27a', (x, y) => 0.25 + (y - 0.2) * 2.4)];
  },
  hat_nest: () => {
    const egg = (x, y, z, t) => put(ball(0.098, [0.84, 1.12, 0.84], 20, 16), [x, y, z], [10, 0, t]);
    const eggs = [egg(-0.15, 0.2, 0.05, 14), egg(0.02, 0.2, 0.1, -4), egg(0.17, 0.2, 0.03, -18)], floor = dome(1, 0.2, 40, 8, [0.4, 0.06, 0.29]).translate(0, 0.115, 0);
    const o = [part(floor, '#8a5d3a', () => 0.35)];
    for (const g of eggs) o.push(part(g, '#a9d5df', byHeight(g, 0.2, 0.75)));
    // a little red bird
    const at = (g, p = [0, 0, 0], t = [0, 0, 0]) => put(g, p, t).rotateY(0.35).translate(0.0, 0.34, -0.05), body = at(ball(0.13, [0.9, 0.95, 1.12], 22, 16)), head = at(ball(0.098, [1, 0.98, 1], 20, 14), [0, 0.12, 0.07]);
    o.push(part(body, '#d95b50', byHeight(body, 0.2, 0.7)), part(head, '#dd6156', byHeight(head, 0.35, 0.75)));
    o.push(part(at(ball(0.098, [0.82, 1.05, 0.8], 18, 12), [0, -0.012, 0.075]), '#fbe6cf'));
    o.push(part(at(stick([0, 0, 0], [0, -0.008, 0.055], 0.024, 0.002, 10), [0, 0.112, 0.155]), '#f0a23c'));
    for (const k of [-1, 1]) o.push(part(at(ball(0.075, [0.34, 0.75, 1.15], 14, 10), [k * 0.112, 0.0, -0.02], [18, 0, k * 12]), '#b9423c'));
    o.push(part(at(brick(0.07, 0.022, 0.15, 0.01), [0, 0.03, -0.185], [28, 0, 0]), '#b9423c'));
    o.push(part(at(horn([[0, 0, 0], [0, 0.04, -0.015], [0, 0.062, -0.05]], (t) => 0.02 * (1 - t * 0.85), 8, 8), [0, 0.2, 0.06]), '#c94b43'));
    const e = [-1, 1].map((k) => at(ball(0.0165, [1, 1, 1], 10, 8), [k * 0.056, 0.138, 0.148]));
    o.push(part(join(e), '#241b1c'));
    return o;
  },
  hat_popcorn: () => {
    const at = spread(52, 0.02, 11, 0.7).map((p, i) => Object.assign(p, { w: 0.85 + ((i * 37) % 10) * 0.04 })), { g, s } = lumps({ at, wide: 0.27, high: 0.24, low: 0.02, nu: 112, nv: 40 });
    put(g, [0, 0.2, 0], [0, 0, 0], [0.43, 0.36, 0.43]);
    // the yellow hearts of some
    const d = dice(4), hearts = at.filter((_, i) => i % 3 === 0).map((p) => put(ball(0.034, [1.2, 0.8, 1], 9, 7), [p.x * 0.43 * 1.13 + (d() - 0.5) * 0.04, 0.2 + p.y * 0.36 * 1.13, p.z * 0.43 * 1.13]));
    return [part(g, '#fbeec8', s.map((v) => -0.25 + v * 1.45)), part(join(hearts), '#efc05c')];
  },
  hat_pancake: () => {
    const butter = put(brick(0.19, 0.085, 0.17, 0.02), [-0.03, 0.335, 0.02], [0, 24, 0]);
    const o = [poured(0.462, 0.272, [[-24, 0.34, 11], [8, 0.17, 9], [40, 0.27, 10], [80, 0.14, 12], [118, 0.3, 11], [160, 0.16, 12], [200, 0.33, 11], [240, 0.18, 12], [285, 0.26, 11], [318, 0.13, 9]], { rz: 0.452, c: '#c5702a', base: 0.05, over: 0.018 }), part(butter, '#fbe07d', byHeight(butter, 0.35, 0.8))];
    for (const [x, z, r] of [[0.15, 0.12, 0.062], [0.215, 0.01, 0.055]]) {
      const b = put(ball(r), [x, 0.3 + r * 0.8, z]);
      o.push(part(b, '#4b5a9b', byHeight(b, 0.2, 0.8)), part(put(ring(r * 0.34, r * 0.12, 14, 6), [x + r * 0.2, 0.3 + r * 1.72, z + r * 0.24], [20, 0, -14]), '#39457e'));
    }
    return o;
  },
  hat_pudding: () => [cream(0.2, 0.17, [0, 0.265, 0]), ...cherry(0.075, [0.0, 0.45, 0.01])],
  hat_moon: () => {
    const d = dome(1.075, 0.04, 60, 22), o = [part(d, '#3f4f94', (x, y) => 0.22 + 0.45 * y), part(ring(1.075, 0.045, 60, 10).translate(0, 0.05, 0), '#35437f')];
    const stars = [[-48, 26, 0.17, 12], [52, 20, 0.15, -14], [100, 38, 0.18, 8], [142, 22, 0.13, -20], [176, 44, 0.2, 10], [-142, 24, 0.15, 16], [-100, 46, 0.17, -8], [-84, 18, 0.11, 0], [18, 12, 0.1, 6], [-16, 11, 0.09, -10]];
    o.push(part(join(stars.map(([a, up, r, spin]) => onBall(star(r, 0.05), a, up, 1.085, spin))), '#f6cf62'));
    return o;
  },
  hat_antlers: () => {
    const at = spread(78, 0.03, 5, 0.6), { g, s } = lumps({ r: (d) => 1.05 + 0.03 * d.y, at, wide: 0.24, high: 0.1, low: 0.03, nu: 104, nv: 30 }), o = [part(g, '#7fae4c', s)], d = dice(9);
    // leaves out of it
    const leaves = [[], []];
    spread(64, 0.02, 8, 0.8).forEach((p, i) => leaves[i % 2].push(onBall(leaf(0.24, 0.085, 0.2, 0.03), (Math.atan2(p.x, p.z) * 180) / PI, (Math.asin(p.y) * 180) / PI, 1.11, d() * 360).translate(0, 0, 0)));
    o.push(part(join(leaves[0]), '#94c25a'), part(join(leaves[1]), '#5f9440'));
    for (const [a, up, r] of [[-34, 34, 0.12], [30, 22, 0.13], [-70, 20, 0.11], [80, 42, 0.12], [150, 30, 0.12], [-140, 36, 0.12]]) for (const [f, c] of bloom(r, '#fffaf0', '#f3c446')) o.push(part(onBall(f, a, up, 1.2), c));
    o.push(part(join([[4, 40], [12, 36], [-12, 14], [54, 26], [62, 30], [-52, 40], [120, 24], [-110, 26], [178, 40], [-168, 34]].map(([a, up]) => onBall(ball(0.062, [1, 1, 1], 12, 9), a, up, 1.2))), '#d9453f'));
    // a lantern on each antler
    for (const k of [-1, 1]) {
      const x = k * 1.32, y = 1.62;
      o.push(part(cord([[x, y + 0.28, 0], [x, y + 0.14, 0]], 0.018), '#7a5a35'), part(put(ring(0.05, 0.014, 14, 6), [x, y + 0.13, 0], [90, 0, 0]), '#c59a45'));
      o.push(part(join([lathe([[0.001, 0.12], [0.03, 0.115], [0.11, 0.05], [0.115, 0.035], [0.001, 0.035]].reverse(), 6).translate(x, y - 0.02, 0), lathe([[0.001, -0.18], [0.1, -0.18], [0.1, -0.145], [0.001, -0.145]], 6).translate(x, y - 0.02, 0)]), '#c59a45'));
      o.push(part(lathe([[0.001, -0.15], [0.075, -0.15], [0.09, 0.04], [0.001, 0.04]], 12).translate(x, y - 0.02, 0), '#ffe9a0', () => 0.85));
    }
    return o;
  },
  // (on the head itself) its tube: from the mouth round the cheek and up at the side
  face_snorkel: () => [
    part(cord([[0.012, 0.098, 0.224], [0.06, 0.082, 0.224], [0.125, 0.078, 0.2], [0.19, 0.105, 0.155], [0.238, 0.17, 0.1], [0.262, 0.27, 0.058], [0.27, 0.38, 0.022], [0.268, 0.49, -0.012], [0.262, 0.58, -0.04]], 0.0165, { n: 60, sides: 14 }), '#f08a35'),
    part(join([ball(0.03, [1.25, 0.72, 0.62], 16, 12).translate(0, 0.1, 0.217), put(ring(0.0185, 0.0055, 20, 8), [0.2585, 0.25, 0.066], [18, 0, -6]), put(ring(0.0175, 0.005, 20, 8), [0.263, 0.565, -0.036], [14, 0, 4])]), '#3b3e47'),
  ],
  // (the original's own eyes are full of holes)
  hat_spider: () => [
    part(join([-1, 1].map((k) => put(ball(0.078, [0.98, 1, 0.62], 20, 14), [k * 0.121, 0.072, 0.03], [-22, k * 20, 0]))), '#231c26'),
    part(join([-1, 1].flatMap((k) => [put(ball(0.02, [1, 1, 0.5], 10, 8), [k * 0.121 + 0.026, 0.112, 0.064], [-32, k * 24, 0]), put(ball(0.009, [1, 1, 0.5], 8, 6), [k * 0.121 - 0.024, 0.048, 0.077], [-10, k * 20, 0])])), '#fffdf8', () => 1),
  ],
  hat_sheep: () => {
    // its wool all round the head
    const at = spread(50, -0.02, 13, 0.4), { g, s } = lumps({ r: () => 1.03, at, wide: 0.235, high: 0.19, low: 0.0, nu: 120, nv: 40 });
    return [part(g, '#fbf1df', s.map((v) => v * 1.15))];
  },
  hat_rosecrown: () => {
    // a few more round the back
    const o = [], at = (g, a, y) => g.rotateY((a * PI) / 180).translate(Math.sin((a * PI) / 180) * 0.4, y, Math.cos((a * PI) / 180) * 0.4);
    for (const [a, y, c] of [[118, 0.02, '#e2636f'], [148, -0.03, '#f39aa8'], [180, 0.03, '#d9434c'], [212, -0.03, '#f39aa8'], [242, 0.02, '#e2636f']]) {
      const rose = [ball(0.13, [1, 1, 0.62], 20, 14)];
      for (let i = 0; i < 5; i++) rose.push(put(ball(0.075, [1.25, 0.9, 0.55], 12, 8), [0, 0.085, 0.03]).rotateZ((i / 5) * TAU));
      for (let i = 0; i < 3; i++) rose.push(put(ball(0.045, [1.3, 0.8, 0.7], 10, 7), [0, 0.035, 0.075]).rotateZ((i / 3) * TAU + 0.5));
      o.push(part(at(join(rose), a, y), c, null));
    }
    for (const [a, y, t] of [[100, 0.04, 40], [132, 0.07, -20], [164, -0.08, 160], [164, 0.09, 20], [196, 0.09, -20], [196, -0.08, 200], [228, 0.07, 20], [260, 0.04, -40]]) o.push(part(at(leaf(0.17, 0.07, 0.25).rotateZ((t * PI) / 180).translate(0, 0, 0.05), a, y), '#6d9c4a'));
    return o;
  },
  hat_flame: () => {
    // the iron ring it burns in
    const band = lathe([[0.99, -0.02], [1.085, -0.02], [1.1, 0.02], [1.1, 0.2], [1.085, 0.24], [0.99, 0.24], [0.99, -0.02]], 60).translate(0, 0.46, 0), rivets = Array.from({ length: 14 }, (_, i) => onBall(ball(0.042, [1, 1, 0.6], 10, 8), (i / 14) * 360, 0, 1.1).translate(0, 0.57, 0));
    return [part(band, '#6a5550', (x, y) => 0.3 + (y - 0.44) * 1.6), part(join(rivets), '#a78d7f')];
  },
  hat_cloud: () => {
    const at = spread(30, 0.0, 21, 0.8).map((p, i) => Object.assign(p, { w: 0.8 + ((i * 53) % 10) * 0.05 })), { g, s } = lumps({ r: (d) => 1.05 + 0.1 * (1 - d.y), at, wide: 0.44, high: 0.2, low: -0.02, nu: 108, nv: 36 });
    const o = [part(g, '#eaf3fb', s.map((v) => v * 1.12))];
    // more of it at its foot
    const puffs = Array.from({ length: 15 }, (_, i) => { const a = (i / 15) * TAU + 0.1, r = 0.27 + 0.06 * ((i * 7) % 3); return ball(r, [1, 0.86, 1], 18, 12).translate(Math.sin(a) * 1.13, 0.17 + 0.03 * ((i * 5) % 3), Math.cos(a) * 1.13); });
    o.push(...puffs.map((p) => part(p, '#eaf3fb', byHeight(p, 0.1, 0.72))));
    // the rainbow over it
    ['#ef6f66', '#f7a64f', '#f9dc6a', '#7fc77c', '#6fb1e6', '#9b86d3'].forEach((c, i) => {
      const R = 1.16 - i * 0.092, N = 44, pts = Array.from({ length: N + 1 }, (_, j) => { const a = (j / N) * PI; return [Math.cos(a) * R, Math.sin(a) * R * 1.02 + 0.62, -0.06]; });
      o.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 60, 0.05, 8, false).scale(1, 1, 2.4).translate(0, 0, 0.084), c));
    });
    for (const [a, up, r, spin] of [[-28, 30, 0.2, 12], [26, 25, 0.18, -10], [165, 30, 0.2, 8]]) o.push(part(onBall(star(r, 0.09), a, up, 1.27, spin), '#f8cf56'));
    return o;
  },
  hat_crystal: () => {
    const ice = '#8fd0f2', deep = '#6db4e8', rock = (r, len, at, turn, seed, c = ice) => {
      const g = new THREE.CylinderGeometry(r * 0.94, r, len * 0.62, 6, 1).translate(0, len * 0.31, 0), tip = new THREE.ConeGeometry(r * 0.94, len * 0.38, 6, 1).translate(0, len * 0.81, 0);
      return cut(put(join([g, tip]), at, turn), c, 0.2, 1, seed);
    };
    const cap = new THREE.IcosahedronGeometry(1.09, 2), p = cap.attributes.position, d = dice(3), moved = new Map();
    for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); if (!moved.has(k)) moved.set(k, 1 + (d() - 0.4) * 0.07); const m = moved.get(k); p.setXYZ(i, p.getX(i) * m, p.getY(i) < 0.16 ? 0.16 : p.getY(i) * m, p.getZ(i) * m); }
    const top = [], src = cap.index ? cap.toNonIndexed() : cap, q = src.attributes.position;
    for (let i = 0; i < q.count; i += 3) if (![0, 1, 2].every((k) => q.getY(i + k) <= 0.161)) for (let k = 0; k < 3; k++) top.push(q.getX(i + k), q.getY(i + k), q.getZ(i + k));
    const o = [cut(made(top, [...Array(top.length / 3).keys()]), ice, 0.25, 0.95, 12)];
    o.push(rock(0.25, 0.95, [0, 0.95, 0.12], [8, 10, 0], 1), rock(0.18, 0.7, [-0.34, 0.88, 0.1], [4, 30, 26], 2, deep), rock(0.18, 0.7, [0.34, 0.88, 0.1], [4, -20, -26], 3, deep), rock(0.17, 0.62, [-0.66, 0.66, 0], [0, 12, 52], 4), rock(0.17, 0.62, [0.66, 0.66, 0], [0, -12, -52], 5), rock(0.17, 0.6, [0, 0.86, -0.4], [-34, 0, 4], 6, deep));
    // cheek guards and the neck, cut from one shell round the head
    const shell = [];
    const P = (a, y, R) => [Math.sin((a * PI) / 180) * R, y, Math.cos((a * PI) / 180) * R], jag = [0.05, -0.03, 0.02, -0.05, 0.03, 0, -0.02];
    const low = (a) => { const t = Math.abs(((a + 540) % 360) - 180), k = jag[Math.round(a / 12) % 7]; return (t < 80 ? -0.66 : -0.66 + 0.26 * smooth(80, 130, t)) + k; };
    const quad = (A, B, C, D) => shell.push(...A, ...B, ...C, ...A, ...C, ...D);
    // (its inside too: the cheeks stand free)
    for (let a = 42; a < 318; a += 12) for (const [k, turn] of [[0, 0], [-0.05, 1]]) {
      const b = a + 12, m = (t) => low(t) * 0.45 + 0.06 + jag[(Math.round(t / 12) + 3) % 7] * 1.4, q = [[P(a, m(a), 1.11 + k), P(b, m(b), 1.13 + k), P(b, 0.2, 1.13 + k), P(a, 0.2, 1.13 + k)], [P(a, low(a), 1.05 + k * 0.3), P(b, low(b), 1.05 + k * 0.3), P(b, m(b), 1.13 + k), P(a, m(a), 1.11 + k)]];
      for (const [A, B, C, D] of q) if (turn) quad(B, A, D, C); else quad(A, B, C, D);
    }
    const sh = made(shell, [...Array(shell.length / 3).keys()]);
    o.push(cut(sh, deep, 0.15, 0.85, 8));
    o.push(part(ring(1.135, 0.06, 60, 10).scale(1, 1.5, 1).translate(0, 0.17, 0), '#c3ccd6', (x, y) => 0.3 + (y - 0.08) * 3), part(join([-60, -30, 0, 30, 60, 100, 140, 180, 220, 260].map((a) => onBall(ball(0.04, [1, 1, 0.6], 10, 7), a, 0, 1.2).translate(0, 0.17, 0))), '#eef2f6'));
    return o;
  },
  hat_ufo: () => {
    // its pilot looks out
    const body = ball(0.15, [1, 1.02, 0.95], 24, 18).translate(0, 0.17, 0), o = [part(body, '#93cf5c', byHeight(body, 0.2, 0.75))];
    o.push(part(join([-1, 1].map((k) => put(ball(0.05, [0.78, 1.15, 0.5], 14, 10), [k * 0.058, 0.185, 0.122], [0, k * 22, k * -14]))), '#241b1c'), part(join([-1, 1].map((k) => ball(0.014, [1, 1, 0.5], 8, 6).translate(k * 0.05 + 0.012, 0.207, 0.145))), '#fffdf8', () => 1));
    o.push(part(cord([[-0.025, 0.118, 0.142], [0, 0.108, 0.146], [0.025, 0.118, 0.142]], 0.0055, { n: 8, sides: 6 }), '#4d7a2c'));
    for (const k of [-1, 1]) o.push(part(cord([[k * 0.05, 0.3, 0], [k * 0.075, 0.37, 0.01], [k * 0.11, 0.41, 0.02]], 0.011, { n: 10, sides: 7 }), '#7cb84a'), part(ball(0.03, [1, 1, 1], 12, 9).translate(k * 0.115, 0.42, 0.02), '#f7a0b4'));
    // its hands on the edge
    o.push(part(join([-1, 1].map((k) => ball(0.032, [1.1, 0.8, 1], 10, 8).translate(k * 0.13, 0.095, 0.1))), '#93cf5c'));
    return o;
  },
  hat_squid: () => {
    // arms round its foot, short in front
    const arms = [];
    for (let i = 0; i < 12; i++) {
      const a = 32 + (i / 11) * 296, t = Math.min(a, 360 - a), long = 0.1 + 0.32 * smooth(40, 110, t), s = Math.sin((a * PI) / 180), c = Math.cos((a * PI) / 180), side = i % 2 ? 0.05 : -0.05;
      arms.push(horn([[s * 0.375, -0.36, c * 0.375], [s * 0.41 + c * side * 0.5, -0.4 - long * 0.42, c * 0.41 - s * side * 0.5], [s * 0.42 + c * side, -0.4 - long * 0.8, c * 0.42 - s * side], [s * 0.47 + c * side * 1.8, -0.4 - long, c * 0.47 - s * side * 1.8]], (q) => 0.05 * (1 - 0.55 * q), 10, 16));
    }
    return [part(join(arms), '#f9d4cf', (x, y) => 0.6 + (y + 0.4) * 1.1), part(ring(0.4, 0.028, 48, 8).translate(0, -0.4, 0), '#e58f92')];
  },
  hat_hermit: () => {
    // who lives in it: eyes on stalks and two claws in front
    const o = [], c = '#e8633f';
    for (const k of [-1, 1]) {
      o.push(part(cord([[k * 0.09, -0.28, 0.4], [k * 0.105, -0.17, 0.5], [k * 0.12, -0.08, 0.53]], 0.024), c), part(ball(0.05, [1, 1, 1], 16, 12).translate(k * 0.123, -0.045, 0.535), '#fffaf2'));
      const e = ball(0.03, [1, 1.1, 0.7], 12, 9).translate(k * 0.12, -0.043, 0.572);
      o.push(part(e, '#241b1c'));
      const arm = cord([[k * 0.24, -0.36, 0.36], [k * 0.36, -0.38, 0.45], [k * 0.4, -0.31, 0.53]], 0.034), palm = put(ball(0.1, [0.82, 1.15, 0.6], 16, 12), [k * 0.405, -0.22, 0.555], [0, k * 20, k * -10]);
      o.push(part(arm, c), part(palm, c, byHeight(palm, 0.3, 0.75)));
      o.push(part(join([horn([[k * 0.45, -0.16, 0.555], [k * 0.475, -0.08, 0.56], [k * 0.43, -0.015, 0.565]], (t) => 0.042 * (1 - t * 0.8), 10, 10), horn([[k * 0.36, -0.16, 0.555], [k * 0.335, -0.09, 0.56], [k * 0.375, -0.03, 0.565]], (t) => 0.034 * (1 - t * 0.8), 10, 10)]), c, (x, y) => 0.45 + (y + 0.16) * 1.8));
    }
    return o;
  },

  // ---------------------------------------------------------------- backpacks (+z looks away from the wearer)
  pack_popcornbox: () => popped(0.44, 0.4, 0.44, 0.36, 0.9),
  pack_present: () => bow(0.42, '#f29ab8', [0, 0.52, 0.12], [-12, 0, 0], { deep: '#e8829f', tails: 1.15 }),
  pack_sunpot: () => {
    const leaves = [-1, 1].map((k) => put(leaf(0.5, 0.17, 0.25), [k * 0.1, 0.24, 0.1], [0, k * 20, k * -62]));
    return [part(dome(0.43, 0.2, 40, 6, [1, 0.12, 1]).translate(0, 0.2, 0), '#6b4a34'), part(cord([[0, 0.2, 0], [0.01, 0.42, -0.03], [0, 0.62, -0.03]], 0.035), '#6fa347'), part(join(leaves), '#7fb44e')];
  },
  pack_cactuspot: () => {
    const z = (x, y) => Math.sqrt(Math.max(0, (0.27 + (y + 0.72) * 0.13) ** 2 - x * x)), pot = lathe([[0.001, -0.74], [0.26, -0.74], [0.275, -0.71], [0.325, -0.36], [0.375, -0.36], [0.385, -0.34], [0.385, -0.23], [0.37, -0.215], [0.33, -0.215], [0.32, -0.25], [0.001, -0.25]], 44);
    return [part(pot, '#cf7a4e', (x, y) => 0.3 + (y + 0.74) * 0.6), part(ring(0.31, 0.03, 40, 6).translate(0, -0.25, 0), '#7a5338'), ...smile(-0.5, 0.115, 0.034, z)];
  },
  pack_cupramen: () => {
    const d = dice(5), noodles = Array.from({ length: 15 }, (_, i) => { const r = 0.06 + 0.024 * i, a0 = d() * TAU; return cord(Array.from({ length: 9 }, (_, j) => { const a = a0 + (j / 8) * 4.6; return [Math.cos(a) * r * (1 + 0.1 * Math.sin(a * 3 + i)), 0.33 + 0.022 * Math.sin(a * 2.3 + i * 1.7) + 0.02 * (i % 3), Math.sin(a) * r]; }), 0.026, { n: 40, sides: 7 }); });
    const egg = put(ball(0.13, [1.15, 0.55, 0.95], 22, 14), [0.17, 0.4, 0.17], [22, 0, -8]), yolk = put(ball(0.07, [1.1, 0.5, 0.95], 16, 10), [0.17, 0.445, 0.19], [22, 0, -8]);
    // the lid, pulled up at the back
    const N = 30, M = 8, pos = [], idx = [], R = 0.4, on = (x, y, k) => [x, 0.36 + (y + R), -0.3 - 0.35 * x * x - 0.5 * (y + R) ** 2 + 0.55 * (y + R) + k * 0.014];
    for (const k of [1, -1]) for (let i = 0; i <= M; i++) for (let j = 0; j < N; j++) { const a = (j / N) * TAU, r = (i / M) * R; pos.push(...on(Math.cos(a) * r, Math.sin(a) * r, k)); }
    const S = (M + 1) * N;
    for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { const a = i * N + j, b = i * N + ((j + 1) % N); idx.push(a, a + N, b, b, a + N, b + N, a + S, b + S, a + N + S, b + S, b + N + S, a + N + S); }
    for (let j = 0; j < N; j++) { const a = M * N + j, b = M * N + ((j + 1) % N); idx.push(a, a + S, b, b, a + S, b + S); }
    const lid = put(made(pos, idx), [-0.04, 0, 0.02], [0, 10, 6]);
    const sticks = [[0.0, 0.0], [0.09, 0.03]].map(([dx, dz]) => stick([0.08 + dx, 0.34, -0.02 + dz], [0.36 + dx, 0.95, -0.2 + dz], 0.018, 0.025, 10));
    return [part(dome(0.44, 0.1, 40, 6, [1, 0.1, 1]).translate(0, 0.29, 0), '#d99a45'), part(join(noodles), '#f4d27c'), part(egg, '#fff8ec'), part(yolk, '#f6a93b'), part(lid, '#dfe5ea', (x, y) => 0.35 + (y - 0.3) * 0.5), part(join(sticks), '#c08a55'), part(join([[-0.2, 0.42, 0.2], [-0.1, 0.42, 0.28], [-0.26, 0.41, 0.06]].map((q) => put(ring(0.036, 0.015, 14, 6), q, [20, 0, 10]))), '#7fb858')];
  },
  pack_fries: () => {
    // the red paper box: narrow at its foot, its front edge dips in the middle
    const NU = 72, NV = 12, pos = [], idx = [], s = [], at = (u, v) => {
      const a = (u / NU) * TAU, [c, q] = [Math.cos(a), Math.sin(a)], e = (t) => Math.sign(t) * Math.abs(t) ** 0.36, X = e(q), Z = e(c), top = 0.06 + (Z > 0 ? -0.2 : 0.12) * (1 - Math.abs(X) ** 2.2) + 0.04 * Math.abs(X), y = -0.78 + (top + 0.78) * v, k = (y + 0.78) / 0.84;
      return [X * (0.36 + 0.17 * k), y, Z * (0.2 + 0.16 * k)];
    };
    for (const inside of [0, 1]) for (let i = 0; i <= NV; i++) for (let j = 0; j < NU; j++) { const [x, y, z] = at(j, i / NV), k = inside ? 0.95 : 1; pos.push(x * k, y, z * k); s.push(inside ? 0.2 : 0.35 + 0.25 * (i / NV)); }
    for (const [o, t] of [[0, 0], [(NV + 1) * NU, 1]]) for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) { const a = o + i * NU + j, b = o + i * NU + ((j + 1) % NU); if (t) idx.push(a, a + NU, b, b, a + NU, b + NU); else idx.push(a, b, a + NU, b, b + NU, a + NU); }
    for (let j = 0; j < NU; j++) { const a = NV * NU + j, b = NV * NU + ((j + 1) % NU), o = (NV + 1) * NU; idx.push(a, b, a + o, b, b + o, a + o); }
    const c = pos.length / 3; pos.push(0, -0.78, 0); s.push(0.2); for (let j = 0; j < NU; j++) idx.push(j, c, (j + 1) % NU);
    const z = (x, y) => 0.2 + 0.16 * ((y + 0.78) / 0.84);
    return [part(made(pos, idx), '#e0483e', s), ...smile(-0.38, 0.13, 0.036, z, { eye: '#fff6ea', line: '#fff6ea', cheek: '#f08c7c' })];
  },
  pack_meat: () => {
    const c = '#f7ecd9', a = boneEnd(0.11, 0.16).translate(0, 0.45, 0), b = boneEnd(0.11, 0.14).rotateZ(PI).translate(0, -0.45, 0);
    return [part(a, c, byHeight(a, 0.35, 0.7)), part(b, c, byHeight(b, 0.2, 0.6))].map((q) => ({ ...q, g: q.g.rotateZ((-20 * PI) / 180) }));
  },
  pack_jetpack: () => {
    const o = [part(brick(0.3, 0.42, 0.26, 0.05), '#868c94'), part(put(brick(0.24, 0.24, 0.06, 0.03), [0, 0.06, 0.14]), '#6a7079')];
    o.push(part(put(lathe([[0.001, 0], [0.085, 0], [0.085, 0.03], [0.001, 0.035]].slice(), 28), [0, 0.06, 0.165], [90, 0, 0]), '#fbf6ea'), part(put(ring(0.088, 0.016, 28, 8), [0, 0.06, 0.18], [90, 0, 0]), '#d2a545'), part(put(brick(0.014, 0.075, 0.012, 0.004, 1), [0.018, 0.085, 0.208], [0, 0, -34]), '#dd453c'));
    o.push(part(join([-1, 1].flatMap((k) => [0.14, -0.12].map((y) => stick([k * 0.08, y, 0], [k * 0.3, y, 0], 0.035)))), '#4d535b'));
    return o;
  },
  pack_oxygen: () => {
    const o = [];
    for (const k of [-1, 1]) o.push(part(join([stick([k * 0.225, 0.46, 0], [k * 0.225, 0.62, 0], 0.05, 0.045), put(ring(0.06, 0.022, 16, 8), [k * 0.225, 0.64, 0]), ball(0.035).translate(k * 0.225, 0.645, 0)]), '#9aa2ab'));
    o.push(part(join([stick([-0.225, 0.545, 0], [0.225, 0.545, 0], 0.028), stick([-0.36, 0.545, 0], [-0.225, 0.545, 0], 0.036), ball(0.055, [1, 1, 1], 14, 10).translate(-0.37, 0.545, 0)]), '#7e868f'));
    o.push(part(cord([[0.225, 0.545, 0.02], [0.36, 0.56, 0.05], [0.47, 0.42, 0.1], [0.485, 0.1, 0.14], [0.44, -0.18, 0.18], [0.33, -0.34, 0.22], [0.22, -0.32, 0.26]], 0.03, { n: 44 }), '#3c4148'), part(put(brick(0.12, 0.1, 0.08, 0.03), [0.2, -0.32, 0.27]), '#5a616a'), part(put(brick(0.13, 0.36, 0.1, 0.03), [0, 0.0, -0.06]), '#3c4148'));
    return o;
  },
  pack_toolbox: () => {
    const o = [], wood = '#c98a4e', iron = '#b4bcc4';
    // a hammer, a wrench, a saw and a ruler
    o.push(part(stick([-0.27, -0.3, 0.2], [-0.36, 0.3, 0.24], 0.042, 0.035), wood), part(join([put(brick(0.17, 0.12, 0.13, 0.03), [-0.3, 0.34, 0.24], [0, 0, 8]), put(horn([[-0.38, 0.34, 0.24], [-0.47, 0.35, 0.24], [-0.55, 0.28, 0.24]], (t) => 0.05 * (1 - t * 0.7), 10, 10), [0, 0, 0]), stick([-0.22, 0.35, 0.24], [-0.15, 0.36, 0.24], 0.07, 0.075, 14)]), '#8d959e'));
    const jaw = plate(shapeOf([[-0.05, -0.3], [0.05, -0.3], [0.05, 0.1], [0.13, 0.2], [0.13, 0.34], [0.05, 0.3], [0.045, 0.2], [-0.045, 0.2], [-0.05, 0.3], [-0.13, 0.34], [-0.13, 0.2], [-0.05, 0.1]]), 0.06, 0.02);
    o.push(part(put(jaw, [-0.07, 0.02, 0.18], [0, 0, 6]), iron));
    const blade = plate(shapeOf([[-0.12, -0.3], [0.1, -0.3], [0.13, 0.16], [-0.09, 0.16]]), 0.03, 0.008), grip = plate(shapeOf([[-0.14, 0.14], [0.17, 0.14], [0.19, 0.24], [0.12, 0.36], [-0.05, 0.37], [-0.13, 0.28]]), 0.075, 0.025);
    o.push(part(put(blade, [0.13, 0.0, 0.12], [0, 0, -6]), '#d3d9de'), part(put(grip, [0.13, 0.0, 0.12], [0, 0, -6]), wood), part(put(ball(0.05, [1.3, 0.9, 1.6], 14, 10), [0.17, 0.25, 0.13], [0, 0, -6]), '#7a4a2a'));
    o.push(part(put(brick(0.1, 0.62, 0.03, 0.01), [0.31, 0.08, 0.2], [0, 0, -12]), '#f3cf59'), part(join([0, 1, 2, 3, 4].map((i) => put(brick(0.045, 0.012, 0.012, 0.003, 1), [0.31 + 0.022 + i * 0.0145, 0.14 + i * 0.06, 0.218], [0, 0, -12]))), '#6b4e1e'));
    o.push(part(brick(0.76, 0.05, 0.5, 0.02).translate(0, -0.07, 0.15), '#6f2422'));
    return o;
  },
  pack_cocoa: () => {
    const x = -0.115, o = [part(dome(0.345, 0.1, 40, 6, [1, 0.1, 1.05]).translate(x, 0.25, 0), '#8a5638')];
    o.push(cream(0.25, 0.3, [x - 0.02, 0.26, -0.03]));
    for (const [dx, dz, t] of [[-0.2, 0.17, 20], [0.02, 0.24, -14], [0.21, 0.16, 38]]) { const m = put(brick(0.13, 0.11, 0.13, 0.035), [x + dx, 0.32, dz], [10, t, 6]); o.push(part(m, '#fff4ea', byHeight(m, 0.3, 0.7))); }
    const stickOf = join([-1, 1].map((k) => put(stick([0, 0, 0], [0, 0.52, 0], 0.038, 0.038, 12), [k * 0.03, 0, 0])));
    o.push(part(put(stickOf, [x + 0.17, 0.2, -0.12], [-12, 0, -22]), '#b5713f'));
    o.push(part(join(spread(16, 0.35, 9, 0.8).map((p) => ball(0.014, [1.4, 0.8, 1], 6, 5).translate(x - 0.02 + p.x * 0.19, 0.3 + p.y * 0.17, -0.03 + p.z * 0.19))), '#7a4a2f'));
    return o;
  },
  pack_cauldron: () => {
    const o = [part(dome(0.33, 0.1, 40, 6, [1, 0.14, 1]).translate(0, 0.27, 0), '#8fd64f')], bubbles = [[-0.12, 0.33, 0.16, 0.075], [0.06, 0.34, 0.2, 0.055], [-0.02, 0.35, 0.02, 0.09], [0.16, 0.33, 0.08, 0.06], [-0.2, 0.33, 0.0, 0.05], [-0.06, 0.62, 0.05, 0.05], [0.05, 0.76, 0.02, 0.034], [-0.16, 0.5, 0.06, 0.03]];
    for (const [x, y, z, r] of bubbles) { const b = ball(r, [1, 1, 1], 14, 10).translate(x, y, z); o.push(part(b, '#a5e263', byHeight(b, 0.35, 0.85))); }
    // slime over the edge
    o.push(part(join([[-14, 0.34, 0.052], [6, 0.2, 0.04], [22, 0.13, 0.03]].map(([a, far, r]) => { const q = (a * PI) / 180, p = (y, R) => [Math.sin(q) * R, y, Math.cos(q) * R]; return horn([p(0.3, 0.3), p(0.375, 0.345), p(0.33, 0.395), p(0.33 - far * 0.5, 0.375), p(0.33 - far, 0.385)], (t) => r * (0.75 + 0.45 * t), 10, 22); })), '#9adb58'));
    o.push(part(stick([-0.12, 0.2, -0.05], [-0.36, 0.82, -0.12], 0.034, 0.04), '#a0693f'), part(put(ball(0.075, [0.9, 1.4, 0.5], 14, 10), [-0.375, 0.86, -0.12], [0, 0, 21]), '#a0693f'));
    const bone = put(boneEnd(0.075, 0.4), [0.1, 0.25, -0.05], [-6, 0, -26]);
    o.push(part(bone, '#f5ead8', byHeight(bone, 0.35, 0.7)));
    return o;
  },
  pack_samgak: () => {
    const { g, s } = lumps({ at: spread(60, -0.98, 7, 0.6), wide: 0.24, high: 0.05, low: -0.98, nu: 80, nv: 40 });
    put(g, [0, -0.24, -0.01], [0, 0, 0], [0.36, 0.25, 0.14]);
    const nori = put(brick(0.47, 0.47, 0.37, 0.05, 4), [0, -0.27, 0]);
    return [part(g, '#fdf8ee', s.map((v) => v * 1.1)), part(nori, '#2f4a37', byHeight(nori, 0.35, 0.65))];
  },
  pack_ufopack: () => {
    const o = [], body = lathe([[0.001, -0.17], [0.3, -0.17], [0.52, -0.1], [0.655, -0.02], [0.67, 0.01], [0.65, 0.045], [0.52, 0.115], [0.42, 0.145], [0.4, 0.15], [0.001, 0.15]].slice(), 64).rotateX(PI / 2);
    o.push(part(body, '#aeb7c0', (x, y, z) => 0.3 + 0.35 * Math.min(1, Math.max(0, (y + 0.67) / 1.34)) + 0.1 * (z > 0)));
    o.push(part(lathe([[0.001, 0], [0.375, 0], [0.375, 0.02], [0.001, 0.06]], 48).rotateX(PI / 2).translate(0, 0, 0.145), '#4fae9f'), part(ring(0.39, 0.036, 56, 10).rotateX(PI / 2).translate(0, 0, 0.155), '#8c969f'), part(ring(0.665, 0.022, 64, 8).rotateX(PI / 2).translate(0, 0, 0.01), '#7c8690'));
    ['#f7d154', '#5fa8ee', '#ee5b52', '#6fcf68', '#ee5b52', '#5fa8ee', '#f7d154', '#ee5b52'].forEach((c, i) => { const a = PI / 2 - (i / 8) * TAU; o.push(part(ball(0.055, [1, 1, 0.6], 14, 10).translate(Math.cos(a) * 0.535, Math.sin(a) * 0.535, 0.115), c, () => 0.62)); });
    return o;
  },
  pack_jackbox: () => {
    const N = 90, coil = Array.from({ length: N + 1 }, (_, i) => { const a = (i / N) * TAU * 4.5; return [Math.cos(a) * 0.13, -0.18 + (i / N) * 0.34, 0.16 + Math.sin(a) * 0.13]; });
    return [part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil.map((p) => V(...p))), 120, 0.024, 7, false), '#a9b1ba'), part(brick(0.6, 0.03, 0.5, 0.01).translate(0, -0.12, 0.16), '#6d4a20')];
  },
  pack_pumpkinpail: () => {
    const o = [part(dome(0.33, 0.1, 36, 6, [1, 0.2, 1]).translate(0, 0.27, 0), '#6a3b2a')], C = ['#ef6f8f', '#7ac7ea', '#f6cf57', '#9a7fd6', '#7fcf7c', '#f29a4c'];
    [[-0.2, 0.36, 0.14, 20], [0.0, 0.38, 0.22, -14], [0.2, 0.36, 0.12, 40], [-0.08, 0.4, 0.0, 70], [0.1, 0.42, 0.04, -40], [-0.22, 0.36, -0.08, -20], [0.2, 0.36, -0.1, 14], [0.0, 0.38, -0.2, 0]].forEach(([x, y, z, t], i) => o.push(sweet(0.075, C[i % 6], [x, y, z], [t * 0.4, t, t * 0.7])));
    const pop = put(ball(0.115, [1, 1, 0.45], 20, 14), [0.17, 0.66, 0.02], [0, 12, 0]);
    o.push(part(stick([0.12, 0.3, 0], [0.165, 0.6, 0.02], 0.015), '#fbf6ea'), part(pop, '#f27f9d'), part(put(cord(Array.from({ length: 22 }, (_, i) => { const a = i * 0.62, r = 0.012 + i * 0.0042; return [Math.cos(a) * r, Math.sin(a) * r, 0.047 * Math.sqrt(1 - Math.min(1, r / 0.115) ** 2)]; }), 0.011, { n: 60, sides: 6 }), [0.17, 0.66, 0.02], [0, 12, 0]), '#fff3f2'));
    o.push(part(cord([[-0.44, 0.2, 0], [-0.43, 0.46, -0.05], [-0.26, 0.76, -0.1], [0, 0.88, -0.12], [0.26, 0.76, -0.1], [0.43, 0.46, -0.05], [0.44, 0.2, 0]], 0.034, { n: 50 }), '#3d3a42'));
    return o;
  },
  pack_honey: () => {
    const o = [part(dome(0.31, 0.1, 40, 6, [1, 0.12, 1]).translate(0, 0.33, 0), '#f3ac2f')];
    o.push(part(join([[-32, 0.4, 0.06], [-10, 0.26, 0.05], [10, 0.5, 0.062], [30, 0.2, 0.045]].map(([a, far, r]) => { const q = (a * PI) / 180, p = (y, R) => [Math.sin(q) * R, y, Math.cos(q) * R]; return horn([p(0.36, 0.26), p(0.42, 0.33), p(0.37, 0.375), p(0.37 - far * 0.5, 0.365 + far * 0.1), p(0.37 - far, 0.37 + far * 0.18)], (t) => r * (0.8 + 0.4 * t), 10, 22); })), '#f5b334', (x, y) => 0.45 + (y - 0.1) * 0.7));
    // the dipper
    o.push(part(stick([0.06, 0.3, -0.05], [0.26, 0.88, -0.1], 0.028, 0.034), '#a86d3c'), part(put(ball(0.05), [0.265, 0.9, -0.1]), '#a86d3c'));
    // a bee on its front
    const at = (g, p = [0, 0, 0], t = [0, 0, 0]) => put(g, p, t).rotateZ(0.25).translate(0.2, -0.02, 0.44), body = at(ball(0.085, [1.3, 1, 0.9], 20, 14));
    o.push(part(body, '#f8cd4b', byHeight(body, 0.3, 0.75)), part(join([-0.02, 0.055].map((x) => at(ring(0.081, 0.014, 22, 8).rotateZ(PI / 2).scale(1, 1, 0.9), [x, 0, 0]))), '#4a3426'), part(join([-1, 1].map((k) => at(ball(0.062, [0.62, 1.1, 0.25], 12, 9), [0.005 + k * 0.03, 0.105, 0.02 * k], [10, 0, k * -20]))), '#eaf4fb', () => 0.75), part(at(ball(0.014), [-0.085, 0.022, 0.05]), '#241b1c'));
    return o;
  },
  pack_saunapail: () => {
    // a birch whisk and a ladle
    const o = [], d = dice(8), leaves = [[], []];
    for (let i = 0; i < 46; i++) { const h = d(), a = d() * TAU, r = 0.06 + 0.12 * Math.sin(PI * (0.15 + h * 0.75)); leaves[i % 2].push(put(leaf(0.15, 0.05, 0.2, 0.014), [Math.cos(a) * r, 0.12 + h * 0.46, Math.sin(a) * r], [20 * Math.sin(a) * 2, (-a * 180) / PI + 90, -20 * Math.cos(a) * 2])); }
    const lean = (g) => g.rotateZ(-0.34).translate(0.1, 0.02, 0.0);
    o.push(part(lean(join(leaves[0])), '#7eae4b'), part(lean(join(leaves[1])), '#5b8f3d'), part(lean(stick([0, -0.2, 0], [0, 0.2, 0], 0.045, 0.05)), '#9a6b42'));
    o.push(part(stick([-0.1, -0.1, 0.1], [-0.3, 0.5, 0.16], 0.026, 0.03), '#d3a368'), part(put(ball(0.05, [1.3, 0.7, 1], 12, 9), [-0.31, 0.52, 0.16], [0, 0, 20]), '#d3a368'));
    return o;
  },
  pack_quiver: () => {
    const g = horn([[0.34, 0.62, 0], [0.36, 0.52, 0.02], [0.5, 0.34, 0.03], [0.555, 0.14, 0.03], [0.53, 0.0, 0.03], [0.555, -0.14, 0.03], [0.5, -0.34, 0.03], [0.36, -0.52, 0.02], [0.34, -0.62, 0]], (t) => 0.018 + 0.018 * Math.sin(PI * t), 10, 60);
    return [part(g, '#9c6335', byHeight(g, 0.35, 0.65)), part(stick([0.355, 0.59, 0], [0.355, -0.59, 0], 0.007, 0.007, 6), '#efe6d2'), part(join([0.075, -0.075, 0].map((y) => put(ring(0.034, 0.014, 14, 6), [0.535, y, 0.03]))), '#d8b56a')];
  },
  pack_stocking: () => {
    const o = [], x = 0.22;
    // a candy cane and a small present look out (and a teddy bear)
    const cane = [[0, 0, 0], [0, 0.3, 0], [-0.02, 0.4, 0], [-0.1, 0.45, 0], [-0.18, 0.4, 0], [-0.19, 0.32, 0]], N = 9, curve = new THREE.CatmullRomCurve3(cane.map((p) => V(...p)));
    for (let i = 0; i < N; i++) o.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((q) => curve.getPointAt((i + q) / N))), 8, 0.034, 9, i === 0 || i === N - 1 ? false : false).rotateZ(0.2).translate(x - 0.14, 0.34, 0.06), i % 2 ? '#fff7f0' : '#e0483e'));
    const box = put(brick(0.22, 0.22, 0.2, 0.02), [x + 0.02, 0.53, -0.1], [0, 20, 8]);
    o.push(part(box, '#6fb56a', byHeight(box, 0.3, 0.65)), part(put(join([brick(0.05, 0.23, 0.21, 0.01), brick(0.23, 0.05, 0.21, 0.01)]), [x + 0.02, 0.532, -0.1], [0, 20, 8]), '#f4cf5a'), ...bow(0.09, '#f4cf5a', [x + 0.0, 0.66, -0.08], [0, 20, 8], { tails: 0 }));
    return o;
  },
  pack_scallop: () => {
    const b = ball(0.105, [1, 1, 1], 24, 18).translate(0.13, 0.02, 0.27);
    return [part(b, '#fbf6f3', byHeight(b, 0.25, 0.75)), part(ball(0.026, [1.4, 1, 0.5], 10, 8).translate(0.1, 0.065, 0.36), '#ffffff', () => 1)];
  },
  pack_broom: () => {
    // a black cat looks out of it
    const at = (g, p = [0, 0, 0], t = [0, 0, 0]) => put(g, p, t).translate(0.0, 0.3, 0.12), c = '#3d3a45', head = at(ball(0.105, [1.12, 0.95, 0.85], 24, 16)), o = [part(head, c, byHeight(head, 0.4, 0.7))];
    o.push(part(join([-1, 1].map((k) => at(new THREE.ConeGeometry(0.045, 0.085, 4, 1), [k * 0.068, 0.1, -0.005], [0, 45, k * -14]))), c), part(join([-1, 1].map((k) => at(ball(0.03, [0.9, 1.05, 0.5], 12, 9), [k * 0.045, 0.012, 0.078]))), '#f8d44e', () => 0.6), part(join([-1, 1].map((k) => at(ball(0.015, [0.7, 1.35, 0.5], 9, 7), [k * 0.045, 0.012, 0.091]))), '#1c181d'), part(at(ball(0.0095, [1.3, 0.8, 0.6], 8, 6), [0, -0.022, 0.09]), '#e59aa0'));
    o.push(part(join([-1, 1].map((k) => at(ball(0.032, [1, 0.8, 1], 12, 9), [k * 0.06, -0.105, 0.055]))), c));
    return o;
  },
  pack_sword: () => {
    const A = PI / 4, at = (g) => g.rotateZ(-A).translate(0, 0, -0.05), o = [];
    const blade = plate(shapeOf([[-0.055, -0.62], [0, -0.8], [0.055, -0.62], [0.055, 0.5], [-0.055, 0.5]]), 0.045, 0.018);
    o.push(part(at(blade), '#d5dde4'), part(at(put(brick(0.3, 0.06, 0.09, 0.025), [0, 0.53, 0])), '#e0b04c'), part(at(stick([0, 0.55, 0], [0, 0.76, 0], 0.036, 0.033)), '#7a4a2c'), part(at(join([0.6, 0.65, 0.7].map((y) => ring(0.037, 0.008, 16, 6).translate(0, y, 0)))), '#a87643'), part(at(ball(0.056).translate(0, 0.8, 0)), '#e0b04c'), part(at(join([-1, 1].map((k) => ball(0.038).translate(k * 0.155, 0.53, 0)))), '#e0b04c'));
    return o;
  },
  pack_lamp: () => {
    // smoke that becomes a heart
    const s1 = horn([[-0.47, 0.17, 0], [-0.53, 0.3, 0.02], [-0.42, 0.42, 0.02], [-0.28, 0.5, 0], [-0.2, 0.6, 0]], (t) => 0.02 + 0.05 * Math.sin(PI * (0.1 + 0.8 * t)), 12, 34), heart = shapeOf(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * TAU, x = 16 * Math.sin(a) ** 3, y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a); return [-x * 0.0115, y * 0.0115]; }));
    return [part(s1, '#c9a5ec', byHeight(s1, 0.35, 0.75)), part(put(plate(heart, 0.12, 0.045), [-0.16, 0.76, 0], [0, 0, 8]), '#d3b2f2', (x, y) => 0.4 + (y - 0.55) * 0.9)];
  },
  pack_thunder: () => {
    const b = plate(shapeOf([[0.04, 0.3], [-0.17, -0.06], [-0.03, -0.04], [-0.11, -0.34], [0.2, 0.06], [0.05, 0.05], [0.2, 0.3]]), 0.11, 0.03).translate(0.02, -0.52, 0.02);
    return [part(b, '#f9d24e', (x, y) => 0.35 + (y + 0.85) * 0.5)];
  },
  pack_candy: () => {
    // a wrapped sweet: a ball of pink and white swirls, its paper twisted at both ends
    const o = [], pink = [], white = [], N = 12, R = 0.36;
    for (let i = 0; i < N; i++) {
      const pos = [], idx = [], U = 6, W = 30;
      for (let v = 0; v <= W; v++) for (let u = 0; u <= U; u++) { const f = (v / W) * PI, a = ((i + u / U) / N) * TAU + 1.5 * (v / W), r = Math.sin(f) * R; pos.push(Math.cos(a) * r, Math.sin(a) * r, Math.cos(f) * R * 0.72); }
      for (let v = 0; v < W; v++) for (let u = 0; u < U; u++) { const a = v * (U + 1) + u; idx.push(a, a + U + 1, a + 1, a + 1, a + U + 1, a + U + 2); }
      (i % 2 ? white : pink).push(made(pos, idx));
    }
    o.push(part(join(pink), '#f27d9d', (x, y) => 0.45 + y * 0.45), part(join(white), '#fff4f4', (x, y) => 0.45 + y * 0.45));
    for (const k of [-1, 1]) {
      const pos = [], idx = [], A = 40, H = 8;
      for (let h = 0; h <= H; h++) for (let j = 0; j < A; j++) { const a = (j / A) * TAU, t = h / H, r = 0.075 + 0.2 * t ** 0.8, w = 1 + 0.2 * t * Math.sin(a * 7); pos.push(Math.cos(a) * r * w, k * (R * 0.93 + 0.26 * t), Math.sin(a) * r * 0.62 * w); }
      for (let h = 0; h < H; h++) for (let j = 0; j < A; j++) { const a = h * A + j, b = h * A + ((j + 1) % A); idx.push(a, b, a + A, b, b + A, a + A, a, a + A, b, b, a + A, b + A); }
      o.push(part(made(pos, idx), '#f59ab3', (x, y) => 0.25 + (Math.abs(y) - 0.33) * 1.6), part(ring(0.08, 0.028, 24, 8).scale(1, 1, 0.75).translate(0, k * R * 0.94, 0), '#e8708f'));
    }
    return o;
  },
};

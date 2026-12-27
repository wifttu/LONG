// Makes the wardrobe's costumes as they are painted: two pictures of each, from the front and from behind, on the bare
// body with its arms out (tools/preview/outfitdoll.html), are wrapped round that body.
//
//   npx tsx tools/wrap_outfit.mjs <outfit> <front.png> <back.png> <out.glb> [picture.png]
//
// (C.not: what hangs beside the body and is no part of it, [x0, y0, x1, y1, on the picture from behind?], or a shape with more
// corners; C.fold: one half of a picture for both sides, 1 or -1; C.mitten: hands that are one with the sleeves (how much of the sleeve's width they have at its end: less than 0.9 leaves its line whole); C.draw: what is painted over it; C.fill: what is painted over with what is beside it; C.behind 'front': the front is used on the back too)
// (906 x 906 dots each, 1125 of them the player's height, cut out round the doll's middle.)
// The body is as wide at every height as the pictures show it. What a picture shows at its very edge is stretched round to
// the side, where the one from behind goes on: bands that lie a little higher in one of them are drawn together there, and
// what bends down in the middle (a belt seen from above) is laid level. The drawn outline goes, the game has its own.
// The file holds a coat, one sleeve, one hand, one trouser leg and one shoe where they are on the body (`both`: sleeves,
// legs and shoes that are not alike have one more each), and a picture whose fourth value says which of the look's colours a
// dot takes (src/client/three/suitmodel.ts reads it). What each costume needs told is in wraps.mjs; remake_outfit.mjs is
// the older way, which paints clean flat colours anew. The game's files are public/assets/models/wear_outfit_<id>.glb.

import sharp from 'sharp';
import { write } from './remake.mjs';
import { TAU, add, clamp, gam, hex, lab, len, lin, median, mix, nearest, net, rgbOf } from './suitcloth.mjs';
import { WRAPS } from './wraps.mjs';
import { CLOTHES } from '../src/shared/data/wardrobe.ts';

const [name, front, behind, out, picture] = process.argv.slice(2),
  C = WRAPS[name];
if (!C || !out) {
  console.error('npx tsx tools/wrap_outfit.mjs <outfit> <front.png> <back.png> <out.glb> [picture.png]');
  process.exit(1);
}
const PX = 1125,
  MID = 453,
  LOW = 0.268,
  SLOTS = ['top', 'accent', 'pants', 'shoes'],
  SKY = [false, true];
const toPix = (x, y, back) => [MID + (back ? -x : x) * PX, MID - (y - LOW) * PX];
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const f3 = (v) => (v * 1000).toFixed(0);

// ------------------------------------------------ the pictures
/**
 * What a costume is made of: '#rrggbb', or with its shades '#rrggbb~#rrggbb', '#rrggbb@coat,arm' where it takes the look's
 * colour only there, '#rrggbb>#rrggbb' where it is painted wrong (the doll's grey arm, white cloth all in the shade).
 */
let hues = 0;
const RULES = [...SLOTS.map((slot, k) => [k, list(C[slot])]), [-1, list(C.stay)]].flatMap(([slot, l]) =>
  l.flatMap((s) => {
    const [what, where] = s.split('@'),
      [colours, to] = what.split('>');
    hues++;
    return colours.split('~').map((h) => ({ slot, at: lab(hex(h)), key: h, where: where ? where.split(',') : null, hue: hues, to: to && lab(hex(to)) }));
  }),
);
// (and where a colour belongs to another part of the clothes than elsewhere: a black coat over black trousers, light on
// leather that is the colour of the trousers. `both`: the same place on the other side of the body as well)
const ZONES = (C.zone ?? []).flatMap(({ box, back, from, to, both }) => {
  const b = SLOTS.indexOf(to),
    at = new Map();
  for (const f of list(from)) RULES.slice().forEach((R, k) => R.slot === SLOTS.indexOf(f) && !R.zone && at.set(k, RULES.push({ ...R, slot: b, where: null, zone: true }) - 1));
  return [box, ...(both ? [Array.isArray(box[0]) ? box.map(([x, y]) => [-x, y]) : [-box[2], box[1], -box[0], box[3]]] : [])].map((B) => ({ box: B, back, at }));
});
/** which of the look's colours a dot of rule k takes in a part (a colour may belong to one on the coat and to another on the legs) */
const slotIn = (k, part) => {
  const R = RULES[k],
    there = (r) => !r.where || r.where.includes(part);
  return !R ? -1 : there(R) ? R.slot : (RULES.find((r) => r.key === R.key && !r.zone && there(r))?.slot ?? -1);
};

/** the largest (or smallest) value within r dots, along rows and columns */
function most(a, w, h, r, least = false) {
  const s = least ? -1 : 1,
    run = (src, n, m, step, jump) => {
      const o = new Float32Array(src.length);
      for (let j = 0; j < m; j++)
        for (let i = 0; i < n; i++) {
          let v = -9e9;
          for (let q = Math.max(0, i - r); q <= Math.min(n - 1, i + r); q++) v = Math.max(v, s * src[j * jump + q * step]);
          o[j * jump + i * step] = s * v;
        }
      return o;
    };
  return run(run(a, w, h, 1, w), h, w, w, 1);
}
/** evened out over 2r + 1 dots each way */
function box(a, w, h, r) {
  const o = new Float32Array(a.length),
    t = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += a[y * w + clamp(i, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      t[y * w + x] = v;
      v += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += t[clamp(i, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      o[y * w + x] = v / (2 * r + 1) ** 2;
      v += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
    }
  }
  return o;
}
/** the groups of dots that hang together and are alike */
function groups(kind, w, h, f) {
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || kind[i] < 0) continue;
    const all = [i];
    seen[i] = 1;
    for (let n = 0; n < all.length; n++) {
      const j = all[n],
        x = j % w;
      for (const o of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w])
        if (o >= 0 && o < w * h && !seen[o] && kind[o] === kind[i]) {
          seen[o] = 1;
          all.push(o);
        }
    }
    f(all);
  }
}

async function read(file, back) {
  const {
      data: d,
      info: { width: w, height: h },
    } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }),
    n = w * h,
    gone = new Uint8Array(n),
    far = (i, c) => Math.max(Math.abs(d[i * 3] - c[0]), Math.abs(d[i * 3 + 1] - c[1]), Math.abs(d[i * 3 + 2] - c[2])),
    at = (i) => [d[i * 3], d[i * 3 + 1], d[i * 3 + 2]];
  // (one half of it for both sides)
  const half = (C.fold?.[+back] ?? 0) * (back ? -1 : 1);
  if (half)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const m = 2 * MID - 1 - x;
        if ((x + 0.5 - MID) * half < 0 && m >= 0 && m < w) for (let c = 0; c < 3; c++) d[(y * w + x) * 3 + c] = d[(y * w + m) * 3 + c];
      }
  // (what is painted over it: round spots, or shapes by their corners)
  for (const { back: b, x, y, r, pts, color } of C.draw ?? []) {
    if (!!b !== back) continue;
    const c = hex(color),
      hit = (px, py) => {
        if (r) return Math.hypot(px - x, py - y) < r;
        let v = false;
        for (let a = 0, z = pts.length - 1; a < pts.length; z = a++) if (pts[a][1] > py !== pts[z][1] > py && px < ((pts[z][0] - pts[a][0]) * (py - pts[a][1])) / (pts[z][1] - pts[a][1]) + pts[a][0]) v = !v;
        return v;
      };
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const [u, w2] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) if (hit((((i % w) + u - MID) / PX) * (back ? -1 : 1), LOW - (((i / w) | 0) + w2 - MID) / PX)) v += 0.25;
      if (v) for (let k = 0; k < 3; k++) d[i * 3 + k] = Math.round(mix(d[i * 3 + k], c[k], v));
    }
  }
  const spread = (q, may, mark) => {
    while (q.length) {
      const i = q.pop();
      if (gone[i]) continue;
      gone[i] = mark;
      const x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !gone[j] && may(j, i)) q.push(j);
    }
  };
  const ground = at(2),
    rim = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1);
  spread(rim, (j) => far(j, ground) <= 14, 1);
  // the bare neck above the collar, if there is one to be seen
  {
    let y = 0;
    while (gone[y * w + MID]) y++;
    const s = (y + 12) * w + MID,
      c = at(s),
      grey = Math.max(...c) - Math.min(...c) < 26 && c[1] > 120 && c[1] < 215,
      skin = c[0] > 195 && c[1] > 140 && c[1] < 215 && c[0] - c[2] > 30 && c[0] - c[2] < 110,
      low = toPix(0, 0.43)[1];
    if (grey || skin) spread([s], (j, i) => Math.abs((j % w) - MID) < 56 && Math.floor(j / w) < low && far(j, at(i)) <= 7 && far(j, c) <= 75, 2);
  }
  const figure = Uint8Array.from(gone, (v) => (v === 1 ? 0 : 1));
  /** the dots of a box, or of a shape with three corners or more */
  const within = (P, f) => {
    const pts = Array.isArray(P[0]) ? P.filter(Array.isArray) : [[P[0], P[1]], [P[2], P[1]], [P[2], P[3]], [P[0], P[3]]];
    for (let i = 0; i < n; i++) {
      const x = (((i % w) + 0.5 - MID) / PX) * (back ? -1 : 1),
        y = LOW - (((i / w) | 0) + 0.5 - MID) / PX;
      let hit = false;
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) if (pts[a][1] > y !== pts[b][1] > y && x < ((pts[b][0] - pts[a][0]) * (y - pts[a][1])) / (pts[b][1] - pts[a][1]) + pts[a][0]) hit = !hit;
      if (hit) f(i);
    }
  };
  for (const [places, off] of [[C.not, true], [C.fill, false]])
    for (const P of places ?? []) {
      if (!!(Array.isArray(P[0]) ? P.at(-1) === true : P[4]) !== back) continue;
      within(P, (i) => {
        gone[i] = 3;
        if (off) figure[i] = 0;
      });
    }
  // its colours without the drawn outline: there the ones beside it go on
  const deep = nearest(gone, w, h).D,
    good = Uint8Array.from(deep, (v, i) => (!gone[i] && v > (C.outline ?? 7) ? 1 : 0)),
    from = nearest(good, w, h).from,
    L = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) if (good[i]) L.set(lab(at(i)), i * 3);
  for (let i = 0; i < n; i++) if (!good[i]) for (let c = 0; c < 3; c++) L[i * 3 + c] = L[from[i] * 3 + c];
  // which of the costume's colours each dot has; drawn lines (dark and thin) belong to what is beside them
  const light = L.filter((_, i) => i % 3 === 0),
    shut = most(most(light, w, h, 4), w, h, 4, true),
    line = Uint8Array.from(light, (v, i) => (shut[i] - v > 0.11 ? 1 : 0));
  const kind = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (line[i]) continue;
    let best = 9e9;
    RULES.forEach((R, k) => {
      if (R.zone) return;
      const e = 0.7 * (L[i * 3] - R.at[0]) ** 2 + 1.5 * ((L[i * 3 + 1] - R.at[1]) ** 2 + (L[i * 3 + 2] - R.at[2]) ** 2);
      if (e < best) {
        best = e;
        kind[i] = k;
      }
    });
  }
  groups(kind, w, h, (all) => {
    if (all.length < (C.least ?? 60)) for (const j of all) kind[j] = -1;
  });
  {
    const k0 = kind.slice(),
      f = nearest(
        kind.map((v) => (v >= 0 ? 1 : 0)),
        w,
        h,
      ).from;
    for (let i = 0; i < n; i++) if (kind[i] < 0) kind[i] = k0[f[i]];
  }
  for (const { box: P, back: b, at: to } of ZONES)
    if (b === undefined || b === back) within(P, (i) => (kind[i] = to.get(kind[i]) ?? kind[i]));
  // painted light and shade, less of it: the game has its own
  const keep = C.keep ?? 0.45;
  for (let hue = 1; hue <= hues; hue++) {
    const mine = [],
      of = (i) => RULES[kind[i]].hue === hue && !line[i];
    for (let i = 0; i < n; i += 3) if (of(i) && good[i]) mine.push(i);
    if (mine.length < 60) continue;
    const mid = [0, 1, 2].map((c) => median(mine.map((i) => L[i * 3 + c]))),
      m = new Float32Array(n),
      v = [0, 1, 2].map(() => new Float32Array(n));
    for (let i = 0; i < n; i++)
      if (of(i) && Math.abs(L[i * 3] - mid[0]) < 0.32) {
        const dim = Math.min(1, L[i * 3] / mid[0]) ** 0.7; // (what is darker is less colourful)
        if (Math.hypot(L[i * 3 + 1] - mid[1] * dim, L[i * 3 + 2] - mid[2] * dim) > 0.055) continue;
        m[i] = 1;
        for (let c = 0; c < 3; c++) v[c][i] = L[i * 3 + c] - mid[c];
      }
    const r = 9,
      soft = (q) => box(box(q, w, h, r), w, h, r),
      a = soft(m),
      b = v.map(soft);
    for (let i = 0; i < n; i++) if (m[i] && a[i] > 0) for (let c = 0; c < 3; c++) L[i * 3 + c] -= (1 - keep) * (b[c][i] / a[i]);
    const to = RULES.find((R) => R.hue === hue).to;
    if (to) for (let i = 0; i < n; i++) if (RULES[kind[i]].hue === hue) for (let c = 0; c < 3; c++) L[i * 3 + c] += to[c] - mid[c];
  }
  // how much of a dot on the edge of a colour is that colour
  const share = new Float32Array(n).fill(1),
    slotOf = (k) => (k < 0 ? -1 : RULES[k].slot);
  {
    const edge = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = i % w;
      for (const j of [x < w - 1 ? i + 1 : i, i + w < n ? i + w : i]) if (slotOf(kind[i]) !== slotOf(kind[j])) edge[i] = edge[j] = 1;
    }
    const by = nearest(edge, w, h),
      core = Uint8Array.from(by.D, (v, i) => (v > 2.5 && !line[i] ? 1 : 0)),
      ofSlot = [-1, 0, 1, 2, 3].map(
        (s) =>
          nearest(
            Float32Array.from(core, (v, i) => (v && slotOf(kind[i]) === s ? 1 : 0)),
            w,
            h,
          ).from,
      );
    for (let i = 0; i < n; i++) {
      if (by.D[i] > 2.5) continue;
      const s = slotOf(kind[i]),
        e = by.from[i],
        // (the colour on the other side of the edge)
        x = e % w,
        others = [x ? e - 1 : e, x < w - 1 ? e + 1 : e, e - w, e + w].filter((j) => j >= 0 && j < n && slotOf(kind[j]) !== s);
      if (!others.length) continue;
      const a = ofSlot[s + 1][i],
        b = ofSlot[slotOf(kind[others[0]]) + 1][i];
      if (a < 0 || b < 0) continue;
      let p = 0,
        q = 0;
      for (let c = 0; c < 3; c++) {
        const u = L[a * 3 + c] - L[b * 3 + c];
        p += (L[i * 3 + c] - L[b * 3 + c]) * u;
        q += u * u;
      }
      share[i] = q > 1e-4 ? clamp(p / q, 0, 1) : 1;
    }
  }
  const paint = (from) => {
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const j = from ? from[i] * 3 : i * 3,
        c = rgbOf([clamp(L[j], 0, 1), L[j + 1], L[j + 2]]);
      for (let q = 0; q < 3; q++) rgb[i * 3 + q] = lin(c[q] / 255);
    }
    return rgb;
  };
  // (and once more without the lines drawn on it)
  const bold = C.clean ? most(line, w, h, 1) : null;
  return { w, h, figure, good, L, rgb: paint(), bare: C.clean && paint(nearest(bold.map((v) => 1 - v), w, h).from), kind, share, line };
}
const pics = [await read(front, false), await read(C.behind === 'front' ? front : behind, true)];
const inside = (x, y, back) => {
  const P = pics[+back],
    [X, Y] = toPix(x, y, back),
    i = Math.floor(Y) * P.w + Math.floor(X);
  return !!P.figure[i];
};
const seen = (x, y, back) => {
  const P = pics[+back],
    [X, Y] = toPix(x, y, back),
    i = (clamp(Math.floor(Y), 0, P.h - 1) * P.w + clamp(Math.floor(X), 0, P.w - 1)) * 3;
  return [P.L[i], P.L[i + 1], P.L[i + 2]];
};
const LINE = C.line ?? 0.0035; // half the drawn outline is not cloth
/** how far the figure goes from a place in a direction */
const reach = (x, y, dx, dy, back, end = 0.35) => {
  let r = 0;
  while (r < end && inside(x + dx * r, y + dy * r, back)) r += 0.0004;
  return r;
};
/** Where on the picture (0 its middle, 1 the figure's edge) a place is seen that lies sin(turn) out: as it is, but near the edge the last of the picture is stretched round to the side. */
const EDGE = C.edge ?? 0.93;
const look = (k, edge = EDGE) => {
  const free = edge - 0.15;
  if (k <= free) return k;
  const a = Math.asin(free),
    u = (Math.asin(Math.min(1, k)) - a) / (Math.PI / 2 - a),
    m = (Math.cos(a) * (Math.PI / 2 - a)) / (edge - free),
    e = 0.3;
  return free + (edge - free) * ((u ** 3 - 2 * u * u + u) * m + (3 * u * u - 2 * u ** 3) + (u ** 3 - u * u) * e);
};
const between = (l) => [0, 1, 2].map((c) => l.reduce((a, v) => a + v[c], 0) / l.length);
const evened = (a, n = 1) => {
  for (let q = 0; q < n; q++) {
    const o = a.slice();
    for (let i = 1; i < a.length - 1; i++) a[i] = o[i] * 0.5 + (o[i - 1] + o[i + 1]) * 0.25;
  }
  return a;
};
/** a value from a table by height (or by how far down a sleeve), `from` its first place, `step` apart */
const table = (a, from, step) => (y) => {
  const f = clamp((y - from) / step, 0, a.length - 1),
    i = Math.min(a.length - 2, Math.floor(f));
  return mix(a[i], a[i + 1], f - i);
};

// ------------------------------------------------ the coat: how wide the figure is
const STEP = 0.0025,
  FEET = (() => {
    // (the soles: the lowest the figure goes)
    let y = 0.03;
    while (inside(0.085, y, false) || inside(-0.085, y, false)) y -= 0.0005;
    return y;
  })(),
  CROTCH = (() => {
    let y = 0.09;
    while (y < 0.3 && !SKY.some((b) => inside(0, y, b))) y += 0.001;
    return y;
  })();
const T = { top: 0.5, deep: 0.84, ...C.coat };
T.hem ??= C.hem ?? 0.172;
T.roll ??= C.hem ? 0.006 : 0.036;
const widths = (y) => SKY.flatMap((b) => (T.side ? [T.side] : [-1, 1]).map((s) => (inside(s * 0.08, y, b) ? 0.08 + reach(s * 0.08, y, s, 0, b) : NaN)));
const mid = (l) => {
  const v = l.filter((x) => !Number.isNaN(x));
  return v.length ? median(v) : NaN;
};
const ARMPIT =
  T.armpit ??
  (() => {
    let was = mid(widths(0.27));
    for (let y = 0.2725; y < 0.45; y += 0.0025) {
      const v = mid(widths(y));
      if (v - was > 0.016) return y - 0.005;
      was = v;
    }
    return 0.342;
  })();
const LOWEST = T.hem - 0.03,
  wide = (() => {
    const n = Math.round((T.top - LOWEST) / 0.001) + 1,
      a = [];
    for (let i = 0; i < n; i++) {
      const y = LOWEST + i * 0.001;
      a.push(y > ARMPIT && y < 0.494 ? NaN : (mid(widths(y)) || NaN) - LINE);
    }
    // (where something hangs at the side: as wide as above and below it)
    for (const [y0, y1] of T.skip ?? []) {
      const [p, q] = [y0, y1].map((y) => Math.round((y - LOWEST) / 0.001));
      for (let i = p + 1; i < q; i++) a[i] = mix(a[p], a[q], (i - p) / (q - p));
    }
    // (or as wide as it is told to be: [height, width] from the lowest up)
    const W = T.wide;
    for (let i = 0; W && i < n; i++) {
      const y = LOWEST + i * 0.001,
        k = W.findIndex(([h]) => h >= y);
      if (k > 0) a[i] = mix(W[k - 1][1], W[k][1], (y - W[k - 1][0]) / (W[k][0] - W[k - 1][0]));
      else if (!k) a[i] = W[0][1];
    }
    // the shoulders, where the arms hide the body's side
    const A = Math.floor((ARMPIT - LOWEST) / 0.001),
      up = clamp(a.at(-1) || 0.1, 0.085, 0.125);
    for (let i = 0; i < n; i++) {
      const y = LOWEST + i * 0.001;
      if (y > ARMPIT) {
        const t = (y - ARMPIT) / (T.top - ARMPIT);
        a[i] = mix(a[A] ?? a[A - 1], up, t) + (T.shoulder ?? 0.01) * Math.sin(Math.PI * t);
      }
    }
    for (let i = n - 1; i >= 0; i--) if (Number.isNaN(a[i])) a[i] = a[i + 1];
    return table(evened(a, 2), LOWEST, 0.001);
  })();

// ------------------------------------------------ what lies level, and where the two pictures meet
/**
 * The lines that go from side to side (a belt, a cuff) and how each lies in the picture: at `k` out from the middle (-1 to 1)
 * it is a k + b k² farther along than in its middle. colour(k, y): what is seen there; ks: where to look; as, bs: how it may lie.
 */
function levels(colour, ks, from, to, as, bs, least = 0.05) {
  const S = 0.001,
    pad = 0.05,
    n = Math.round((to - from + 2 * pad) / S) + 1,
    // how the colours change along each way
    change = ks.map((k) => {
      const c = Array.from({ length: n }, (_, i) => colour(k, from - pad + i * S));
      return c.map((_, i) => {
        const u = c[Math.min(n - 1, i + 3)],
          v = c[Math.max(0, i - 3)],
          d = [0.8 * (u[0] - v[0]), 1.3 * (u[1] - v[1]), 1.3 * (u[2] - v[2])],
          l = len(d);
        return l > 0.2 ? d.map((x) => (x * 0.2) / l) : d;
      });
    }),
    found = [];
  for (let y = from; y <= to; y += S) {
    let best = [0, 0, 0];
    for (const a of as)
      for (const b of bs) {
        const m = [0, 0, 0];
        for (let q = 0; q < ks.length; q++) {
          const d = change[q][clamp(Math.round((y + a * ks[q] + b * ks[q] * ks[q] - from + pad) / S), 0, n - 1)];
          for (let c = 0; c < 3; c++) m[c] += d[c];
        }
        const v = len(m) / ks.length - 0.15 * (Math.abs(a) + Math.abs(b));
        if (v > best[0]) best = [v, a, b];
      }
    found.push(best);
  }
  return found.map((v, i) => [from + i * S, ...v]).filter(([, m], i) => m > least && [1, 2, 3].every((q) => m >= (found[i - q]?.[0] ?? 0) && m >= (found[i + q]?.[0] ?? 0)));
}
/** how far along a place in the picture is that is at (k, y) on the body: as the lines nearest to it lie */
const laid = (lines, wide = 0.022) => (k, y) => {
  let p = 0,
    q = 0.0008;
  for (const [at, m, a, b] of lines) {
    const g = m * m * Math.exp(-(((y - at) / wide) ** 2));
    p += g * (a * k + b * k * k);
    q += g;
  }
  return p / q;
};
const steps = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s),
  told = (lines) => lines.map(([y, m, a, b]) => `${f3(y)}:${f3(a)},${f3(b)}(${(m * 100).toFixed(0)})`).join(' ') || 'none';
const RISE = SKY.map((back) => {
  const KS = steps(0.3, 0.9, 0.05),
    lines = T.rise === false ? [] : levels((k, y) => between([-1, 1].map((s) => seen(s * k * wide(y), y, back))), KS, T.hem + (C.hem ? 0.02 : 0.01), Math.min(0.45, ARMPIT + 0.02), steps(0, 0.03, 0.005), steps(-0.02, 0.04, 0.004)),
    more = laid([...lines.map(([y, m, a, b]) => [y, m, a, b]), ...(T.lines?.[+back] ?? []).map(([y, a, b]) => [y, 0.3, a, b])]);
  console.log(['front', 'back'][+back], 'level lines', told(lines));
  // (the hem: how high in the picture it is in the middle and at the sides)
  const [low, high] = T.hemPic?.[+back] ?? T.hemPic?.[0] ?? [];
  return (y, k) => {
    const v = more(k, y);
    if (low === undefined) return v;
    return mix(low - T.hem + (high - low) * k * k, v, smooth(T.hem, T.hem + (T.hemLong ?? 0.06), y));
  };
});
/**
 * How far the two pictures have to be moved towards each other at a seam, by place along it: a and b give their colours there.
 * (the way with the least difference between them that moves neither by leaps)
 */
function meet(a, b, from, to, step = 0.001, farthest = 0.018) {
  const n = Math.round((to - from) / step) + 1,
    D = Math.round(farthest / step),
    m = 2 * D + 1,
    A = [],
    B = [];
  for (let i = -D; i < n + D; i++) {
    A.push(a(from + i * step));
    B.push(b(from + i * step));
  }
  let cost = new Float64Array(m);
  const way = [];
  for (let i = 0; i < n; i++) {
    const now = new Float64Array(m),
      w = new Int8Array(m);
    for (let q = 0; q < m; q++) {
      const d = q - D,
        p = A[clamp(i + D + d, 0, A.length - 1)],
        r = B[clamp(i + D - d, 0, B.length - 1)],
        e = Math.min(0.03, (p[0] - r[0]) ** 2 + 2 * ((p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2)) + 0.0000035 * d * d;
      let best = cost[q],
        o = 0;
      for (const g of [-1, 1])
        if (cost[q + g] + 0.0016 < best) {
          best = cost[q + g] + 0.0016;
          o = g;
        }
      now[q] = best + e;
      w[q] = o;
    }
    way.push(w);
    cost = now;
  }
  let q = cost.indexOf(Math.min(...cost));
  const d = [];
  for (let i = n - 1; i >= 0; i--) {
    d.unshift((q - D) * step);
    q += way[i][q];
  }
  return table(evened(d, 5), from, step);
}
/** how far out the coat's picture is of use: beside the arms their shadow begins sooner */
const edgeAt = (y) => T.edges?.find(([a, b]) => y > a && y < b)?.[2] ?? mix(EDGE, T.beside ?? 0.84, smooth(ARMPIT - 0.03, ARMPIT, y));
const atSide = (s, back) => (y) =>
  between(
    [0.86, 0.9, 0.95, 1].map((q) => {
      const k = q * edgeAt(y),
        Y = y + RISE[+back](y, k);
      return seen(s * k * wide(Y), Y, back);
    }),
  );
const SEAM = T.seam === false ? [() => 0, () => 0] : [-1, 1].map((s) => meet(atSide(s, false), atSide(s, true), T.hem, 0.5));
/** where the coat's picture is for a place on the body: turn, height */
const coatPic = (t, y, back) => {
  const s = Math.sign(Math.sin(t)) || 1,
    k = Math.abs(Math.sin(t)) ** (2 / (T.square ?? 2)),
    again = (T.again ?? []).find(([a, b]) => y > a && y < b)?.[2],
    K = again ? (k > again ? Math.sin(2 * Math.asin(again) - Math.asin(Math.min(1, k))) : k) : look(k, edgeAt(y)),
    q = smooth(0.25, 0.9, K),
    Y = y + RISE[+back](y, K) + (back ? -1 : 1) * SEAM[s < 0 ? 0 : 1](y) * q;
  return [s * K * wide(Y), Y];
};

// ------------------------------------------------ the sleeve
const A = { to: 0.156, fat: 1.03, ...C.arm };
const armOf = (side) => {
  const p = [0.128, 0.445],
    d = [Math.sin(0.95), -Math.cos(0.95)],
    n = [-d[1], d[0]], // (out and up)
    go = (s, q) => [side * (p[0] + d[0] * s + n[0] * q), p[1] + d[1] * s + n[1] * q],
    up = [],
    down = [],
    S = 0.0025;
  for (let s = 0; s <= 0.235; s += S) {
    const [x, y] = go(s, 0),
      l = SKY.map((b) => reach(x, y, side * n[0], n[1], b, 0.14)),
      m = SKY.map((b) => reach(x, y, -side * n[0], -n[1], b, 0.14));
    up.push((l[0] + l[1]) / 2 - LINE);
    down.push((m[0] + m[1]) / 2 - LINE);
  }
  const free = down.findIndex((v, i) => v < (A.widest ?? 0.092) && down[i + 4] < (A.widest ?? 0.092) && i * S > 0.02),
    r = [],
    o = [];
  for (let i = 0; i < up.length; i++) {
    r.push(i >= free ? (up[i] + down[i]) / 2 : 0);
    o.push(i >= free ? (up[i] - down[i]) / 2 : 0);
  }
  for (let i = 0; i < free; i++) {
    o[i] = o[free];
    r[i] = clamp(up[i] - o[i], 0.034, A.widest ?? 0.092);
  }
  evened(r, 1);
  evened(o, 3);
  const R = table(r, 0, S),
    O = table(o, 0, S),
    under = free * S + 0.006;
  const at = (s, k) => {
    // (under the arm the body hides its beginning: what is seen farther down goes on up there)
    const q = s + Math.max(0, Math.max(under, A.from ?? 0) - s) * (A.from && s < A.from ? 1 : smooth(-0.1, 0.6, -k)) || s;
    return go(q, O(q) + k * R(q));
  };
  console.log(
    side > 0 ? 'left arm' : 'right arm',
    'free from',
    under.toFixed(3),
    'sleeve',
    [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.13, 0.14, 0.15, 0.155, 0.16, 0.17, 0.18, 0.2, 0.22].map((s) => `${f3(s)}:${f3(R(s))}`).join(' '),
  );
  const lie = SKY.map((b) => {
    const lines = A.level === false ? [] : levels((k, s) => seen(...at(Math.max(0, s), k), b), steps(-0.85, 0.85, 0.1), under + 0.006, A.to - 0.004, steps(-0.02, 0.02, 0.002), steps(-0.014, 0.014, 0.002));
    console.log(['front', 'back'][+b], 'level lines', told(lines));
    return laid(lines, 0.016);
  });
  const side2 = (k, b) => (s) =>
    between(
      [0.84, 0.92].map((q) => {
        const [x, y] = at(Math.max(0, s + lie[+b](k * q, s)), k * q);
        return seen(x, y, b);
      }),
    );
  const seam = [-1, 1].map((k) => meet(side2(k, false), side2(k, true), 0.0, 0.17, 0.001, 0.012));
  const pic = (s, t, back) => {
    const k = Math.sin(t),
      K = Math.sign(k) * look(Math.abs(k), A.edge),
      q = smooth(0.25, 0.95, Math.abs(K));
    return at(Math.max(0, s + lie[+back](K, s) + (back ? -1 : 1) * seam[k < 0 ? 0 : 1](clamp(s, 0, 0.17)) * q), K);
  };
  return { R, O, pic, go };
};

// ------------------------------------------------ the trouser leg
const G = { boot: 0.074, fat: 1, x: 0.066, ...C.leg };
const legOf = (side) => {
  const axis = (y) => 0.064 + 0.1003 * (0.2 - y),
    // (above this the coat hides it)
    high = G.high ?? Math.min(CROTCH - 0.006, C.hem ? C.hem - 0.012 : 0.166),
    r = [],
    m = SKY.map(() => []),
    low = FEET - 0.004,
    S = 0.002,
    n = Math.round((high - low) / S) + 1;
  for (let i = 0; i < n; i++) {
    const y = low + i * S,
      x = axis(y),
      l = SKY.map((b) => {
        const u = inside(side * x, y, b) ? reach(side * x, y, side, 0, b, 0.12) : NaN,
          v = inside(side * x, y, b) ? reach(side * x, y, -side, 0, b, 0.12) : NaN;
        m[+b].push([x + (u - v) / 2, (u + v) / 2 - LINE]);
        return (u + v) / 2 - LINE;
      });
    r.push(Number.isNaN(l[0]) ? l[1] : Number.isNaN(l[1]) ? l[0] : (l[0] + l[1]) / 2);
  }
  const fill = (a) => {
    const first = a.findIndex((v) => !Number.isNaN(v));
    for (let i = 0; i < first; i++) a[i] = a[first];
    for (let i = 1; i < a.length; i++) if (Number.isNaN(a[i])) a[i] = a[i - 1];
    return a;
  };
  const R = table(evened(fill(r), 1), low, S),
    X = m.map((l) => table(evened(fill(l.map((v) => v[0])), 1), low, S)),
    H = m.map((l) => table(evened(fill(l.map((v) => v[1])), 1), low, S));
  console.log(side > 0 ? 'left leg' : 'right leg', 'seen up to', high.toFixed(3), [0.02, 0.04, 0.06, 0.07, 0.08, 0.09, 0.1, 0.11, 0.12, 0.13, 0.14, 0.15, 0.16].map((y) => `${f3(y)}:${f3(R(y))}@${f3(X[0](y))}`).join(' '));
  const at = (y, k, b) => [side * (X[+b](y) + k * H[+b](y)), y],
    lie = SKY.map((b) => {
      const lines = G.level === false ? [] : levels((k, y) => seen(...at(clamp(y, low, high), k, b), b), steps(-0.85, 0.85, 0.1), 0.06, high - 0.004, steps(-0.012, 0.012, 0.002), steps(-0.012, 0.016, 0.002));
      console.log(['front', 'back'][+b], 'level lines', told(lines));
      return laid(lines, 0.016);
    }),
    colour = (k, b) => (y) => between([0.84, 0.92].map((q) => seen(...at(clamp(y + lie[+b](k * q, y), low, high), k * q, b), b))),
    seam = [-1, 1].map((k) => meet(colour(k, false), colour(k, true), low, high, 0.001, 0.012));
  const pic = (y, t, back) => {
    const k = Math.sin(t),
      K = Math.sign(k) * look(Math.abs(k), G.edge),
      q = smooth(0.25, 0.95, Math.abs(K)),
      Y = Math.min(high, y);
    return at(clamp(Y + lie[+back](K, Y) + (back ? -1 : 1) * seam[k < 0 ? 0 : 1](Y) * q, low, high), K, back);
  };
  // (the soles as they are drawn, seen a little from above: how low the shoe goes at each place across)
  const sole = SKY.map((b) => {
    const a = steps(-1, 1, 0.05).map((k) => {
      const x = side * (X[+b](0.02) + clamp(k, -0.93, 0.93) * H[+b](0.02));
      let y = 0.045;
      while (y > low - 0.01 && inside(x, y, b)) y -= 0.0005;
      return y;
    });
    return table(evened(a, 2), -1, 0.05);
  });
  return { R, X, H, pic, high, low, sole };
};

console.log(name, 'soles', FEET.toFixed(3), 'crotch', CROTCH.toFixed(3), 'armpit', ARMPIT.toFixed(3), 'hem', T.hem);
console.log('coat', [0.5, 0.48, 0.45, 0.42, 0.38, 0.34, 0.32, 0.3, 0.28, 0.26, 0.24, 0.22, 0.2, 0.18, 0.16, 0.14].filter((y) => y >= LOWEST).map((y) => `${f3(y)}:${f3(wide(y))}`).join(' '));

// ------------------------------------------------ the parts
// (rows of { at: where each column's corner is, out: the way out there, see: it is painted from the pictures, tone: plain, pic: where in a picture it is })
const parts = [],
  turn = (c, n) => (c / n) * TAU - Math.PI;
const both = !!C.both,
  // left, top, right, bottom of each part's room in the picture
  ROOMS = both
    ? { coat: [0, 0, 1, 0.58], arm: [0, 0.58, 0.28, 1], armR: [0.28, 0.58, 0.56, 1], leg: [0.56, 0.58, 0.78, 0.86], legR: [0.78, 0.58, 1, 0.86], foot: [0.56, 0.86, 0.72, 1], footR: [0.72, 0.86, 0.88, 1], hand: [0.88, 0.86, 1, 1] }
    : { coat: [0, 0, 1, 0.6], arm: [0, 0.6, 0.36, 1], leg: [0.36, 0.6, 0.68, 1], foot: [0.68, 0.6, 1, 0.86], hand: [0.68, 0.86, 1, 1] };
/** a dark colour for what is seen of the inside: that of the cloth by its end */
const within = (at, back) => {
  const l = seen(...at, back);
  return rgbOf([l[0] * 0.55, l[1] * 0.7, l[2] * 0.7]);
};
{
  const N = 192,
    most = T.widest ?? 0.205;
  let top = 0;
  for (let y = T.hem; y < 0.45; y += 0.0025) top = Math.max(top, wide(y));
  // (a wide skirt is drawn in, or the hands would go through it)
  const fit = (w) => (top > most && w > 0.15 ? 0.15 + ((w - 0.15) * (most - 0.15)) / (top - 0.15) : w),
    flat = (y, w) => mix(T.deep, T.full ?? 0.92, smooth(0.16, 0.205, w)) * (T.belly ? T.belly(y) : 1),
    rows = [],
    n = Math.round((T.top - T.hem) / STEP) + 1;
  const width = (y) => {
    let w = fit(wide(y + (RISE[0](y, 1) + RISE[1](y, 1)) / 2)) * (T.fat ?? 1);
    const d = T.hem + T.roll - y;
    if (d > 0) w -= T.roll - Math.sqrt(Math.max(0, T.roll ** 2 - d * d));
    return w;
  };
  const e = 2 / (T.square ?? 2),
    bent = (v) => Math.sign(v) * Math.abs(v) ** e,
    /** the hem where it is not level, by turn */
    low = (y, t) => {
      if (!T.hemAt) return y;
      const h = T.hemAt(t),
        up = T.hemFrom ?? T.hem + 0.09;
      return y >= up ? y : up - ((up - y) * (up - h)) / (up - T.hem);
    };
  const place = (t, w, y) => [bent(Math.sin(t)) * w, y, bent(Math.cos(t)) * w * flat(y, w)],
    way = (t, y, w) => {
      const f = flat(y, w),
        q = T.square ?? 2,
        v = [Math.sign(Math.sin(t)) * Math.abs(bent(Math.sin(t))) ** (q - 1) * f, 0, Math.sign(Math.cos(t)) * Math.abs(bent(Math.cos(t))) ** (q - 1)],
        l = len(v) || 1;
      return v.map((x) => x / l);
    };
  const dark = within([T.hem > CROTCH ? 0 : 0.09, T.hem + 0.02], true),
    neck = within([0.09, 0.47], true),
    plain = (w, y, tone, bend = true) => ({ y, tone, at: (c) => place(turn(c, N), w, bend ? low(y, turn(c, N)) : y), out: (c) => way(turn(c, N), y, w) });
  rows.push(plain(0.0005, T.top - 0.034, neck), plain(width(T.top) * 0.7, T.top - 0.022, neck), plain(width(T.top) * 0.92, T.top - 0.003, neck));
  for (let i = 0; i < n; i++) {
    const y = T.top - i * STEP,
      w = width(y);
    rows.push({ y, see: true, at: (c) => place(turn(c, N), w, low(y, turn(c, N))), out: (c) => way(turn(c, N), y, w), pic: (c, b) => coatPic(turn(c, N), low(y, turn(c, N)), b) });
  }
  const end = width(T.hem);
  if (C.hem) rows.push({ ...plain(end - 0.004, T.hem - 0.0006), tone: undefined, same: true, like: rows.length - 1 }, plain(end - 0.009, T.hem + 0.002, dark), plain(end * 0.86, T.hem + 0.03, dark, false), plain(0.0005, T.hem + 0.034, dark, false));
  else rows.push(plain(end * 0.6, T.hem - 0.002, dark), plain(0.0005, T.hem - 0.002, dark));
  // what stands out from the cloth: round or square, on the front or on the back
  const puffs = (T.puff ?? []).map((p) => ({ power: 2, soft: 0.35, ...p }));
  for (const R of rows)
    R.up = (c) => {
      if (!R.pic) return 0;
      const t = turn(c, N);
      let s = 0;
      for (const p of puffs) {
        const b = Math.cos(t) < 0;
        if (!!p.back !== b) continue;
        const [x, y] = R.pic(c, b),
          u = Math.abs(p.mirror ? Math.abs(x) - p.x : x - p.x) / p.rx,
          v = Math.abs(y - p.y) / p.ry,
          d = (u ** p.power + v ** p.power) ** (1 / p.power);
        s = Math.max(s, p.dome ? p.high * Math.sqrt(Math.max(0, 1 - d * d)) : p.high * smooth(1, 1 - p.soft, d));
      }
      return s;
    };
  parts.push({ id: 'coat', cols: N, rows, tris: C.tris?.coat ?? 2000, step: T.hemAt ? 3 : 8 });
}
for (const side of both ? [1, -1] : [C.from ?? 1]) {
  const end = both && side < 0 ? 'R' : '',
    S = both ? side : 1; // (the side of the body it is on; if they are alike they are all made on the left)
  {
    // the sleeve, hanging as the bone does
    const arm = armOf(both ? side : (A.side ?? side)),
      cols = 72,
      REST = 0.32,
      d1 = [S * Math.sin(REST), -Math.cos(REST), 0],
      u1 = [S * Math.cos(REST), Math.sin(REST), 0],
      J = [S * 0.128, 0.445, 0],
      r0 = (A.cap ?? arm.R(0.004)) * A.fat,
      rows = [],
      dir = (c) => {
        const t = turn(c, cols);
        return [u1[0] * Math.sin(t), u1[1] * Math.sin(t), Math.cos(t)];
      },
      ring = (s, r, more) => ({ s, at: (c) => add(add(J, d1, s), dir(c), r), out: dir, ...more }),
      see = (s) => ({ see: true, pic: (c, b) => arm.pic(s, turn(c, cols), b) });
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * (Math.PI / 2);
      rows.push(ring(-Math.cos(a) * r0, Math.max(0.0005, Math.sin(a) * r0), see(0.012 * (1 - Math.cos(a)))));
    }
    // ('on': the hand goes on from the sleeve, with no line between them)
    const on = A.end === 'on';
    for (let s = 0; s <= A.to + 1e-6; s += STEP) rows.push(ring(s, arm.R(s) * A.fat, { ...see(Math.max(s, 0.012)), ink: (A.end ?? true) === true && s > A.to - 0.0015 }));
    const e = arm.R(A.to) * A.fat,
      dark = within(arm.go(A.to - 0.012, 0), false),
      last = on ? { pic: see(A.to).pic } : { tone: [58, 42, 34] };
    rows.push(ring(A.to + 0.003, e * (on ? 0.93 : 0.95), last), ring(A.to + 0.0042, e * (on ? 0.8 : 0.82), last), ring(A.to - 0.002, e * 0.62, { tone: dark }), ring(A.to - 0.004, 0.0005, { tone: dark }));
    parts.push({ id: 'arm' + end, cols, rows, tris: C.tris?.arm ?? 420, step: 6 });
    if (!end) {
      // the hand: a ball, in the colour the picture has it in, or as it is painted
      const HAND = 0.185,
        r = 0.046,
        cs = [];
      for (let s = 0.17; s < 0.222; s += 0.002) for (let q = -0.034; q <= 0.03; q += 0.002) for (const b of SKY) cs.push(seen(...arm.go(s, q), b));
      const plain = C.hand && C.hand !== true ? hex(C.hand) : rgbOf([0, 1, 2].map((c) => median(cs.map((v) => v[c])))),
        balls = [],
        R = 14;
      for (let i = 0; i <= R; i++) {
        const a = mix(0.35, Math.PI, i / R),
          s = HAND - Math.cos(a) * r,
          full = clamp((s - A.to) / (HAND - A.to), C.mitten === true ? 0 : -1, 1),
          w = Math.max(0.0004, Math.sin(a) * r, C.mitten && s < HAND ? mix(e * (C.mitten === true ? 0.96 : C.mitten), r, full) : 0);
        balls.push(
          ring(s, w, {
            see: true,
            ...(C.hand === true
              ? {
                  pic: (c, b) => {
                    const k = Math.sin(turn(c, cols));
                    return arm.go(HAND - Math.cos(a) * r * 0.93, Math.sign(k) * look(Math.abs(k)) * Math.max(0.004, Math.sin(a)) * 0.043 - 0.002);
                  },
                }
              : { paint: plain }),
          }),
        );
      }
      parts.push({ id: 'hand', cols, rows: balls, tris: 150, step: 24, colour: plain });
      console.log('hand', '#' + plain.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
    }
  }
  {
    const leg = legOf(side),
      cols = 72,
      X = S * G.x,
      hip = 0.2,
      k = hip / (hip - FEET),
      ys = (y) => (y - FEET) * k, // (the picture's height on the game's body)
      yp = (y) => FEET + y / k,
      rows = [],
      y0 = 0.17,
      dir = (c) => {
        const t = turn(c, cols);
        return [S * Math.sin(t), 0, Math.cos(t)];
      },
      fat = (y) => Math.min(G.widest ?? 0.066, leg.R(y) * G.fat),
      ring = (y, r, more) => ({ y, at: (c) => add([X, y, 0], dir(c), r), out: dir, ...more }),
      see = (y) => ({ see: true, pic: (c, b) => leg.pic(y, turn(c, cols), b) }),
      r0 = fat(Math.min(y0, leg.high));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      rows.push(ring(ys(y0) + Math.cos(a) * r0 * 0.8, Math.max(0.0005, Math.sin(a) * r0), see(leg.high)));
    }
    for (let y = y0; y >= yp(G.boot) - 1e-6; y -= STEP) rows.push(ring(ys(y), fat(Math.min(y, leg.high)), see(Math.min(y, leg.high))));
    const e = fat(yp(G.boot)),
      dark = within([side * 0.075, yp(G.boot) + 0.01], false);
    rows.push(ring(G.boot - 0.003, e * 0.9, { tone: dark }), ring(G.boot - 0.002, 0.0005, { tone: dark }));
    parts.push({ id: 'leg' + end, cols, rows, tris: C.tris?.leg ?? 320, step: 6 });

    // the shoe: its toe, its sides and its heel as they go down from the ankle; the picture goes down along with them
    const F = { long: 1, wide: 1, high: 1, ...C.foot },
      profile = (pts) => {
        const at = [0];
        for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        // (rounded: a curve through the points)
        const p = (i) => pts[clamp(i, 0, pts.length - 1)];
        return (v) => {
          const l = v * at.at(-1);
          let i = 0;
          while (i < pts.length - 2 && at[i + 1] < l) i++;
          const t = clamp((l - at[i]) / (at[i + 1] - at[i]), 0, 1);
          return [0, 1].map((c) => {
            const [a, b, q, z] = [p(i - 1)[c], p(i)[c], p(i + 1)[c], p(i + 2)[c]];
            return 0.5 * (2 * b + (q - a) * t + (2 * a - 5 * b + 4 * q - z) * t * t + (3 * b - a - 3 * q + z) * t ** 3);
          });
        };
      },
      ankle = Math.min(0.06, e * 0.97),
      TOP = G.boot + 0.006,
      toe = profile([[ankle * 0.96, TOP], [ankle * 1.06, TOP - 0.012], [0.08 * F.long, 0.056 * F.high], [0.1 * F.long, 0.041 * F.high], [0.112 * F.long, 0.021], [0.112 * F.long, 0.006], [0.107 * F.long, 0]]),
      heel = profile([[ankle * 0.96, TOP], [ankle * 1.0, TOP - 0.02], [0.064, 0.036], [0.067, 0.018], [0.066, 0.005], [0.062, 0]]),
      flank = profile([[ankle * 0.96, TOP], [ankle * 1.0, TOP - 0.02], [0.062 * F.wide, 0.036], [0.066 * F.wide, 0.018], [0.0655 * F.wide, 0.005], [0.062 * F.wide, 0]]),
      R = 20,
      shoe = [],
      lowPic = (k, b) => leg.sole[+b](k) + 0.0062,
      topPic = yp(TOP),
      foot = (v) => (c) => {
        const t = turn(c, cols),
          s = Math.sin(t),
          q = Math.cos(t),
          [z, y1] = q > 0 ? toe(v) : heel(v),
          [x, y2] = flank(v);
        return [X + S * s * x, mix(y2, y1, q * q), q * z];
      },
      out2 = (v) => (c) => {
        const a = foot(v)((c + 1) % cols),
          b = foot(v)((c + cols - 1) % cols),
          u = foot(Math.max(0, v - 0.04))(c),
          w = foot(Math.min(1, v + 0.04))(c),
          p = add(a, b, -1),
          r = add(u, w, -1),
          m = [p[1] * r[2] - p[2] * r[1], p[2] * r[0] - p[0] * r[2], p[0] * r[1] - p[1] * r[0]],
          l = len(m) || 1,
          f = foot(v)(c),
          g = (m[0] * (f[0] - X) + m[2] * f[2] + m[1] * 0.01) < 0 ? -1 : 1;
        return m.map((q) => (q / l) * g);
      };
    for (let i = 0; i <= R; i++) {
      const v = i / R;
      shoe.push({
        y: v,
        see: true,
        at: foot(v),
        out: out2(v),
        pic: (c, b) => {
          const k = Math.sin(turn(c, cols)),
            K = Math.sign(k) * look(Math.abs(k)),
            Y = mix(topPic, lowPic(K, b), v);
          return [side * (leg.X[+b](Y) + K * leg.H[+b](Y)), Y];
        },
      });
    }
    const sole = within([side * 0.085, lowPic(0, false) + 0.006], false),
      last = foot(1);
    for (const q of [0.96, 0.0005]) shoe.push({ y: 1, tone: sole, at: (c) => { const p = last(c); return [X + (p[0] - X) * q, 0.0002, p[2] * q + (q < 0.5 ? 0.02 : 0)]; }, out: () => [0, -1, 0] });
    parts.push({ id: 'foot' + end, cols, rows: shoe, tris: C.tris?.foot ?? 300, step: 4 });
  }
}

// ------------------------------------------------ the picture, and the net
const W = 768,
  H = both ? 704 : 640,
  SS = 2,
  rgb = new Float32Array(W * H * 3),
  marks = new Uint8Array(W * H),
  to = { pos: [], uv: [], nor: [], idx: [], ends: {} },
  dyed = SLOTS.map(() => []);
const spot = [0, 0, 0];
/** a picture's colour between its dots */
const colourAt = (P, X, Y, from = P.rgb) => {
  const x = clamp(X - 0.5, 0, P.w - 1.001),
    y = clamp(Y - 0.5, 0, P.h - 1.001),
    i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    o = (j * P.w + i) * 3,
    w = P.w * 3;
  for (let c = 0; c < 3; c++) spot[c] = (from[o + c] * (1 - u) + from[o + 3 + c] * u) * (1 - v) + (from[o + w + c] * (1 - u) + from[o + w + 3 + c] * u) * v;
  return spot;
};
for (const P of parts) {
  const room = ROOMS[P.id],
    nR = P.rows.length,
    nC = P.cols,
    PAD = 5,
    x0 = Math.round(room[0] * W) + PAD,
    y0 = Math.round(room[1] * H) + PAD,
    x1 = Math.round(room[2] * W) - PAD,
    y1 = Math.round(room[3] * H) - PAD,
    base = P.rows.map((R) => Array.from({ length: nC }, (_, c) => R.at(c))),
    pts = base.map((row, r) => (P.rows[r].up ? row.map((p, c) => add(p, P.rows[r].out(c), P.rows[r].up(c))) : row)),
    far = [0];
  for (let r = 1; r < nR; r++) {
    let s = 0;
    for (let c = 0; c < nC; c += 4) s += len(add(base[r][c], base[r - 1][c], -1));
    far.push(far[r - 1] + (s / Math.ceil(nC / 4)) * (P.rows[r].tone && P.rows[r - 1].tone ? 0.1 : 1) + 1e-6);
  }
  const v = far.map((x) => x / far[nR - 1]),
    // where in the two pictures each corner is
    where = P.rows.map((R) => (R.pic ? SKY.map((b) => Array.from({ length: nC }, (_, c) => toPix(...R.pic(c, b), b))) : null)),
    part = P.id.replace('R', '');
  P.rows.forEach((R, r) => {
    if (R.same) where[r] = where[R.like];
  });
  const w = x1 - x0,
    h = y1 - y0;
  for (let Y = -PAD; Y < h + PAD; Y++) {
    for (let X = -PAD; X < w + PAD; X++) {
      const o = (y0 + Y) * W + x0 + X,
        col = [0, 0, 0],
        n = [0, 0, 0, 0];
      for (let j = 0; j < SS; j++) {
        const V = (clamp(Y, 0, h - 1) + (j + 0.5) / SS) / h;
        let r = 0;
        while (r < nR - 2 && v[r + 1] < V) r++;
        const f = clamp((V - v[r]) / (v[r + 1] - v[r]), 0, 1),
          near = P.rows[f < 0.5 ? r : r + 1];
        for (let k = 0; k < SS; k++) {
          if (near.tone || near.paint || near.ink) {
            const c = near.ink ? [58, 42, 34] : (near.tone ?? near.paint);
            for (let q = 0; q < 3; q++) col[q] += lin(c[q] / 255);
            continue;
          }
          const a = where[r] ?? where[r + 1],
            b = where[r + 1] ?? where[r],
            fc = ((((X + (k + 0.5) / SS) / w) % 1) + 1) % 1,
            C0 = Math.floor(fc * nC),
            u = fc * nC - C0,
            c0 = C0 % nC,
            c1 = (c0 + 1) % nC,
            t = fc * TAU - Math.PI,
            back = smooth(0.13, -0.13, Math.cos(t));
          let bestOf = -1;
          for (const s of [0, 1]) {
            const share = s ? back : 1 - back;
            if (share <= 0) continue;
            const x = mix(mix(a[s][c0][0], a[s][c1][0], u), mix(b[s][c0][0], b[s][c1][0], u), f),
              y = mix(mix(a[s][c0][1], a[s][c1][1], u), mix(b[s][c0][1], b[s][c1][1], u), f),
              Q = pics[s],
              got = colourAt(Q, x, y, C.clean?.includes(part) ? Q.bare : Q.rgb);
            for (let q = 0; q < 3; q++) col[q] += got[q] * share;
            if (share >= 0.5 && bestOf < 0) {
              bestOf = s;
              const i = clamp(Math.floor(y), 0, Q.h - 1) * Q.w + clamp(Math.floor(x), 0, Q.w - 1),
                slot = slotIn(Q.kind[i], part);
              if (slot >= 0) n[slot] += Q.share[i];
              if (slot >= 0 && Q.share[i] > 0.95 && !Q.line[i] && (X * 7 + Y * 3) % 5 === 0) dyed[slot].push([...got].map((q) => gam(q) * 255));
            }
          }
        }
      }
      for (let c = 0; c < 3; c++) rgb[o * 3 + c] = gam(col[c] / SS / SS) * 255;
      const s = n.indexOf(Math.max(...n)),
        m = Math.round((n[s] / SS / SS) * 9);
      marks[o] = m ? s * 10 + m : 0;
    }
  }
  if (P.id === 'hand' && P.colour) {
    // (a hand of one colour takes the look's like the rest of the costume)
    const c = lab(P.colour);
    let best = 9e9,
      rule = -1;
    RULES.forEach((R, k) => {
      const e = 0.7 * (c[0] - R.at[0]) ** 2 + 1.5 * ((c[1] - R.at[1]) ** 2 + (c[2] - R.at[2]) ** 2);
      if (e < best) {
        best = e;
        rule = k;
      }
    });
    const slot = C.hand === true ? -1 : slotIn(rule, 'hand');
    if (slot >= 0) for (let Y = -PAD; Y < h + PAD; Y++) for (let X = -PAD; X < w + PAD; X++) marks[(y0 + Y) * W + x0 + X] = slot * 10 + 9;
  }
  const got = net(to, P, { pts, base, v, room: [x0, y0, x1, y1], W, H, tris: P.tris, step: P.step, relief: C.relief ?? 0.3, weights: C.weights ?? [0.35, 0.35, 0.35, 0.4, 0.4] });
  console.log(P.id, got.was, '->', got.is, 'triangles, off by', (got.off * 100).toFixed(2) + '%');
}

// ------------------------------------------------ the file
/** what each of the look's colours is in the picture, on the whole */
const seenOf = dyed.map((l) => {
  if (!l.length) return null;
  const c = [0, 1, 2].map((k) => median(l.map((v) => v[k])));
  return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
});
console.log('the look’s colours', SLOTS.map((s, k) => `${s} ${seenOf[k] ?? '-'} (${dyed[k].length})`).join(', '));
const first = CLOTHES[name].sets[0];
await write(
  out,
  { pos: new Float32Array(to.pos), nor: new Float32Array(to.nor), uv: new Float32Array(to.uv.map((v, i) => v * (i % 2 ? H : W))), idx: new Uint32Array(to.idx), W, H },
  { rgb, wt: new Float32Array(W * H).fill(1) },
  90,
  picture,
  null,
  {
    turned: false,
    marks: marks.map((v) => 255 - v),
    notes: { rooms: Object.fromEntries(parts.map((P) => [P.id, ROOMS[P.id]])), ends: to.ends, ...(T.hemAt && { pointed: true }), dyes: seenOf.map((s, k) => (s ? (first[k] ?? null) : null)), seen: seenOf },
  },
);

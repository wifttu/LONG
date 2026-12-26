// How each of the wardrobe's outfits is read from its two pictures and painted onto the body: the settings of
// remake_outfit.mjs, which makes the models. Lengths are shares of the player's height, y goes up from the feet.
//
//   tones   what there is in the pictures. seen: how it looks there; to: how it looks in the game; keep: how much of its
//           light and shade stays; dye: which of the look's colours it takes, by part if need be (else it stays as it is);
//           puff: how far it stands out, over what width (with: together with these, swell: how much of that where);
//           small: a small thing on a big one; thick, edge: a dark one, told from drawn lines by how thick it is
//   lines   the colours of the lines drawn inside the figure; noLine, not: where there is no line, no such tone
//   coat, arm, leg   their measures where they are not as usual (hem: how low the coat goes, width: by height, ...)
//   level   lines that lie level on the body though the picture shows them bent: [height, tone over it, tone under it]
//   paint   what is painted anew onto a part instead of read from the pictures
//   always, never   between which tones there is a line, or none; bands: parts whose tones go all the way round

const TAU = Math.PI * 2,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
/** how far down the sleeve a place is, from the shoulder */
const along = (x, y) => (Math.abs(x) - 0.12) * 0.858 - (y - 0.432) * 0.514;
/** a six-armed snowflake drawn into a part's map: at (x, y), r dots big */
function snowflake({ kind, light, w, h, kindOf }, cx, cy, r, tone, half = 0.1) {
  const k = kindOf(tone),
    seg = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6,
      at = (d, b = 0) => [Math.cos(a) * d - Math.sin(a) * b, Math.sin(a) * d + Math.cos(a) * b];
    seg.push([[0, 0], at(1)], [at(0.5), at(0.8, 0.28)], [at(0.5), at(0.8, -0.28)]);
  }
  for (let y = Math.floor(cy - r * 1.2); y <= cy + r * 1.2; y++)
    for (let x = Math.floor(cx - r * 1.2); x <= cx + r * 1.2; x++) {
      const u = (x + 0.5 - cx) / r,
        v = (y + 0.5 - cy) / r;
      let d = 9;
      for (const [[ax, ay], [bx, by]] of seg) {
        const ex = bx - ax,
          ey = by - ay,
          q = Math.min(1, Math.max(0, ((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey)));
        d = Math.min(d, Math.hypot(u - ax - q * ex, v - ay - q * ey));
      }
      if (d < half && y >= 0 && y < h) {
        const i = y * w + (((x % w) + w) % w);
        kind[i] = k;
        light[i * 3] = light[i * 3 + 1] = light[i * 3 + 2] = 0;
      }
    }
}
/** a zigzag round the body with n points: 1 at a point (the first at turn `at`), 0 halfway to the next */
const tip = (t, n, at = 0, soft = 0.06) => {
  const u = (((t - at) / TAU) * n) % 1,
    v = (u < 0 ? u + 1 : u) - 0.5,
    r = (x) => Math.hypot(x, soft) - soft / 2;
  return clamp(v > 0.25 || v < -0.25 ? 1 - r(1 - Math.abs(v) * 2) : r(v * 2), 0, 1);
};
/** every dot of a part: f(turn, place, the tone it has) gives its new tone, or nothing */
function dots(m, f) {
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const [t, s, hid] = m.where(x, y);
      if (hid) continue;
      const i = y * m.w + x,
        was = m.kind[i],
        r = f(t, s, was < 0 ? null : m.tones[was].id);
      if (!r) continue;
      const k = r === 'ink' ? m.INKED : m.kindOf(r);
      m.drawn[i] = r === 'ink' ? 1 : 0;
      m.exact[i] = 1;
      if (k !== was) {
        m.kind[i] = k;
        m.light[i * 3] = m.light[i * 3 + 1] = m.light[i * 3 + 2] = 0;
      }
    }
}
/** a round thing painted at a turn and a height: shape(x, y) in lengths from its middle gives a tone, or nothing */
function stamp(m, t0, y0, r, shape) {
  const X = ((t0 / TAU + 0.5) * m.w + m.w) % m.w,
    Y = m.y(y0),
    per = m.turn(y0),
    R = Math.ceil(r * per) + 1,
    H = Math.ceil(r * m.dot) + 1;
  for (let j = -H; j <= H; j++)
    for (let i = -R; i <= R; i++) {
      const y = Math.floor(Y) + j,
        x = (((Math.floor(X) + i) % m.w) + m.w) % m.w;
      if (y < 0 || y >= m.h) continue;
      const got = shape((Math.floor(X) + i + 0.5 - X) / per, -(y + 0.5 - Y) / m.dot);
      if (!got) continue;
      const k = got === 'ink' ? m.INKED : m.kindOf(got),
        o = y * m.w + x;
      m.kind[o] = k;
      m.drawn[o] = got === 'ink' ? 1 : 0;
      m.light[o * 3] = m.light[o * 3 + 1] = m.light[o * 3 + 2] = 0;
    }
}
/** a little round bell */
const bell = (r) => (x, y) => {
  const e = Math.hypot(x, y);
  return e > r + 0.0045 ? null : e > r ? 'ink' : (Math.abs(x) < 0.0019 && y < 0.001 && y > -r) || Math.hypot(x, y - 0.001) < 0.0034 ? 'ink' : 'gold';
};

/** a big snowflake (size 1): six arms with two pairs of twigs, and a star in the middle */
const bigFlake = (() => {
  const seg = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU,
      at = (d, b = 0) => [Math.sin(a) * d + Math.cos(a) * b, Math.cos(a) * d - Math.sin(a) * b];
    seg.push([at(0.12), at(1)]);
    for (const [d, l] of [
      [0.5, 0.26],
      [0.74, 0.18],
    ])
      for (const q of [-1, 1]) seg.push([at(d), at(d + l * 0.72, q * l * 0.7)]);
    const b = a + TAU / 12,
      c = [Math.sin(b) * 0.3, Math.cos(b) * 0.3];
    seg.push([at(0.44), c], [at(0.44), [Math.sin(a - TAU / 12) * 0.3, Math.cos(a - TAU / 12) * 0.3]]);
  }
  return (x, y) => {
    let d = 9;
    for (const [[ax, ay], [bx, by]] of seg) {
      const ex = bx - ax,
        ey = by - ay,
        q = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - q * ex, y - ay - q * ey));
    }
    return d;
  };
})();

/** the snowman's width by height: a ball below, narrower to the neck */
const snowy = (y) => (y < 0.285 ? 0.171 * Math.sqrt(1 - ((0.285 - y) / 0.139) ** 2) : mix(0.171, 0.108, smooth(0.285, 0.56, y)));

/** how much narrower a round edge gets: from y0 down over `high`, at its end `deep` */
const under = (y, y0, high, deep) => (y < y0 ? deep * (1 - Math.sqrt(Math.max(0, 1 - ((y0 - y) / high) ** 2))) : 0);
/** something that looks like chance, the same every time: 0 to 1 */
const chance = (a, b = 0) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** the lower edge of a row of tufts of hair: n round the body, up to `long` */
const tufts = (t, n, long, row) => {
  const at = ((row % 2) * TAU) / n / 2 + chance(row, 3) * 0.4,
    i = Math.round(((t - at) / TAU) * n);
  return long * (0.62 + 0.62 * chance(((i % n) + n) % n, row)) * tip(t, n, at, 0.1) ** 1.25;
};
/** fur hanging in rows of tufts from above: its tone at a place, or nothing below its lowest edge (y0); `high`: a row */
const fur = (t, y, y0, high, n, long, R) => {
  if (y < y0 - tufts(t, n, long, 0)) return null;
  for (let r = 1; r < 9; r++) {
    const e = y0 + r * high - tufts(t, n, long, r),
      d = y - e,
      q = tufts(t, n, long, r) / long;
    if (d < 0 && d > -0.0034 * (0.3 + q)) return q > 0.16 ? 'tuft' : 'fur';
  }
  return 'fur';
};
/** how far a place is from a closed many-sided shape: less than 0 inside; its corners rounded by r */
const sided =
  (P, r = 0) =>
  (x, y) => {
    let d = 9,
      inn = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, ay] = P[j],
        [bx, by] = P[i],
        ex = bx - ax,
        ey = by - ay,
        q = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - q * ex, y - ay - q * ey));
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inn = !inn;
    }
    return (inn ? -d : d) - r;
  };
/** how far a place is from a line through points */
const away =
  (P, closed = false) =>
  (x, y) => {
    let d = 9;
    for (let i = closed ? 0 : 1; i < P.length; i++) {
      const [ax, ay] = P[(i + P.length - 1) % P.length],
        [bx, by] = P[i],
        ex = bx - ax,
        ey = by - ay,
        q = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - q * ex, y - ay - q * ey));
    }
    return d;
  };
/** how far a place is from a wavy line round the body: n waves, `up` high, about y0, on a body R wide */
const wavy = (t, y, y0, up, n, R, at = 0) => Math.abs(y - y0 - up * Math.cos(n * (t - at))) / Math.hypot(1, (up * n * Math.sin(n * (t - at))) / R);
/** a big bow: tails behind, two loops, the knot in front */
const bow = (() => {
  const both = (P) => [P, P.map(([x, y]) => [-x, y])],
    knot = sided(
      [
        [-0.0085, -0.01],
        [0.0085, -0.01],
        [0.0085, 0.01],
        [-0.0085, 0.01],
      ],
      0.0055,
    );
  const loops = both([
    [0.008, 0.007],
    [0.05, 0.023],
    [0.0605, 0.017],
    [0.058, -0.001],
    [0.0605, -0.019],
    [0.05, -0.023],
    [0.008, -0.008],
  ]).map((P) => sided(P, 0.0065));
  const tails = both([
    [0.0, -0.006],
    [0.012, -0.008],
    [0.0385, -0.052],
    [0.0285, -0.049],
    [0.021, -0.0585],
  ]).map((P) => sided(P, 0.003));
  const folds = [
    [
      [0.016, 0.003],
      [0.036, 0.0095],
    ],
    [
      [0.016, -0.003],
      [0.034, -0.0095],
    ],
  ]
    .flatMap(both)
    .map((P) => away(P));
  return (x, y) => {
    for (const [k, d] of [[0, knot], ...loops.map((d) => [1, d]), ...tails.map((d) => [2, d])]) {
      const e = d(x, y);
      if (e < 0) return k === 1 && folds.some((f) => f(x, y) < 0.0013) ? 'ink' : 'bow';
      if (e < 0.0034) return 'ink';
    }
    return null;
  };
})();
/** a round sweet or button with a light spot */
const ball =
  (r, tone, shine = 'shine') =>
  (x, y) => {
    const e = Math.hypot(x, y);
    return e < r ? (Math.hypot(x + 0.32 * r, y - 0.36 * r) < 0.24 * r ? shine : tone) : e < r + 0.0032 ? 'ink' : null;
  };
/** a heart (its line), `w` half as wide */
const heart = (w) =>
  away(
    Array.from({ length: 48 }, (_, i) => {
      const a = (i / 48) * TAU,
        k = w / 16;
      return [k * 16 * Math.sin(a) ** 3, k * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5)];
    }),
    true,
  );
/** a square buckle: half as wide and high outside, inside */
const buckle = (W, H, w, h, tone = 'gold') => {
  const o = sided(
      [
        [-W, -H],
        [W, -H],
        [W, H],
        [-W, H],
      ],
      0.004,
    ),
    i = sided(
      [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
      ],
      0.002,
    );
  return (x, y) => {
    const a = o(x, y),
      b = i(x, y);
    if (a > 0.0034) return null;
    if (a > 0) return 'ink';
    if (b > 0) return tone;
    return Math.abs(y) < 0.0034 && x < 0.003 ? tone : b > -0.0028 || (Math.abs(y) < 0.0062 && x < 0.0058) ? 'ink' : null;
  };
};

export const OUTFITS = {
  santa: {
    even: 12,
    lines: ['#7c6c5f', '#6a5a4e', '#5e1c1c', '#7a2422', '#8a7a6c', '#1c1512'],
    tones: [
      { id: 'cloth', seen: ['#cb3430', '#b02a28', '#dd4a42'], to: '#cf3b36', keep: 0.3, dye: { coat: 'top', arm: 'top', leg: 'pants' } },
      { id: 'fleece', seen: ['#f3ecdf', '#d9cbbb', '#c9b8a8'], to: '#fbf6ec', keep: 0.4, dye: 'accent', puff: [0.011, 0.014] },
      { id: 'black', seen: ['#2f2a28', '#4a4542', '#1c1816'], to: '#3b3533', keep: 0.6, thick: 9, edge: 8, puff: [0.005, 0.004] },
      { id: 'gold', seen: ['#dca544', '#e8b85a', '#b57f22', '#f3d27a'], to: '#eab941', keep: 0.6, least: 20, small: true, side: 0.9, puff: [0.005, 0.005] },
      { id: 'flake', to: '#eab941', keep: 0.3, small: true },
      { id: 'green', seen: ['#4a8a48', '#2f6a34'], to: '#4f9a55', keep: 0.5, small: true },
      { id: 'berry', to: '#e8584a', keep: 0, small: true },
      { id: 'peg', seen: ['#c3bab3', '#d8d0ca'], to: '#8a7a70', keep: 0 },
    ],
    spots: [
      [0.0722, 0.401],
      [0.06, 0.3938],
      [0.0735, 0.3867],
    ].map(([x, y]) => ({ x, y, r: 0.0062, ring: 0.003, tone: 'berry', back: false })),
    rename: (id, x, y, back) => (id === 'gold' && back ? 'flake' : null),
    level: [
      [0.33, 'cloth', 'black'],
      [0.285, 'black', 'cloth'],
      [0.232, 'cloth', 'fleece'],
    ],
    // the seams where the sleeves are sewn on; the shadow below the coat
    noLine: (x, y) => (Math.abs(x) > 0.082 && y > 0.33 && y < 0.5 && Math.abs(x) < 0.17) || (y < 0.176 && y > 0.14) || (y > 0.47 && Math.abs(x) > 0.05),
    // the collar goes all the way round
    force: (part, x, y, side) => (part === 'coat' && y > 0.462 && side > 0.3 ? 'fleece' : null),
    // snowflakes all the way round above the hem, as far apart as the two that are whole in the picture
    paint: (part, m) => {
      if (part !== 'coat') return;
      for (let k = 0; k < 22; k++) {
        const t = ((k + 0.5) / 22) * 2 - 1;
        if (Math.abs(t) < 0.09) continue;
        snowflake(m, m.w * (((t / 2) % 1) + 0.5), m.y(0.2435), 0.0145 * m.dot, 'flake');
      }
    },
    // the hem and the cuffs are fleece to their ends; no half snowflakes at the sides
    not: (id, x, y) =>
      (id === 'peg' && y < 0.46) ||
      (id !== 'fleece' && ((y < 0.2 && y > 0.172) || (Math.abs(x) > 0.19 && along(x, y) > 0.143))) ||
      (id === 'gold' && Math.abs(x) > 0.03 && y < 0.28),
  },
  elf: {
    even: 12,
    lines: ['#32501f', '#314a21', '#922f29', '#7c241f', '#512817', '#3b2411', '#1f3312'],
    tones: [
      { id: 'cloth', seen: ['#6c9a4d', '#75a050', '#82ae5e', '#5c8540'], to: '#3f8f5f', keep: 0.35, dye: 'top' },
      { id: 'skirt', to: '#3f8f5f', keep: 0.35, dye: 'top', puff: [0.008, 0.012], with: ['trim'], swell: (_, y) => smooth(0.275, 0.235, y) },
      { id: 'trim', to: '#62b07f', keep: 0.2, dye: 'top', puff: [0.008, 0.012], with: ['skirt'], swell: (_, y) => smooth(0.275, 0.235, y) },
      { id: 'red', seen: ['#d8473d', '#c23f38', '#e06151', '#b53730'], to: '#cf3b36', keep: 0.35, dye: 'accent', puff: [0.007, 0.01] },
      { id: 'under', to: '#cf3b36', keep: 0.35, dye: 'accent' },
      { id: 'white', seen: ['#efe7d9', '#d9cdbd', '#f7e1d6'], to: '#fbf6ec', keep: 0.3, dye: 'pants' },
      { id: 'belt', seen: ['#643a23', '#7d4c2f', '#945e3b', '#55321d'], to: '#7a4a2c', keep: 0.6, puff: [0.005, 0.004] },
      { id: 'gold', seen: ['#d3aa5b', '#efd28d', '#b99b61'], to: '#eab941', keep: 0.4, least: 20, small: true, puff: [0.007, 0.008] },
      { id: 'peg', seen: ['#c3bab3', '#d8d0ca', '#a9a09a'], to: '#8a7a70', keep: 0 },
    ],
    coat: {
      hem: 0.165,
      roll: 0.0002,
      hemFrom: 0.262,
      hemAt: (t) => 0.195 - 0.03 * tip(t, 16),
      inside: 'under',
      width: (y, w) => {
        const d = Math.max(0, 0.29 - y);
        return (d ? 0.1445 : Math.min(w, 0.1445)) + (0.35 * d * d) / (d + 0.03);
      },
    },
    arm: { inside: 'red' },
    leg: { inside: 'white', boot: 0.09, straight: 0.115, end: false },
    bands: ['leg'],
    not: (id) => id === 'gold' || id === 'white',
    noLine: () => true,
    always: [
      ['cloth', 'red'],
      ['cloth', 'belt'],
      ['skirt', 'belt'],
      ['trim', 'under'],
      ['skirt', 'under'],
    ],
    never: [
      ['skirt', 'trim'],
      ['white', 'under'],
      ['white', 'red'],
    ],
    paint: (part, m) => {
      if (part === 'coat') {
        dots(m, (t, y) => {
          if (y > 0.452 - 0.05 * tip(t, 6)) return 'red';
          if (y > 0.3275) return 'cloth';
          if (y > 0.2815) return 'belt';
          if (y < 0.195 - 0.03 * tip(t, 16) + 0.0075) return 'ink';
          const green = (y - (0.224 - 0.058 * tip(t, 8, TAU / 16))) * 0.757;
          return green > 0.011 ? 'skirt' : green > 0 ? 'trim' : 'under';
        });
        for (let k = 0; k < 6; k++) stamp(m, (k / 6) * TAU - Math.PI, 0.3925, 0.03, bell(0.0125));
        // the round buckle
        stamp(m, 0, 0.3045, 0.06, (x, y) => {
          const out = Math.hypot(x / 0.036, y / 0.0315),
            inn = Math.hypot(x / 0.0255, y / 0.021);
          return (out < 1 && inn > 1) || (Math.abs(y) < 0.0032 && x > -0.027 && x < -0.004)
            ? 'gold'
            : Math.hypot(x / 0.0405, y / 0.036) < 1 && inn > 1
              ? 'ink'
              : inn < 1 && inn > 0.85
                ? 'ink'
                : null;
        });
        for (const x of [-0.058, 0.058]) stamp(m, x / 0.147, 0.3045, 0.004, (a, b) => (Math.hypot(a, b) < 0.0028 ? 'ink' : null));
      } else if (part === 'arm') dots(m, (t, s) => (s > 0.128 - 0.021 * tip(t, 5) ? 'red' : 'cloth'));
      else dots(m, (_, y) => (Math.floor((0.1745 - y) / 0.0142) % 2 ? 'under' : 'white'));
    },
  },
  snowman: {
    even: 14,
    lines: ['#718191', '#5f7081', '#7a1a1a', '#1b1a19', '#35566e'],
    tones: [
      { id: 'body', seen: ['#f7f7f3', '#dbe0e4', '#c1cad1', '#ced7de'], to: '#f1f6fa', keep: 0.3, dye: { coat: 'top', arm: 'top', leg: 'pants' } },
      { id: 'cuff', to: '#f1f6fa', keep: 0.2, dye: { coat: 'top', arm: 'top', leg: 'pants' }, puff: [0.008, 0.012] },
      {
        id: 'scarf',
        seen: ['#cd413a', '#b12d2b', '#b93430'],
        to: '#cf3b36',
        keep: 0.3,
        dye: 'accent',
        puff: [0.013, 0.013],
        with: ['stripe'],
        swell: (_, y) => mix(0.5, 1, smooth(0.425, 0.44, y)),
      },
      { id: 'stripe', seen: ['#e6c6a2', '#e1c09c'], to: '#f3dcb8', keep: 0.2, puff: [0.0065, 0.013], with: ['scarf'] },
      { id: 'coal', seen: ['#2a2826', '#4b4742'], to: '#33302f', keep: 0.2, puff: [0.011, 0.014], with: ['shine'] },
      { id: 'shine', to: '#8f8a86', keep: 0, puff: [0.011, 0.014], with: ['coal'] },
      { id: 'flake', to: '#86c2e6', keep: 0 },
      { id: 'blue', seen: ['#7cadcd', '#84b3d0'], to: '#6aa9d6', keep: 0.3, dye: 'shoes' },
      { id: 'peg', seen: ['#c3bab3', '#d8d0ca', '#a9a09a'], to: '#8a7a70', keep: 0 },
    ],
    coat: { hem: 0.158, roll: 0, deep: 0.8, inside: 'body', width: (y) => snowy(y) },
    arm: { inside: 'cuff', fat: 1 },
    leg: { inside: 'cuff', boot: 0.1, width: (y) => 0.0545 + 0.0045 * smooth(0.11, 0.14, y) - 0.004 * smooth(0.15, 0.175, y) },
    noLine: () => true,
    always: [
      ['body', 'scarf'],
      ['body', 'stripe'],
      ['body', 'cuff'],
    ],
    never: [
      ['coal', 'shine'],
      ['body', 'coal'],
      ['body', 'flake'],
      ['scarf', 'stripe'],
    ],
    paint: (part, m) => {
      if (part === 'coat') {
        dots(m, (t, y) => {
          // the scarf: once round the neck, one end hanging down in front
          const round = y - (0.434 + 0.006 * Math.cos(2 * t));
          if (round > 0) return Math.abs(round - 0.031) < 0.0022 ? 'ink' : 'scarf';
          if (Math.cos(t) > 0) {
            const down = (0.446 - y) / 0.142,
              mid = 0.0545 + 0.012 * down,
              half = 0.031 + 0.004 * down,
              u = (Math.sin(t) * snowy(y) - mid) / half;
            if (Math.abs(u) < 1 && down > 0) {
              if (down < 1) return (down > 0.58 && down < 0.7) || (down > 0.79 && down < 0.91) ? 'stripe' : 'scarf';
              const f = ((u + 1) / 2) * 5,
                g = Math.abs((f % 1) - 0.5);
              if (down < 1.19 - 0.05 * Math.abs(u) && g < 0.36) return 'scarf';
              if (down < 1.17 - 0.05 * Math.abs(u) && f > 0.4 && f < 4.6) return 'ink';
            }
          }
          return 'body';
        });
        for (const y of [0.393, 0.3245, 0.256])
          stamp(m, 0, y, 0.03, (x, v) => {
            const e = Math.hypot(x, v);
            return e < 0.0185 ? (Math.hypot(x + 0.006, v - 0.0065) < 0.0042 ? 'shine' : 'coal') : e < 0.0215 ? 'ink' : null;
          });
        stamp(m, Math.PI, 0.335, 0.075, (x, y) => (bigFlake(x / 0.062, y / 0.062) < 0.07 ? 'flake' : null));
      } else if (part === 'arm') dots(m, (_, s) => (s > 0.126 ? 'cuff' : 'body'));
      else dots(m, (_, y) => (y < 0.127 ? 'cuff' : 'body'));
    },
  },
  gingerbread: {
    even: 12,
    lines: ['#69432d', '#723f1e', '#5a2d14', '#7a1f1c'],
    tones: [
      { id: 'dough', seen: ['#c38040', '#cb8947', '#bb7639', '#a56534'], to: '#c58448', keep: 0.25, dye: { coat: 'top', arm: 'top', leg: 'pants' } },
      { id: 'crust', to: '#a0622f', keep: 0, dye: { coat: 'top', arm: 'top', leg: 'pants' } },
      { id: 'icing', seen: ['#f8efe2', '#f1e4d2'], to: '#fbf6ec', keep: 0.1, dye: 'accent', puff: [0.0065, 0.007] },
      { id: 'bow', seen: ['#e05148', '#e55b50', '#d63d36'], to: '#d8403b', keep: 0.3, puff: [0.012, 0.01] },
      { id: 'red', to: '#dd4540', keep: 0, puff: [0.011, 0.014], with: ['shine'] },
      { id: 'yellow', seen: ['#f6cc3e'], to: '#f4c53d', keep: 0, puff: [0.011, 0.014], with: ['shine'] },
      { id: 'green', seen: ['#58a24d'], to: '#55a558', keep: 0, puff: [0.011, 0.014], with: ['shine'] },
      { id: 'shine', to: '#fff3e4', keep: 0, puff: [0.011, 0.014], with: ['red', 'yellow', 'green'] },
      { id: 'peg', seen: ['#c3bab3', '#d8d0ca', '#a9a09a'], to: '#8a7a70', keep: 0 },
    ],
    coat: { hem: 0.172, roll: 0, inside: 'crust', width: (y) => 0.084 + 0.083 * clamp((0.5 - y) / 0.27, 0, 1) ** 0.7 - under(y, 0.214, 0.042, 0.02) },
    arm: { inside: 'crust' },
    leg: { inside: 'crust', boot: 0.078, width: (y) => 0.0605 + 0.0025 * smooth(0.15, 0.1, y) - under(y, 0.1, 0.022, 0.009) },
    bands: [],
    noLine: () => true,
    never: [
      ['dough', 'crust'],
      ['crust', 'icing'],
      ['dough', 'icing'],
      ['red', 'shine'],
      ['yellow', 'shine'],
      ['green', 'shine'],
      ['dough', 'red'],
      ['dough', 'yellow'],
      ['dough', 'green'],
      ['dough', 'bow'],
    ],
    paint: (part, m) => {
      const icing = (d, half = 0.0062) => (d < half ? 'icing' : d < half + 0.0028 ? 'crust' : 'dough');
      if (part === 'coat') {
        dots(m, (t, y) => icing(wavy(t, y, 0.2265, 0.0085, 12, 0.16)));
        const line = heart(0.066);
        stamp(m, Math.PI, 0.352, 0.09, (x, y) => {
          const r = icing(line(x, y), 0.0068);
          return r === 'dough' ? null : r;
        });
        stamp(m, 0, 0.421, 0.08, bow);
        for (const [y, tone] of [
          [0.348, 0],
          [0.306, 1],
          [0.264, 2],
        ])
          stamp(m, 0, y, 0.03, ball(0.0148, ['red', 'yellow', 'green'][tone]));
      } else if (part === 'arm') dots(m, (t, s) => icing(wavy(t, s, 0.1275, 0.006, 6, 0.047), 0.0056));
      else dots(m, (t, y) => icing(wavy(t, y, 0.111, 0.0055, 7, 0.058), 0.0056));
    },
  },
  soldier: {
    even: 14,
    lines: ['#1c2c4e', '#5b3c12', '#6c181c', '#7e7267'],
    tones: [
      { id: 'cloth', seen: ['#cd2e2c', '#c02828', '#ce332f'], to: '#cf3b36', keep: 0.3, dye: 'top' },
      { id: 'blue', seen: ['#2c4a7f', '#325899', '#355a96'], to: '#3f6fb5', keep: 0.3, dye: 'accent' },
      { id: 'cuff', to: '#3f6fb5', keep: 0.2, dye: 'accent', puff: [0.007, 0.006], with: ['ring'] },
      { id: 'ring', to: '#eab941', keep: 0, puff: [0.007, 0.006], with: ['cuff'] },
      { id: 'gold', seen: ['#eec76b', '#e5b65e', '#cf9f4a', '#aa7936'], to: '#eab941', keep: 0, puff: [0.0045, 0.004], with: ['gleam'] },
      { id: 'gleam', to: '#fbe7a6', keep: 0, puff: [0.0045, 0.004], with: ['gold'] },
      { id: 'pad', to: '#eab941', keep: 0, puff: [0.012, 0.008], with: ['strand', 'padlight'] },
      { id: 'padlight', to: '#f6d67c', keep: 0, puff: [0.012, 0.008], with: ['strand', 'pad'] },
      { id: 'strand', to: '#a8741f', keep: 0, puff: [0.012, 0.008], with: ['pad', 'padlight'] },
      { id: 'belt', seen: ['#ddd5c8', '#d9d0c3', '#f0eadc'], to: '#fbf6ec', keep: 0.2, puff: [0.005, 0.004] },
      { id: 'white', to: '#fbf6ec', keep: 0.2, dye: 'pants' },
      { id: 'boot', to: '#2f2a2a', keep: 0, dye: 'shoes', puff: [0.0045, 0.004], with: ['band'] },
      { id: 'band', to: '#eab941', keep: 0, puff: [0.0045, 0.004], with: ['boot'] },
      { id: 'peg', seen: ['#c3bab3', '#a9a09a', '#8f8880'], to: '#8a7a70', keep: 0 },
    ],
    coat: {
      hem: 0.17,
      roll: 0.0002,
      inside: 'blue',
      width: (y) => (y > 0.3105 ? mix(0.1415, 0.092, smooth(0.31, 0.56, y)) : 0.1415 + 0.215 * Math.max(0, 0.287 - y)),
    },
    arm: { inside: 'blue', width: (s) => 0.0445 + 0.0015 * smooth(0.06, 0.12, s) },
    leg: { inside: 'boot', boot: 0.084, width: () => 0.0585 },
    bands: [],
    not: (id) => id === 'gold' || id === 'belt' || id === 'blue',
    noLine: () => true,
    always: [
      ['white', 'boot'],
      ['boot', 'band'],
      ['cloth', 'belt'],
      ['cloth', 'blue'],
      ['cloth', 'gold'],
      ['blue', 'gold'],
      ['cloth', 'ring'],
      ['cuff', 'ring'],
      ['blue', 'white'],
      ['cloth', 'pad'],
      ['cloth', 'strand'],
      ['belt', 'gold'],
    ],
    never: [
      ['gold', 'gleam'],
      ['pad', 'strand'],
      ['pad', 'padlight'],
      ['strand', 'padlight'],
    ],
    paint: (part, m) => {
      if (part === 'coat') {
        const W = (y) => (y > 0.3105 ? mix(0.1415, 0.092, smooth(0.31, 0.56, y)) : 0.1415 + 0.215 * Math.max(0, 0.287 - y));
        dots(m, (t, y) => {
          const x = t * W(y) * 0.95,
            a = Math.abs(x),
            front = Math.abs(t) < 1.2;
          if (y > 0.463) return 'blue';
          if (y > 0.4515) return 'gold';
          if (y > 0.332) return !front || a > 0.0105 ? 'cloth' : a < 0.0013 ? 'ink' : 'gold';
          if (y > 0.288) return 'belt';
          const q = (0.288 - y) / 0.118,
            line = 0.0125;
          if (front) {
            if (a < 0.003 + 0.024 * q) return 'white';
            const b = a - (0.0285 + 0.0185 * q);
            if (b < 0) return y < 0.17 + 0.0035 ? 'ink' : 'blue';
            if (b < line && y > 0.2125) return 'gold';
          }
          if (y > 0.2125 + line) return 'cloth';
          if (y > 0.2125) return 'gold';
          return y < 0.17 + 0.0035 ? 'ink' : 'blue';
        });
        const knob = ball(0.0118, 'gold', 'gleam');
        for (const y of [0.4315, 0.396, 0.3605]) {
          for (const s of [-1, 1]) {
            stamp(m, 0, y, 0.07, (x, v) => (x * s > 0.0105 && x * s < 0.058 && Math.abs(v) < 0.0074 ? (Math.abs(v) < 0.0042 ? 'gold' : 'ink') : null));
            stamp(m, (s * 0.0605) / (W(y) * 0.95), y, 0.02, knob);
          }
        }
        stamp(m, 0, 0.31, 0.06, buckle(0.032, 0.0245, 0.0215, 0.0145));
        for (const s of [-1, 1]) stamp(m, Math.PI + (s * 0.047) / 0.1345, 0.31, 0.03, ball(0.0135, 'gold', 'gleam'));
      } else if (part === 'arm') {
        const n = 20;
        dots(m, (t, s) => {
          if (s > 0.1165) return 'cuff';
          if (s > 0.1045) return 'ring';
          const f = ((((t / TAU) * n) % 1) + 1) % 1,
            e = Math.abs(f - 0.5) * 2;
          if (s < 0.014) return s < 0.006 ? 'pad' : 'strand';
          if (s < 0.0525 - 0.0035 * e * e) return e > 0.74 ? 'strand' : e < 0.3 ? 'padlight' : 'pad';
          return 'cloth';
        });
      } else dots(m, (_, y) => (y > 0.136 ? 'white' : y > 0.1265 || y < 0.115 ? 'boot' : 'band'));
    },
  },
  viking: {
    even: 14,
    lines: ['#172837', '#223549', '#3a2413', '#4a2f1b'],
    tones: [
      { id: 'cloth', seen: ['#3e5f7d', '#3b5b77', '#355370', '#40617f'], to: '#2f6f9a', keep: 0.4, dye: 'top' },
      { id: 'fur', seen: ['#7b5941', '#987554', '#ab8867', '#70523a'], to: '#a07a56', keep: 0, puff: [0.015, 0.014], with: ['tuft'] },
      { id: 'tuft', to: '#6b4a31', keep: 0, puff: [0.015, 0.014], with: ['fur'] },
      { id: 'warm', to: '#a07a56', keep: 0, puff: [0.0095, 0.014], with: ['lock'] },
      { id: 'lock', to: '#6b4a31', keep: 0, puff: [0.0095, 0.014], with: ['warm'] },
      { id: 'band', seen: ['#ce9d4e', '#c89a4b', '#d1a353'], to: '#d9a441', keep: 0.2, dye: 'accent' },
      { id: 'mark', to: '#8a5a26', keep: 0 },
      { id: 'belt', seen: ['#6d462e', '#5d3a26'], to: '#7a4a2c', keep: 0.3, puff: [0.005, 0.004], with: ['tail'] },
      { id: 'bronze', seen: ['#9c6f43'], to: '#c98f4e', keep: 0, puff: [0.008, 0.008], with: ['shine', 'dip'] },
      { id: 'shine', to: '#f0cf9a', keep: 0, puff: [0.008, 0.008], with: ['bronze', 'dip'] },
      { id: 'dip', to: '#8f5f2e', keep: 0, puff: [0.008, 0.008], with: ['bronze', 'shine'] },
      { id: 'sand', seen: ['#a9926e', '#ab916e'], to: '#cdb58a', keep: 0.3, dye: 'pants' },
      { id: 'peg', seen: ['#c3bab3', '#a9a09a'], to: '#8a7a70', keep: 0 },
    ],
    coat: {
      hem: 0.162,
      roll: 0.0002,
      inside: 'cloth',
      width: (y) => (y > 0.311 ? mix(0.139, 0.098, smooth(0.31, 0.56, y)) : 0.139 + 0.225 * Math.max(0, 0.287 - y)),
    },
    arm: { inside: 'fur', width: (s) => 0.0465 + 0.0015 * smooth(0.06, 0.12, s) },
    leg: { inside: 'sand', boot: 0.092, width: () => 0.057 },
    bands: [],
    not: (id) => id !== 'cloth' && id !== 'sand',
    noLine: () => true,
    always: [
      ['cloth', 'belt'],
      ['cloth', 'fur'],
      ['cloth', 'tuft'],
      ['sand', 'warm'],
      ['sand', 'lock'],
      ['cloth', 'warm'],
      ['cloth', 'lock'],
    ],
    never: [
      ['fur', 'tuft'],
      ['warm', 'lock'],
      ['band', 'mark'],
      ['bronze', 'shine'],
      ['bronze', 'dip'],
      ['cloth', 'mark'],
      ['cloth', 'band'],
    ],
    paint: (part, m) => {
      if (part === 'coat') {
        dots(m, (t, y) => {
          const f = fur(t, y, 0.4005, 0.021, 26, 0.019);
          if (f) return f;
          if (y > 0.333) return 'cloth';
          if (y > 0.2885) return 'belt';
          if (y < 0.162 + 0.0035) return 'ink';
          if (y > 0.2365 || y < 0.1775) return 'cloth';
          if (y > 0.2335 || y < 0.1805) return 'mark';
          const n = 16,
            u = (((((t / TAU) * n) % 1) + 1.5) % 1) - 0.5,
            d = Math.abs(u) / 0.42 + Math.abs(y - 0.207) / 0.0215;
          return Math.abs(d - 1) < 0.115 ? 'mark' : 'band';
        });
        // the belt's end and its holes, the ring it goes through
        stamp(m, 0, 0.3108, 0.12, (x, y) => {
          const o = sided([
            [0.02, -0.0165],
            [0.083, -0.0165],
            [0.0965, 0],
            [0.083, 0.0165],
            [0.02, 0.0165],
          ])(x, y);
          return x > 0.034 && o < 0 && o > -0.0026 ? 'ink' : null;
        });
        for (const x of [-0.056, 0.052, 0.07]) stamp(m, x / 0.137, 0.3108, 0.006, (a, b) => (Math.hypot(a, b) < 0.0028 ? 'ink' : null));
        stamp(m, 0, 0.3108, 0.05, (x, y) => {
          const e = Math.hypot(x, y);
          return e > 0.0365
            ? null
            : e > 0.0333
              ? 'ink'
              : e > 0.0225
                ? Math.hypot(x + 0.018, y - 0.02) < 0.006
                  ? 'shine'
                  : 'bronze'
                : Math.abs(y) < 0.0034 && x < 0.003 && x > -0.024
                  ? 'bronze'
                  : e > 0.0195
                    ? 'ink'
                    : null;
        });
        // the round clasp of the fur
        stamp(m, 0, 0.4145, 0.05, (x, y) => {
          const e = Math.hypot(x, y),
            a = Math.atan2(y, x),
            star = 0.0165 * (0.52 + 0.48 * Math.abs(Math.cos(2 * a)) ** 1.6);
          return e > 0.0335
            ? null
            : e > 0.0302
              ? 'ink'
              : e > 0.0225
                ? Math.hypot(x + 0.0165, y - 0.0195) < 0.0055
                  ? 'shine'
                  : 'bronze'
                : e > 0.02
                  ? 'dip'
                  : e < 0.0052
                    ? 'shine'
                    : e < star
                      ? 'bronze'
                      : 'dip';
        });
      } else if (part === 'arm')
        dots(m, (t, s) => {
          const up = fur(t, -s, -0.043, 0.018, 9, 0.017); // (the cape goes on over the shoulders)
          if (up) return up;
          if (s < 0.1125) return 'cloth';
          const cuff = fur(t, s, 0.12, 0.0155, 9, 0.013);
          return cuff ? (cuff === 'fur' ? 'warm' : 'lock') : 'cloth';
        });
      else
        dots(m, (t, y) => {
          if (y > 0.142) return 'sand';
          const f = fur(t, 0.25 - y, 0.121, 0.0145, 10, 0.012);
          return f ? (f === 'fur' ? 'warm' : 'lock') : 'sand';
        });
    },
  },
};

// The small pictures that fly round a figure (petals, snowflakes, notes, bats
// …): drawn once on one sheet, in the same way as everything else here, a flat
// colour with a dark line round it. Each is painted in its own colour when it
// is drawn: on the sheet red is how light its colour is, green how far it goes
// to white and blue how far to the dark of the line.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const [BODY, DEEP, PALE, GLOSS, INK] = ['rgb(255,0,0)', 'rgb(176,0,0)', 'rgb(255,120,0)', 'rgb(255,255,0)', 'rgb(255,0,255)'];

/** a sheet being drawn: its cell goes from -1 to 1 both ways, y down */
class Pen {
  constructor(readonly g: CanvasRenderingContext2D) {}
  /** a shape filled and then lined (wide 0: no line) */
  shape(way: (g: CanvasRenderingContext2D) => void, fill = BODY, wide = 0.17, line = INK) {
    const g = this.g;
    g.beginPath();
    way(g);
    if (wide) {
      g.lineWidth = wide * 2;
      g.strokeStyle = line;
      g.stroke();
    }
    g.fillStyle = fill;
    g.fill();
  }
  /** lines, with a dark one under them */
  line(way: (g: CanvasRenderingContext2D) => void, wide: number, color = BODY, under = 0.13) {
    const g = this.g;
    g.beginPath();
    way(g);
    if (under) {
      g.lineWidth = wide + under * 2;
      g.strokeStyle = INK;
      g.stroke();
    }
    g.lineWidth = wide;
    g.strokeStyle = color;
    g.stroke();
  }
  dot(x: number, y: number, r: number, fill = BODY, wide = 0, ry = r) {
    this.shape((g) => g.ellipse(x, y, r, ry, 0, 0, TAU), fill, wide);
  }
}
type Way = (g: CanvasRenderingContext2D) => void;
const around = (n: number, r: (i: number) => number, a0 = -Math.PI / 2): Way => (g) => {
  for (let i = 0; i < n; i++) g[i ? 'lineTo' : 'moveTo'](Math.cos(a0 + (i / n) * TAU) * r(i), Math.sin(a0 + (i / n) * TAU) * r(i));
  g.closePath();
};
const heart = (k = 1, y = 0): Way => (g) => {
  g.moveTo(0, y + 0.72 * k);
  g.bezierCurveTo(-0.42 * k, y + 0.38 * k, -0.82 * k, y + 0.06 * k, -0.76 * k, y - 0.3 * k);
  g.bezierCurveTo(-0.7 * k, y - 0.7 * k, -0.18 * k, y - 0.72 * k, 0, y - 0.32 * k);
  g.bezierCurveTo(0.18 * k, y - 0.72 * k, 0.7 * k, y - 0.7 * k, 0.76 * k, y - 0.3 * k);
  g.bezierCurveTo(0.82 * k, y + 0.06 * k, 0.42 * k, y + 0.38 * k, 0, y + 0.72 * k);
};
const flame = (k = 1): Way => (g) => {
  g.moveTo(0.06 * k, -0.86 * k);
  g.bezierCurveTo(0.2 * k, -0.4 * k, 0.66 * k, -0.2 * k, 0.6 * k, 0.28 * k);
  g.bezierCurveTo(0.56 * k, 0.66 * k, 0.26 * k, 0.8 * k, 0, 0.8 * k);
  g.bezierCurveTo(-0.32 * k, 0.8 * k, -0.6 * k, 0.6 * k, -0.6 * k, 0.24 * k);
  g.bezierCurveTo(-0.6 * k, -0.04 * k, -0.42 * k, -0.14 * k, -0.36 * k, -0.4 * k);
  g.bezierCurveTo(-0.16 * k, -0.34 * k, 0.06 * k, -0.5 * k, 0.06 * k, -0.86 * k);
};
const leafWay: Way = (g) => {
  g.moveTo(-0.74, 0.3);
  g.bezierCurveTo(-0.6, -0.5, 0.1, -0.78, 0.8, -0.56);
  g.bezierCurveTo(0.82, 0.18, 0.16, 0.76, -0.74, 0.3);
};

const DRAW = {
  /** a gleam: four points, no line */
  gleam: (p: Pen) => {
    const way: Way = (g) => {
      g.moveTo(0, -0.95);
      for (const [x, y] of [[0.95, 0], [0, 0.95], [-0.95, 0], [0, -0.95]]) g.quadraticCurveTo(0, 0, x, y);
    };
    p.shape(way, BODY, 0.07, BODY);
    p.dot(0, 0, 0.17, GLOSS);
  },
  /** a soft round light */
  glow: (p: Pen) => {
    const r = p.g.createRadialGradient(0, 0, 0, 0, 0, 0.92);
    r.addColorStop(0, 'rgba(255,255,0,1)');
    r.addColorStop(0.28, 'rgba(255,150,0,.95)');
    r.addColorStop(0.45, 'rgba(255,0,0,.55)');
    r.addColorStop(1, 'rgba(255,0,0,0)');
    p.g.fillStyle = r;
    p.g.fillRect(-1, -1, 2, 2);
  },
  star: (p: Pen) => {
    p.shape(around(10, (i) => (i % 2 ? 0.4 : 0.8)), BODY);
    p.shape((g) => { g.moveTo(-0.24, -0.16); g.lineTo(-0.05, -0.44); }, BODY, 0.06, GLOSS);
  },
  petal: (p: Pen) => {
    p.shape((g) => {
      g.moveTo(0, 0.78);
      g.bezierCurveTo(-0.62, 0.42, -0.72, -0.34, -0.34, -0.72);
      g.quadraticCurveTo(-0.12, -0.82, 0, -0.5);
      g.quadraticCurveTo(0.12, -0.82, 0.34, -0.72);
      g.bezierCurveTo(0.72, -0.34, 0.62, 0.42, 0, 0.78);
    }, BODY, 0.12, DEEP);
    p.line((g) => { g.moveTo(0, 0.6); g.lineTo(0, 0.02); }, 0.09, DEEP, 0);
  },
  snow: (p: Pen) => {
    const way: Way = (g) => {
      for (let i = 0; i < 6; i++) {
        const [c, s] = [Math.cos((i / 6) * TAU), Math.sin((i / 6) * TAU)], at = (r: number, o: number) => [c * r - s * o, s * r + c * o] as const;
        g.moveTo(0, 0);
        g.lineTo(...at(0.78, 0));
        g.moveTo(...at(0.7, 0.24));
        g.lineTo(...at(0.46, 0));
        g.lineTo(...at(0.7, -0.24));
      }
    };
    p.g.beginPath();
    p.line(way, 0.32, DEEP, 0);
    p.line(way, 0.15, GLOSS, 0);
  },
  heart: (p: Pen) => {
    p.shape(heart(), BODY);
    p.dot(-0.36, -0.3, 0.13, GLOSS);
  },
  note: (p: Pen) => {
    p.line((g) => { g.moveTo(0.1, 0.5); g.lineTo(0.1, -0.66); g.quadraticCurveTo(0.2, -0.3, 0.58, -0.12); }, 0.17);
    p.shape((g) => g.ellipse(-0.14, 0.52, 0.3, 0.23, -0.35, 0, TAU), BODY, 0.13);
  },
  notes: (p: Pen) => {
    p.line((g) => { g.moveTo(-0.3, 0.5); g.lineTo(-0.3, -0.52); g.lineTo(0.62, -0.7); g.lineTo(0.62, 0.32); }, 0.15);
    p.line((g) => { g.moveTo(-0.3, -0.46); g.lineTo(0.62, -0.64); }, 0.28, BODY, 0.1);
    p.shape((g) => g.ellipse(-0.5, 0.54, 0.26, 0.2, -0.35, 0, TAU), BODY, 0.12);
    p.shape((g) => g.ellipse(0.42, 0.36, 0.26, 0.2, -0.35, 0, TAU), BODY, 0.12);
  },
  flame: (p: Pen) => {
    p.shape(flame(), BODY, 0.1, DEEP);
    p.g.save();
    p.g.translate(0, 0.3);
    p.shape(flame(0.56), PALE, 0);
    p.g.restore();
  },
  /** a goblin's or a fox's fire: a flame that burns by itself */
  wisp: (p: Pen) => {
    p.shape((g) => {
      g.moveTo(0.3, -0.86);
      g.bezierCurveTo(0.02, -0.52, 0.66, -0.2, 0.62, 0.24);
      g.bezierCurveTo(0.58, 0.62, 0.3, 0.78, 0, 0.78);
      g.bezierCurveTo(-0.34, 0.78, -0.62, 0.56, -0.62, 0.2);
      g.bezierCurveTo(-0.62, -0.3, -0.1, -0.4, 0.3, -0.86);
    }, BODY, 0.13);
    p.dot(0, 0.26, 0.36, PALE);
    p.dot(0, 0.34, 0.2, GLOSS);
  },
  leaf: (p: Pen) => {
    p.shape(leafWay, BODY, 0.13);
    p.line((g) => { g.moveTo(-0.84, 0.46); g.quadraticCurveTo(-0.2, 0.02, 0.5, -0.36); }, 0.1, DEEP, 0);
  },
  maple: (p: Pen) => {
    p.line((g) => { g.moveTo(0, 0.2); g.lineTo(0.06, 0.84); }, 0.1, DEEP, 0.06);
    p.shape((g) => {
      const pts = [[0, -0.84], [0.14, -0.46], [0.36, -0.56], [0.34, -0.2], [0.82, -0.3], [0.62, 0.02], [0.72, 0.16], [0.3, 0.3], [0.34, 0.52], [0, 0.42]];
      pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
      [...pts].reverse().slice(1, -1).forEach(([x, y]) => g.lineTo(-x, y));
      g.closePath();
    }, BODY, 0.12);
    p.line((g) => { for (const [x, y] of [[0, -0.5], [0.46, -0.12], [-0.46, -0.12]]) { g.moveTo(0, 0.4); g.lineTo(x, y); } }, 0.06, DEEP, 0);
  },
  bubble: (p: Pen) => {
    const r = p.g.createRadialGradient(0, 0, 0.2, 0, 0, 0.8);
    r.addColorStop(0, 'rgba(255,190,0,.12)');
    r.addColorStop(1, 'rgba(255,120,0,.6)');
    p.g.fillStyle = r;
    p.g.beginPath();
    p.g.arc(0, 0, 0.8, 0, TAU);
    p.g.fill();
    p.line((g) => g.arc(0, 0, 0.8, 0, TAU), 0.15, BODY, 0);
    p.line((g) => g.arc(0, 0, 0.52, Math.PI * 1.08, Math.PI * 1.42), 0.17, GLOSS, 0);
    p.dot(0.3, 0.36, 0.09, GLOSS);
  },
  drop: (p: Pen) => {
    p.shape((g) => {
      g.moveTo(0, -0.84);
      g.bezierCurveTo(0.14, -0.4, 0.56, -0.02, 0.56, 0.3);
      g.bezierCurveTo(0.56, 0.62, 0.3, 0.82, 0, 0.82);
      g.bezierCurveTo(-0.3, 0.82, -0.56, 0.62, -0.56, 0.3);
      g.bezierCurveTo(-0.56, -0.02, -0.14, -0.4, 0, -0.84);
    }, BODY, 0.12);
    p.line((g) => g.arc(0, 0.3, 0.32, Math.PI * 0.62, Math.PI * 1.02), 0.13, GLOSS, 0);
  },
  bat: (p: Pen) => {
    p.shape((g) => {
      g.moveTo(0, 0.42);
      g.quadraticCurveTo(-0.14, 0.2, -0.32, 0.36);
      g.quadraticCurveTo(-0.44, 0.06, -0.62, 0.2);
      g.quadraticCurveTo(-0.72, -0.02, -0.92, 0.04);
      g.quadraticCurveTo(-0.84, -0.44, -0.44, -0.42);
      g.quadraticCurveTo(-0.24, -0.36, -0.2, -0.14);
      g.lineTo(-0.16, -0.46);
      g.lineTo(-0.05, -0.3);
      g.lineTo(0.05, -0.3);
      g.lineTo(0.16, -0.46);
      g.lineTo(0.2, -0.14);
      g.quadraticCurveTo(0.24, -0.36, 0.44, -0.42);
      g.quadraticCurveTo(0.84, -0.44, 0.92, 0.04);
      g.quadraticCurveTo(0.72, -0.02, 0.62, 0.2);
      g.quadraticCurveTo(0.44, 0.06, 0.32, 0.36);
      g.quadraticCurveTo(0.14, 0.2, 0, 0.42);
    }, BODY, 0.05);
    for (const k of [-1, 1]) p.dot(k * 0.075, -0.1, 0.05, GLOSS);
  },
  confetti: (p: Pen) => p.shape((g) => g.rect(-0.36, -0.62, 0.72, 1.24), BODY, 0.1, DEEP),
  coin: (p: Pen) => {
    p.dot(0, 0, 0.76, BODY, 0.15);
    p.line((g) => g.arc(0, 0, 0.55, 0, TAU), 0.09, DEEP, 0);
    p.shape(around(10, (i) => (i % 2 ? 0.16 : 0.35)), DEEP, 0);
    p.line((g) => g.arc(0, 0, 0.64, Math.PI * 1.1, Math.PI * 1.4), 0.12, GLOSS, 0);
  },
  butterfly: (p: Pen) => {
    for (const k of [-1, 1]) {
      p.shape((g) => { g.moveTo(0, 0); g.bezierCurveTo(k * 0.16, -0.7, k * 0.84, -0.86, k * 0.84, -0.36); g.bezierCurveTo(k * 0.84, 0, k * 0.4, 0.1, 0, 0.06); }, BODY, 0.11);
      p.shape((g) => { g.moveTo(0, 0.04); g.bezierCurveTo(k * 0.4, 0.04, k * 0.72, 0.24, k * 0.58, 0.54); g.bezierCurveTo(k * 0.42, 0.8, k * 0.08, 0.5, 0, 0.12); }, PALE, 0.11);
      p.dot(k * 0.52, -0.36, 0.13, PALE);
    }
    p.line((g) => { g.moveTo(0, -0.3); g.lineTo(0, 0.42); }, 0.13, INK, 0);
  },
  bee: (p: Pen) => {
    for (const x of [-0.12, 0.2]) p.shape((g) => g.ellipse(x, -0.44, 0.2, 0.34, x * 1.6, 0, TAU), GLOSS, 0.09);
    p.shape((g) => g.ellipse(0, 0.14, 0.62, 0.42, 0, 0, TAU), BODY, 0.13);
    p.g.save();
    p.g.beginPath();
    p.g.ellipse(0, 0.14, 0.62, 0.42, 0, 0, TAU);
    p.g.clip();
    for (const x of [-0.12, 0.26]) p.shape((g) => g.rect(x, -0.4, 0.17, 1.1), INK, 0);
    p.g.restore();
    p.dot(-0.36, 0.06, 0.075, INK);
  },
  puff: (p: Pen) => {
    const balls = [[-0.34, 0.16, 0.36], [0.34, 0.18, 0.34], [0, -0.14, 0.46], [0.02, 0.26, 0.38]];
    for (const [x, y, r] of balls) p.dot(x, y, r + 0.1, DEEP);
    for (const [x, y, r] of balls) p.dot(x, y, r, PALE);
    p.dot(-0.14, -0.26, 0.2, GLOSS);
  },
  paw: (p: Pen) => {
    const pads: [number, number, number, number][] = [[0, 0.32, 0.42, 0.36], [-0.56, -0.1, 0.17, 0.23], [-0.22, -0.46, 0.18, 0.25], [0.22, -0.46, 0.18, 0.25], [0.56, -0.1, 0.17, 0.23]];
    for (const [x, y, rx, ry] of pads) p.dot(x, y, rx, BODY, 0.11, ry);
  },
  fish: (p: Pen) => {
    p.shape((g) => { g.moveTo(0.36, 0); g.lineTo(0.84, -0.4); g.quadraticCurveTo(0.7, 0, 0.84, 0.4); g.closePath(); }, DEEP, 0.12);
    p.shape((g) => g.ellipse(-0.14, 0, 0.66, 0.42, 0, 0, TAU), BODY, 0.13);
    p.dot(-0.46, -0.08, 0.09, INK);
    p.line((g) => g.arc(-0.42, 0, 0.36, -0.7, 0.7), 0.08, DEEP, 0);
  },
  gear: (p: Pen) => {
    const n = 8;
    p.shape((g) => { for (let i = 0; i < n * 4; i++) { const a = ((i + 0.5) / (n * 4)) * TAU, r = i % 4 < 2 ? 0.82 : 0.6; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }, BODY, 0.1);
    p.dot(0, 0, 0.4, DEEP);
    p.dot(0, 0, 0.2, INK);
  },
  planet: (p: Pen) => {
    p.line((g) => g.ellipse(0, 0, 0.86, 0.24, -0.4, Math.PI, TAU), 0.12, PALE, 0.08);
    p.dot(0, 0, 0.5, BODY, 0.12);
    p.dot(-0.16, -0.2, 0.12, PALE);
    p.line((g) => g.ellipse(0, 0, 0.86, 0.24, -0.4, 0, Math.PI), 0.12, PALE, 0.08);
  },
  bolt: (p: Pen) => p.shape((g) => { for (const [i, [x, y]] of [[0.22, -0.86], [-0.5, 0.12], [-0.06, 0.12], [-0.24, 0.86], [0.52, -0.2], [0.06, -0.2]].entries()) g[i ? 'lineTo' : 'moveTo'](x, y); g.closePath(); }, BODY, 0.13),
  feather: (p: Pen) => {
    p.shape((g) => { g.moveTo(-0.5, 0.7); g.bezierCurveTo(-0.62, 0.02, -0.1, -0.7, 0.62, -0.78); g.bezierCurveTo(0.66, -0.1, 0.2, 0.56, -0.5, 0.7); }, BODY, 0.1, DEEP);
    p.line((g) => { g.moveTo(-0.72, 0.84); g.quadraticCurveTo(-0.2, 0.1, 0.44, -0.58); }, 0.08, DEEP, 0);
  },
  pixel: (p: Pen) => {
    const rows = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'], s = 0.235;
    const each = (f: (x: number, y: number) => void) => rows.forEach((r, j) => [...r].forEach((c, i) => c === '#' && f((i - 3.5) * s, (j - 3) * s)));
    each((x, y) => p.shape((g) => g.rect(x - 0.08, y - 0.08, s + 0.16, s + 0.16), INK, 0));
    each((x, y) => p.shape((g) => g.rect(x - 0.005, y - 0.005, s + 0.01, s + 0.01), BODY, 0));
    p.shape((g) => g.rect(-2.5 * s, -2 * s, s, s), GLOSS, 0);
  },
  ask: (p: Pen) => {
    p.line((g) => { g.moveTo(-0.36, -0.34); g.bezierCurveTo(-0.34, -0.8, 0.42, -0.8, 0.38, -0.3); g.bezierCurveTo(0.36, -0.02, 0, -0.04, 0, 0.28); }, 0.24);
    p.dot(0, 0.66, 0.15, BODY, 0.13);
  },
  candy: (p: Pen) => {
    for (const k of [-1, 1]) p.shape((g) => { g.moveTo(k * 0.36, 0); g.lineTo(k * 0.84, -0.32); g.quadraticCurveTo(k * 0.7, 0, k * 0.84, 0.32); g.closePath(); }, PALE, 0.11);
    p.dot(0, 0, 0.45, BODY, 0.13);
    p.line((g) => { g.moveTo(0, 0); g.arc(0, 0, 0.14, 0, 4); g.arc(0.02, 0.02, 0.27, 4.2, 8.6); }, 0.09, GLOSS, 0);
  },
  letter: (p: Pen) => {
    p.shape((g) => g.rect(-0.7, -0.46, 1.4, 0.92), BODY, 0.13);
    p.line((g) => { g.moveTo(-0.66, -0.42); g.lineTo(0, 0.08); g.lineTo(0.66, -0.42); }, 0.08, DEEP, 0);
    p.g.save();
    p.g.translate(0, 0.1);
    p.shape(heart(0.22), INK, 0);
    p.g.restore();
  },
  card: (p: Pen) => {
    p.shape((g) => g.rect(-0.46, -0.68, 0.92, 1.36), GLOSS, 0.13);
    p.shape(heart(0.42, 0.02), BODY, 0);
  },
  moon: (p: Pen) => {
    p.shape((g) => { g.arc(0, 0, 0.78, 0.6, Math.PI * 1.7); g.quadraticCurveTo(-0.5, -0.1, Math.cos(0.6) * 0.78, Math.sin(0.6) * 0.78); }, BODY, 0.13);
  },
} as const;
export type Mote = keyof typeof DRAW;
export const MOTES = Object.keys(DRAW) as Mote[];

/** how many across (and down) the sheet */
export const SHEET = 6;
let sheet: THREE.Texture | null = null;
/** The sheet of all of them. */
export function moteSheet(cell = 64): THREE.Texture {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = c.height = SHEET * cell;
  const g = c.getContext('2d')!;
  g.lineJoin = g.lineCap = 'round';
  MOTES.forEach((m, i) => {
    g.save();
    g.beginPath();
    g.rect((i % SHEET) * cell, Math.floor(i / SHEET) * cell, cell, cell);
    g.clip();
    g.translate(((i % SHEET) + 0.5) * cell, (Math.floor(i / SHEET) + 0.5) * cell);
    g.scale(cell / 2, cell / 2);
    DRAW[m](new Pen(g));
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  // (what is see-through has no colour: with the colours taken by how thick they are, no dark edge comes in from it)
  t.premultiplyAlpha = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  return (sheet = t);
}

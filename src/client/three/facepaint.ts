// What is painted on the skin of the face: freckles, a plaster, stickers and
// face paint. The face is laid out flat, 1024 wide for the whole way round the
// head and 512 high: its middle is at x 256, the eyes at (256 ± 55, 282), the
// mouth at (256, 336), the cheeks at (256 ± 98, 318). Paint keeps clear of the
// eyes (faces that show a feeling paint them out: face.ts).

type G = CanvasRenderingContext2D;
type Colors = readonly string[];
const CX = 256, TAU = Math.PI * 2;
/** the darker line round a sticker */
const EDGE = 'rgba(70,40,30,0.55)';

function at(g: G, x: number, y: number, turn: number, draw: () => void): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  draw();
  g.restore();
}
const dot = (g: G, x: number, y: number, r: number, color: string, ry = r, turn = 0) => {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, r, ry, turn, 0, TAU);
  g.fill();
};
/** a line through points, with round ends */
const line = (g: G, color: string, wide: number, ...points: readonly (readonly [number, number])[]) => {
  g.strokeStyle = color;
  g.lineWidth = wide;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => {
    if (!i) g.moveTo(x, y);
    else if (i < points.length - 1) g.quadraticCurveTo(x, y, (x + points[i + 1][0]) / 2, (y + points[i + 1][1]) / 2);
    else g.lineTo(x, y);
  });
  g.stroke();
};
/** fill a path, with the sticker's line round it (0: none) */
const cut = (g: G, color: string, edge = 3) => {
  g.fillStyle = color;
  g.lineJoin = 'round';
  if (edge) {
    g.strokeStyle = EDGE;
    g.lineWidth = edge * 2;
    g.stroke();
  }
  g.fill();
};
function heart(g: G, r: number, color: string, edge = 3): void {
  g.beginPath();
  g.moveTo(0, r);
  g.bezierCurveTo(-r * 1.5, 0, -r * 0.95, -r * 1.05, 0, -r * 0.42);
  g.bezierCurveTo(r * 0.95, -r * 1.05, r * 1.5, 0, 0, r);
  g.closePath();
  cut(g, color, edge);
}
function star(g: G, r: number, color: string, edge = 3, n = 5, deep = 0.5): void {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n, k = i % 2 ? r * deep : r;
    g.lineTo(Math.cos(a) * k, Math.sin(a) * k);
  }
  g.closePath();
  cut(g, color, edge);
}
function flower(g: G, r: number, petals: string, middle: string, edge = 2.5, n = 5): void {
  for (const round of edge ? [0, 1] : [1]) for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * TAU) / n, k = round ? 0 : edge;
    dot(g, Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, r * 0.46 + k, round ? petals : EDGE);
  }
  dot(g, 0, 0, r * 0.34, middle);
}
/** a gleam with four points */
const gleam = (g: G, x: number, y: number, r: number, color: string) => at(g, x, y, 0, () => star(g, r, color, 0, 4, 0.28));

/** how strong the blush under it is (else as ever) */
export const BLUSH: Record<string, number> = { plaster: 0.35, heartcheeks: 0, starcheeks: 0.3, yeonji: 0.15, flushed: 0, clownpaint: 0, warpaint: 0.2, camo: 0.1, cheerpaint: 0.15, stickers: 0.25 };

export const FACE_PAINT: Record<string, (g: G, c: Colors) => void> = {
  freckles(g, c) {
    g.globalAlpha = 0.75;
    for (const s of [-1, 1]) for (const [x, y, r] of [[62, 312, 4.2], [80, 304, 4], [98, 312, 4.2], [72, 324, 3.6], [90, 326, 3.8], [108, 324, 3.2]]) dot(g, CX + s * x, y, r, c[0]);
    g.globalAlpha = 1;
  },
  plaster(g, c) {
    // a sticking plaster across one cheek
    at(g, CX + 98, 318, -0.42, () => {
      g.fillStyle = c[0];
      g.strokeStyle = EDGE;
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(-31, -12, 62, 24, 11);
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillRect(-11, -10, 22, 20);
      for (const [x, y] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) dot(g, x, y, 1.7, 'rgba(70,40,30,0.4)');
    });
  },
  beautymark(g, c) {
    dot(g, CX - 78, 319, 4.6, c[0]);
  },
  whiskers(g, c) {
    // three on each cheek
    for (const s of [-1, 1]) for (const [y, d] of [[306, -9], [319, -1], [332, 7]]) line(g, c[0], 5, [CX + s * 76, y], [CX + s * 106, y + d * 0.35], [CX + s * 136, y + d]);
  },
  flushed(g, c) {
    // very shy: glowing cheeks with little lines
    for (const s of [-1, 1]) {
      const x = CX + s * 94, y = 317, glow = g.createRadialGradient(0, 0, 3, 0, 0, 40);
      glow.addColorStop(0, `${c[0]}d8`);
      glow.addColorStop(0.55, `${c[0]}90`);
      glow.addColorStop(1, `${c[0]}00`);
      at(g, x, y, 0, () => {
        g.scale(1, 0.56);
        dot(g, 0, 0, 40, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.fill();
      });
      for (const d of [-14, 0, 14]) line(g, c[1], 3.6, [x + d + 4, y - 7], [x + d - 4, y + 7]);
    }
  },
  heartcheeks(g, c) {
    for (const s of [-1, 1]) at(g, CX + s * 98, 318, s * 0.16, () => {
      heart(g, 25, c[0], 3.4);
      dot(g, -10, -9, 5.4, 'rgba(255,255,255,0.8)', 3.6, -0.6);
    });
  },
  starcheeks(g, c) {
    at(g, CX + 98, 316, 0.18, () => star(g, 29, c[0], 3.6, 5, 0.54));
    at(g, CX + 136, 292, -0.2, () => star(g, 14, c[1], 3, 5, 0.54));
    at(g, CX - 100, 320, -0.2, () => star(g, 21, c[0], 3.2, 5, 0.54));
    at(g, CX - 134, 304, 0.25, () => star(g, 12, c[1], 2.8, 5, 0.54));
  },
  yeonji(g, c) {
    // the red dots of a bride
    for (const s of [-1, 1]) dot(g, CX + s * 96, 318, 15.5, c[0]);
    dot(g, CX, 233, 12, c[0]);
  },
  warpaint(g, c) {
    // two stripes on each cheek, one down the chin
    for (const s of [-1, 1]) {
      line(g, c[0], 14, [CX + s * 70, 315], [CX + s * 100, 321], [CX + s * 136, 312]);
      line(g, c[1], 11, [CX + s * 76, 335], [CX + s * 102, 340], [CX + s * 130, 331]);
    }
    line(g, c[0], 12, [CX, 358], [CX, 368], [CX, 384]);
  },
  camo(g, c) {
    // bands across the face to lie in wait with
    const band = (color: string, x: number, y: number, w: number, h: number, turn: number) => at(g, CX + x, y, turn, () => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(-w, 0);
      g.bezierCurveTo(-w * 0.6, -h * 1.3, -w * 0.1, -h * 0.4, w * 0.3, -h);
      g.bezierCurveTo(w * 0.8, -h * 1.2, w * 1.1, -h * 0.2, w, h * 0.4);
      g.bezierCurveTo(w * 0.5, h * 1.2, w * 0.1, h * 0.3, -w * 0.4, h);
      g.bezierCurveTo(-w * 0.8, h * 1.2, -w * 1.1, h * 0.7, -w, 0);
      g.fill();
    });
    g.globalAlpha = 0.88;
    band(c[0], -100, 322, 46, 13, -0.32);
    band(c[1], -116, 342, 36, 9, -0.3);
    band(c[0], 96, 324, 48, 13, 0.36);
    band(c[1], 122, 306, 30, 9, 0.4);
    band(c[1], -26, 232, 44, 10, -0.12);
    band(c[0], 48, 226, 40, 10, 0.16);
    band(c[0], 10, 370, 34, 9, 0.1);
    g.globalAlpha = 1;
  },
  cheerpaint(g, c) {
    // the colours of one's own side, on both cheeks
    for (const s of [-1, 1]) at(g, CX + s * 98, 318, s * -0.16, () => {
      const H = 11;
      [c[0], c[1], c[2] ?? c[0]].forEach((color, i) => {
        g.fillStyle = color;
        g.beginPath();
        g.roundRect(-25, (i - 1.5) * H, 50, H + 0.6, i === 1 ? 0 : i ? [0, 0, 6, 6] : [6, 6, 0, 0]);
        g.fill();
      });
    });
  },
  tears(g, c) {
    // welling up under both eyes, one drop on its way
    for (const s of [-1, 1]) {
      g.fillStyle = c[0];
      g.strokeStyle = c[1];
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(CX + s * 56, 309, 17, 7, 0, 0, TAU);
      g.stroke();
      g.fill();
      dot(g, CX + s * 56 - 6, 307, 4, '#ffffff', 2.4);
    }
    at(g, CX - 72, 334, 0.12, () => {
      g.beginPath();
      g.moveTo(0, -17);
      g.bezierCurveTo(5, -7, 10, -1, 10, 5);
      g.arc(0, 5, 10, 0, Math.PI);
      g.bezierCurveTo(-10, -1, -5, -7, 0, -17);
      g.closePath();
      g.fillStyle = c[0];
      g.strokeStyle = c[1];
      g.lineWidth = 3;
      g.stroke();
      g.fill();
      dot(g, -3.5, 5, 2.6, '#ffffff', 4);
    });
  },
  scar(g, c) {
    // sewn up again
    line(g, c[0], 5.5, [CX + 82, 296], [CX + 96, 316], [CX + 118, 338]);
    for (const k of [0.12, 0.38, 0.63, 0.88]) at(g, CX + 82 + 36 * k, 296 + 42 * k + 2 * Math.sin(k * 3), 0.86, () => line(g, c[0], 4, [0, -9], [0, 9]));
  },
  flowerpaint(g, c) {
    // a spray of flowers up one cheek
    line(g, c[2], 4, [CX - 78, 336], [CX - 108, 326], [CX - 132, 292]);
    for (const [x, y, r] of [[-92, 341, 0.5], [-116, 334, -0.6], [-138, 306, 0.2]]) dot(g, CX + x, y, 9, c[2], 4.4, r);
    at(g, CX - 102, 317, 0.2, () => flower(g, 25, c[0], c[1], 3));
    at(g, CX - 138, 286, -0.3, () => flower(g, 17, c[0], c[1], 2.8));
    at(g, CX - 72, 341, 0.6, () => flower(g, 12, c[0], c[1], 2.4));
  },
  clownpaint(g, c) {
    // a jester's: lozenges over and under the eyes, round cheeks, a wide smile
    for (const s of [-1, 1]) {
      for (const [y0, y1, w] of [[224, 256, 11], [310, 342, 10]]) {
        g.fillStyle = c[1];
        g.beginPath();
        g.moveTo(CX + s * 56, y0);
        g.lineTo(CX + s * 56 + w, (y0 + y1) / 2);
        g.lineTo(CX + s * 56, y1);
        g.lineTo(CX + s * 56 - w, (y0 + y1) / 2);
        g.fill();
      }
      dot(g, CX + s * 104, 320, 17, c[0]);
    }
    line(g, c[0], 7, [CX - 36, 330], [CX, 362], [CX + 36, 330]);
  },
  smeared(g, c) {
    // somebody has been eating
    const spots: readonly (readonly [number, number, number, number, number])[] = [[-30, 334, 12, 8, -0.4], [-42, 344, 7, 5, 0.3], [26, 346, 13, 7, -0.3], [36, 332, 6, 5, 0], [2, 354, 10, 6, 0.1], [-16, 352, 5, 4, 0], [48, 346, 3.6, 3.2, 0], [-54, 332, 3.6, 3.4, 0]];
    for (const [x, y, rx, ry, a] of spots) dot(g, CX + x, y, rx, c[0], ry, a);
    dot(g, CX - 32, 332, 4, 'rgba(255,255,255,0.45)', 2, -0.4);
    dot(g, CX + 23, 343, 4, 'rgba(255,255,255,0.45)', 2, -0.3);
  },
  glitter(g, c) {
    // a shimmering band under each eye, sparkles all over it
    for (const s of [-1, 1]) {
      const over = g.createLinearGradient(CX + s * 62, 0, CX + s * 150, 0);
      c.slice(0, 3).forEach((color, i, all) => over.addColorStop(i / (all.length - 1), color));
      g.globalAlpha = 0.72;
      g.strokeStyle = over;
      g.lineWidth = 25;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(CX + s * 72, 321);
      g.quadraticCurveTo(CX + s * 108, 330, CX + s * 140, 300);
      g.stroke();
      g.globalAlpha = 1;
      for (let i = 0; i < 46; i++) {
        const t = ((i * 0.618) % 1) * 1.16 - 0.08, off = ((((i * 7) % 13) / 12) * 2 - 1) * 17;
        const x = 72 + 72 * t - 4 * t * t, y = 321 + 18 * t - 39 * t * t + off;
        dot(g, CX + s * (x - off * 0.3 * t), y, 1.7 + (i % 3) * 0.8, i % 3 ? '#ffffff' : c[i % c.length]);
      }
      for (const [x, y, r] of [[82, 318, 12], [110, 322, 17], [138, 304, 13], [98, 338, 9], [128, 330, 8], [150, 288, 8]]) {
        gleam(g, CX + s * x, y, r + 2.4, 'rgba(120,70,60,0.28)');
        gleam(g, CX + s * x, y, r, '#ffffff');
      }
    }
  },
  stickers(g, c) {
    // as many as there is room for
    at(g, CX + 97, 316, 0.2, () => star(g, 25, c[0], 3.2, 5, 0.54));
    at(g, CX + 137, 298, -0.2, () => heart(g, 17, c[1], 3));
    at(g, CX + 129, 337, 0.3, () => flower(g, 17, '#ffffff', c[0], 2.8));
    at(g, CX - 100, 320, -0.15, () => {
      // a smiling face
      dot(g, 0, 0, 25, EDGE);
      dot(g, 0, 0, 21.5, c[2]);
      dot(g, -7, -5, 3, '#4a3020', 4.2);
      dot(g, 7, -5, 3, '#4a3020', 4.2);
      line(g, '#4a3020', 3.2, [-9, 5], [0, 14], [9, 5]);
    });
    at(g, CX - 139, 298, 0.3, () => star(g, 16, c[1], 3, 5, 0.54));
    at(g, CX - 139, 334, -0.3, () => heart(g, 14, c[3], 2.8));
    at(g, CX + 70, 341, -0.2, () => heart(g, 10, c[3], 2.4));
    at(g, CX + 26, 232, 0.12, () => {
      // a rainbow over the brow
      ['#ee5a5a', '#f6c84a', '#6ac070', '#5aa8e8'].forEach((color, i) => {
        g.strokeStyle = color;
        g.lineWidth = 6;
        g.lineCap = 'butt';
        g.beginPath();
        g.arc(0, 8, 27 - i * 5.6, Math.PI, TAU);
        g.stroke();
      });
    });
    at(g, CX - 40, 230, -0.2, () => flower(g, 16, c[1], '#ffffff', 2.8));
  },
};

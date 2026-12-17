// Emoji drawn on a canvas, for items with no painted icon whose emoji is the wrong colour
// (the poison mushroom grows purple, the 🍄 emoji is red).

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Repaint the red parts of what is drawn on `g` in `hex`, keeping their shading; white spots and the stem stay. */
export function repaintRed(g: CanvasRenderingContext2D, w: number, h: number, hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const t = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i];
    const k = Math.min(1, (r - Math.max(d[i + 1], d[i + 2]) - 40) / 50);
    if (k <= 0) continue;
    const shade = Math.min(1.25, r / 215);
    const shine = Math.min(d[i + 1], d[i + 2]) / 255;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(255, t[c] * shade);
      d[i + c] += (v + (255 - v) * shine * 0.8 - d[i + c]) * k;
    }
  }
  g.putImageData(img, 0, 0);
}

const canvases = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

/** `emoji` with its red parts in `hex`: an 80px glyph on a 96px canvas. */
export function emojiCanvas(emoji: string, hex: string): HTMLCanvasElement {
  const key = emoji + hex;
  let c = canvases.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.font = `80px ${EMOJI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 48, 52);
    repaintRed(g, 96, 96, hex);
    canvases.set(key, c);
  }
  return c;
}

/** The same as an image (data URL), for the HTML icons. */
export function emojiUrl(emoji: string, hex: string): string {
  const key = emoji + hex;
  let url = urls.get(key);
  if (!url) {
    url = emojiCanvas(emoji, hex).toDataURL();
    urls.set(key, url);
  }
  return url;
}

// Hats and backpacks that are models of their own (assets/models/wear_*.glb,
// made by tools/remake_wear.mjs already in place on the bone they hang on). Each
// loads when somebody first wears it; its other colours are painted from its
// own picture.

import * as THREE from 'three';
import { outline } from './hatkit';
import { evenEnd, type InkOpts } from './ink';
import { getModel, hasAsset, loadOneModel } from './models';
import { toon } from './toon';

const keyOf = (id: string) => `wear_${id}`;

/** the round part of a hat whose front is not quite round, or that hangs a little over its brim (its outline there would be two lines side by side) */
const DIPS: Record<string, InkOpts['dips']> = {
  hat_octopus: { middle: [0, 0.37, 0], size: [0.283, 0.292, 0.251], within: 0.25, rise: 0.06 },
  hat_lobster: { middle: [0, 0.23, 0], size: [0.3, 0.275, 0.275], within: 0.25, rise: 0.06 },
  hat_salmon: { middle: [0, 0.25, 0], size: [0.32, 0.1, 0.32], within: 0.1, rise: 0.06 },
};

/** id: what the store calls it (hat_octopus) */
export const wearReady = (id: string) => hasAsset(keyOf(id));
export const loadWear = (id: string) => loadOneModel(keyOf(id));

const shapes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function shapeOf(id: string, geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!id.startsWith('hat_')) return geo;
  let s = shapes.get(geo);
  if (!s) shapes.set(geo, (s = evenEnd(geo)));
  return s;
}

/** The model in one of its colourings; null when it is not loaded. from: the colours in its picture, to: what they become, keep: what stays. */
export function wearModel(id: string, from: readonly string[], to: readonly string[], keep: readonly string[]): THREE.Group | null {
  if (!wearReady(id)) return null;
  const m = getModel(keyOf(id))!;
  const map = (m.material as THREE.MeshToonMaterial).map;
  if (!map) return null;
  const geo = shapeOf(id, m.geometry);
  const mesh = new THREE.Mesh(geo, toon({ map: from === to ? map : repainted(map, from, to, keep) }, 0.2));
  mesh.castShadow = true;
  // (such a model's skin is bumpy: its ways out are evened out, and small dents have no line; a hat is open below, and there it ends in a line too)
  mesh.add(outline(geo, { whole: true, even: 3, ...(id.startsWith('hat_') ? { edge: 0.016, border: geo, low: [-0.02, 0.0125], dips: DIPS[id] } : { edge: 0.01 }) }));
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}

// ---------------------------------------------------------------- other colours
type C3 = [number, number, number];
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Oklab: lightness, green to red, blue to yellow, even to the eye */
function lab(R: number, G: number, B: number): C3 {
  const r = lin(R / 255), g = lin(G / 255), b = lin(B / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function rgb([L, A, B]: C3): C3 {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const f = (v: number) => Math.min(255, Math.max(0, gam(Math.max(0, v)) * 255));
  return [f(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), f(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), f(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const labOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return lab((n >> 16) & 255, (n >> 8) & 255, n & 255);
};

/** A copy of a picture with each colour moved with the ones it is near to (by hue more than by lightness); light and shade stay. */
function repainted(map: THREE.Texture, from: readonly string[], to: readonly string[], keep: readonly string[]): THREE.Texture {
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, cv.width, cv.height);
  const d = data.data;
  const tones = [...from.map((c, i) => [labOf(c), labOf(to[i] ?? to[to.length - 1])] as const), ...keep.map((c) => [labOf(c), labOf(c)] as const)];
  const far = tones.map(() => 0);
  // how far each colour moves, worked out once for every 8 x 8 x 8 cell of colours that turns up
  const moves = new Map<number, C3>();
  for (let i = 0; i < d.length; i += 4) {
    const cell = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    let by = moves.get(cell);
    if (!by) {
      const c: C3 = [(d[i] & 248) + 4, (d[i + 1] & 248) + 4, (d[i + 2] & 248) + 4];
      const q = lab(...c);
      let best = Infinity;
      tones.forEach(([f], k) => {
        far[k] = ((q[1] - f[1]) ** 2 + (q[2] - f[2]) ** 2 + 0.16 * (q[0] - f[0]) ** 2) / 0.0018;
        best = Math.min(best, far[k]);
      });
      let all = 0;
      const at: C3 = [0, 0, 0];
      tones.forEach(([f, t], k) => {
        const w = Math.exp(best - far[k]);
        all += w;
        for (let j = 0; j < 3; j++) at[j] += w * (t[j] + (q[j] - f[j]));
      });
      const out = rgb([at[0] / all, at[1] / all, at[2] / all]);
      by = [out[0] - c[0], out[1] - c[1], out[2] - c[2]];
      moves.set(cell, by);
    }
    d[i] += by[0];
    d[i + 1] += by[1];
    d[i + 2] += by[2];
  }
  g.putImageData(data, 0, 0);
  const tex = map.clone();
  tex.source = new THREE.Source(cv);
  tex.needsUpdate = true;
  return tex;
}

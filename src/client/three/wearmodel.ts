// Things from the wardrobe that are models of their own (assets/models/wear_*.glb,
// made by tools/fit_wear.mjs already in place on the bone they hang on). Each
// loads when somebody first wears it; its other colours are painted from its
// own picture.

import * as THREE from 'three';
import { outline } from './hatkit';
import { evenEnd, type InkOpts } from './ink';
import { getModel, wearNote, wearReady } from './models';
import { lab, labOf, rgb, type C3 } from './oklab';
import { toon } from './toon';

/** the round part of a hat whose front is not quite round, or that hangs a little over its brim (its outline there would be two lines side by side) */
const DIPS: Record<string, InkOpts['dips']> = {
  hat_octopus: { middle: [0, 0.37, 0], size: [0.283, 0.292, 0.251], within: 0.25, rise: 0.06 },
  hat_lobster: { middle: [0, 0.23, 0], size: [0.3, 0.275, 0.275], within: 0.25, rise: 0.06 },
  hat_salmon: { middle: [0, 0.25, 0], size: [0.32, 0.1, 0.32], within: 0.1, rise: 0.06 },
};

/** hats with pleats, frills, folds or grains (each would have a line of its own) */
const FOLDS: Record<string, InkOpts['folds']> = Object.fromEntries(Object.entries({ bonnet: 0.08, bow: 0.08, bucket: 0.08, coral: 0.08, cupcake: 0.12, maple: 0.08, sushi: 0.08, towel: 0.08 }).map(([id, within]) => [`hat_${id}`, { middle: [0, 0.23, 0], size: [0.24, 0.215, 0.225], within }]));

const shapes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function shapeOf(id: string, geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!id.startsWith('hat_')) return geo;
  let s = shapes.get(geo);
  if (!s) shapes.set(geo, (s = evenEnd(geo)));
  return s;
}

/** a lighter or darker kind of the same colour: it changes with it */
function kin(a: C3, b: C3): boolean {
  const [ca, cb] = [Math.hypot(a[1], a[2]), Math.hypot(b[1], b[2])];
  if (ca < 0.03 || cb < 0.03) return Math.max(ca, cb) < 0.045 && Math.abs(a[0] - b[0]) < 0.24;
  return (a[1] * b[1] + a[2] * b[2]) / (ca * cb) > 0.9;
}
/** the colours a model is made of that stay when some of them change */
const others = (id: string, from: readonly string[]): string[] => {
  const f = from.map(labOf);
  return (wearNote(id).tones ?? []).filter((t) => !f.some((c) => kin(labOf(t), c)));
};

/** each model in each of its colourings (a mask is made anew for each hat it goes under, but not painted anew) */
const paints = new Map<string, THREE.MeshToonMaterial>();

/** The model (id: what the store calls it, hat_octopus) in one of its colourings; null when it is not loaded. from: the colours in its picture, to: what they become, keep: what stays (when not given: all its other colours, and those of the same kind named in stay); laid: its shape laid on in another way. */
export function wearModel(id: string, from: readonly string[], to: readonly string[], { keep, stay = [] }: { keep?: readonly string[]; stay?: readonly string[] } = {}, laid?: (geo: THREE.BufferGeometry) => THREE.BufferGeometry): THREE.Group | null {
  if (!wearReady(id)) return null;
  const m = getModel(`wear_${id}`)!;
  const map = (m.material as THREE.MeshToonMaterial).map;
  if (!map) return null;
  const shape = shapeOf(id, m.geometry), geo = laid ? laid(shape) : shape;
  const key = `${id}:${to}`;
  let paint = paints.get(key);
  if (!paint) paints.set(key, (paint = toon({ map: from === to ? map : repainted(map, from, to, keep ?? [...others(id, from), ...stay], !keep) }, 0.2)));
  const mesh = new THREE.Mesh(geo, paint);
  mesh.castShadow = true;
  // (such a model's skin is bumpy: its ways out are evened out, and small dents have no line; a hat is open below, and there it ends in a line too)
  mesh.add(outline(geo, { whole: true, even: 3, ...(id.startsWith('hat_') ? { edge: 0.016, folds: FOLDS[id], border: geo, low: [-0.02, 0.0125], dips: DIPS[id] } : { edge: id.startsWith('pack_') ? 0.006 : 0.01 }) }));
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}

// ---------------------------------------------------------------- other colours
/** A copy of a picture with each colour moved with the ones it is near to (by hue more than by lightness); light and shade stay. */
function repainted(map: THREE.Texture, from: readonly string[], to: readonly string[], keep: readonly string[], soft: boolean): THREE.Texture {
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
  // how much of a change a colour takes: a pale one next to a strong one (a belly, a light edge) only its share
  const share = tones.map(([f]) => (soft ? Math.min(1, Math.max(0, (Math.hypot(f[1], f[2]) - 0.03) / 0.04)) : 0));
  const takes = (q: C3, f: C3, k: number) => (share[k] ? 1 - share[k] + share[k] * Math.min(1.15, Math.max(0, (q[1] * f[1] + q[2] * f[2]) / (f[1] ** 2 + f[2] ** 2))) : 1);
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
        const w = Math.exp(best - far[k]), by = t === f ? 0 : takes(q, f, k);
        all += w;
        for (let j = 0; j < 3; j++) at[j] += w * (q[j] + (t[j] - f[j]) * by);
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

// What makes a thing on the back a bag: two shoulder straps that come out from under it, one end over the shoulder, the
// other round the side and up into the armpit, so that they go on when an arm is lifted (a long thing has one belt across
// the back instead). They lie on the clothes and end under the head and the arms: from the front nothing of them shows.

import * as THREE from 'three';
import { onTorso, type Over } from './chibi';
import type { Hat } from './hatkit';
import { slab } from './shapes';
import { PI } from './wearkit';

/** where a bag lies on the back: between which heights, and how far it reaches to both sides there, near its top and near its bottom */
export interface Lies {
  from: number;
  to: number;
  top: number;
  low: number;
}
/** two straps, or a belt from the left or the right shoulder (as seen from behind) down to the other hip */
export type Carry = 'two' | 'left' | 'right';

/** a band laid on the clothes along places on the body (turn round it: PI is the back; height), `out` off them; its ends sink in */
function band(pts: [number, number][], wide: number, over: Over, long = 26, out = 0.004): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(pts.map(([th, y]) => new THREE.Vector3(th * 0.13, y, 0)), false, 'centripetal');
  return slab(long, 2, (u, v) => {
    const p = c.getPoint(u), t = c.getTangent(u), w = (v - 0.5) * wide;
    const end = Math.max(0, 1 - Math.min(u, 1 - u) / 0.12) ** 2;
    const th = (p.x - t.y * w) / 0.13, y = p.y + t.x * w;
    return onTorso(th, y, over.at(th, y) + out + 0.0035 * (1 - (2 * v - 1) ** 2) - 0.02 * end);
  }, 0.01);
}

/** the strap's colour: a darker kind of the bag's own; leather for what is yellow or orange, dark grey for what has no colour */
export function strapColor(c: string): string {
  const k = new THREE.Color(c), hsl = { h: 0, s: 0, l: 0 };
  k.getHSL(hsl, THREE.SRGBColorSpace);
  if (hsl.s < 0.16) return '#4b4a55';
  if (hsl.h > 0.045 && hsl.h < 0.19) return '#8a5a35';
  return `#${k.setHSL(hsl.h, Math.min(0.62, hsl.s * 0.85), Math.min(0.36, hsl.l * 0.62), THREE.SRGBColorSpace).getHexString()}`;
}

/** over: the clothes they lie on; alone: a picture of the bag with nobody in it: whole loops (two straps only) */
export function straps(h: Hat, how: Carry, color: string, { from, to, top, low }: Lies, over: Over, alone = false) {
  const add = (pts: [number, number][], w: number, long?: number) => h.add(band(pts, w, over, long), color, 'ink', { edge: 0.003 });
  if (how !== 'two') {
    const k = how === 'left' ? -1 : 1;
    add([[PI + k * 1.35, 0.482], [PI + k * 0.95, 0.455], [PI + k * 0.3, 0.375], [PI - k * 0.45, 0.285], [PI - k * 0.98, 0.252], [PI - k * 1.32, 0.297], [PI - k * 1.41, 0.37], [PI - k * 1.41, 0.44]], 0.024);
    return;
  }
  // (they come out from under the bag, whatever its shape)
  const at = (half: number) => Math.asin(Math.min(0.068, half * 0.54) / 0.135), up = at(top), th = at(low), hi = Math.min(to - 0.05, 0.415), lo = Math.max(from + 0.045, 0.232);
  for (const k of [-1, 1]) {
    if (alone) {
      // (over the shoulder and round the arm, back to the bag)
      add([[up, hi - 0.05], [up + 0.05, hi], [0.86, 0.452], [1.25, 0.47], [1.62, 0.445], [1.76, 0.385], [1.68, 0.31], [1.4, 0.262], [1.0, lo + 0.018], [th + 0.25, lo + 0.002], [th, lo]].map(([a, y]) => [PI + k * a, y]), 0.024, 60);
      continue;
    }
    add([[PI + k * up, hi - 0.05], [PI + k * (up + 0.05), hi], [PI + k * 0.86, 0.452], [PI + k * 1.2, 0.476], [PI + k * 1.5, 0.484]], 0.026);
    add([[PI + k * th, lo], [PI + k * (th + 0.25), lo + 0.002], [PI + k * 1.0, lo + 0.02], [PI + k * 1.32, 0.3], [PI + k * 1.41, 0.37], [PI + k * 1.41, 0.44]], 0.02);
  }
}

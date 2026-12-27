// The player character, made from parts (head, painted face, hair, body,
// clothes) so each can be changed on its own: hair style and colour, eyes,
// mouth, skin tone, clothes and their colours. Unit height: feet at y = 0,
// facing +z. Every part is tied to one bone of the usual biped rig (rig.ts),
// so all the animations the old characters had work unchanged.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CLOTH_COLORS, DEFAULT_LOOK as DEFAULT_PARTS, EYE_STYLES, HAIR_COLORS, HAIR_STYLES, MOUTH_STYLES, OUTFITS, SKIN_TONES, decodeLook, type LookParts } from '../../shared/data/looks';
import { CLOTHES as WARDROBE, FACES, HATS } from '../../shared/data/wardrobe';
import { BLUSH, FACE_PAINT } from './facepaint';
import { inkLine, lined, type InkOpts } from './ink';
import { loadWear, wearReady } from './models';
import type { Rig } from './rig';
import { fan, surf } from './shapes';
import { extraBehind, suitExtras } from './suitextras';
import { suitColors, suitParts, suitPicture } from './suitmodel';
import { lineMat, toon } from './toon';

export { SKIN_TONES };
export type HairStyle = (typeof HAIR_STYLES)[number];
export type EyeStyle = (typeof EYE_STYLES)[number];
export type MouthStyle = (typeof MOUTH_STYLES)[number];
export type Outfit = (typeof OUTFITS)[number];
/** the faces the rare emotes put on */
export type Expression = 'hearts' | 'cry' | 'laugh' | 'rage';

export interface Look {
  skin: string;
  hair: HairStyle;
  hairColor: string;
  eyes: EyeStyle;
  eyeColor: string;
  mouth: MouthStyle;
  blush: boolean;
  outfit: Outfit;
  /** main clothes colour */
  top: string;
  /** second colour: zip, cuffs, hems, straps */
  accent: string;
  pants: string;
  shoes: string;
  /** worn from the wardrobe: places in its lists (0: nothing) and their colourings (dress.ts makes them) */
  hat: number;
  hatColor: number;
  face: number;
  faceColor: number;
  neck: number;
  neckColor: number;
  pack: number;
  packColor: number;
}

export function lookOf(p: LookParts): Look {
  return {
    skin: SKIN_TONES[p.skin],
    hair: HAIR_STYLES[p.hair],
    hairColor: HAIR_COLORS[p.hairColor],
    eyes: EYE_STYLES[p.eyes],
    eyeColor: '#3b2418',
    mouth: MOUTH_STYLES[p.mouth],
    blush: true,
    outfit: OUTFITS[p.outfit],
    top: CLOTH_COLORS[p.top],
    accent: CLOTH_COLORS[p.accent],
    pants: CLOTH_COLORS[p.pants],
    shoes: CLOTH_COLORS[p.shoes],
    hat: p.hat,
    hatColor: p.hatColor,
    face: p.face,
    faceColor: p.faceColor,
    neck: p.neck,
    neckColor: p.neckColor,
    pack: p.pack,
    packColor: p.packColor,
  };
}

export const DEFAULT_LOOK: Look = lookOf(DEFAULT_PARTS);

/** wardrobe hats that sit on the hair as it is; under the others it is pressed flat */
const ON_HAIR = new Set(['wreath', 'phones', 'crown', 'rosecrown', 'ramen', 'bow', 'flame', 'halo', 'aircrown', 'raincloud', 'dizzy', 'idea', 'solar', 'mohawk', 'hearthop', 'starhop', 'arrowband', 'fightband', 'catears', 'bunnyears', 'foxears', 'bearears', 'frogeyes', 'sprout', 'earflower', 'hairfly', 'imphorns', 'daenggi', 'mirror']);
export const hatFlattens = (hat: number) => hat > 0 && !ON_HAIR.has(HATS[hat]?.id ?? '');

const CLOTHES_WITH_MODEL = new Set<string>(OUTFITS.filter((o) => WARDROBE[o]?.model));
/** clothes with something behind (a hood, a tail) that makes room for a backpack */
const HANGS_BEHIND = new Set<string>(['raincoat', 'onesie', ...OUTFITS.filter(extraBehind)]);
/** whether a look's clothes are made in the way that leaves room for the backpack on them */
const makesRoom = (look: Look, laden = look.pack > 0) => laden && HANGS_BEHIND.has(look.outfit);

// head: an ellipsoid sitting on the body (no neck, chibi proportions)
const HY = 0.68;
const RX = 0.24;
const RY = 0.215;
const RZ = 0.225;
// the joints of the biped rig: hips, shoulders, neck
const CROTCH = 0.2;
const SHOULDER = 0.445;
const NECK = 0.45;
const ARM_X = 0.128;
const ARM_TILT = 0.32;
const LEG_X = 0.064;
/** The head and the hands, for checking that poses keep the hands out of the head:
 * the head ellipsoid (centre height, radii; hair adds up to about a tenth), the
 * neck joint it turns on, the shoulders, the arms' outward tilt at rest, and
 * the hand (its centre down the arm from the shoulder, its radius). */
export const CHIBI_SHAPE = { headY: 0.68, headR: [0.24, 0.215, 0.225] as const, neckY: 0.45, shoulder: [0.128, 0.445] as const, armTilt: ARM_TILT, handDown: 0.185, handR: 0.046 };
/** The ellipsoid that holds the head with its hair pressed under a hat, for
 * fitting hats (head-bone space: the middle's height and the radii). Pressed
 * hair stands at most 1.046 times the head's size off it, and the head is 5%
 * taller on the crown (crownK). */
export const HAT_HOLD = { y: HY - NECK, r: [RX * 1.05, RY * 1.05 * 1.05, RZ * 1.05] as [number, number, number] };
const JOINTS = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, CROTCH, 0),
  new THREE.Vector3(0, (CROTCH + SHOULDER) / 2, 0),
  new THREE.Vector3(0, NECK, 0),
  new THREE.Vector3(LEG_X, CROTCH, 0),
  new THREE.Vector3(-LEG_X, CROTCH, 0),
  new THREE.Vector3(ARM_X, SHOULDER, 0),
  new THREE.Vector3(-ARM_X, SHOULDER, 0),
];
const PARENTS = [-1, 0, 1, 2, 1, 1, 2, 2];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How finely the parts are built: close-ups (previews) or the game, where many are on screen. */
export type Detail = 'low' | 'high';
const Q = {
  high: { headW: 48, headH: 32, shellU: 256, shellV: 44, lip: 6, lockN: 14, lockR: 18, curl: 14, limb: 14, ring: 32, face: 1024, curlMesh: 1 },
  low: { headW: 24, headH: 16, shellU: 84, shellV: 14, lip: 2, lockN: 6, lockR: 8, curl: 6, limb: 8, ring: 16, face: 512, curlMesh: 1.5 },
};
type Quality = (typeof Q)['high'];

// ---------------------------------------------------------------- pieces
const WHITE = new THREE.Color(1, 1, 1);
/** One part of the body: its shape, its colour (or its own vertex colours),
 * the bone that carries it ('torso' bends between hips and spine), and
 * whether it gets an ink line (or how: ink.ts). The head carries the painted face. */
interface Piece {
  geo: THREE.BufferGeometry;
  color: THREE.Color | null;
  bone: number | 'torso' | 'skirt';
  ink: boolean | InkOpts;
  face?: boolean;
  /** coloured by the picture of clothes that are a model of their own (suitmodel.ts) */
  suit?: boolean;
}

// ---------------------------------------------------------------- face
/**
 * The face is painted on the head: eyes, eyebrows, mouth and cheeks (the front
 * of the head is u = 0.25). Drawn on a 1024 x 512 plan, scaled to the canvas.
 */
function paintFace(g: CanvasRenderingContext2D, look: Look, expr: Expression | null, frame: number) {
  g.fillStyle = look.skin;
  g.fillRect(0, 0, 1024, 512);
  if (look.hair === 'buzz') paintBuzz(g, look);
  const cx = 256;
  const ey = 282;
  const dx = 55;
  const my = 336;
  const ink = '#2b1d16';
  const blush = (alpha: number, color = '255,120,120') => {
    for (const s of [-1, 1]) {
      const bx = cx + s * 98;
      const by = 318;
      const gr = g.createRadialGradient(bx, by, 2, bx, by, 30);
      gr.addColorStop(0, `rgba(${color},${alpha})`);
      gr.addColorStop(1, `rgba(${color},0)`);
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(bx, by, 32, 18, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  const line = (w: number, color = ink) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.lineJoin = 'round';
  };
  const dotEye = (x: number, big: boolean) => {
    const rx = big ? 21 : 18;
    const ry = big ? 28 : 24;
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, ey, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    if (big) {
      // a warm colour in the lower half of the eye
      const gr = g.createLinearGradient(0, ey - ry, 0, ey + ry);
      gr.addColorStop(0.45, 'rgba(0,0,0,0)');
      gr.addColorStop(1, look.eyeColor);
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, ey, rx - 3, ry - 3, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x - rx * 0.3, ey - ry * 0.38, big ? 7.5 : 6.5, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(x + rx * 0.32, ey + ry * 0.36, big ? 4 : 3, 0, Math.PI * 2);
    g.fill();
  };
  const arcEye = (x: number, w = 9) => {
    line(w);
    g.beginPath();
    g.moveTo(x - 18, ey + 6);
    g.quadraticCurveTo(x, ey - 18, x + 18, ey + 6);
    g.stroke();
  };
  const sleepyEye = (x: number) => {
    // half closed under a softly arched lid
    g.save();
    g.beginPath();
    g.moveTo(x - 30, ey + 40);
    g.lineTo(x - 30, ey + 4);
    g.quadraticCurveTo(x, ey - 8, x + 30, ey + 4);
    g.lineTo(x + 30, ey + 40);
    g.closePath();
    g.clip();
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, ey, 18, 22, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x - 6, ey + 6, 4.5, 0, Math.PI * 2);
    g.fill();
    g.restore();
    line(6.5);
    g.beginPath();
    g.moveTo(x - 22, ey + 4);
    g.quadraticCurveTo(x, ey - 6, x + 22, ey + 4);
    g.stroke();
  };
  const heartEye = (x: number) => {
    const s = 25;
    const y = ey + 2;
    g.fillStyle = '#e8455a';
    g.beginPath();
    g.moveTo(x, y + s * 0.9);
    g.bezierCurveTo(x - s * 1.45, y - s * 0.1, x - s * 0.75, y - s * 1.25, x, y - s * 0.42);
    g.bezierCurveTo(x + s * 0.75, y - s * 1.25, x + s * 1.45, y - s * 0.1, x, y + s * 0.9);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(x - s * 0.5, y - s * 0.42, s * 0.2, 0, Math.PI * 2);
    g.fill();
  };
  const brows = (color: string) => {
    line(6, color);
    for (const s of [-1, 1]) {
      const x = cx + s * dx;
      g.beginPath();
      g.moveTo(x - 14, ey - 42);
      g.quadraticCurveTo(x, ey - 49, x + 14, ey - 42);
      g.stroke();
    }
  };
  const browColor = new THREE.Color(look.hairColor).multiplyScalar(0.7).getStyle();
  const mouth = (kind: MouthStyle | 'grin' | 'sob' | 'grit') => {
    g.fillStyle = '#9b3b3b';
    line(6, '#7a3a2c');
    g.beginPath();
    if (kind === 'smile') {
      g.moveTo(cx - 13, my - 2);
      g.quadraticCurveTo(cx, my + 11, cx + 13, my - 2);
      g.stroke();
    } else if (kind === 'open' || kind === 'grin') {
      const w = kind === 'grin' ? 21 : 14;
      const d = kind === 'grin' ? 26 : 16;
      g.moveTo(cx - w, my - 4);
      g.lineTo(cx + w, my - 4);
      g.quadraticCurveTo(cx + w - 1, my + d, cx, my + d);
      g.quadraticCurveTo(cx - w + 1, my + d, cx - w, my - 4);
      g.fill();
      g.fillStyle = '#ef8a8a';
      g.beginPath();
      g.ellipse(cx, my + d - 6, w * 0.55, d * 0.3, 0, 0, Math.PI * 2);
      g.fill();
    } else if (kind === 'cat') {
      g.moveTo(cx - 16, my - 3);
      g.quadraticCurveTo(cx - 8, my + 8, cx, my - 1);
      g.quadraticCurveTo(cx + 8, my + 8, cx + 16, my - 3);
      g.stroke();
    } else if (kind === 'sob') {
      // a wobbly open frown
      g.moveTo(cx - 15, my + 12);
      g.quadraticCurveTo(cx - 8, my - 6, cx, my - 6);
      g.quadraticCurveTo(cx + 8, my - 6, cx + 15, my + 12);
      g.quadraticCurveTo(cx, my + 6, cx - 15, my + 12);
      g.fill();
    } else if (kind === 'grit') {
      g.fillStyle = '#fff';
      g.beginPath();
      g.roundRect(cx - 19, my - 6, 38, 18, 7);
      g.fill();
      g.stroke();
      line(3, '#7a3a2c');
      g.beginPath();
      g.moveTo(cx - 17, my + 3);
      g.lineTo(cx + 17, my + 3);
      for (const x of [-7, 7]) {
        g.moveTo(cx + x, my - 5);
        g.lineTo(cx + x, my + 11);
      }
      g.stroke();
    } else {
      g.moveTo(cx - 9, my + 2);
      g.lineTo(cx + 9, my + 2);
      g.stroke();
    }
  };

  const onFace = FACES[look.face]?.id;
  if (onFace) FACE_PAINT[onFace]?.(g, FACES[look.face].colors[look.faceColor] ?? FACES[look.face].colors[0]);

  if (!expr) {
    if (look.blush) blush(BLUSH[onFace ?? ''] ?? 0.55);
    for (const s of [-1, 1]) {
      const x = cx + s * dx;
      if (look.eyes === 'dot') dotEye(x, false);
      else if (look.eyes === 'sparkle') dotEye(x, true);
      else if (look.eyes === 'happy') arcEye(x);
      else if (look.eyes === 'sleepy') sleepyEye(x);
      else if (look.eyes === 'wink') (s < 0 ? dotEye(x, false) : arcEye(x));
    }
    brows(browColor);
    mouth(look.mouth);
    return;
  }
  if (expr === 'hearts') {
    blush(0.8);
    for (const s of [-1, 1]) heartEye(cx + s * dx);
    brows(browColor);
    mouth('open');
  } else if (expr === 'laugh') {
    blush(0.75);
    for (const s of [-1, 1]) arcEye(cx + s * dx, 11);
    brows(browColor);
    mouth('grin');
  } else if (expr === 'cry') {
    blush(0.5);
    // squeezed shut: > <
    line(9);
    for (const s of [-1, 1]) {
      const x = cx + s * dx;
      g.beginPath();
      g.moveTo(x + s * 16, ey - 14);
      g.lineTo(x - s * 14, ey);
      g.lineTo(x + s * 16, ey + 14);
      g.stroke();
    }
    // tears running down, a little further each frame
    const len = 30 + frame * 16;
    for (const s of [-1, 1]) {
      const x = cx + s * (dx + 4);
      const gr = g.createLinearGradient(0, ey + 10, 0, ey + 10 + len);
      gr.addColorStop(0, 'rgba(124,198,240,0.95)');
      gr.addColorStop(1, 'rgba(124,198,240,0.55)');
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect(x - 8, ey + 10, 16, len, 8);
      g.fill();
      g.beginPath();
      g.arc(x, ey + 10 + len + 6 + (frame % 2) * 5, 7, 0, Math.PI * 2);
      g.fill();
    }
    // worried brows
    line(6, browColor);
    for (const s of [-1, 1]) {
      const x = cx + s * dx;
      g.beginPath();
      g.moveTo(x - s * 16, ey - 50);
      g.lineTo(x + s * 14, ey - 40);
      g.stroke();
    }
    mouth('sob');
  } else if (expr === 'rage') {
    blush(0.6, '235,70,60');
    for (const s of [-1, 1]) {
      const x = cx + s * dx;
      // eyes under a hard slanted lid
      g.save();
      g.beginPath();
      g.moveTo(x - 30, ey + 40);
      g.lineTo(x - 30, ey - 14 + s * 12);
      g.lineTo(x + 30, ey - 14 - s * 12);
      g.lineTo(x + 30, ey + 40);
      g.closePath();
      g.clip();
      g.fillStyle = ink;
      g.beginPath();
      g.ellipse(x, ey, 18, 23, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(x - 5, ey + 4, 4.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // brows down towards the nose
      line(10, ink);
      g.beginPath();
      g.moveTo(x - s * 18, ey - 27);
      g.lineTo(x + s * 22, ey - 47);
      g.stroke();
    }
    mouth('grit');
  }
}

/** A cache that keeps the most recently used few and lets the rest go (freeing their GPU copies;
 * one still on screen is simply uploaded again). Players and the customize screen's
 * pictures can ask for many different looks. */
function lru<V>(max: number, drop: (v: V) => void) {
  const m = new Map<string, V>();
  return {
    has(k: string): boolean {
      return m.has(k);
    },
    get(k: string): V | undefined {
      const v = m.get(k);
      if (v !== undefined) {
        m.delete(k);
        m.set(k, v);
      }
      return v;
    },
    set(k: string, v: V) {
      m.set(k, v);
      for (const [k0, v0] of m) {
        if (m.size <= max) break;
        m.delete(k0);
        drop(v0);
      }
    },
  };
}

const faces = lru<THREE.CanvasTexture>(64, (t) => t.dispose());

function faceTexture(look: Look, detail: Detail, expr: Expression | null = null, frame = 0): THREE.CanvasTexture {
  const painted = FACE_PAINT[FACES[look.face]?.id ?? ''] ? `${look.face}.${look.faceColor}` : '';
  const key = [look.skin, look.eyes, look.mouth, look.hairColor, look.eyeColor, look.blush, look.hair === 'buzz', detail, expr, frame, painted].join('|');
  let t = faces.get(key);
  if (t) return t;
  const W = Q[detail].face;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W / 2;
  const g = c.getContext('2d')!;
  g.scale(W / 1024, W / 1024);
  paintFace(g, look, expr, frame);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  faces.set(key, t);
  return t;
}

// ---------------------------------------------------------------- hair
interface Locks {
  /** how far the tips hang below the edge (unit-sphere height) */
  amp: number;
  /** tips per half turn round the head */
  freq: number;
  /** how far round from the front the locks reach (PI: all round) */
  range?: number;
  /** or only round the back: from this far round from the front */
  from?: number;
  /** or between these two turns (a fringe combed to one side) */
  at?: [number, number];
  /** turns the tips round the head */
  phase?: number;
  /** combs the tips to one side instead of straight down */
  slant?: boolean;
  /** round ends (curls) instead of points */
  round?: boolean;
  /** past this turn round the head (either way) the tips stop and the edge stays
   * at their depth: the last tip runs on into the hairline down the side instead
   * of turning back up into a notch (which showed as a little spike at the temple) */
  hold?: number;
}

interface ShellOpts {
  /** lowest point of the hair (unit-sphere height) at each angle around the
   * head: [angle, height] pairs from -PI (back, right side) through 0 (front) to PI */
  edge: [number, number][];
  /** how far the hair stands off the head */
  scale: number;
  /** extra fullness towards the bottom (bobs) */
  puff?: number;
  /** strand grooves */
  grooves?: number;
  /** pointed locks along the edge */
  locks?: Locks[];
  /** how much the hair thins towards its ends */
  taper?: number;
  /** a side parting at this turn round the head (a dark line, a little sunk in) */
  part?: number;
  /** how much the strand grooves slant across the head (3: nearly straight down) */
  grooveTilt?: number;
  /** hair lifted off the head: [turn, height, size (radians), how far] */
  swell?: [number, number, number, number][];
  /** soft round bumps all over (curls), merged into one mass */
  bumps?: { n: number; size: number; amp: number };
  /** the hairline runs as one smooth line through its points (else eased from point to point) */
  curve?: boolean;
}

/** where a row of locks is, 0..1, at a turn round the head */
function lockWhere(l: Locks, th: number): number {
  if (l.at) return smooth(l.at[0] - 0.25, l.at[0] + 0.1, th) * smooth(l.at[1] + 0.25, l.at[1] - 0.1, th);
  if (l.from !== undefined) return smooth(l.from, l.from + 0.35, Math.abs(th));
  const r = l.range ?? Math.PI + 1;
  return smooth(r, r - 0.35, Math.abs(th));
}

/** points spread evenly over a sphere */
function fibonacci(n: number): THREE.Vector3[] {
  return Array.from({ length: n }, (_, i) => dirAt(i * 2.399963, 1 - ((i + 0.5) / n) * 2));
}

const edgeSlopes = new WeakMap<[number, number][], number[]>();

/** The hairline's height at a turn round the head. Eased from point to point,
 * or (curve) one smooth line through them all that never overshoots them. */
function edgeAt(edge: [number, number][], th: number, curve = false): number {
  const n = edge.length;
  let m = curve ? edgeSlopes.get(edge) : undefined;
  if (curve && !m) {
    // the hairline is a closed loop: the point before the first is the last but one
    const pt = (i: number): [number, number] => (i < 0 ? [edge[n - 2][0] - Math.PI * 2, edge[n - 2][1]] : i >= n ? [edge[1][0] + Math.PI * 2, edge[1][1]] : edge[i]);
    m = edge.map((_, i) => {
      const [x0, y0] = pt(i - 1);
      const [x1, y1] = pt(i);
      const [x2, y2] = pt(i + 1);
      const h0 = x1 - x0;
      const h1 = x2 - x1;
      const d0 = (y1 - y0) / h0;
      const d1 = (y2 - y1) / h1;
      if (d0 * d1 <= 0) return 0;
      const w1 = 2 * h1 + h0;
      const w2 = h1 + 2 * h0;
      return (w1 + w2) / (w1 / d0 + w2 / d1);
    });
    edgeSlopes.set(edge, m);
  }
  for (let i = 1; i < n; i++) {
    const [a, ya] = edge[i - 1];
    const [b, yb] = edge[i];
    if (th <= b) {
      const t = Math.min(1, Math.max(0, (th - a) / (b - a)));
      if (!m) return ya + (yb - ya) * (0.5 - 0.5 * Math.cos(Math.PI * t));
      const h = b - a;
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * h * m[i];
    }
  }
  return edge[n - 1][1];
}

function edgeHeight(o: ShellOpts, th: number): number {
  let b = edgeAt(o.edge, th, o.curve);
  for (const l of o.locks ?? []) {
    const a = th * l.freq + (l.phase ?? 0);
    const x = (((a / Math.PI) % 1) + 1) % 1;
    // slanted: a long slope down to the tip, then a short one back up; round: curls
    let f = l.slant ? (x < 0.72 ? x / 0.72 : (1 - x) / 0.28) : l.round ? Math.sqrt(Math.abs(Math.cos(a))) : 1 - Math.abs(Math.sin(a));
    // (and eased into it: no sharp corner where the fringe meets the side)
    if (l.hold !== undefined) f = Math.abs(th) >= l.hold ? 1 : Math.max(f, smooth(l.hold - 0.3, l.hold, Math.abs(th)));
    b -= l.amp * f ** 2 * lockWhere(l, th);
  }
  return Math.min(0.96, Math.max(-0.96, b));
}

/** the head is a little taller under the hair on the crown */
const crownK = (y: number) => 1 + 0.05 * smooth(-0.1, 0.4, y);

/** how far off the head the hair ends, where it thins out over the skin */
const HAIR_END = 1.022;
/** … and over how much of the head, from the edge up (radians) */
const HAIR_BEND = 0.32;
const INK = new THREE.Color(0x3a2a22);

/** The part of a shape that is not all inside the head: a line that keeps to it ends where the shape goes into the skin (just under that it would come out in bits). */
function outOfHead(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position;
  const ix = g.index!;
  const out = Array.from({ length: p.count }, (_, i) => Math.hypot(p.getX(i) / RX, (p.getY(i) - HY) / RY, p.getZ(i) / RZ) > 1);
  const kept: number[] = [];
  for (let t = 0; t < ix.count; t += 3) {
    const tri = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
    if (tri.some((i) => out[i])) kept.push(...tri);
  }
  const part = new THREE.BufferGeometry();
  part.setAttribute('position', p);
  part.setIndex(kept);
  return part;
}

/** A cap over the head, built from the crown down to the hair's edge so the
 * edge (and every pointed lock) is a clean line. It thins out towards its edge;
 * the last rows roll in under it in the colour of the ink, so that the hair has
 * one whole line round it, seen from below as well. */
function hairShell(o: ShellOpts, color: THREE.Color, q: Quality): THREE.BufferGeometry {
  const shine = color.clone().lerp(new THREE.Color('#fff6e6'), 0.3);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  // how near the middle of a curl the last point made is (1: its top, 0: between curls)
  let onCurl = 1;
  const push = (th: number, lat: number, r: number, lip = false) => {
    const x = Math.sin(th) * Math.cos(lat);
    const y = Math.sin(lat);
    const z = Math.cos(th) * Math.cos(lat);
    pos.push(x * RX * r, HY + y * RY * r * crownK(y), z * RZ * r);
    // a soft light band across the top of the hair, a little darker underneath
    const wave = 0.015 * Math.sin(th * 9);
    const band = smooth(0.54 + wave, 0.61 + wave, y) * smooth(0.77 + wave, 0.7 + wave, y) * smooth(1.7, 0.7, Math.abs(th));
    c.copy(color).multiplyScalar(0.82 + 0.18 * smooth(-0.5, 0.5, y)).lerp(shine, band * 0.55);
    if (o.part !== undefined) c.multiplyScalar(1 - 0.4 * smooth(0.06, 0.015, Math.abs(th - o.part)) * parted(y));
    // shade between the curls so each one shows
    if (o.bumps) c.multiplyScalar(0.74 + 0.26 * onCurl);
    if (lip) c.copy(INK);
    col.push(c.r, c.g, c.b);
  };
  // curls need a finer mesh than the plain light one to come out round
  const U = Math.round(q.shellU * (o.bumps ? q.curlMesh : 1));
  const V = Math.round(q.shellV * (o.bumps ? q.curlMesh * 1.07 : 1));
  const bumps = o.bumps ? fibonacci(o.bumps.n) : [];
  const swells = (o.swell ?? []).map(([th, y, size, amp]) => ({ d: dirAt(th, y), size, amp }));
  const d = new THREE.Vector3();
  // a parting is deepest at the hairline and runs out before the crown
  const parted = (y: number) => smooth(0.25, 0.5, y) * smooth(0.97, 0.7, y);
  // lifted hair and curls: how far out the hair stands at a direction
  const extra = (th: number, lat: number) => {
    let e = o.part === undefined ? 0 : -0.022 * smooth(0.09, 0.02, Math.abs(th - o.part)) * parted(Math.sin(lat));
    if (!bumps.length && !swells.length) return e;
    d.set(Math.sin(th) * Math.cos(lat), Math.sin(lat), Math.cos(th) * Math.cos(lat));
    for (const sw of swells) e += sw.amp * smooth(sw.size, 0, d.angleTo(sw.d));
    if (o.bumps) {
      // only the curls near enough count (most are round the other side of the head)
      const near = Math.cos(o.bumps.size);
      let m = 0;
      for (const c of bumps) {
        const dot = d.dot(c);
        if (dot > near) m = Math.max(m, smooth(o.bumps.size, 0, Math.acos(Math.min(1, dot))));
      }
      e += o.bumps.amp * m;
      onCurl = m;
    }
    return e;
  };
  push(0, Math.PI / 2, o.scale + extra(0, Math.PI / 2));
  const rows = V + 1 + q.lip;
  for (let k = 1; k <= rows; k++) {
    for (let j = 0; j < U; j++) {
      const th = -Math.PI + (j / U) * Math.PI * 2;
      const latE = Math.asin(edgeHeight(o, th));
      const s = Math.min(1, k / V);
      let lat = Math.PI / 2 - (Math.PI / 2 - latE) * s;
      const y = Math.sin(lat);
      const groove = (o.grooves ?? 0.006) * Math.sin(th * 14 + y * (o.grooveTilt ?? 3)) * smooth(0.9, 0.2, y);
      const puff = (o.puff ?? 0) * smooth(0.5, -0.6, y);
      let r = 1 + (o.scale - 1) * (1 - (o.taper ?? 0.3) * smooth(0.5, 1, s)) + puff + groove + extra(th, lat);
      r += (HAIR_END - r) * smooth(HAIR_BEND, 0, (Math.PI / 2 - latE) * (1 - s));
      if (k > V) {
        const phi = ((k - V - 1) / q.lip) * (Math.PI / 2);
        lat -= 0.008 * Math.sin(phi);
        r = 0.93 + (r - 0.93) * Math.cos(phi);
      }
      push(th, lat, r, k > V);
    }
  }
  for (let j = 0; j < U; j++) idx.push(0, 1 + j, 1 + ((j + 1) % U));
  for (let k = 1; k < rows; k++) {
    const a = 1 + (k - 1) * U;
    const b = 1 + k * U;
    for (let j = 0; j < U; j++) {
      const j2 = (j + 1) % U;
      idx.push(a + j, b + j, b + j2, a + j, b + j2, a + j2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the line along the hair's edge is one strip; the rest of it only shows round the outside of the head
  // (a little in front: from behind and from the side it runs over the ears and the cheeks, and would be a row of dots there)
  return lined(g, { back: -0.003, crease: Infinity, rims: [{ start: 1 + (V - 1) * U, count: U, up: -U }] });
}

/** a point on the head surface (unit-sphere direction), pushed out by k */
function onHead(dir: THREE.Vector3, k: number): THREE.Vector3 {
  const d = dir.clone().normalize();
  return new THREE.Vector3(d.x * RX * k, HY + d.y * RY * k * crownK(d.y), d.z * RZ * k);
}

/** paints a part in the hair colour: darker at its root, lighter towards the tip
 * (the root low down, or at the given point) */
function tint(g: THREE.BufferGeometry, color: THREE.Color, along: boolean | THREE.Vector3 = true): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  let far = 1e-6;
  if (along instanceof THREE.Vector3) for (let i = 0; i < p.count; i++) far = Math.max(far, v.fromBufferAttribute(p, i).distanceTo(along));
  for (let i = 0; i < p.count; i++) {
    const t = along instanceof THREE.Vector3 ? v.fromBufferAttribute(p, i).distanceTo(along) / far : along ? (p.getY(i) - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y) : 1;
    c.copy(color).multiplyScalar(0.84 + 0.16 * t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A soft pointed lock of hair: round at the root, curling to a tip. Built
 * along +y and curled by `curl` radians towards -z, then placed with its root
 * at `at`, pointing along `out` and curling towards `comb`. */
function lock(q: Quality, len: number, width: number, curl: number, at: THREE.Vector3, out: THREE.Vector3, comb: THREE.Vector3, flat = 0.7, shape?: (t: number) => number): THREE.BufferGeometry {
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= q.lockN; i++) {
    const t = i / q.lockN;
    prof.push(new THREE.Vector2(Math.max(0.0004, width * (shape ? shape(t) : (1 - t) ** 0.85 * (1 + 0.3 * Math.sin(t * Math.PI)))), t * len));
  }
  let g: THREE.BufferGeometry = new THREE.LatheGeometry(prof, q.lockR);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position as THREE.BufferAttribute;
  const R = len / Math.max(1e-3, curl);
  for (let i = 0; i < p.count; i++) {
    // the middle of the lock follows an arc and each ring turns with it
    const phi = (p.getY(i) / len) * curl;
    const z = p.getZ(i) * flat;
    p.setXYZ(i, p.getX(i), R * Math.sin(phi) + z * Math.sin(phi), -R * (1 - Math.cos(phi)) + z * Math.cos(phi));
  }
  const Y = out.clone().normalize();
  const Z = Y.clone().multiplyScalar(comb.dot(Y)).sub(comb).normalize();
  const X = new THREE.Vector3().crossVectors(Y, Z);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(at));
  g.computeVertexNormals();
  return g;
}

/** a direction from a turn round the head (0: front) and a height (-1..1) */
function dirAt(th: number, y: number): THREE.Vector3 {
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r);
}

/** a hairline the same on both sides, from its points from the front (0) round to the back (PI) */
function both(pts: [number, number][]): [number, number][] {
  return [...pts.slice(1).reverse().map(([a, y]) => [-a, y] as [number, number]), ...pts];
}

/** from the temple round the back: over the ear, then straight down behind it
 * to the nape, so no bare patch shows on the back of the head */
const BEHIND: [number, number][] = [[1.45, 0.1], [1.72, 0.1], [1.95, -0.3], [2.45, -0.5], [Math.PI, -0.56]];
/** the buzz cut's hairline (it is painted on the head) */
const BUZZ_EDGE = both([[0, 0.5], [0.5, 0.48], [0.9, 0.36], [1.25, 0.12], [1.45, 0.08], [1.72, 0.08], [1.95, -0.34], [2.45, -0.54], [Math.PI, -0.6]]);

/**
 * The hair. Under a hat it is pressed flat: the cap sits close to the head and
 * whatever would poke through the hat (spikes, a bun, curls on top) or out
 * below its rim (the points of a fringe) is left off.
 */
function hairPieces(look: Look, hat: boolean, q: Quality, out: Piece[]) {
  const color = new THREE.Color(look.hairColor);
  const add = (geo: THREE.BufferGeometry) => out.push({ geo, color: null, bone: 3, ink: true });
  const tie = new THREE.Color(look.accent);
  const P = Math.PI;
  // the short cut's edge (before its fringe points are cut in): front, temples,
  // above the ears, down behind them to the nape
  const shortEdge = both([[0, 0.41], [0.6, 0.37], [1.15, 0.3], [1.6, 0.22], [2.3, -0.18], [P, -0.38]]);
  let shell: ShellOpts | null;
  switch (look.hair) {
    case 'swept':
      // a side parting, the fringe combed across the forehead to the other side
      shell = {
        edge: hat ? both([[0, 0.41], [0.6, 0.37], [1.15, 0.3], ...BEHIND]) : [...both([[0, 0], ...BEHIND]).filter(([a]) => a < -1.4), [-1.15, 0.34], [-0.82, 0.58], [-0.58, 0.64], [-0.3, 0.52], [0.05, 0.36], [0.45, 0.22], [0.85, 0.12], [1.15, 0.14], ...BEHIND],
        scale: 1.09,
        part: -0.6,
        curve: true,
        swell: [[0.1, 0.58, 0.75, 0.065], [-0.35, 0.78, 0.45, 0.03]],
        grooveTilt: 9,
        locks: [{ amp: 0.2, freq: 2.7, at: [-0.45, 1.3], phase: 0.4, slant: true }],
      };
      break;
    case 'buzz':
      // close-cropped: painted on the head itself (faceTexture), no cap over it
      shell = null;
      break;
    case 'bob':
      // rounded to the jaw: straight bangs, the sides falling past the cheeks, the ends tucked under
      shell = {
        edge: both([...(hat ? [[0, 0.21], [0.8, 0.2]] : [[0, 0.26], [0.55, 0.25], [0.8, 0.22]]) as [number, number][], [0.94, -0.12], [1.06, -0.58], [1.5, -0.64], [2.2, -0.63], [P, -0.6]]),
        scale: 1.1,
        puff: 0.05,
        curve: true,
        grooves: 0.009,
        locks: [{ amp: 0.05, freq: 6, range: 0.85, phase: P / 2 }, { amp: 0.02, freq: 4, from: 1.0, round: true }],
      };
      break;
    case 'spiky': {
      shell = {
        edge: both([[0, 0.42], [0.55, 0.38], [1.15, 0.2], ...BEHIND]),
        scale: 1.07,
        curve: true,
        grooves: 0.01,
        locks: [{ amp: 0.2, freq: 4, range: 1.3, phase: 0.5 }, { amp: 0.17, freq: 4.5, from: 1.85, phase: 0.2 }],
      };
      if (hat) break;
      // spikes over the top and the sides of the head, standing out and a little
      // back, so from any side (behind too) they show as points round the head;
      // the back itself has pointed locks at the nape
      for (const d of fibonacci(64)) {
        const th = Math.atan2(d.x, d.z);
        if (d.y < 0.3 || (Math.abs(th) < 0.85 && d.y < 0.7) || (Math.abs(th) > 2.3 && d.y < 0.8)) continue;
        const o = d.clone().multiplyScalar(0.62).add(new THREE.Vector3(0, 0.25, -0.3));
        const len = 0.1 + 0.035 * smooth(0.3, 0.95, d.y);
        add(tint(lock(q, len, 0.05, 0.4, onHead(d, 0.99), o, d.clone().negate(), 0.92, (t) => (1 - t) ** 1.05 * (1 + 0.15 * Math.sin(t * Math.PI))), color));
      }
      break;
    }
    case 'curly':
      // one fluffy mass of curls: soft round bumps all over, round ends all along the edge
      shell = {
        edge: both([[0, 0.42], [0.6, 0.38], [1.15, 0.2], [1.45, 0.12], [1.72, 0.12], [1.95, -0.22], [2.45, -0.42], [P, -0.48]]),
        scale: 1.08,
        taper: 0.05,
        curve: true,
        grooves: 0,
        bumps: { n: 84, size: 0.33, amp: 0.07 },
        locks: [{ amp: 0.08, freq: 6.5, round: true }],
      };
      break;
    case 'ponytail':
    case 'bun': {
      // pulled back from the face (a soft fringe parted in the middle) and tied
      shell = {
        edge: both([[0, 0.5], [0.3, 0.34], [0.7, 0.3], [1.15, 0.2], ...BEHIND]),
        scale: 1.06,
        grooves: 0.008,
        curve: true,
        locks: [{ amp: 0.1, freq: 4, range: 1.2, phase: P / 2 }, { amp: 0.04, freq: 5, from: 1.9 }],
      };
      if (look.hair === 'ponytail') {
        // tied at the back of the head, hanging down: narrow at the tie, full, then a point
        const root = onHead(dirAt(P, 0.3), 1.0);
        const down = new THREE.Vector3(0, -0.8, -0.6).normalize();
        add(tint(lock(q, 0.33, 0.09, 0.55, root, down, new THREE.Vector3(0, -0.3, 1), 0.85, (t) => (0.55 + 0.6 * Math.sin(Math.PI * t) ** 0.8) * (1 - t) ** 0.35), color, root));
        const band = lined(new THREE.TorusGeometry(0.047, 0.016, 8, Math.round(q.ring * 0.6)), { round: 0.016 });
        band.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), down));
        band.translate(root.x + down.x * 0.025, root.y + down.y * 0.025, root.z + down.z * 0.025);
        out.push({ geo: band, color: tie, bone: 3, ink: true });
      } else if (!hat) {
        // a twisted bun on the crown, a little to the back
        const n = dirAt(P, 0.84);
        const top = onHead(n, 1.0);
        const bun = new THREE.SphereGeometry(1, q.headW / 2, q.headH / 2);
        const bp = bun.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < bp.count; i++) {
          const x = bp.getX(i);
          const y = bp.getY(i);
          const z = bp.getZ(i);
          const k = 1 + 0.07 * Math.sin(Math.atan2(x, z) * 3 + y * 5) * Math.sqrt(Math.max(0, 1 - y * y));
          bp.setXYZ(i, x * k * 0.1, y * k * 0.085, z * k * 0.1);
        }
        bun.deleteAttribute('normal');
        bun.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().lerp(new THREE.Vector3(0, 1, 0), 0.5).normalize()));
        bun.translate(top.x + n.x * 0.07, top.y + n.y * 0.07, top.z + n.z * 0.07);
        bun.computeVertexNormals();
        add(tint(bun, color));
        const band = lined(new THREE.TorusGeometry(0.058, 0.016, 8, Math.round(q.ring * 0.6)), { round: 0.016 });
        band.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n));
        band.translate(top.x + n.x * 0.012, top.y + n.y * 0.012, top.z + n.z * 0.012);
        out.push({ geo: band, color: tie, bone: 3, ink: true });
      }
      break;
    }
    default:
      // three soft points across the fringe, the outer two running on into the
      // hairline down the sides (no stray points at the temples), and the back
      // one clean line round the nape
      shell = { edge: shortEdge, scale: 1.08, curve: true, locks: [{ amp: 0.11, freq: 4, hold: P / 4 }] };
  }
  if (!shell) return;
  // (no points in the fringe either: only their tips would show under the hat's rim)
  if (hat) shell = { ...shell, scale: Math.min(shell.scale, shell.bumps ? 1.03 : 1.04), puff: (shell.puff ?? 0) * 0.7, swell: undefined, part: undefined, locks: shell.locks?.filter((l) => l.from !== undefined), bumps: shell.bumps && { ...shell.bumps, amp: 0.015 } };
  add(hairShell(shell, color, q));
}

/** A buzz cut is painted straight on the head: close-cropped hair over the top
 * and back, a soft hairline, a fine speckle. */
function paintBuzz(g: CanvasRenderingContext2D, look: Look) {
  const { width: w, height: h } = g.canvas;
  const img = g.getImageData(0, 0, w, h);
  const px = img.data;
  const hair = { r: 0, g: 0, b: 0 };
  const skin = { r: 0, g: 0, b: 0 };
  new THREE.Color(look.hairColor).getRGB(hair, THREE.SRGBColorSpace);
  new THREE.Color(look.skin).getRGB(skin, THREE.SRGBColorSpace);
  // a little of the skin shows through
  const base = [hair.r * 0.84 + skin.r * 0.16, hair.g * 0.84 + skin.g * 0.16, hair.b * 0.84 + skin.b * 0.16].map((c) => c * 255);
  // the front of the head is u = 0.25: a column's turn round the head from the front
  const edge = Array.from({ length: w }, (_, x) => {
    let th = ((x + 0.5) / w) * Math.PI * 2 - Math.PI / 2;
    if (th > Math.PI) th -= Math.PI * 2;
    return edgeAt(BUZZ_EDGE, th, true);
  });
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const soft = 0.05;
  for (let row = 0; row < h; row++) {
    const y = Math.cos(((row + 0.5) / h) * Math.PI);
    if (y < -0.7) break;
    for (let x = 0; x < w; x++) {
      const a = smooth(edge[x] - 0.012, edge[x] + soft, y);
      if (a <= 0) continue;
      // a touch darker towards the crown, and speckled
      const k = (0.93 + 0.07 * smooth(0.95, 0.4, y)) * (0.94 + 0.12 * rnd());
      const i = (row * w + x) * 4;
      for (let c = 0; c < 3; c++) px[i + c] += (Math.min(255, base[c] * k) - px[i + c]) * a;
    }
  }
  g.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- body
const TORSO: [number, number][] = [[0.001, 0.19], [0.128, 0.19], [0.146, 0.215], [0.149, 0.27], [0.141, 0.35], [0.127, 0.42], [0.1, 0.47], [0.055, 0.5], [0.001, 0.505]];

/** the front of the torso at height y (for the zip and straps) */
function torsoFront(y: number): number {
  for (let i = 2; i < TORSO.length - 1; i++) {
    if (y <= TORSO[i][1]) {
      const t = (y - TORSO[i - 1][1]) / (TORSO[i][1] - TORSO[i - 1][1]);
      return (TORSO[i - 1][0] + (TORSO[i][0] - TORSO[i - 1][0]) * t) * 0.84;
    }
  }
  return 0.04;
}

// ---------------------------------------------------------------- clothes from the wardrobe
/** the torso's radius at height y (before it is flattened front to back) */
function torsoR(y: number, prof: [number, number][] = TORSO): number {
  for (let i = 1; i < prof.length; i++) {
    if (y <= prof[i][1] && prof[i][1] > prof[i - 1][1]) {
      const t = Math.max(0, (y - prof[i - 1][1]) / (prof[i][1] - prof[i - 1][1]));
      return prof[i - 1][0] + (prof[i][0] - prof[i - 1][0]) * t;
    }
  }
  return prof[prof.length - 2][0];
}
const FLAT = 0.84;
/** a point on the torso (or a profile over it) at a turn round it and a height, `out` off it */
export function onTorso(th: number, y: number, out = 0, prof?: [number, number][]): THREE.Vector3 {
  const r = torsoR(y, prof) + out;
  return new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r * FLAT);
}

/** a flat outline (x round the body, y up it) wrapped on the torso at a turn and height */
function patch(pts: [number, number][], th: number, y: number, lift: number, prof?: [number, number][], rings = 3): THREE.BufferGeometry {
  const g = fan(pts, rings);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const yy = y + p.getY(i);
    const v = onTorso(th + p.getX(i) / Math.max(0.05, torsoR(yy, prof)), yy, lift, prof);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const oval = (rx: number, ry: number, n = 20): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * rx, Math.sin((i / n) * Math.PI * 2) * ry]);
const box = (w: number, h: number, r = 0.006): [number, number][] => {
  const out: [number, number][] = [];
  const more = Math.min(10, Math.floor(w / 0.012));
  for (const [sx, sy, a0] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]]) {
    for (let i = 0; i <= 3; i++) {
      const a = a0 + (i / 3) * (Math.PI / 2);
      out.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]);
    }
    // points along the top and the bottom, so a wide one bends round the body
    if (sx === sy) for (let i = 1; i < more; i++) out.push([sx * (w / 2 - r) * (1 - (2 * i) / more), sy * (h / 2)]);
  }
  return out;
};

/** how far off the cloth its pattern lies: just clear of it, so that the outline runs straight on past it */
const ON = 0.0009;
/** a small thing on the clothes: a line only where it stands out past them */
const TRIM: InkOpts = { back: 0.06, crease: Infinity };
/** an arm hangs close to the body: its line is a little nearer than its middle, so that it is whole beside it */
const ARM: InkOpts = { back: -0.008, level: true };
/**
 * The cuff's own shape and line, for an arm hanging at `m`: a ring r wide and `thick`. The line is that of a
 * hoop with no top and no bottom, so that it shows past the cuff's two ends only, never over the hand in it.
 */
function cuff(r: number, thick: number, q: Quality, m: THREE.Matrix4): [THREE.BufferGeometry, InkOpts] {
  const ring = new THREE.TorusGeometry(r, thick, 8, Math.round(q.ring * 0.7)).rotateX(Math.PI / 2).translate(0, -0.15, 0);
  const hoop = new THREE.LatheGeometry([-1.1, -0.55, 0, 0.55, 1.1].map((b) => new THREE.Vector2(r + Math.cos(b) * thick, -0.15 + Math.sin(b) * thick)), Math.round(q.ring * 0.7));
  return [ring, { like: hoop.applyMatrix4(m), round: r + thick, ...ARM }];
}

/**
 * A stripe along [turn, height] points, `half` wide to each side, lying on a round
 * surface: `at` gives a place on it, `r` its radius (how long a turn is there).
 */
function stripe(pts: [number, number][], half: number, r: number, at: (th: number, y: number) => THREE.Vector3, closed = false, fine = 4): THREE.BufferGeometry {
  const n = pts.length;
  // (closed: the last point leads on to the first one, a whole turn on)
  const point = (i: number): [number, number] => (closed ? [pts[(i + n) % n][0] * r + Math.floor(i / n) * Math.PI * 2 * r, pts[(i + n) % n][1]] : [pts[i][0] * r, pts[i][1]]);
  const dir = (i: number): [number, number] => {
    const [ax, ay] = point(i);
    const [bx, by] = point(i + 1);
    const l = Math.hypot(bx - ax, by - ay) || 1;
    return [(bx - ax) / l, (by - ay) / l];
  };
  // the way across at each point: halfway between those of the two pieces that meet there
  const across = Array.from({ length: n + (closed ? 1 : 0) }, (_, i): [number, number] => {
    const a = dir(closed ? i - 1 : Math.max(0, i - 1));
    const b = dir(closed ? i : Math.min(n - 2, i));
    const k = half / Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1]);
    return [-(a[1] + b[1]) * k, (a[0] + b[0]) * k];
  });
  const last = across.length - 1;
  return surf(last * fine, 1, (u, v) => {
    const i = Math.min(last - 1, Math.floor(u * last + 1e-6));
    const t = u * last - i;
    const side = v * 2 - 1;
    const [ax, ay] = point(i);
    const [bx, by] = point(i + 1);
    const x = ax + (bx - ax) * t + (across[i][0] + (across[i + 1][0] - across[i][0]) * t) * side;
    const y = ay + (by - ay) * t + (across[i][1] + (across[i + 1][1] - across[i][1]) * t) * side;
    return at(x / r, y);
  }, false);
}

/** where an arm hangs at rest (s: 1 the character's left, -1 the right), its own space having it straight down from the shoulder */
const armAt = (s: number) => new THREE.Matrix4().makeRotationZ(s * ARM_TILT).setPosition(s * ARM_X, SHOULDER, 0);

/** boots: how high they go, wide: at their top (their sole, their cuff; null: something else covers their top); paws: the colour of the toes */
interface Feet {
  shoe: string | THREE.Color;
  boots?: number;
  wide?: number;
  sole?: string | THREE.Color;
  cuff?: string | THREE.Color | null;
  paws?: string | THREE.Color;
}

/** what the clothes have in common: arms with sleeves and hands, legs and shoes */
class Tailor {
  readonly hand = new THREE.Vector3();
  constructor(readonly look: Look, readonly q: Quality, readonly list: Piece[]) {}
  c(c: string, k = 1) {
    const col = new THREE.Color(c);
    return k <= 1 ? col.multiplyScalar(k) : col.lerp(new THREE.Color('#ffffff'), k - 1);
  }
  add(geo: THREE.BufferGeometry, color: string | THREE.Color, bone: Piece['bone'] = 'torso', ink: Piece['ink'] = true) {
    this.list.push({ geo, color: typeof color === 'string' ? new THREE.Color(color) : color, bone, ink });
  }
  /** a body turned from its profile */
  body(prof: [number, number][], color: string | THREE.Color, bone: Piece['bone'] = 'torso') {
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), Math.round(this.q.ring * 1.3));
    g.scale(1, 1, FLAT);
    this.add(lined(g, { round: 'axis' }), color, bone);
  }
  /** a ring round the body at height y */
  ring(y: number, thick: number, color: string | THREE.Color, prof?: [number, number][], out = 0, bone: Piece['bone'] = 'torso', flat = 1) {
    const g = new THREE.TorusGeometry(torsoR(y, prof) + out, thick, 8, Math.round(this.q.ring * 1.4));
    g.rotateX(Math.PI / 2);
    g.scale(1, flat, FLAT);
    g.translate(0, y, 0);
    this.add(g, color, bone, { round: thick });
  }
  /** a line drawn on the body through [turn, height] points, `half` wide to each side */
  line(pts: [number, number][], half: number, color: string | THREE.Color, prof?: [number, number][], closed = false, out = ON, bone: Piece['bone'] = 'torso') {
    const r = torsoR(pts.reduce((a, [, y]) => a + y, 0) / pts.length, prof);
    const long = Math.max(...pts.slice(1).map(([th, y], i) => Math.hypot((th - pts[i][0]) * r, y - pts[i][1])));
    this.add(stripe(pts, half, r, (th, y) => onTorso(th, y, out, prof), closed, Math.ceil(long / (this.q.ring > 20 ? 0.006 : 0.012))), color, bone, false);
  }
  /** a line all the way round the body at height y */
  belt(y: number, half: number, color: string | THREE.Color, prof?: [number, number][], out = ON, bone: Piece['bone'] = 'torso') {
    this.add(surf(Math.round(this.q.ring * 1.3), 2, (u, v) => onTorso(u * Math.PI * 2, y + (v * 2 - 1) * half, out, prof)), color, bone, false);
  }
  /** a round collar standing at the neck */
  collar(r: number, thick: number, color: string | THREE.Color, y = 0.475) {
    const g = new THREE.TorusGeometry(r, thick, 10, this.q.ring);
    g.rotateX(Math.PI / 2);
    g.scale(1, 1, 0.9);
    g.translate(0, y, -0.012);
    this.add(lined(g, { round: thick }), color, 2);
  }
  /** a hood lying on the back, `ears`: with an animal's ears on it (their colour, and that of their inside); laden: folded away behind the neck, above a backpack */
  hood(color: string | THREE.Color, inside: string | THREE.Color, laden: boolean, ears?: [string | THREE.Color, string | THREE.Color]) {
    const q = this.q;
    const n = Math.round(q.ring * 1.2);
    if (laden) {
      const roll: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12 - 0.5) * 2.5;
        roll.push(new THREE.Vector3(Math.sin(a) * 0.106, 0.463 + 0.012 * (1 - Math.cos(a)), -0.018 - Math.cos(a) * 0.09));
      }
      const c = new THREE.CatmullRomCurve3(roll);
      const thick = (v: number) => 0.004 + 0.0165 * Math.sqrt(Math.sin(Math.PI * Math.min(1, Math.max(0, v))));
      this.add(lined(surf(14, 30, (u, v) => {
        const p = c.getPoint(v);
        const T = c.getTangent(v);
        const X = new THREE.Vector3(0, 1, 0).addScaledVector(T, -T.y).normalize();
        const N = new THREE.Vector3().crossVectors(T, X);
        const r = v === 0 || v === 1 ? 0 : thick(v);
        return p.addScaledVector(X, Math.cos(u * Math.PI * 2) * r).addScaledVector(N, Math.sin(u * Math.PI * 2) * r);
      }), { round: 0.018 }), color, 2);
      return;
    }
    // an open bag: its rim round the back of the neck, hanging down behind (close to the back, so its line is as deep as its middle)
    this.add(surf(n, 10, (u, v) => {
      const a = -u * Math.PI * 2;
      const k = Math.sin(((1 - v) * 0.92 + 0.08) * Math.PI * 0.5);
      const deep = 1 - v;
      return new THREE.Vector3(Math.sin(a) * 0.108 * k, 0.472 - 0.085 * v ** 0.8 + (Math.cos(a) > 0 ? 0.012 : -0.012) * deep * Math.abs(Math.cos(a)), -0.092 - 0.05 * v ** 0.7 + Math.cos(a) * 0.058 * k);
    }), color, 2, { round: 0.03, back: -0.008, lies: [0, 0, -1] });
    const rim: THREE.Vector3[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      rim.push(new THREE.Vector3(Math.sin(a) * 0.106, 0.474 + 0.012 * Math.cos(a), -0.092 + Math.cos(a) * 0.056));
    }
    this.add(lined(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 48, 0.0145, 8, true), { round: 0.0145 }), color, 2);
    this.add(new THREE.CircleGeometry(1, 20).scale(0.1, 0.052, 1).rotateX(-Math.PI / 2).translate(0, 0.47, -0.092), inside, 2, false);
    if (ears) for (const s of [-1, 1]) {
      const put = (g: THREE.BufferGeometry) => g.rotateX(-2.2).rotateY(s * 0.25).translate(s * 0.056, 0.426, -0.166);
      this.add(put(new THREE.ConeGeometry(0.034, 0.062, 18, 4).scale(1, 1, 0.55)), ears[0], 2, { round: 0.015, back: 0 });
      this.add(put(surf(6, 8, (u, v) => {
        const a = (u * 2 - 1) * 0.95 * Math.sqrt(1 - v);
        const t = 0.06 + v * 0.7;
        const r = (1 - t) * 0.034 + ON * 1.5;
        return new THREE.Vector3(Math.sin(a) * r, (t - 0.5) * 0.062, Math.cos(a) * r * 0.55);
      }, false)), ears[1], 2, false);
    }
  }
  /** both arms: how thick the sleeve is, its colour, its cuff (cuffR thick, cuffIn wide); bare: a short sleeve over a bare arm; more: extra parts (in the arm's own space, hanging down) */
  arms(o: { sleeve: string | THREE.Color; r?: number; cuff?: string | THREE.Color; cuffR?: number; cuffIn?: number; short?: boolean; puff?: number; more?: (put: (g: THREE.BufferGeometry, color: string | THREE.Color, ink?: Piece['ink']) => void, s: number) => void }) {
    const q = this.q;
    for (const s of [-1, 1]) {
      const bone = s > 0 ? 6 : 7;
      const m = armAt(s);
      const put = (g: THREE.BufferGeometry, color: string | THREE.Color, ink: Piece['ink'] = true) => this.add(g.applyMatrix4(m), color, bone, ink);
      const r = o.r ?? 0.044;
      const sleeve = new THREE.CapsuleGeometry(r, o.short ? 0.03 : 0.12 - (r - 0.044), 5, q.limb);
      sleeve.translate(0, o.short ? -0.04 : -0.08, 0);
      put(sleeve, o.sleeve, { round: r, ...ARM });
      if (o.puff) put(new THREE.SphereGeometry(o.puff, q.limb + 4, q.limb).scale(1, 0.95, 1).translate(0, -0.04, 0), o.sleeve, { round: 'ball', ...ARM });
      if (o.short) put(new THREE.CapsuleGeometry(0.036, 0.09, 5, q.limb).translate(0, -0.11, 0), this.look.skin, { round: 0.036, ...ARM });
      if (o.cuff) {
        const [ring, ink] = cuff(o.cuffIn ?? r - 0.003, o.cuffR ?? 0.012, q, m);
        put(ring, o.cuff, ink);
      }
      o.more?.(put, s);
    }
    this.hands(this.look.skin);
  }
  hands(color: string | THREE.Color) {
    const { limb } = this.q;
    for (const s of [-1, 1]) {
      const m = armAt(s);
      this.add(new THREE.SphereGeometry(0.046, limb, Math.round(limb * 0.75)).translate(0, -0.185, 0).applyMatrix4(m), color, s > 0 ? 6 : 7, { round: 'ball', ...ARM });
    }
    this.grip();
  }
  /** where the right hand holds a thing, from its shoulder joint */
  grip() {
    this.hand.set(0, -0.2, 0).applyMatrix4(armAt(-1)).sub(JOINTS[7]);
  }
  /** both legs: trousers, and shoes or tall boots */
  legs(o: { leg: string | THREE.Color; r?: number } & Feet) {
    for (const s of [-1, 1]) this.add(new THREE.CapsuleGeometry(o.r ?? 0.052, 0.09, 5, this.q.limb).translate(s * 0.064, 0.13, 0), o.leg, s > 0 ? 4 : 5, { round: o.r ?? 0.052 });
    this.feet(o);
  }
  /** shoes, tall boots or paws */
  feet(o: Feet) {
    const q = this.q;
    for (const s of [-1, 1]) {
      const bone = s > 0 ? 4 : 5;
      const k = o.boots ? 1.12 : o.paws ? 1.14 : 1;
      const shoe = new THREE.SphereGeometry(1, q.limb + 4, Math.round(q.limb * 0.8));
      shoe.scale(0.062 * k, 0.045 * k, 0.088 * k);
      shoe.translate(s * 0.066, 0.04 * k, 0.018);
      this.add(shoe, o.shoe, bone, { round: 'ball' });
      if (o.boots) {
        const h = o.boots;
        const shaft = new THREE.CylinderGeometry(o.wide ?? 0.0615, 0.058, h, q.limb + 6, 1);
        shaft.translate(s * 0.065, 0.04 + h / 2, -0.004);
        this.add(shaft, o.shoe, bone, { round: 'axis', crease: 0.6 });
        if (o.cuff !== null) this.add(new THREE.TorusGeometry(0.0615, 0.0075, 8, Math.round(q.ring * 0.7)).rotateX(Math.PI / 2).translate(s * 0.065, 0.04 + h, -0.004), o.cuff ?? o.shoe, bone, !!o.cuff && { round: 0.0075 });
        if (o.sole) this.add(new THREE.CylinderGeometry(1, 1, 0.017, q.limb + 6).scale(0.067, 1, 0.095).translate(s * 0.066, 0.0085, 0.018), o.sole, bone);
      }
      if (o.paws) for (const d of [-0.026, 0, 0.026]) this.add(new THREE.SphereGeometry(0.0135, 8, 6).translate(s * 0.066 + d, 0.03, 0.105 - Math.abs(d) * 0.35), o.paws, bone, false);
    }
  }
  /** shoes like biscuits: a sole of icing, and a wave of it over the toes */
  iced(shoe: string | THREE.Color, icing: string | THREE.Color) {
    const fine = this.q.ring > 20;
    this.feet({ shoe });
    for (const s of [-1, 1]) {
      const bone = s > 0 ? 4 : 5;
      const x = s * 0.066;
      this.add(new THREE.CylinderGeometry(1, 1, 0.013, this.q.limb + 8).scale(0.0625, 1, 0.0885).translate(x, 0.0065, 0.018), icing, bone);
      const way = Array.from({ length: 33 }, (_, i) => {
        const a = (i / 16 - 1) * 1.7;
        const up = 0.0165 + 0.0052 * Math.cos(a * 4.6);
        const w = Math.sqrt(1 - (up / 0.045) ** 2);
        return new THREE.Vector3(x + Math.sin(a) * 0.062 * w, 0.04 + up, 0.018 + Math.cos(a) * 0.088 * w);
      });
      this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(way), fine ? 48 : 24, 0.0054, fine ? 7 : 5), icing, bone, false);
    }
  }
  /** soft shoes whose long toes curl up, a bell on each tip, and a broad cuff over them that is cut to points */
  curled(shoe: string | THREE.Color, cuff: string | THREE.Color) {
    const fine = this.q.ring > 20;
    // along the shoe: how far forward its middle is, how high, half how wide and half how tall
    const way = [
      [-0.07, 0.034, 0, 0], [-0.066, 0.036, 0.026, 0.02], [-0.05, 0.039, 0.045, 0.033], [-0.018, 0.041, 0.06, 0.042], [0.018, 0.04, 0.065, 0.042], [0.052, 0.036, 0.058, 0.036],
      [0.082, 0.034, 0.044, 0.029], [0.106, 0.037, 0.03, 0.022], [0.124, 0.049, 0.0195, 0.0155], [0.131, 0.067, 0.0125, 0.0115], [0.126, 0.084, 0.0085, 0.0085], [0.115, 0.095, 0.005, 0.005],
    ];
    const at = new THREE.CatmullRomCurve3(way.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'catmullrom');
    const size = new THREE.CatmullRomCurve3(way.map(([, , a, b]) => new THREE.Vector3(a, b, 0)), false, 'catmullrom');
    for (const s of [-1, 1]) {
      const bone = s > 0 ? 4 : 5;
      const x = s * 0.066;
      this.add(surf(fine ? 22 : 12, fine ? 40 : 20, (u, v) => {
        const p = at.getPoint(v);
        const t = at.getTangent(v);
        const [w, h] = [Math.max(0, size.getPoint(v).x), Math.max(0, size.getPoint(v).y)];
        const a = u * Math.PI * 2;
        return new THREE.Vector3(x + Math.cos(a) * w, Math.max(0.001, p.y + Math.sin(a) * h * t.z), p.z - Math.sin(a) * h * t.y);
      }), shoe, bone, { round: 0.03 });
      this.add(new THREE.SphereGeometry(0.0155, fine ? 14 : 8, fine ? 10 : 6).translate(x, 0.101, 0.109), '#eab941', bone, { round: 'ball' });
      // (the cuff: up its inside, round its pointed edge, and up the outside to where the leg comes out)
      const n = 6;
      const cols = n * (fine ? 8 : 4);
      this.add(surf(cols, 8, (u, v) => {
        const a = u * Math.PI * 2;
        const tip = Math.abs(((u * n) % 1) - 0.5) * 2;
        const row = Math.round(v * 8);
        const up = Math.min(1, Math.max(0, (row - 2) / 4));
        const [r, y] = row === 0 ? [0.047, 0.097] : row === 8 ? [0.04, 0.105] : row === 7 ? [0.0525, 0.1045] : [(row === 1 ? 0.0655 : 0.069) - 0.0155 * up ** 0.7, 0.08 - 0.018 * tip + (0.021 + 0.018 * tip) * up];
        return new THREE.Vector3(s * 0.065 + Math.sin(a) * r, y, -0.002 + Math.cos(a) * r * 1.04);
      }), cuff, bone, { round: 'axis', crease: Infinity, rims: [{ start: cols * 2, count: cols, up: cols }] });
    }
  }
}

/** how each wardrobe outfit is made; returns the right hand's grip */
const CLOTHES: Partial<Record<Outfit, (look: Look, q: Quality, list: Piece[], laden: boolean) => THREE.Vector3>> = {
  sweater(look, q, list) {
    // a thick knitted jumper: a patterned yoke, a roll neck, ribbed hem and cuffs
    const t = new Tailor(look, q, list);
    const P = Math.PI * 2;
    const PROF: [number, number][] = [[0.001, 0.19], [0.13, 0.19], [0.15, 0.213], [0.155, 0.27], [0.147, 0.35], [0.133, 0.42], [0.104, 0.47], [0.058, 0.5], [0.001, 0.505]];
    t.body(PROF, look.top);
    const a = look.accent;
    const zig = (y: number, h: number, n: number): [number, number][] => Array.from({ length: n * 2 }, (_, i) => [(i / (n * 2)) * P, y + (i % 2 ? h : -h)]);
    const dots = (y: number, n: number, pts: [number, number][], turn = 0) => {
      for (let i = 0; i < n; i++) t.add(patch(pts, ((i + turn) / n) * P, y, ON, PROF), a, 'torso', false);
    };
    const dia: [number, number][] = [[0, -0.0125], [0.0095, 0], [0, 0.0125], [-0.0095, 0]];
    t.belt(0.348, 0.0034, a, PROF);
    dots(0.365, 24, box(0.0115, 0.0115, 0.002));
    t.line(zig(0.392, 0.0115, 15), 0.0042, a, PROF, true);
    dots(0.4235, 15, dia, 0.5);
    t.belt(0.443, 0.0034, a, PROF);
    t.line(zig(0.249, 0.0085, 18), 0.0036, a, PROF, true);
    t.belt(0.2315, 0.003, a, PROF);
    // the ribbed hem and roll neck
    const ribs = (r: number, y: number, thick: number, n: number, bone: Piece['bone'], z = 0) => surf(n * (q.ring > 20 ? 6 : 3), 12, (u, v) => {
      const th = u * P;
      const b = (v - 0.5) * P;
      const rr = r + (thick + 0.0022 * Math.cos(th * n) * Math.max(0, Math.cos(b))) * Math.cos(b);
      return new THREE.Vector3(Math.sin(th) * rr, y + Math.sin(b) * thick * 1.15, Math.cos(th) * rr * (bone === 2 ? 0.9 : FLAT) + z);
    });
    t.add(ribs(0.129, 0.2, 0.0215, 26, 'torso'), t.c(look.top, 0.9), 'torso', { round: 0.0215 });
    t.add(ribs(0.079, 0.477, 0.034, 20, 2, -0.012), t.c(look.top, 0.93), 2, { round: 0.034 });
    t.arms({
      sleeve: look.top, r: 0.048, cuff: t.c(look.top, 0.9), cuffR: 0.0145,
      more: (put) => {
        // (a little rounder than the sleeve under it, which has fewer sides)
        const at = (th: number, y: number) => new THREE.Vector3(Math.sin(th) * 0.0486, y, Math.cos(th) * 0.0486);
        const pts = Array.from({ length: 14 }, (_, i): [number, number] => [(i / 14) * P, -0.0695 + (i % 2 ? 0.008 : -0.008)]);
        for (const y of [-0.052, -0.087]) put(surf(q.limb * 2, 1, (u, v) => at(u * P, y + (v * 2 - 1) * 0.003)), a, false);
        put(stripe(pts, 0.003, 0.048, at, true, q.ring > 20 ? 4 : 2), a, false);
      },
    });
    t.legs({ leg: look.pants, shoe: look.shoes });
    return t.hand;
  },
  sailor(look, q, list) {
    // a striped seaman's top with a square collar and a knotted neckerchief
    const t = new Tailor(look, q, list);
    t.body(TORSO, look.top);
    const stripe = (y0: number, y1: number) => {
      const n = 3;
      const pr = Array.from({ length: n + 1 }, (_, i) => y0 + ((y1 - y0) * i) / n);
      const g = new THREE.LatheGeometry(pr.map((y) => new THREE.Vector2(torsoR(y) + 0.0007, y)), Math.round(q.ring * 1.3));
      g.scale(1, 1, FLAT);
      t.add(g, look.accent, 'torso', false);
    };
    for (let y = 0.214; y < 0.4; y += 0.034) stripe(y, y + 0.0155);
    // the collar: over the shoulders, a square flap behind, two points in front
    const bump = (x: number) => (Math.abs(x) < 1 ? 0.5 + 0.5 * Math.cos(x * Math.PI) : 0);
    const U = Math.round(q.ring * 2.4);
    /** the part of the collar between two shares of its length, from its edge (1) to the neck (0) */
    const col = (rows: number, from: number, to: number, lift: number) => surf(U, rows, (u, v) => {
      const th = u * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const side = Math.min(th, Math.PI * 2 - th);
      const back = Math.max(0, -c);
      // how far down it hangs from the neck: two round points in front with a notch between them, square behind
      const len = 0.052 + 0.073 * Math.min(1, back * 1.7) ** 2 + 0.06 * bump((side - 0.4) / 0.52) - 0.03 * bump(side / 0.3);
      const d = (from + (to - from) * v) * len;
      const y = 0.486 - d;
      const r = torsoR(Math.min(0.499, y)) + 0.0075 + lift + 0.004 * (d / len);
      const sq = back > 0.1 ? Math.min(1.12, 1 / Math.max(Math.abs(s), Math.abs(c) ** 0.8)) ** 0.4 : 1;
      return new THREE.Vector3(s * r * sq, y, c * r * FLAT * (back > 0 ? 1.04 : 1));
    });
    t.add(col(6, 1, 0, 0), look.accent, 2, { crease: Infinity, rims: [{ start: 0, count: U, up: U }] });
    // the white line along its edge
    t.add(col(2, 0.87, 0.76, ON), look.top, 2, false);
    const red = look.accent === '#e05a4f' ? '#f6cf55' : '#d9483f';
    t.add(new THREE.SphereGeometry(0.0155, 12, 10).scale(1.15, 0.9, 0.8).translate(0, 0.418, 0.113), red, 'torso', { round: 'ball' });
    for (const s of [-1, 1]) {
      const e = new THREE.Shape([[0.004, 0], [0.026, -0.03], [0.036, -0.074], [0.004, -0.058], [-0.004, -0.012]].map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry([e], { depth: 0.006, bevelEnabled: false });
      if (s < 0) g.rotateY(Math.PI).translate(0, 0, 0.006);
      t.add(g.rotateX(-0.13).translate(s * 0.003, 0.415, 0.1125), new THREE.Color(red).multiplyScalar(0.94), 'torso');
    }
    t.ring(0.2, 0.013, look.accent);
    t.arms({
      sleeve: look.top, cuff: look.accent, cuffR: 0.011,
      more: (put) => {
        for (const y of [-0.036, -0.068, -0.1]) put(new THREE.CylinderGeometry(0.0446, 0.0446, 0.0145, q.limb, 1, true).rotateY(-Math.PI / 2).translate(0, y, 0), look.accent, false);
      },
    });
    t.legs({ leg: look.pants, shoe: look.shoes });
    return t.hand;
  },
  raincoat(look, q, list, laden) {
    // a long rubber raincoat: buttons down the front, pocket flaps, its hood down behind, rubber boots
    const t = new Tailor(look, q, list);
    const PROF: [number, number][] = [[0.13, 0.126], [0.178, 0.122], [0.183, 0.132], [0.172, 0.2], [0.161, 0.27], [0.148, 0.35], [0.133, 0.42], [0.104, 0.47], [0.056, 0.502], [0.001, 0.507]];
    t.body(PROF, look.top, 'skirt');
    const dark = t.c(look.top, 0.8);
    // the front edge, laid over to one side, and the seams
    t.add(surf(4, 24, (u, v) => onTorso(-0.05 + u * 0.27, 0.133 + v * 0.325, ON, PROF), false), t.c(look.top, 0.94), 'skirt', false);
    t.line(Array.from({ length: 12 }, (_, i) => [0.225, 0.133 + (i / 11) * 0.325]), 0.0024, dark, PROF, false, ON * 2, 'skirt');
    t.belt(0.139, 0.0026, dark, PROF, ON, 'skirt');
    for (const y of [0.43, 0.36, 0.29, 0.22]) {
      const p = onTorso(0.09, y, 0.0045, PROF);
      t.add(new THREE.CylinderGeometry(0.0125, 0.0135, 0.007, 18).rotateX(Math.PI / 2).rotateY(0.09).translate(p.x, p.y, p.z), look.accent, 'skirt', TRIM);
    }
    for (const s of [-1, 1]) t.add(patch(box(0.064, 0.022, 0.006), s * 0.78, 0.255, ON, PROF), dark, 'skirt', false);
    t.collar(0.09, 0.027, t.c(look.top, 0.94), 0.478);
    t.hood(look.top, dark, laden);
    t.arms({ sleeve: look.top, r: 0.0495, cuff: dark, cuffR: 0.0125 });
    t.legs({ leg: look.pants, shoe: look.shoes, boots: 0.092, sole: t.c(look.shoes, 0.62) });
    return t.hand;
  },
  waders(look, q, list) {
    // a fisherman's chest waders over a jumper: bib, braces with buckles, a pocket with a fish, big boots
    const t = new Tailor(look, q, list);
    t.body(TORSO, look.top);
    t.collar(0.082, 0.024, t.c(look.top, 0.9), 0.478);
    const PROF: [number, number][] = TORSO.map(([r, y]) => [r < 0.01 ? r : r + 0.0085, y]);
    const top = (th: number) => 0.352 + 0.052 * smooth(0.95, 0.5, Math.abs(th)) - 0.006 * smooth(2, 3, Math.abs(th));
    const n = Math.round(q.ring * 1.8);
    t.add(surf(n, 14, (u, v) => {
      const th = u * Math.PI * 2 > Math.PI ? u * Math.PI * 2 - Math.PI * 2 : u * Math.PI * 2;
      return onTorso(th, 0.189 + v * (top(th) - 0.189), 0, PROF);
    }), look.pants);
    const edge: THREE.Vector3[] = [];
    for (let i = 0; i < 40; i++) {
      const th = (i / 40) * Math.PI * 2;
      const a = th > Math.PI ? th - Math.PI * 2 : th;
      edge.push(onTorso(a, top(a), -0.001, PROF));
    }
    t.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 100, 0.0062, 6, true), t.c(look.pants, 0.78), 'torso', TRIM);
    t.add(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.137, 0.022, 0.137 * FLAT).translate(0, 0.19, 0), look.pants, 'torso', TRIM);
    // braces up to the collar, in front and behind
    for (const s of [-1, 1]) {
      for (const way of [[[0.42, 0.398], [0.5, 0.44], [0.6, 0.485]], [[Math.PI - 0.25, 0.35], [Math.PI - 0.42, 0.44], [Math.PI - 0.55, 0.485]]]) {
        t.line(way.map(([th, y]): [number, number] => [s * th, y]), 0.0125, t.c(look.pants, 0.78), undefined, false, ON * 1.5, 2);
      }
      const b = onTorso(s * 0.43, 0.392, 0.0165);
      t.add(new THREE.BoxGeometry(0.031, 0.021, 0.008).rotateY(s * 0.4).translate(b.x, b.y, b.z), '#e6b740', 'torso');
    }
    // the chest pocket with a little fish on it
    t.add(patch(box(0.105, 0.066, 0.012), 0, 0.33, ON, PROF), t.c(look.pants, 0.88), 'torso', false);
    const fish: [number, number][] = [[0.026, 0], [0.012, 0.0115], [-0.008, 0.0085], [-0.017, 0.002], [-0.029, 0.0125], [-0.0265, 0], [-0.029, -0.0125], [-0.017, -0.002], [-0.008, -0.0085], [0.012, -0.0115]];
    t.add(patch(fish, 0, 0.33, ON * 2, PROF), look.accent, 'torso', false);
    t.add(patch(oval(0.0022, 0.0022, 8), 0.115, 0.3325, ON * 3, PROF), '#2b2b30', 'torso', false);
    t.arms({ sleeve: look.top, cuff: t.c(look.top, 0.9), cuffR: 0.013 });
    t.legs({ leg: look.pants, shoe: look.shoes, r: 0.059, boots: 0.1, sole: t.c(look.shoes, 0.6), cuff: t.c(look.shoes, 0.75) });
    return t.hand;
  },
  festive(look, q, list) {
    // a winter-feast coat: soft fleece round every edge, a wide belt with a gold buckle, tall boots
    const t = new Tailor(look, q, list);
    const PROF: [number, number][] = [[0.13, 0.166], [0.166, 0.163], [0.171, 0.172], [0.163, 0.23], [0.157, 0.28], [0.148, 0.35], [0.133, 0.42], [0.104, 0.47], [0.056, 0.502], [0.001, 0.507]];
    t.body(PROF, look.top, 'skirt');
    const wool = (pts: THREE.Vector3[], r: number, closed: boolean, bone: Piece['bone']) => {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), Math.max(16, pts.length * (q.ring > 20 ? 5 : 3)), r, q.ring > 20 ? 10 : 7, closed);
      const p = g.attributes.position;
      const nn = g.attributes.normal;
      const uv = g.attributes.uv;
      const waves = Math.round(pts.length * 1.5);
      for (let i = 0; i < p.count; i++) {
        const k = r * 0.13 * Math.sin(uv.getX(i) * Math.PI * 2 * waves) * Math.sin(uv.getY(i) * Math.PI * 6);
        p.setXYZ(i, p.getX(i) + nn.getX(i) * k, p.getY(i) + nn.getY(i) * k, p.getZ(i) + nn.getZ(i) * k);
      }
      g.computeVertexNormals();
      const smoothOne = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), Math.max(16, pts.length * 2), r, 8, closed);
      t.add(g, look.accent, bone, closed ? { like: smoothOne, round: r } : { like: smoothOne, ...TRIM });
    };
    const round = (r: number, y: number, k: number, z = 0) => Array.from({ length: 24 }, (_, i) => new THREE.Vector3(Math.sin((i / 24) * Math.PI * 2) * r, y, Math.cos((i / 24) * Math.PI * 2) * r * k + z));
    wool(round(0.164, 0.176, FLAT), 0.0225, true, 'skirt');
    wool(round(0.088, 0.479, 0.9, -0.01), 0.034, true, 2);
    wool(Array.from({ length: 12 }, (_, i) => onTorso(0, 0.19 + (i / 11) * 0.265, 0.003, PROF)), 0.0165, false, 'skirt');
    // the belt
    const by = 0.283;
    t.add(surf(Math.round(q.ring * 1.4), 2, (u, v) => onTorso(u * Math.PI * 2, by - 0.0145 + v * 0.029, 0.0075 + (v === 0.5 ? 0.001 : 0), PROF)), '#2f2a2a', 'skirt');
    const p = onTorso(0, by, 0.0285, PROF);
    const o = new THREE.Shape([[-0.031, -0.0235], [0.031, -0.0235], [0.031, 0.0235], [-0.031, 0.0235]].map(([x, y]) => new THREE.Vector2(x, y)));
    o.holes.push(new THREE.Path([[-0.0185, -0.012], [-0.0185, 0.012], [0.0185, 0.012], [0.0185, -0.012]].map(([x, y]) => new THREE.Vector2(x, y))));
    t.add(new THREE.ExtrudeGeometry([o], { depth: 0.007, bevelEnabled: false }).translate(p.x, p.y, p.z - 0.005), '#e6b740', 'skirt');
    t.add(new THREE.BoxGeometry(0.044, 0.03, 0.004).translate(p.x, p.y, p.z - 0.005), '#2f2a2a', 'skirt', false);
    t.arms({ sleeve: look.top, r: 0.0485, cuff: look.accent, cuffR: 0.0195, cuffIn: 0.041 });
    t.legs({ leg: look.pants, shoe: look.shoes, r: 0.055, boots: 0.074, sole: t.c(look.shoes, 0.6), cuff: look.accent });
    return t.hand;
  },
  vest(look, q, list) {
    // a life vest over a jumper: puffed foam, two belts with clips, pale strips on the shoulders
    const t = new Tailor(look, q, list);
    t.body(TORSO, look.top);
    t.collar(0.08, 0.022, t.c(look.top, 0.9), 0.48);
    t.ring(0.2, 0.0135, t.c(look.top, 0.9));
    const puff = (y: number) => 0.0155 + 0.0095 * Math.abs(Math.sin(((y - 0.226) / 0.0535) * Math.PI)) ** 0.6;
    const PROF: [number, number][] = Array.from({ length: 31 }, (_, i) => {
      const y = 0.226 + (i / 30) * 0.2425;
      const end = Math.min(1, Math.min(i, 30 - i) / 2);
      return [torsoR(y) + 0.003 + puff(y) * Math.sqrt(end), y] as [number, number];
    });
    /** on the vest: thin under the arms (they hang clear of it), open a little down the front */
    const on = (th: number, y: number, out: number) => {
      const a = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
      return onTorso(th, y, out - 0.8 * puff(y) * smooth(0.75, 0.35, Math.abs(a - Math.PI / 2)) - 0.012 * smooth(0.1, 0.02, a), PROF);
    };
    const n = Math.round(q.ring * 2.2);
    t.add(surf(n, q.ring > 20 ? 30 : 15, (u, v) => on(u * Math.PI * 2, 0.226 + v * 0.2425, 0)), look.accent);
    t.line(Array.from({ length: 24 }, (_, i) => [0, 0.232 + (i / 23) * 0.225]), 0.0042, '#3b3b40', PROF, false, -0.0085);
    for (const y of [0.279, 0.386]) {
      t.add(surf(n, 2, (u, v) => on(u * Math.PI * 2, y - 0.0085 + v * 0.017, 0.0065)), '#3b3b40', 'torso', false);
      const p = onTorso(0, y, 0.0125, PROF);
      t.add(new THREE.BoxGeometry(0.036, 0.025, 0.01).translate(p.x, p.y, p.z), '#f4f0e6', 'torso');
      t.add(new THREE.BoxGeometry(0.017, 0.013, 0.006).translate(p.x, p.y, p.z + 0.006), '#3b3b40', 'torso', false);
    }
    const strip = (th: number, y: number, w: number, h: number) => t.add(surf(Math.ceil(w / 0.009), 10, (u, v) => {
      const yy = y + (v - 0.5) * h;
      return on(th + ((u - 0.5) * w) / torsoR(yy, PROF), yy, ON * 1.5);
    }, false), '#f7f4ea', 'torso', false);
    for (const s of [-1, 1]) for (const th of [s * 0.62, Math.PI + s * 0.62]) strip(th, 0.425, 0.036, 0.026);
    strip(Math.PI, 0.333, 0.13, 0.03);
    t.arms({ sleeve: look.top, cuff: t.c(look.top, 0.9), cuffR: 0.0125 });
    t.legs({ leg: look.pants, shoe: look.shoes });
    return t.hand;
  },
  folk(look, q, list) {
    // an island feast dress: a laced bodice, a white blouse with full sleeves, a pleated skirt with a patterned hem, an apron
    const t = new Tailor(look, q, list);
    const P = Math.PI * 2;
    const cream = '#fbf4e6';
    t.body(TORSO, look.top);
    // the blouse at the neck
    t.add(surf(Math.round(q.ring * 1.3), 5, (u, v) => onTorso(u * P, 0.428 + 0.03 * Math.max(0, -Math.cos(u * P)) - 0.018 * Math.max(0, Math.cos(u * P)) ** 4 + v * 0.066, 0.0035)), cream, 'torso', TRIM);
    t.collar(0.07, 0.026, cream, 0.486);
    const pleats = 22;
    const skirt = (u: number, y: number, out = 0) => {
      const th = u * P;
      const d = Math.max(0, 0.298 - y) / 0.2;
      const r = 0.142 + 0.062 * d ** 0.85 + 0.006 * d * Math.cos(th * pleats) + out;
      return new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r * (FLAT + 0.06 * d));
    };
    const n = pleats * (q.ring > 20 ? 6 : 4);
    t.add(surf(n, 10, (u, v) => skirt(u, 0.098 + v * 0.2)), look.top, 'skirt');
    t.add(surf(40, 2, (u, v) => skirt(-u, 0.1).multiply(new THREE.Vector3(1 - v * 0.55, 1, 1 - v * 0.55))), t.c(look.top, 0.6), 'skirt', false);
    // the hem: a broad band, a line and a zigzag
    t.add(surf(n, 2, (u, v) => skirt(u, 0.1 + v * 0.021, ON)), look.accent, 'skirt', false);
    const line = (y: number, r: number, zig = 0, k = 22) => {
      const pts = Array.from({ length: k * 2 }, (_, i): [number, number] => [(i / (k * 2)) * P, y + (i % 2 ? zig : -zig)]);
      t.add(stripe(pts, r, 0.19, (th, h) => skirt(th / P, h, ON * 1.5), true, q.ring > 20 ? 6 : 3), look.accent, 'skirt', false);
    };
    line(0.1435, 0.0035, 0.0075);
    line(0.131, 0.0024);
    // the apron
    t.add(surf(14, 10, (u, v) => skirt(((u * 2 - 1) * (0.105 - 0.012 * v)) , 0.128 + v * 0.17, 0.0075), false), cream, 'skirt');
    for (const y of [0.146, 0.158]) t.add(surf(14, 1, (u, v) => skirt((u * 2 - 1) * 0.1, y + v * 0.0052, 0.0075 + ON), false), look.accent, 'skirt', false);
    // the waistband and the lacing
    t.ring(0.3, 0.0105, look.accent, undefined, 0.004, 'torso', 1.3);
    for (let i = 0; i < 3; i++) {
      const y = 0.332 + i * 0.027;
      t.line([[-0.2, y], [0.2, y + 0.018]], 0.0028, look.accent);
      t.line([[0.2, y], [-0.2, y + 0.018]], 0.0028, look.accent, undefined, false, ON * 1.5);
    }
    t.arms({ sleeve: cream, r: 0.043, puff: 0.06, cuff: look.accent, cuffR: 0.0095 });
    t.legs({ leg: look.pants, shoe: look.shoes, r: 0.046 });
    return t.hand;
  },
  onesie(look, q, list, laden) {
    // an animal's pyjamas: soft and round, a pale tummy, paws, a tail, and a hood with ears lying on the back
    const t = new Tailor(look, q, list);
    const PROF: [number, number][] = [[0.001, 0.172], [0.12, 0.174], [0.156, 0.2], [0.168, 0.25], [0.163, 0.32], [0.148, 0.39], [0.128, 0.44], [0.1, 0.475], [0.055, 0.503], [0.001, 0.508]];
    t.body(PROF, look.top);
    t.add(patch(oval(0.098, 0.106, 32), 0, 0.312, ON * 2, PROF, 12), look.accent, 'torso', false);
    t.collar(0.088, 0.027, look.top, 0.477);
    t.hood(look.top, t.c(look.top, 0.75), laden, [look.top, look.accent]);
    // the tail: narrow, full, then a pale tip (under a backpack it hangs, and curls up to one side below it)
    const pts = laden
      ? [[0, 0.2, -0.1], [0.012, 0.158, -0.158], [0.05, 0.128, -0.2], [0.115, 0.122, -0.205], [0.168, 0.175, -0.195]]
      : [[0, 0.235, -0.12], [0, 0.215, -0.185], [0.01, 0.235, -0.25], [0.018, 0.3, -0.285], [0.012, 0.36, -0.28]];
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    // (its rings are laid out from a direction it never points along)
    const ref = laden ? new THREE.Vector3(0, 0.96, -0.28) : new THREE.Vector3(1, 0, 0);
    const rad = (v: number) => 0.022 + 0.034 * Math.sin(Math.PI * Math.min(1, v * 0.94 + 0.02)) ** 1.1 - 0.021 * smooth(0.86, 1, v);
    const tube = (v0: number, v1: number) => surf(16, 14, (u, v) => {
      const k = v0 + v * (v1 - v0);
      const p = c.getPoint(k);
      const T = c.getTangent(k);
      const X = ref.clone().addScaledVector(T, -T.dot(ref)).normalize();
      const N = new THREE.Vector3().crossVectors(T, X);
      const r = rad(k) * (k > 0.97 ? Math.sqrt(Math.max(0, 1 - ((k - 0.97) / 0.03) ** 2)) : 1);
      return p.addScaledVector(X, Math.cos(u * Math.PI * 2) * r).addScaledVector(N, Math.sin(u * Math.PI * 2) * r);
    });
    t.add(tube(0, 0.7), look.top, 1, { like: tube(0, 1) });
    t.add(tube(0.7, 1), look.accent, 1, false);
    t.arms({ sleeve: look.top, r: 0.052, cuff: t.c(look.top, 0.88), cuffR: 0.0125 });
    t.legs({ leg: look.pants, shoe: look.pants, r: 0.06, paws: look.shoes });
    return t.hand;
  },
  santa: suit('festive', (t, look) => {
    t.hands(look.accent);
    t.feet({ shoe: look.shoes, boots: 0.074, wide: 0.055, sole: t.c(look.shoes, 0.6), cuff: null });
  }),
  elf: suit('festive', (t, look) => {
    t.hands(look.accent);
    t.curled(look.shoes, look.accent);
  }),
  snowman: suit('sweater', (t, look) => {
    t.hands(look.shoes);
    t.feet({ shoe: look.shoes, boots: 0.068, wide: 0.053, sole: t.c(look.shoes, 0.7), cuff: null });
  }),
  gingerbread: suit('sweater', (t, look) => {
    t.hands(look.shoes);
    t.iced(look.shoes, look.accent);
  }),
  soldier: suit('sailor', (t, look) => {
    t.hands(WHITE);
    t.feet({ shoe: look.shoes, boots: 0.062, wide: 0.055, sole: t.c(look.shoes, 0.6), cuff: null });
  }),
  viking: suit('sweater', (t, look) => {
    t.hands(look.shoes);
    t.feet({ shoe: look.shoes, boots: 0.068, wide: 0.053, sole: t.c(look.shoes, 0.65), cuff: null });
  }),
};

/**
 * Clothes that are a model of their own (suitmodel.ts): the coat, the sleeves and the trouser legs come out of its
 * file, and with the painted costumes the hands and the shoes too; `more` adds what is not in it, and so does
 * suitextras.ts (tails, wings, a cape). Until the file has come they are made like `stand`.
 */
function suit(stand: Outfit, more?: (t: Tailor, look: Look) => void) {
  return (look: Look, q: Quality, list: Piece[], laden: boolean): THREE.Vector3 => {
    const parts = suitParts(look.outfit);
    if (!parts) return CLOTHES[stand]!(look, q, list, laden);
    const t = new Tailor(look, q, list);
    for (const { part, side, geo, sheet } of parts) {
      const left = side > 0 ? 0 : 1;
      const [bone, ink]: [Piece['bone'], InkOpts] =
        part === 'coat' ? ['skirt', { ...(sheet ? { like: sheet, border: sheet, full: true } : { round: 'axis' }), even: 4, crease: Infinity }]
        : part === 'arm' ? [6 + left, { round: 0.048, even: 2, like: sheet, ...ARM }]
        : part === 'hand' ? [6 + left, { round: 'ball', ...ARM }]
        : part === 'foot' ? [4 + left, { round: 'axis', even: 2, crease: Infinity }]
        : [4 + left, { round: 0.058, even: 2, like: sheet }];
      list.push({ geo, color: null, bone, ink, suit: true });
    }
    list.push(...suitExtras(look.outfit, { colors: suitColors(look.outfit, [look.top, look.accent, look.pants, look.shoes]), laden, fine: q === Q.high, parts }));
    more?.(t, look);
    t.grip();
    return t.hand;
  };
}
/** the costumes that need nothing but their file */
const PAINTED = suit('sweater');
/** the look's clothes are such a model */
const isSuit = (look: Look) => !!WARDROBE[look.outfit]?.model;
const suitReady = (look: Look) => isSuit(look) && wearReady(`outfit_${look.outfit}`);
/** its picture in the look's colours */
const suitMap = (look: Look) => (isSuit(look) ? suitPicture(look.outfit, [look.top, look.accent, look.pants, look.shoes]) : null);

function pieces(look: Look, hat: boolean, q: Quality, laden = false): { list: Piece[]; hand: THREE.Vector3 } {
  const list: Piece[] = [];
  const C = (c: string, k = 1) => new THREE.Color(c).multiplyScalar(k);
  const skin = C(look.skin);
  const top = C(look.top);
  const accent = C(look.accent);
  const overalls = look.outfit === 'overalls';
  const tee = look.outfit === 'tee';

  // head with the painted face, a little nose and ears
  const head = new THREE.SphereGeometry(1, q.headW, q.headH);
  head.scale(RX, RY, RZ);
  head.translate(0, HY, 0);
  // (its line is far enough back to stay behind the ears and the nose)
  list.push({ geo: head, color: null, bone: 3, ink: { round: 'ball', back: 0.045 }, face: true });
  const nose = new THREE.SphereGeometry(0.019, 10, 8);
  nose.scale(1.1, 0.9, 0.8);
  nose.translate(0, HY - 0.035, RZ * 0.985);
  // (a line only from the side, where it stands out from the face)
  list.push({ geo: nose, color: C(look.skin, 0.93), bone: 3, ink: { round: 'ball', back: 0.06 } });
  for (const s of [-1, 1]) {
    // (its middle lies on the skin, so that from the side there is a line all the way round it; close up that runs
    // along its edges: from a hull there would be a row of dots where it goes into the head)
    const ear = new THREE.SphereGeometry(0.042, Math.round(q.headW * 0.6), Math.round(q.headH * 0.6));
    ear.scale(0.435, 1, 0.8);
    ear.translate(s * RX, HY - 0.025, -0.01);
    list.push({ geo: ear, color: skin, bone: 3, ink: q === Q.high ? { whole: true, like: outOfHead(ear) } : { round: 0.01, back: -0.002 } });
  }
  hairPieces(look, hat, q, list);

  const make = CLOTHES[look.outfit] ?? (isSuit(look) ? PAINTED : null);
  if (make) return { list, hand: make(look, q, list, laden) };

  // body and clothes
  const torso = new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), Math.round(q.ring * 1.1));
  torso.scale(1, 1, 0.84);
  list.push({ geo: torso, color: overalls ? accent : top, bone: 'torso', ink: { round: 'axis' } });
  if (overalls) {
    // bib and straps over a shirt (the shirt is the accent colour, the overalls the main one)
    const lower = new THREE.CylinderGeometry(0.149, 0.131, 0.07, Math.round(q.ring * 1.1));
    lower.scale(1, 1, 0.86);
    lower.translate(0, 0.225, 0);
    list.push({ geo: lower, color: top, bone: 'torso', ink: true });
    const front = new THREE.BoxGeometry(0.15, 0.13, 0.012);
    front.translate(0, 0.32, torsoFront(0.32) + 0.004);
    list.push({ geo: front, color: top, bone: 'torso', ink: true });
    for (const s of [-1, 1]) {
      for (const back of [false, true]) {
        const strap = new THREE.BoxGeometry(0.03, 0.15, 0.012);
        strap.rotateZ(s * (back ? -0.12 : 0.18));
        strap.translate(s * 0.06, 0.43, back ? -torsoFront(0.43) - 0.004 : torsoFront(0.43) + 0.004);
        list.push({ geo: strap, color: top, bone: 'torso', ink: false });
      }
      const btn = new THREE.SphereGeometry(0.011, 8, 6);
      btn.translate(s * 0.055, 0.375, torsoFront(0.375) + 0.012);
      list.push({ geo: btn, color: C('#f6cf55'), bone: 'torso', ink: false });
    }
  } else {
    // zip down the front, a hem band and a collar
    if (!tee) {
      const pts: THREE.Vector3[] = [];
      for (let y = 0.205; y <= 0.47; y += 0.02) pts.push(new THREE.Vector3(0, y, torsoFront(y) + 0.003));
      const zip = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.008, 8, false);
      // (shaded flatter than it is: the soft light on edges would be a thin pale line along it)
      const n = zip.attributes.normal;
      for (let i = 0; i < n.count; i++) n.setXYZ(i, ...new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i) + 1.6).normalize().toArray());
      list.push({ geo: zip, color: accent, bone: 'torso', ink: TRIM });
    }
    const hem = new THREE.TorusGeometry(0.134, 0.016, 8, Math.round(q.ring * 1.2));
    hem.rotateX(Math.PI / 2);
    hem.scale(1, 1, 0.84);
    hem.translate(0, 0.2, 0);
    list.push({ geo: hem, color: tee ? top : accent, bone: 'torso', ink: { round: 0.016 } });
    if (look.outfit === 'parka' || look.outfit === 'hoodie') {
      const thick = look.outfit === 'hoodie' ? 0.04 : 0.03;
      const collar = new THREE.TorusGeometry(0.088, thick, 10, q.ring);
      collar.rotateX(Math.PI / 2);
      collar.scale(1, 1, 0.9);
      collar.translate(0, 0.475, -0.012);
      list.push({ geo: collar, color: look.outfit === 'hoodie' ? top : C(look.top, 0.85), bone: 2, ink: { round: thick } });
    }
    if (look.outfit === 'hoodie') {
      // hood resting on the back, and a front pocket
      const hood = new THREE.SphereGeometry(0.11, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
      hood.scale(1.1, 0.75, 0.75);
      hood.rotateX(-1.9);
      hood.translate(0, 0.45, -0.115);
      list.push({ geo: hood, color: top, bone: 2, ink: true });
      const pocket = new THREE.BoxGeometry(0.15, 0.06, 0.012);
      pocket.translate(0, 0.27, torsoFront(0.27) + 0.004);
      list.push({ geo: pocket, color: C(look.top, 0.9), bone: 'torso', ink: true });
    }
  }

  // arms: sleeves and hands, hanging a little away from the body
  const hand = new THREE.Vector3();
  for (const s of [-1, 1]) {
    const bone = s > 0 ? 6 : 7;
    const m = armAt(s);
    const put = (g: THREE.BufferGeometry, color: THREE.Color, ink: Piece['ink']) => list.push({ geo: g.applyMatrix4(m), color, bone, ink });
    const sleeve = new THREE.CapsuleGeometry(0.044, tee ? 0.03 : 0.12, 5, q.limb);
    sleeve.translate(0, tee ? -0.04 : -0.08, 0);
    put(sleeve, overalls ? accent : top, { round: 0.044, ...ARM });
    if (tee) {
      const fore = new THREE.CapsuleGeometry(0.036, 0.09, 5, q.limb);
      fore.translate(0, -0.11, 0);
      put(fore, skin, { round: 0.036, ...ARM });
    } else {
      const [ring, ink] = cuff(0.04, 0.012, q, m);
      put(ring, accent, ink);
    }
    const h = new THREE.SphereGeometry(0.046, q.limb, Math.round(q.limb * 0.75));
    h.translate(0, -0.185, 0);
    put(h, skin, { round: 'ball', ...ARM });
    // the right hand's grip, from its shoulder joint
    if (s < 0) hand.set(0, -0.2, 0).applyMatrix4(m).sub(JOINTS[7]);
  }

  // legs and shoes
  for (const s of [-1, 1]) {
    const bone = s > 0 ? 4 : 5;
    const leg = new THREE.CapsuleGeometry(0.052, 0.09, 5, q.limb);
    leg.translate(s * 0.064, 0.13, 0);
    list.push({ geo: leg, color: C(look.pants), bone, ink: { round: 0.052 } });
    const shoe = new THREE.SphereGeometry(1, q.limb + 4, Math.round(q.limb * 0.8));
    shoe.scale(0.062, 0.045, 0.088);
    shoe.translate(s * 0.066, 0.04, 0.018);
    list.push({ geo: shoe, color: C(look.shoes), bone, ink: { round: 'ball' } });
  }
  return { list, hand };
}

/** The clothes of a look without the person in them, for their pictures in the wardrobe (map: what they are coloured by, if not by one colour). */
export function clothesPieces(lookIn: string | Look): { geo: THREE.BufferGeometry; color: THREE.Color; map: THREE.Texture | null; ink: boolean | InkOpts }[] {
  const look = toLook(lookIn);
  const skin = new THREE.Color(look.skin);
  const map = suitMap(look);
  return pieces(look, false, Q.low).list.flatMap((p) => (p.bone === 3 || (!p.color && !p.suit) || p.color?.equals(skin) ? [] : [{ geo: p.geo, color: p.color ?? WHITE, map: p.suit ? map : null, ink: p.ink }]));
}

/** How far out over the bare torso clothes reach at the back: by turn (PI is the back) and height, and on the whole. */
export interface Over {
  key: string;
  at(th: number, y: number): number;
  back: number;
}
const overs = new Map<string, Over>();
/** what straps and a bag have to lie on; of clothes that are a model only once that has come */
export function clothesOver(outfit: Look['outfit']): Over {
  const key = `${outfit}:${CLOTHES_WITH_MODEL.has(outfit) ? wearReady(`outfit_${outfit}`) : ''}`;
  let o = overs.get(key);
  if (o) return o;
  // the furthest out of them in small squares, a hood's roll and what is below the hips left out
  const [T0, T1, Y0, Y1, NT, NY] = [Math.PI - 1.75, Math.PI + 1.75, 0.2, 0.445, 44, 18], far = new Float32Array((NT + 1) * (NY + 1));
  for (const p of pieces({ ...DEFAULT_LOOK, outfit }, false, Q.low, HANGS_BEHIND.has(outfit)).list) {
    if ((p.bone !== 'torso' && p.bone !== 'skirt' && p.bone !== 1 && p.bone !== 2) || (!p.color && !p.suit)) continue;
    const at = p.geo.attributes.position, ix = p.geo.index, n = ix ? ix.count : at.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const c = [0, 1, 2].map((k) => {
        const i = ix ? ix.getX(t + k) : t + k, x = at.getX(i), z = at.getZ(i) / FLAT, a = Math.atan2(x, z);
        return [((a < 0 ? a + Math.PI * 2 : a) - T0) / (T1 - T0) * NT, ((at.getY(i) - Y0) / (Y1 - Y0)) * NY, Math.hypot(x, z)];
      });
      const [a, b, d] = c, det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-9 || Math.max(a[0], b[0], d[0]) - Math.min(a[0], b[0], d[0]) > NT) continue;
      for (let j = Math.max(0, Math.ceil(Math.min(a[1], b[1], d[1]))); j <= Math.min(NY, Math.max(a[1], b[1], d[1])); j++) for (let i = Math.max(0, Math.ceil(Math.min(a[0], b[0], d[0]))); i <= Math.min(NT, Math.max(a[0], b[0], d[0])); i++) {
        const u = ((i - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (j - a[1])) / det, v = ((b[0] - a[0]) * (j - a[1]) - (i - a[0]) * (b[1] - a[1])) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        const k = j * (NT + 1) + i;
        far[k] = Math.max(far[k], a[2] + (b[2] - a[2]) * u + (d[2] - a[2]) * v - torsoR(Y0 + (j / NY) * (Y1 - Y0)));
      }
    }
  }
  // (a tail is not lain on; and evened out, so that a strap does not follow every fold)
  const near = (f: Float32Array, how: (v: number[]) => number) => f.map((_, k) => {
    const i = k % (NT + 1), j = Math.floor(k / (NT + 1)), v: number[] = [];
    for (let y = Math.max(0, j - 1); y <= Math.min(NY, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(NT, i + 1); x++) v.push(f[y * (NT + 1) + x]);
    return how(v);
  });
  const field = near(near(far.map((v) => Math.min(0.045, v)), (v) => Math.max(...v)), (v) => v.reduce((p, q) => p + q, 0) / v.length);
  let [sum, count] = [0, 0];
  for (let j = 4; j <= NY - 2; j++) for (let i = NT / 2 - 7; i <= NT / 2 + 7; i++) sum += far[j * (NT + 1) + i], count++;
  o = {
    key,
    at(th, y) {
      const x = Math.min(NT - 1e-6, Math.max(0, ((th - T0) / (T1 - T0)) * NT)), z = Math.min(NY - 1e-6, Math.max(0, ((y - Y0) / (Y1 - Y0)) * NY)), i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, g = (a: number, b: number) => field[b * (NT + 1) + a];
      return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
    },
    back: Math.min(0.03, (sum / count) * FLAT),
  };
  overs.set(key, o);
  return o;
}

// ---------------------------------------------------------------- one skinned shape
interface Built {
  /** everything, in groups: clothes, skin and hair (vertex colours), the head (face texture), clothes that are a model (its picture) */
  geo: THREE.BufferGeometry;
  /** the parts that get an ink line */
  ink: THREE.BufferGeometry;
  hand: THREE.Vector3;
}

/** Tie a shape's corners to the bones that carry a piece. */
function toBones(g: THREE.BufferGeometry, bone: Piece['bone']) {
  const pos = g.attributes.position;
  const n = pos.count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    if (bone === 'torso') {
      // the waist bends between hips and spine
      const lower = smooth(CROTCH + 0.1, CROTCH + 0.02, pos.getY(i));
      si[i * 4] = 1;
      sw[i * 4] = lower;
      si[i * 4 + 1] = 2;
      sw[i * 4 + 1] = 1 - lower;
    } else if (bone === 'skirt') {
      // a skirt or a coat's tails: hangs from the hips, and below them each side goes along with its leg
      const y = pos.getY(i);
      const up = smooth(CROTCH + 0.05, CROTCH + 0.14, y);
      const leg = 0.55 * smooth(CROTCH + 0.01, CROTCH - 0.08, y);
      const left = smooth(-0.06, 0.06, pos.getX(i));
      si.set([1, 2, 4, 5], i * 4);
      sw.set([(1 - up) * (1 - leg), up * (1 - leg), leg * left, leg * (1 - left)], i * 4);
    } else {
      si[i * 4] = bone;
      sw[i * 4] = 1;
    }
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
}

function bake(list: Piece[]): Omit<Built, 'hand'> {
  const body: THREE.BufferGeometry[] = [];
  const face: THREE.BufferGeometry[] = [];
  const suit: THREE.BufferGeometry[] = [];
  const ink: THREE.BufferGeometry[] = [];
  for (const pc of list) {
    const g = pc.geo.index ? pc.geo : mergeVertices(pc.geo);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.color || pc.color) {
      const c = pc.color ?? WHITE;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    toBones(g, pc.bone);
    (pc.face ? face : pc.suit ? suit : body).push(g);
    if (pc.ink) {
      const l = inkLine(g, typeof pc.ink === 'object' ? { ...g.userData.ink, ...pc.ink } : undefined);
      toBones(l, pc.bone);
      ink.push(l);
    }
  }
  const geo = mergeGeometries([body, face, suit].filter((l) => l.length).map((l) => mergeGeometries(l)), true);
  const out = { geo, ink: mergeGeometries(ink) };
  for (const g of [out.geo, out.ink]) {
    g.computeBoundingSphere();
    // the limbs swing a little way out of the resting shape
    g.boundingSphere!.radius *= 1.35;
  }
  return out;
}

const drop = (b: Built) => {
  b.geo.dispose();
  b.ink.dispose();
};
/** made shapes: many light ones (players, the pictures of choices), a few fine ones (close-ups) */
const builtCache = { low: lru<Built>(48, drop), high: lru<Built>(14, drop) };

// the eyes and mouth are only painted on the face, so looks that differ only there share a shape
const shapeKey = (look: Look, hat: boolean, room: boolean, detail: Detail) => [look.skin, look.hair, look.hairColor, look.outfit, look.top, look.accent, look.pants, look.shoes, suitReady(look), hat, room, detail].join('|');

/** hat: its hair pressed flat; room: its clothes leave room for a backpack */
function built(look: Look, hat: boolean, room: boolean, detail: Detail): Built {
  const key = shapeKey(look, hat, room, detail);
  let b = builtCache[detail].get(key);
  if (!b) {
    const { list, hand } = pieces(look, hat, Q[detail], room);
    b = { ...bake(list), hand };
    builtCache[detail].set(key, b);
  }
  return b;
}

// ---------------------------------------------------------------- the rig
let ink: THREE.MeshBasicMaterial | null = null;

/** A look from a look code (a player's skin), or as given. */
export function toLook(look: string | Look): Look {
  if (typeof look !== 'string') return look;
  const p = decodeLook(look);
  return p ? lookOf(p) : DEFAULT_LOOK;
}

/** Whether a look's shape is made already, so a rig of it comes at once (a 'high' one takes a while to make). */
export function chibiReady(look: string | Look, detail: Detail): boolean {
  const l = toLook(look);
  return builtCache[detail].has(shapeKey(l, hatFlattens(l.hat), makesRoom(l), detail));
}

/** Make a look's shape (and face) ahead of time, so a rig of it later comes at once. */
export function warmChibi(lookIn: string | Look, detail: Detail) {
  const look = toLook(lookIn);
  built(look, hatFlattens(look.hat), makesRoom(look), detail);
  faceTexture(look, detail);
}

/**
 * The character as a rig, ready for animateRig: one skinned mesh (clothes and
 * hair in vertex colours, the head with its painted face) and its ink line.
 * `detail`: 'high' for close-ups, 'low' in the world.
 */
export function makeChibiRig(lookIn: string | Look, height: number, detail: Detail = 'low'): Rig {
  const look = toLook(lookIn);
  const own = hatFlattens(look.hat);
  let hat = own;
  let room = makesRoom(look);
  const b0 = built(look, hat, room, detail);
  const bones = JOINTS.map(() => new THREE.Bone());
  JOINTS.forEach((j, i) => {
    const p = PARENTS[i];
    bones[i].position.copy(p < 0 ? j : j.clone().sub(JOINTS[p]));
    if (p >= 0) bones[p].add(bones[i]);
  });
  const skeleton = new THREE.Skeleton(bones);
  const bodyMat = toon({ vertexColors: true }, 0.22);
  const faceMat = toon({ map: faceTexture(look, detail) }, 0.22);
  const suitMat = isSuit(look) ? toon({ map: suitMap(look) }, 0.22) : null;
  const mats = suitMat ? [bodyMat, faceMat, suitMat] : [bodyMat, faceMat];
  const body = new THREE.SkinnedMesh(b0.geo, mats);
  body.add(bones[0]);
  body.bind(skeleton);
  body.castShadow = true;
  ink ??= lineMat(0x3a2a22);
  const ol = new THREE.SkinnedMesh(b0.ink, ink);
  ol.bind(skeleton, body.bindMatrix);
  const group = new THREE.Group();
  group.add(body, ol);
  group.scale.setScalar(height);
  let shown = 'null:0';
  const fit = () => {
    const b = built(look, hat, room, detail);
    body.geometry = b.geo;
    ol.geometry = b.ink;
  };
  // (dressed again once its clothes have come)
  if (suitMat && !suitReady(look)) void loadWear(`outfit_${look.outfit}`).then((ok) => {
    if (!ok) return;
    suitMat.map = suitMap(look);
    suitMat.needsUpdate = true;
    fit();
  });
  return {
    kind: 'biped',
    root: group,
    body,
    mats,
    b: bones,
    restY: CROTCH,
    height,
    phase: Math.random() * 6,
    lean: 0,
    swing: 0,
    armLen: (SHOULDER - CROTCH) * 0.9,
    hand: b0.hand.clone(),
    chibi: {
      look,
      wearing(hatOn: boolean, packOn: boolean) {
        const flat = hatOn || own;
        const away = makesRoom(look, packOn || look.pack > 0);
        if (flat === hat && away === room) return;
        hat = flat;
        room = away;
        fit();
      },
      face(kind: string | null, t: number) {
        const expr = kind === 'hearts' || kind === 'cry' || kind === 'laugh' || kind === 'rage' ? kind : null;
        const frame = expr === 'cry' ? Math.floor(t * 5) % 3 : 0;
        const key = `${expr}:${frame}`;
        if (key === shown) return;
        shown = key;
        faceMat.map = faceTexture(look, detail, expr, frame);
      },
    },
  };
}

// The player character, made from parts (head, painted face, hair, body,
// clothes) so each can be changed on its own: hair style and colour, eyes,
// mouth, skin tone, clothes and their colours. Unit height: feet at y = 0,
// facing +z. Every part is tied to one bone of the usual biped rig (rig.ts),
// so all the animations the old characters had work unchanged.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CLOTH_COLORS, DEFAULT_LOOK as DEFAULT_PARTS, EYE_STYLES, HAIR_COLORS, HAIR_STYLES, MOUTH_STYLES, OUTFITS, SKIN_TONES, decodeLook, type LookParts } from '../../shared/data/looks';
import type { Rig } from './rig';
import { inkMat, toon } from './toon';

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
  };
}

export const DEFAULT_LOOK: Look = lookOf(DEFAULT_PARTS);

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
  high: { headW: 48, headH: 32, shellU: 256, shellV: 44, lip: 6, lockN: 14, lockR: 18, curl: 14, limb: 14, ring: 32, face: 1024 },
  low: { headW: 24, headH: 16, shellU: 84, shellV: 14, lip: 2, lockN: 6, lockR: 8, curl: 6, limb: 8, ring: 16, face: 512 },
};
type Quality = (typeof Q)['high'];

// ---------------------------------------------------------------- pieces
/** One part of the body: its shape, its colour (or its own vertex colours),
 * the bone that carries it ('torso' bends between hips and spine), and
 * whether it gets an ink line. The head carries the painted face. */
interface Piece {
  geo: THREE.BufferGeometry;
  color: THREE.Color | null;
  bone: number | 'torso';
  ink: boolean;
  face?: boolean;
}

// ---------------------------------------------------------------- face
/**
 * The face is painted on the head: eyes, eyebrows, mouth and cheeks (the front
 * of the head is u = 0.25). Drawn on a 1024 x 512 plan, scaled to the canvas.
 */
function paintFace(g: CanvasRenderingContext2D, look: Look, expr: Expression | null, frame: number) {
  g.fillStyle = look.skin;
  g.fillRect(0, 0, 1024, 512);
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

  if (!expr) {
    if (look.blush) blush(0.55);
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
 * one still on screen is simply uploaded again). Players, bots and the customize screen's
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
  const key = [look.skin, look.eyes, look.mouth, look.hairColor, look.eyeColor, look.blush, detail, expr, frame].join('|');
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
  range: number;
  /** turns the tips round the head */
  phase?: number;
  /** combs the tips to one side instead of straight down */
  slant?: boolean;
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
  /** a side parting at this turn round the head */
  part?: number;
}

function edgeAt(edge: [number, number][], th: number): number {
  for (let i = 1; i < edge.length; i++) {
    const [a, ya] = edge[i - 1];
    const [b, yb] = edge[i];
    if (th <= b) {
      const t = (th - a) / (b - a);
      return ya + (yb - ya) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t))));
    }
  }
  return edge[edge.length - 1][1];
}

function edgeHeight(o: ShellOpts, th: number): number {
  let b = edgeAt(o.edge, th);
  for (const l of o.locks ?? []) {
    const a = th * l.freq + (l.phase ?? 0);
    const x = (((a / Math.PI) % 1) + 1) % 1;
    // slanted: a long slope down to the tip, then a short one back up
    const f = l.slant ? (x < 0.72 ? x / 0.72 : (1 - x) / 0.28) : 1 - Math.abs(Math.sin(a));
    b -= l.amp * f ** 2 * smooth(l.range, l.range - 0.35, Math.abs(th));
  }
  return Math.min(0.96, Math.max(-0.96, b));
}

/** the head is a little taller under the hair on the crown */
const crownK = (y: number) => 1 + 0.05 * smooth(-0.1, 0.4, y);

/** A cap over the head, built from the crown down to the hair's edge so the
 * edge (and every pointed lock) is a clean line; the last rows roll in under
 * the hair to give it a rounded lip. */
function hairShell(o: ShellOpts, color: THREE.Color, q: Quality): THREE.BufferGeometry {
  const shine = color.clone().lerp(new THREE.Color('#fff6e6'), 0.3);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const push = (th: number, lat: number, r: number) => {
    const x = Math.sin(th) * Math.cos(lat);
    const y = Math.sin(lat);
    const z = Math.cos(th) * Math.cos(lat);
    pos.push(x * RX * r, HY + y * RY * r * crownK(y), z * RZ * r);
    // a soft light band across the top of the hair, a little darker underneath
    const wave = 0.015 * Math.sin(th * 9);
    const band = smooth(0.54 + wave, 0.61 + wave, y) * smooth(0.77 + wave, 0.7 + wave, y) * smooth(1.7, 0.7, Math.abs(th));
    c.copy(color).multiplyScalar(0.82 + 0.18 * smooth(-0.5, 0.5, y)).lerp(shine, band * 0.55);
    if (o.part !== undefined) c.multiplyScalar(1 - 0.4 * smooth(0.06, 0.015, Math.abs(th - o.part)) * smooth(0.3, 0.5, y) * smooth(0.95, 0.85, y));
    col.push(c.r, c.g, c.b);
  };
  const U = q.shellU;
  const V = q.shellV;
  push(0, Math.PI / 2, o.scale);
  const rows = V + q.lip;
  for (let k = 1; k <= rows; k++) {
    for (let j = 0; j < U; j++) {
      const th = -Math.PI + (j / U) * Math.PI * 2;
      const latE = Math.asin(edgeHeight(o, th));
      const s = Math.min(1, k / V);
      let lat = Math.PI / 2 - (Math.PI / 2 - latE) * s;
      const y = Math.sin(lat);
      const groove = (o.grooves ?? 0.006) * Math.sin(th * 14 + y * 3) * smooth(0.9, 0.2, y);
      const puff = (o.puff ?? 0) * smooth(0.5, -0.6, y);
      let r = 1 + (o.scale - 1) * (1 - (o.taper ?? 0.3) * smooth(0.5, 1, s)) + puff + groove;
      if (k > V) {
        const phi = ((k - V) / q.lip) * (Math.PI / 2);
        lat -= 0.008 * Math.sin(phi);
        r = 0.93 + (r - 0.93) * Math.cos(phi);
      }
      push(th, lat, r);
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
  return g;
}

/** a point on the head surface (unit-sphere direction), pushed out by k */
function onHead(dir: THREE.Vector3, k: number): THREE.Vector3 {
  const d = dir.clone().normalize();
  return new THREE.Vector3(d.x * RX * k, HY + d.y * RY * k * crownK(d.y), d.z * RZ * k);
}

/** paints a part in the hair colour: darker at its root, lighter towards the tip */
function tint(g: THREE.BufferGeometry, color: THREE.Color, along = true): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = along ? (p.getY(i) - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y) : 1;
    c.copy(color).multiplyScalar(0.84 + 0.16 * t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A soft pointed lock of hair: round at the root, curling to a tip. Built
 * along +y and curled by `curl` radians towards -z, then placed with its root
 * at `at`, pointing along `out` and curling towards `comb`. */
function lock(q: Quality, len: number, width: number, curl: number, at: THREE.Vector3, out: THREE.Vector3, comb: THREE.Vector3, flat = 0.7): THREE.BufferGeometry {
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= q.lockN; i++) {
    const t = i / q.lockN;
    prof.push(new THREE.Vector2(Math.max(0.0004, width * (1 - t) ** 0.85 * (1 + 0.3 * Math.sin(t * Math.PI))), t * len));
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

/**
 * The hair. Under a hat it is pressed flat: the cap sits close to the head and
 * whatever would poke through the hat (spikes, a bun, curls on top) is left off.
 */
function hairPieces(look: Look, hat: boolean, q: Quality, out: Piece[]) {
  const color = new THREE.Color(look.hairColor);
  const add = (geo: THREE.BufferGeometry, ink = true) => out.push({ geo, color: null, bone: 3, ink });
  const tie = new THREE.Color(look.accent);
  const P = Math.PI;
  const UP = new THREE.Vector3(0, 1, 0);
  // edges: front fringe, temples, above the ears, back
  const shortEdge: [number, number][] = [[-P, -0.5], [-2.3, -0.3], [-1.6, 0.1], [-1.15, 0.22], [-0.55, 0.42], [0, 0.4], [0.55, 0.36], [1.15, 0.2], [1.6, 0.1], [2.3, -0.3], [P, -0.5]];
  let shell: ShellOpts;
  switch (look.hair) {
    case 'swept':
      // long bangs combed across to one side
      shell = {
        edge: [[-P, -0.5], [-2.3, -0.3], [-1.6, 0.1], [-1.15, 0.32], [-0.75, 0.56], [-0.35, 0.46], [0.1, 0.3], [0.5, 0.14], [0.9, 0.04], [1.25, 0.04], [1.6, 0.06], [2.3, -0.3], [P, -0.5]],
        scale: 1.09,
        part: -0.75,
        locks: [{ amp: 0.17, freq: 2.8, range: 1.4, phase: 0.16, slant: true }, { amp: 0.05, freq: 5, range: P + 1 }],
      };
      break;
    case 'buzz':
      shell = { edge: [[-P, -0.45], [-1.6, 0.18], [-1.1, 0.4], [0, 0.55], [1.1, 0.4], [1.6, 0.18], [P, -0.45]], scale: 1.035, grooves: 0.002, taper: 0.1 };
      break;
    case 'bob':
      shell = {
        edge: [[-P, -0.78], [-2.2, -0.74], [-1.35, -0.62], [-1.02, -0.5], [-0.84, 0.24], [-0.4, 0.3], [0, 0.32], [0.4, 0.3], [0.84, 0.24], [1.02, -0.5], [1.35, -0.62], [2.2, -0.74], [P, -0.78]],
        scale: 1.1,
        puff: 0.07,
        locks: [{ amp: 0.08, freq: 5, range: 0.85 }, { amp: 0.035, freq: 4, range: P + 1, phase: 0.3 }],
      };
      break;
    case 'spiky': {
      shell = { edge: shortEdge, scale: 1.07, locks: [{ amp: 0.2, freq: 3.5, range: 1.45, phase: 0.2 }, { amp: 0.08, freq: 5, range: P + 1 }] };
      if (hat) break;
      // big soft spikes over the crown, swept up and back
      const BACK = new THREE.Vector3(0, 0, -1);
      const spikes: [number, number, number, number][] = [
        [-0.35, 0.8, 0.15, 0.8], [0.35, 0.8, 0.15, 0.8], [-1.1, 0.62, 0.14, 0.9], [1.1, 0.62, 0.14, 0.9],
        [-1.9, 0.5, 0.14, 0.9], [1.9, 0.5, 0.14, 0.9], [-2.6, 0.45, 0.13, 0.7], [2.6, 0.45, 0.13, 0.7], [P, 0.55, 0.13, 0.7], [0, 0.97, 0.15, 0.9],
      ];
      for (const [th, y, len, curl] of spikes) {
        const dir = dirAt(th, y);
        const o = dir.clone().addScaledVector(UP, 0.55).addScaledVector(BACK, 0.25);
        add(tint(lock(q, len, 0.078, curl, onHead(dir, 0.9), o, BACK.clone().addScaledVector(UP, 0.6), 0.62), color));
      }
      break;
    }
    case 'curly': {
      shell = { edge: shortEdge.map(([a, y]) => [a, y + 0.05] as [number, number]), scale: 1.03, taper: 0.1 };
      // round curls over the cap (a Fibonacci spiral spreads them evenly); under a hat only those below its edge
      const N = 90;
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 2;
        const dir = dirAt(i * 2.399963, y);
        const th = Math.atan2(dir.x, dir.z);
        if (y < edgeAt(shell.edge, th) + 0.12) continue;
        if (hat && y > 0.12 - 0.25 * Math.cos(th)) continue;
        const s = 0.052 + 0.012 * Math.sin(i * 7.1);
        const g = new THREE.SphereGeometry(s, q.curl, Math.max(5, Math.round(q.curl * 0.7)));
        const p = onHead(dir, 1.06);
        g.translate(p.x, p.y, p.z);
        add(tint(g, color.clone().multiplyScalar(0.92 + 0.08 * y), false));
      }
      break;
    }
    case 'ponytail':
    case 'bun': {
      const edge: [number, number][] = [[-P, -0.6], [-2.2, -0.45], [-1.6, 0.05], [-1.1, 0.2], [-0.5, 0.42], [0, 0.36], [0.5, 0.42], [1.1, 0.2], [1.6, 0.05], [2.2, -0.45], [P, -0.6]];
      shell = { edge, scale: 1.07, locks: [{ amp: 0.12, freq: 5, range: 1.3 }] };
      if (look.hair === 'ponytail') {
        const root = onHead(dirAt(P, 0.3), 1.02);
        add(tint(lock(q, 0.3, 0.09, 1.25, root.clone().add(new THREE.Vector3(0, 0, 0.035)), new THREE.Vector3(0, 0.22, -1), new THREE.Vector3(0, -1, 0), 0.78), color));
        const band = new THREE.TorusGeometry(0.05, 0.018, 8, Math.round(q.ring * 0.6));
        band.rotateX(-0.25);
        band.translate(root.x, root.y + 0.003, root.z - 0.012);
        out.push({ geo: band, color: tie, bone: 3, ink: true });
      } else if (!hat) {
        const top = onHead(dirAt(P, 0.88), 1.02);
        const bun = new THREE.SphereGeometry(0.085, q.headW / 2, q.headH / 2);
        bun.translate(top.x, top.y + 0.05, top.z - 0.02);
        add(tint(bun, color));
        const band = new THREE.TorusGeometry(0.06, 0.016, 8, Math.round(q.ring * 0.6));
        band.rotateX(Math.PI / 2 + 0.45);
        band.translate(top.x, top.y + 0.005, top.z);
        out.push({ geo: band, color: tie, bone: 3, ink: true });
      }
      break;
    }
    default:
      shell = { edge: shortEdge, scale: 1.08, locks: [{ amp: 0.13, freq: 4, range: 1.35 }, { amp: 0.06, freq: 5, range: P + 1, phase: 0.6 }] };
  }
  if (hat) shell = { ...shell, scale: Math.min(shell.scale, 1.04), puff: (shell.puff ?? 0) * 0.7 };
  add(hairShell(shell, color, q));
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

function pieces(look: Look, hat: boolean, q: Quality): { list: Piece[]; hand: THREE.Vector3 } {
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
  list.push({ geo: head, color: null, bone: 3, ink: true, face: true });
  const nose = new THREE.SphereGeometry(0.019, 10, 8);
  nose.scale(1.1, 0.9, 0.8);
  nose.translate(0, HY - 0.035, RZ * 0.985);
  list.push({ geo: nose, color: C(look.skin, 0.93), bone: 3, ink: false });
  for (const s of [-1, 1]) {
    const ear = new THREE.SphereGeometry(0.042, 12, 10);
    ear.scale(0.55, 1, 0.8);
    ear.translate(s * RX * 0.98, HY - 0.025, -0.01);
    list.push({ geo: ear, color: skin, bone: 3, ink: true });
  }
  hairPieces(look, hat, q, list);

  // body and clothes
  const torso = new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), Math.round(q.ring * 1.1));
  torso.scale(1, 1, 0.84);
  list.push({ geo: torso, color: overalls ? accent : top, bone: 'torso', ink: true });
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
      list.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.008, 5, false), color: accent, bone: 'torso', ink: false });
    }
    const hem = new THREE.TorusGeometry(0.134, 0.016, 8, Math.round(q.ring * 1.2));
    hem.rotateX(Math.PI / 2);
    hem.scale(1, 1, 0.84);
    hem.translate(0, 0.2, 0);
    list.push({ geo: hem, color: tee ? top : accent, bone: 'torso', ink: true });
    if (look.outfit === 'parka' || look.outfit === 'hoodie') {
      const collar = new THREE.TorusGeometry(0.088, look.outfit === 'hoodie' ? 0.04 : 0.03, 10, q.ring);
      collar.rotateX(Math.PI / 2);
      collar.scale(1, 1, 0.9);
      collar.translate(0, 0.475, -0.012);
      list.push({ geo: collar, color: look.outfit === 'hoodie' ? top : C(look.top, 0.85), bone: 2, ink: true });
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
    const m = new THREE.Matrix4().makeRotationZ(s * ARM_TILT).setPosition(s * ARM_X, SHOULDER, 0);
    const put = (g: THREE.BufferGeometry, color: THREE.Color, ink = true) => list.push({ geo: g.applyMatrix4(m), color, bone, ink });
    const sleeve = new THREE.CapsuleGeometry(0.044, tee ? 0.03 : 0.12, 5, q.limb);
    sleeve.translate(0, tee ? -0.04 : -0.08, 0);
    put(sleeve, overalls ? accent : top);
    if (tee) {
      const fore = new THREE.CapsuleGeometry(0.036, 0.09, 5, q.limb);
      fore.translate(0, -0.11, 0);
      put(fore, skin);
    } else {
      const cuff = new THREE.TorusGeometry(0.04, 0.012, 6, Math.round(q.ring * 0.6));
      cuff.rotateX(Math.PI / 2);
      cuff.translate(0, -0.15, 0);
      put(cuff, accent, false);
    }
    const h = new THREE.SphereGeometry(0.046, q.limb, Math.round(q.limb * 0.75));
    h.translate(0, -0.185, 0);
    put(h, skin);
    // the right hand's grip, from its shoulder joint
    if (s < 0) hand.set(0, -0.2, 0).applyMatrix4(m).sub(JOINTS[7]);
  }

  // legs and shoes
  for (const s of [-1, 1]) {
    const bone = s > 0 ? 4 : 5;
    const leg = new THREE.CapsuleGeometry(0.052, 0.09, 5, q.limb);
    leg.translate(s * 0.064, 0.13, 0);
    list.push({ geo: leg, color: C(look.pants), bone, ink: true });
    const shoe = new THREE.SphereGeometry(1, q.limb + 4, Math.round(q.limb * 0.8));
    shoe.scale(0.062, 0.045, 0.088);
    shoe.translate(s * 0.066, 0.04, 0.018);
    list.push({ geo: shoe, color: C(look.shoes), bone, ink: true });
  }
  return { list, hand };
}

// ---------------------------------------------------------------- one skinned shape
interface Built {
  /** everything, in two groups: clothes, skin and hair (vertex colours), then the head (face texture) */
  geo: THREE.BufferGeometry;
  /** the parts that get an ink line */
  ink: THREE.BufferGeometry;
  hand: THREE.Vector3;
}

const WHITE = new THREE.Color(1, 1, 1);

function bake(list: Piece[]): Omit<Built, 'hand'> {
  const body: THREE.BufferGeometry[] = [];
  const face: THREE.BufferGeometry[] = [];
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
    const pos = g.attributes.position;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      if (pc.bone === 'torso') {
        // the waist bends between hips and spine
        const lower = smooth(CROTCH + 0.1, CROTCH + 0.02, pos.getY(i));
        si[i * 4] = 1;
        sw[i * 4] = lower;
        si[i * 4 + 1] = 2;
        sw[i * 4 + 1] = 1 - lower;
      } else {
        si[i * 4] = pc.bone;
        sw[i * 4] = 1;
      }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('olNormal', g.attributes.normal.clone());
    (pc.face ? face : body).push(g);
    if (pc.ink) ink.push(g);
  }
  const geo = mergeGeometries([mergeGeometries(body), mergeGeometries(face)], true);
  const out = { geo, ink: mergeGeometries(ink) };
  for (const g of [out.geo, out.ink]) {
    g.computeBoundingSphere();
    // the limbs swing a little way out of the resting shape
    g.boundingSphere!.radius *= 1.35;
  }
  return out;
}

const builtCache = lru<Built>(48, (b) => {
  b.geo.dispose();
  b.ink.dispose();
});

// the eyes and mouth are only painted on the face, so looks that differ only there share a shape
const shapeKey = (look: Look, hat: boolean, detail: Detail) => [look.skin, look.hair, look.hairColor, look.outfit, look.top, look.accent, look.pants, look.shoes, hat, detail].join('|');

function built(look: Look, hat: boolean, detail: Detail): Built {
  const key = shapeKey(look, hat, detail);
  let b = builtCache.get(key);
  if (!b) {
    const { list, hand } = pieces(look, hat, Q[detail]);
    b = { ...bake(list), hand };
    builtCache.set(key, b);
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
  return builtCache.has(shapeKey(toLook(look), false, detail));
}

/**
 * The character as a rig, ready for animateRig: one skinned mesh (clothes and
 * hair in vertex colours, the head with its painted face) and its ink line.
 * `detail`: 'high' for close-ups, 'low' in the world.
 */
export function makeChibiRig(lookIn: string | Look, height: number, detail: Detail = 'low'): Rig {
  const look = toLook(lookIn);
  let hat = false;
  const b0 = built(look, hat, detail);
  const bones = JOINTS.map(() => new THREE.Bone());
  JOINTS.forEach((j, i) => {
    const p = PARENTS[i];
    bones[i].position.copy(p < 0 ? j : j.clone().sub(JOINTS[p]));
    if (p >= 0) bones[p].add(bones[i]);
  });
  const skeleton = new THREE.Skeleton(bones);
  const bodyMat = toon({ vertexColors: true }, 0.22);
  const faceMat = toon({ map: faceTexture(look, detail) }, 0.22);
  const body = new THREE.SkinnedMesh(b0.geo, [bodyMat, faceMat]);
  body.add(bones[0]);
  body.bind(skeleton);
  body.castShadow = true;
  ink ??= inkMat(0x3a2a22, 0.004);
  const ol = new THREE.SkinnedMesh(b0.ink, ink);
  ol.bind(skeleton, body.bindMatrix);
  const group = new THREE.Group();
  group.add(body, ol);
  group.scale.setScalar(height);
  let shown = 'null:0';
  return {
    kind: 'biped',
    root: group,
    body,
    mats: [bodyMat, faceMat],
    b: bones,
    restY: CROTCH,
    height,
    phase: Math.random() * 6,
    lean: 0,
    swing: 0,
    armLen: (SHOULDER - CROTCH) * 0.9,
    hand: b0.hand.clone(),
    chibi: {
      hatHair(on: boolean) {
        if (on === hat) return;
        hat = on;
        const b = built(look, hat, detail);
        body.geometry = b.geo;
        ol.geometry = b.ink;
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

// A player character made from parts (head, face, hair, body, clothes), so
// each part can be changed on its own: hair style and colour, eyes, mouth,
// skin tone and clothes. Unit height: the character is 1 tall, feet at y = 0,
// facing +z. (Sample stage: not used by the game yet.)

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from './toon';

export type HairStyle = 'neat' | 'swept' | 'bob' | 'spiky' | 'curly' | 'ponytail' | 'bun' | 'buzz';
export type EyeStyle = 'dot' | 'sparkle' | 'happy' | 'sleepy' | 'wink';
export type MouthStyle = 'smile' | 'open' | 'cat' | 'flat';
export type Outfit = 'parka' | 'hoodie' | 'tee' | 'overalls';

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

export const SKIN_TONES = ['#ffe3c8', '#f8d0aa', '#eab68a', '#cf9567', '#a06a45', '#704632'];

export const DEFAULT_LOOK: Look = {
  skin: SKIN_TONES[1],
  hair: 'neat',
  hairColor: '#5a3a26',
  eyes: 'dot',
  eyeColor: '#3b2418',
  mouth: 'smile',
  blush: true,
  outfit: 'parka',
  top: '#f39c3d',
  accent: '#2f6f9a',
  pants: '#3d4a63',
  shoes: '#5a3a26',
};

// head: an ellipsoid sitting on the body (no neck, chibi proportions)
const HY = 0.68;
const RX = 0.24;
const RY = 0.215;
const RZ = 0.225;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- ink outline
const inkMat = new THREE.ShaderMaterial({
  uniforms: { uW: { value: 0.0065 }, uC: { value: new THREE.Color('#3a2a22') } },
  vertexShader: 'uniform float uW; void main(){ vec3 p = position + normal * uW; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
  fragmentShader: 'uniform vec3 uC; void main(){ gl_FragColor = vec4(uC, 1.0); }',
  side: THREE.BackSide,
});

function part(g: THREE.BufferGeometry, mat: THREE.Material, outline = true): THREE.Group {
  const grp = new THREE.Group();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  grp.add(m);
  if (outline) grp.add(new THREE.Mesh(g, inkMat));
  return grp;
}

function mat(color: string, opts: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return toon({ color: new THREE.Color(color), ...opts }, 0.22);
}

// ---------------------------------------------------------------- face
/** The face is painted on the head: eyes, mouth, cheeks (front of the head is u = 0.25). */
function faceTexture(look: Look): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = look.skin;
  g.fillRect(0, 0, W, H);
  const cx = W * 0.25;
  const ey = 282;
  const dx = 55;
  const ink = '#2b1d16';
  if (look.blush) {
    for (const s of [-1, 1]) {
      const bx = cx + s * 98;
      const by = 318;
      const gr = g.createRadialGradient(bx, by, 2, bx, by, 30);
      gr.addColorStop(0, 'rgba(255,120,120,0.55)');
      gr.addColorStop(1, 'rgba(255,120,120,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(bx, by, 32, 18, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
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
  const arcEye = (x: number) => {
    g.strokeStyle = ink;
    g.lineWidth = 9;
    g.lineCap = 'round';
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
    g.strokeStyle = ink;
    g.lineWidth = 6.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - 22, ey + 4);
    g.quadraticCurveTo(x, ey - 6, x + 22, ey + 4);
    g.stroke();
  };
  for (const s of [-1, 1]) {
    const x = cx + s * dx;
    if (look.eyes === 'dot') dotEye(x, false);
    else if (look.eyes === 'sparkle') dotEye(x, true);
    else if (look.eyes === 'happy') arcEye(x);
    else if (look.eyes === 'sleepy') sleepyEye(x);
    else if (look.eyes === 'wink') (s < 0 ? dotEye(x, false) : arcEye(x));
  }
  // eyebrows (hidden under longer bangs)
  g.strokeStyle = new THREE.Color(look.hairColor).multiplyScalar(0.7).getStyle();
  g.lineWidth = 6;
  g.lineCap = 'round';
  for (const s of [-1, 1]) {
    const x = cx + s * dx;
    g.beginPath();
    g.moveTo(x - 14, ey - 42);
    g.quadraticCurveTo(x, ey - 49, x + 14, ey - 42);
    g.stroke();
  }
  // mouth
  const my = 336;
  g.strokeStyle = '#7a3a2c';
  g.fillStyle = '#9b3b3b';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  if (look.mouth === 'smile') {
    g.moveTo(cx - 13, my - 2);
    g.quadraticCurveTo(cx, my + 11, cx + 13, my - 2);
    g.stroke();
  } else if (look.mouth === 'open') {
    g.moveTo(cx - 14, my - 4);
    g.lineTo(cx + 14, my - 4);
    g.quadraticCurveTo(cx + 13, my + 16, cx, my + 16);
    g.quadraticCurveTo(cx - 13, my + 16, cx - 14, my - 4);
    g.fill();
    g.fillStyle = '#ef8a8a';
    g.beginPath();
    g.ellipse(cx, my + 10, 8, 5, 0, 0, Math.PI * 2);
    g.fill();
  } else if (look.mouth === 'cat') {
    g.moveTo(cx - 16, my - 3);
    g.quadraticCurveTo(cx - 8, my + 8, cx, my - 1);
    g.quadraticCurveTo(cx + 8, my + 8, cx + 16, my - 3);
    g.stroke();
  } else {
    g.moveTo(cx - 9, my + 2);
    g.lineTo(cx + 9, my + 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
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

const SHELL_U = 256;
const SHELL_V = 44;
const SHELL_LIP = 6;

/** A cap over the head, built from the crown down to the hair's edge so the
 * edge (and every pointed lock) is a clean line; the last rows roll in under
 * the hair to give it a rounded lip. */
function hairShell(o: ShellOpts, color: THREE.Color): THREE.BufferGeometry {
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
  push(0, Math.PI / 2, o.scale);
  const rows = SHELL_V + SHELL_LIP;
  for (let k = 1; k <= rows; k++) {
    for (let j = 0; j < SHELL_U; j++) {
      const th = -Math.PI + (j / SHELL_U) * Math.PI * 2;
      const latE = Math.asin(edgeHeight(o, th));
      const s = Math.min(1, k / SHELL_V);
      let lat = Math.PI / 2 - (Math.PI / 2 - latE) * s;
      const y = Math.sin(lat);
      const groove = (o.grooves ?? 0.006) * Math.sin(th * 14 + y * 3) * smooth(0.9, 0.2, y);
      const puff = (o.puff ?? 0) * smooth(0.5, -0.6, y);
      let r = 1 + (o.scale - 1) * (1 - (o.taper ?? 0.3) * smooth(0.5, 1, s)) + puff + groove;
      if (k > SHELL_V) {
        const phi = ((k - SHELL_V) / SHELL_LIP) * (Math.PI / 2);
        lat -= 0.008 * Math.sin(phi);
        r = 0.93 + (r - 0.93) * Math.cos(phi);
      }
      push(th, lat, r);
    }
  }
  for (let j = 0; j < SHELL_U; j++) idx.push(0, 1 + j, 1 + ((j + 1) % SHELL_U));
  for (let k = 1; k < rows; k++) {
    const a = 1 + (k - 1) * SHELL_U;
    const b = 1 + k * SHELL_U;
    for (let j = 0; j < SHELL_U; j++) {
      const j2 = (j + 1) % SHELL_U;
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
function tint(g: THREE.BufferGeometry, color: THREE.Color, axis: 'y' | 'r' = 'y'): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = axis === 'y' ? (p.getY(i) - bb.min.y) / Math.max(1e-6, bb.max.y - bb.min.y) : 1;
    c.copy(color).multiplyScalar(0.84 + 0.16 * t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A soft pointed lock of hair: round at the root, curling to a tip. Built
 * along +y and curled by `curl` radians towards -z, then placed with its root
 * at `at`, pointing along `out` and curling towards `comb`. */
function lock(len: number, width: number, curl: number, at: THREE.Vector3, out: THREE.Vector3, comb: THREE.Vector3, flat = 0.7): THREE.BufferGeometry {
  const prof: THREE.Vector2[] = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    prof.push(new THREE.Vector2(Math.max(0.0004, width * (1 - t) ** 0.85 * (1 + 0.3 * Math.sin(t * Math.PI))), t * len));
  }
  let g: THREE.BufferGeometry = new THREE.LatheGeometry(prof, 18);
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

function hairParts(look: Look): THREE.Group {
  const color = new THREE.Color(look.hairColor);
  const hm = mat(look.hairColor, { vertexColors: true });
  hm.color.set('#ffffff');
  const grp = new THREE.Group();
  const extra: THREE.BufferGeometry[] = [];
  const P = Math.PI;
  const UP = new THREE.Vector3(0, 1, 0);
  // edges: front fringe, temples, above the ears, back
  const shortEdge: [number, number][] = [[-P, -0.5], [-2.3, -0.3], [-1.6, 0.1], [-1.15, 0.22], [-0.55, 0.42], [0, 0.4], [0.55, 0.36], [1.15, 0.2], [1.6, 0.1], [2.3, -0.3], [P, -0.5]];
  let shell: ShellOpts;
  switch (look.hair) {
    case 'neat':
      shell = { edge: shortEdge, scale: 1.08, locks: [{ amp: 0.13, freq: 4, range: 1.35 }, { amp: 0.06, freq: 5, range: P + 1, phase: 0.6 }] };
      break;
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
      // big soft spikes over the crown, swept up and back
      const BACK = new THREE.Vector3(0, 0, -1);
      const spikes: [number, number, number, number][] = [
        [-0.35, 0.8, 0.15, 0.8], [0.35, 0.8, 0.15, 0.8], [-1.1, 0.62, 0.14, 0.9], [1.1, 0.62, 0.14, 0.9],
        [-1.9, 0.5, 0.14, 0.9], [1.9, 0.5, 0.14, 0.9], [-2.6, 0.45, 0.13, 0.7], [2.6, 0.45, 0.13, 0.7], [P, 0.55, 0.13, 0.7], [0, 0.97, 0.15, 0.9],
      ];
      for (const [th, y, len, curl] of spikes) {
        const dir = dirAt(th, y);
        const out = dir.clone().addScaledVector(UP, 0.55).addScaledVector(BACK, 0.25);
        extra.push(tint(lock(len, 0.078, curl, onHead(dir, 0.9), out, BACK.clone().addScaledVector(UP, 0.6), 0.62), color));
      }
      break;
    }
    case 'curly': {
      shell = { edge: shortEdge.map(([a, y]) => [a, y + 0.05] as [number, number]), scale: 1.03, taper: 0.1 };
      // round curls over the cap (a Fibonacci spiral spreads them evenly)
      const N = 90;
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 2;
        const a = i * 2.399963;
        const dir = dirAt(a, y);
        const th = Math.atan2(dir.x, dir.z);
        if (y < edgeAt(shell.edge, th) + 0.12) continue;
        const s = 0.052 + 0.012 * Math.sin(i * 7.1);
        const g = new THREE.SphereGeometry(s, 14, 10);
        const p = onHead(dir, 1.06);
        g.translate(p.x, p.y, p.z);
        extra.push(tint(g, color.clone().multiplyScalar(0.92 + 0.08 * y), 'r'));
      }
      break;
    }
    case 'ponytail':
    case 'bun': {
      const edge: [number, number][] = [[-P, -0.6], [-2.2, -0.45], [-1.6, 0.05], [-1.1, 0.2], [-0.5, 0.42], [0, 0.36], [0.5, 0.42], [1.1, 0.2], [1.6, 0.05], [2.2, -0.45], [P, -0.6]];
      shell = { edge, scale: 1.07, locks: [{ amp: 0.12, freq: 5, range: 1.3 }] };
      const tie = mat(look.accent);
      if (look.hair === 'ponytail') {
        const root = onHead(dirAt(P, 0.3), 1.02);
        extra.push(tint(lock(0.3, 0.09, 1.25, root.clone().add(new THREE.Vector3(0, 0, 0.035)), new THREE.Vector3(0, 0.22, -1), new THREE.Vector3(0, -1, 0), 0.78), color));
        const band = new THREE.TorusGeometry(0.05, 0.018, 8, 18);
        band.rotateX(-0.25);
        band.translate(root.x, root.y + 0.003, root.z - 0.012);
        grp.add(part(band, tie));
      } else {
        const top = onHead(dirAt(P, 0.88), 1.02);
        const bun = new THREE.SphereGeometry(0.085, 24, 18);
        bun.translate(top.x, top.y + 0.05, top.z - 0.02);
        extra.push(tint(bun, color));
        const band = new THREE.TorusGeometry(0.06, 0.016, 8, 18);
        band.rotateX(Math.PI / 2 + 0.45);
        band.translate(top.x, top.y + 0.005, top.z);
        grp.add(part(band, tie));
      }
      break;
    }
  }
  grp.add(part(hairShell(shell, color), hm));
  if (extra.length) {
    // locks, curls and buns share the hair material, in one mesh
    for (const g of extra) g.deleteAttribute('uv');
    grp.add(part(mergeGeometries(extra), hm));
  }
  return grp;
}

// ---------------------------------------------------------------- body
function torsoGeo(): THREE.LatheGeometry {
  const prof: [number, number][] = [[0.001, 0.19], [0.128, 0.19], [0.146, 0.215], [0.149, 0.27], [0.141, 0.35], [0.127, 0.42], [0.1, 0.47], [0.055, 0.5], [0.001, 0.505]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36);
  g.scale(1, 1, 0.84);
  return g;
}
/** the front of the torso at height y (for the zip and straps) */
function torsoFront(y: number): number {
  const prof: [number, number][] = [[0.128, 0.19], [0.146, 0.215], [0.149, 0.27], [0.141, 0.35], [0.127, 0.42], [0.1, 0.47], [0.055, 0.5]];
  for (let i = 1; i < prof.length; i++) {
    if (y <= prof[i][1]) {
      const t = (y - prof[i - 1][1]) / (prof[i][1] - prof[i - 1][1]);
      return (prof[i - 1][0] + (prof[i][0] - prof[i - 1][0]) * t) * 0.84;
    }
  }
  return 0.04;
}

export function buildChibi(look: Look): THREE.Group {
  const root = new THREE.Group();
  const skin = mat(look.skin);
  const top = mat(look.top);
  const accent = mat(look.accent);
  const pants = mat(look.pants);
  const shoes = mat(look.shoes);

  // head with the painted face
  const head = new THREE.SphereGeometry(1, 48, 32);
  head.scale(RX, RY, RZ);
  head.translate(0, HY, 0);
  root.add(part(head, toon({ map: faceTexture(look) }, 0.22)));
  // little nose and ears
  const nose = new THREE.SphereGeometry(0.019, 12, 10);
  nose.scale(1.1, 0.9, 0.8);
  nose.translate(0, HY - 0.035, RZ * 0.985);
  root.add(part(nose, mat(new THREE.Color(look.skin).multiplyScalar(0.93).getStyle()), false));
  for (const s of [-1, 1]) {
    const ear = new THREE.SphereGeometry(0.042, 14, 12);
    ear.scale(0.55, 1, 0.8);
    ear.translate(s * RX * 0.98, HY - 0.025, -0.01);
    root.add(part(ear, skin));
  }
  root.add(hairParts(look));

  // body and clothes
  const torso = torsoGeo();
  const overalls = look.outfit === 'overalls';
  root.add(part(torso, overalls ? mat(look.accent) : top));
  if (overalls) {
    // bib and straps over a shirt (the shirt is the accent colour, the overalls the main one)
    const bib = new THREE.CylinderGeometry(0.15, 0.152, 0.13, 32, 1, true, -1.05, 2.1);
    bib.scale(1, 1, 0.86);
    bib.translate(0, 0.255, 0);
    const lower = new THREE.CylinderGeometry(0.149, 0.131, 0.07, 36);
    lower.scale(1, 1, 0.86);
    lower.translate(0, 0.225, 0);
    root.add(part(lower, top));
    const front = new THREE.BoxGeometry(0.15, 0.13, 0.012);
    front.translate(0, 0.32, torsoFront(0.32) + 0.004);
    root.add(part(front, top));
    for (const s of [-1, 1]) {
      const strap = new THREE.BoxGeometry(0.03, 0.15, 0.012);
      strap.rotateZ(s * 0.18);
      strap.translate(s * 0.06, 0.43, torsoFront(0.43) + 0.004);
      root.add(part(strap, top, false));
      const btn = new THREE.SphereGeometry(0.011, 10, 8);
      btn.translate(s * 0.055, 0.375, torsoFront(0.375) + 0.012);
      root.add(part(btn, mat('#f6cf55'), false));
    }
  } else {
    // zip down the front, a hem band and a collar
    const pts: THREE.Vector3[] = [];
    for (let y = 0.205; y <= 0.47; y += 0.02) pts.push(new THREE.Vector3(0, y, torsoFront(y) + 0.003));
    const zip = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, look.outfit === 'tee' ? 0.001 : 0.008, 6, false);
    if (look.outfit !== 'tee') root.add(part(zip, accent, false));
    const hem = new THREE.TorusGeometry(0.134, 0.016, 10, 40);
    hem.rotateX(Math.PI / 2);
    hem.scale(1, 1, 0.84);
    hem.translate(0, 0.2, 0);
    root.add(part(hem, look.outfit === 'tee' ? top : accent));
    if (look.outfit === 'parka' || look.outfit === 'hoodie') {
      const collar = new THREE.TorusGeometry(0.088, look.outfit === 'hoodie' ? 0.04 : 0.03, 12, 32);
      collar.rotateX(Math.PI / 2);
      collar.scale(1, 1, 0.9);
      collar.translate(0, 0.475, -0.012);
      root.add(part(collar, look.outfit === 'hoodie' ? top : mat(new THREE.Color(look.top).multiplyScalar(0.85).getStyle())));
    }
    if (look.outfit === 'hoodie') {
      // hood resting on the back, and a front pocket
      const hood = new THREE.SphereGeometry(0.11, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6);
      hood.scale(1.1, 0.75, 0.75);
      hood.rotateX(-1.9);
      hood.translate(0, 0.45, -0.115);
      root.add(part(hood, top));
      const pocket = new THREE.BoxGeometry(0.15, 0.06, 0.012);
      pocket.translate(0, 0.27, torsoFront(0.27) + 0.004);
      root.add(part(pocket, mat(new THREE.Color(look.top).multiplyScalar(0.9).getStyle())));
    }
  }

  // arms: sleeves and hands, hanging a little away from the body
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    const sleeve = new THREE.CapsuleGeometry(0.044, look.outfit === 'tee' ? 0.03 : 0.12, 6, 14);
    sleeve.translate(0, look.outfit === 'tee' ? -0.04 : -0.08, 0);
    arm.add(part(sleeve, overalls ? accent : top));
    if (look.outfit === 'tee') {
      const fore = new THREE.CapsuleGeometry(0.036, 0.09, 6, 12);
      fore.translate(0, -0.11, 0);
      arm.add(part(fore, skin));
    } else {
      const cuff = new THREE.TorusGeometry(0.04, 0.012, 8, 20);
      cuff.rotateX(Math.PI / 2);
      cuff.translate(0, -0.15, 0);
      arm.add(part(cuff, overalls ? accent : accent, false));
    }
    const hand = new THREE.SphereGeometry(0.046, 16, 12);
    hand.translate(0, -0.185, 0);
    arm.add(part(hand, skin));
    arm.position.set(s * 0.128, 0.445, 0);
    arm.rotation.z = s * 0.32;
    root.add(arm);
  }

  // legs and shoes
  for (const s of [-1, 1]) {
    const leg = new THREE.CapsuleGeometry(0.052, 0.09, 6, 14);
    leg.translate(s * 0.064, 0.13, 0);
    root.add(part(leg, pants));
    const shoe = new THREE.SphereGeometry(1, 18, 12);
    shoe.scale(0.062, 0.045, 0.088);
    shoe.translate(s * 0.066, 0.04, 0.018);
    root.add(part(shoe, shoes));
  }
  return root;
}

// What flies about a figure because of what it wears: the small things
// (motes.ts) of a whole set or a legendary thing. All of it is only to be
// looked at, and is worked out from the time where it is drawn: nothing has to
// be told to move. (The parts that move by themselves: moving.ts)

import * as THREE from 'three';
import type { SetFx } from '../../shared/data/sets';
import { PACKS, wearId } from '../../shared/data/wardrobe';
import { labOf, rgb } from './oklab';
import { MOTES, SHEET, moteSheet, type Mote } from './motes';
import { Pace, seconds } from './moving';
import { inkUniforms } from './toon';

type P3 = readonly [number, number, number];

/** One kind of small thing coming from one place. */
export interface Flow {
  mote: Mote;
  colors: readonly string[];
  /** how many there are at a time */
  n: number;
  /** they begin in a ring round `at` (heights from the feet, the figure 1 tall and facing +z), as far out as `box` says */
  at: P3;
  box: P3;
  /** which way they go, in units a second, and how fast they begin to fall */
  go?: P3;
  fall?: number;
  /** seconds from coming to going */
  life?: number;
  /** how big (units across), and how many times that at the end */
  size?: number;
  grow?: number;
  /** how far they swing to the sides on their way */
  sway?: number;
  /** which way up it is (turns), and turning: turns a second; `flat`: seen turning over, times a second (a butterfly's: its wings) */
  lie?: number;
  spin?: number;
  flat?: number;
  /** instead of coming and going they go round and round: how far out, turns a second, and how far up and down; `flies`: it is drawn looking to the left, and looks where it goes */
  round?: P3;
  flies?: true;
}

const VERT = /* glsl */ `
attribute vec3 aBox;
attribute vec3 aGo;
attribute vec4 aA; // cell, size, life, seed
attribute vec4 aB; // sway (of what goes round: whether it looks ahead), spin, flat, grow
attribute vec4 aC; // round: how far, how fast, up and down (of what comes and goes: 0, which way up, 0); how it falls
attribute vec3 aColor;
uniform float uT;
uniform vec3 uLag;
uniform float uWhole;
uniform vec2 uInkRes;
varying vec3 vColor;
varying vec3 vWay;
varying vec2 vCell;
varying float vA;
float h(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float life = aA.z, seed = aA.w, T = uT / life + seed * 7.31, n = floor(T), k = fract(T), age = k * life, size = aA.y;
  float s = seed * 37.0 + mod(n, 97.0) * 1.618;
  vec3 p = position;
  float wide = 1.0;
  if (aC.x > 0.0) {
    float a = 6.2832 * (seed + uT * aC.y);
    p += vec3(cos(a) * aC.x, sin(uT * 1.9 + seed * 20.0) * aC.z, sin(a) * aC.x) - uLag * 0.12;
    // seen from the side it flies along, its head first
    if (aB.x > 0.0) {
      vec3 way = mat3(modelViewMatrix) * vec3(-sin(a), 0.0, cos(a)) * sign(aC.y);
      float f = way.x / max(length(way), 1e-5);
      wide = (f > 0.0 ? -1.0 : 1.0) * clamp(abs(f) * 2.5, 0.6, 1.0);
    }
    vA = 1.0;
  } else {
    vec3 r = vec3(h(s + 0.13), h(s + 7.7), h(s + 3.1)) * 2.0 - 1.0;
    float turn = 6.2832 * h(s + 5.3);
    p += vec3(cos(turn) * aBox.x, r.y * aBox.y, sin(turn) * aBox.z) * vec3(0.72 + 0.28 * r.x, 1.0, 0.72 + 0.28 * r.x);
    p += aGo * age + vec3(sin(age * 2.4 + seed * 40.0), 0.0, cos(age * 2.1 + seed * 23.0)) * aB.x;
    p.y -= aC.w * age * age;
    p -= uLag * age;
    size *= mix(1.0, aB.w, k);
    vA = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.74, 1.0, k));
  }
  if (aA.x < 0.5) size *= sin(3.1416 * k); // a gleam opens and closes
  if (aB.z != 0.0) {
    float w = abs(cos(uT * 6.2832 * aB.z + seed * 50.0));
    wide *= aB.z > 1.5 ? 0.45 + 0.55 * w : max(0.16, w); // (wings; else it turns right over)
  }
  float turn = aB.y == 0.0 ? sin(uT * 2.2 + seed * 31.0) * 0.16 : (uT * aB.y + seed) * 6.2832 * (h(seed * 9.0) < 0.5 ? -1.0 : 1.0);
  if (aC.x == 0.0) turn += 6.2832 * aC.y;
  vWay = vec3(cos(turn), sin(turn), wide);
  vColor = aColor;
  vCell = vec2(mod(aA.x, ${SHEET}.0), floor(aA.x / ${SHEET}.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tall = length(modelMatrix[1].xyz);
  if (uWhole > 0.5) {
    // nothing passes in front of the face
    vec3 to = (mv - modelViewMatrix * vec4(0.0, p.y, 0.0, 1.0)).xyz / tall;
    vA *= 1.0 - smoothstep(0.0, 0.12, to.z) * (1.0 - smoothstep(0.2, 0.3, abs(to.x))) * smoothstep(0.44, 0.52, p.y) * (1.0 - smoothstep(0.8, 0.92, p.y));
  }
  float px = size * tall * projectionMatrix[1][1] * uInkRes.y * 0.5 / gl_Position.w;
  vA *= smoothstep(2.0, 4.0, px); // far away: nothing
  gl_PointSize = min(px, 160.0);
}`;
const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec3 vColor;
varying vec3 vWay;
varying vec2 vCell;
varying float vA;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q = vec2(q.x * vWay.x + q.y * vWay.y, q.y * vWay.x - q.x * vWay.y);
  q.x /= vWay.z;
  if (vA < 0.01 || abs(q.x) > 0.98 || abs(q.y) > 0.98) discard;
  vec4 t = texture2D(map, (vCell + q * 0.5 + 0.5) / ${SHEET}.0);
  if (t.a < 0.03) discard;
  vec3 k = t.rgb / t.a, c = vColor * k.r;
  c = mix(c + (1.0 - c) * k.g, vec3(0.165, 0.133, 0.188), k.b);
  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  gl_FragColor = vec4(c, t.a * vA);
  #include <colorspace_fragment>
}`;

const shapes = new Map<string, THREE.BufferGeometry>();
/** What of a flow never changes, kept for every figure that has it. up: the height of the bone it hangs on */
function shapeOf(key: string, flows: readonly Flow[], up: number): THREE.BufferGeometry {
  let g = shapes.get(key);
  if (g) return g;
  const at: Record<string, [number, number[]]> = { position: [3, []], aBox: [3, []], aGo: [3, []], aA: [4, []], aB: [4, []], aC: [4, []], aColor: [3, []] };
  let s = 0.37;
  for (const f of flows)
    for (let i = 0; i < f.n; i++) {
      s = (s + 0.6180339887) % 1;
      const c = parseInt(f.colors[i % f.colors.length].slice(1), 16);
      // (what goes round is spread evenly)
      const seed = f.round ? i / f.n : s;
      at.position[1].push(f.at[0], f.at[1] - up, f.at[2]);
      at.aBox[1].push(...f.box);
      at.aGo[1].push(...(f.go ?? [0, 0, 0]));
      at.aA[1].push(MOTES.indexOf(f.mote), (f.size ?? 0.07) * (0.85 + 0.3 * ((s * 13) % 1)), (f.life ?? 2) * (0.85 + 0.3 * ((s * 7) % 1)), seed);
      at.aB[1].push(f.round ? (f.flies ? 1 : 0) : f.sway ?? 0, f.spin ?? 0, f.flat ?? 0, f.grow ?? 1);
      at.aC[1].push(...(f.round ?? [0, f.lie ?? 0, 0]), f.fall ?? 0);
      at.aColor[1].push(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    }
  g = new THREE.BufferGeometry();
  for (const [name, [size, list]] of Object.entries(at)) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6 - up, 0), 1.5);
  shapes.set(key, g);
  return g;
}

/** The small things of some flows, for a bone at height `up` (all in one draw); whole: round the whole figure. */
export function motes(key: string, flows: readonly Flow[], up = 0, whole = false): THREE.Points {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: moteSheet() }, uT: { value: 0 }, uLag: { value: new THREE.Vector3() }, uWhole: { value: whole ? 1 : 0 }, uInkRes: inkUniforms.uInkRes },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
  });
  const p = new THREE.Points(shapeOf(`${key}@${up.toFixed(3)}`, flows, up), mat);
  const pace = new Pace();
  const turn = new THREE.Matrix3();
  p.onBeforeRender = () => {
    const now = seconds();
    mat.uniforms.uT.value = now % 4096;
    // what is in the air stays behind when the figure runs
    const lag = (mat.uniforms.uLag.value as THREE.Vector3).copy(pace.feel(p.matrixWorld, now)).multiplyScalar(0.6);
    const size = p.matrixWorld.getMaxScaleOnAxis() || 1;
    lag.applyMatrix3(turn.setFromMatrix4(p.matrixWorld).transpose()).multiplyScalar(1 / (size * size)).clampLength(0, 1.1);
    mat.uniformsNeedUpdate = true;
  };
  p.userData.fx = true;
  return p;
}

// ---------------------------------------------------------------- how things fly

type More = Partial<Flow>;
/** come down round the figure, turning over (petals, leaves, snow) */
const falls = (mote: Mote, colors: readonly string[], more: More = {}): Flow => ({ mote, colors, n: 13, at: [0, 1.2, 0], box: [0.46, 0.16, 0.46], go: [0, -0.4, 0], life: 3, size: 0.075, sway: 0.07, spin: 0.22, ...more });
/** go up round the figure (bubbles, hearts, notes) */
const rises = (mote: Mote, colors: readonly string[], more: More = {}): Flow => ({ mote, colors, n: 9, at: [0, 0.34, 0], box: [0.42, 0.28, 0.42], go: [0, 0.3, 0], life: 2.3, size: 0.085, sway: 0.04, ...more });
/** go round and round the figure (bees, bats, coins) */
const rounds = (mote: Mote, colors: readonly string[], more: More = {}): Flow => ({ mote, colors, n: 5, at: [0, 0.62, 0], box: [0, 0, 0], round: [0.5, 0.16, 0.1], size: 0.12, ...more });
/** shine up here and there */
const gleams = (colors: readonly string[], more: More = {}): Flow => ({ mote: 'gleam', colors, n: 8, at: [0, 0.55, 0], box: [0.42, 0.46, 0.42], life: 1.3, size: 0.12, spin: 0.05, ...more });

const RAINBOW = ['#ff6b81', '#ffb03a', '#ffe14d', '#6fdc6a', '#5cb8ff', '#b07cff'];
const PARTY = ['#ff5d6c', '#ffc93c', '#3fc1a3', '#4b9bff', '#b57bff', '#ff8fc7'];

/** What flies round a figure in a whole set. */
const SET_FLOWS: Record<SetFx, readonly Flow[]> = {
  petals: [falls('petal', ['#ff9ec4', '#ffc4da', '#ff86b4'])],
  roses: [falls('petal', ['#e2364f', '#f0566e', '#c22644'])],
  snow: [falls('snow', ['#7cc4f4', '#9ad2f7'], { n: 16, go: [0, -0.3, 0], life: 3.8, sway: 0.09, spin: 0.08 })],
  leaves: [falls('leaf', ['#6cbf45', '#8fd45a', '#4da23a'], { flat: 0.45 })],
  maple: [falls('maple', ['#e8622c', '#f0932b', '#d8402a'], { size: 0.095 })],
  feathers: [falls('feather', ['#ffffff', '#f4f0ff', '#fff6dc'], { n: 8, size: 0.11, go: [0, -0.24, 0], life: 4.4, sway: 0.13, spin: 0.09 }), gleams(['#ffe27a'], { n: 4 })],
  confetti: [falls('confetti', PARTY, { n: 20, size: 0.055, go: [0, -0.5, 0], life: 2.5, spin: 0.5, flat: 1.1 })],
  candy: [falls('candy', ['#ff6d9d', '#59c4e8', '#ffc53d', '#8fd45a'], { n: 9, size: 0.1 })],
  letters: [falls('letter', ['#fff4dc', '#ffe3ea', '#dff1ff'], { n: 7, size: 0.115, go: [0, -0.26, 0], life: 4, sway: 0.13, spin: 0.07 })],
  paint: [rises('drop', PARTY, { n: 11, size: 0.075, go: [0, 0.6, 0], fall: 0.5, life: 1.7, box: [0.4, 0.1, 0.4], at: [0, 0.3, 0] })],
  drops: [rises('drop', ['#4fb4ef', '#7cd0f7', '#3a9be0'], { n: 13, size: 0.07, go: [0, 0.85, 0], fall: 0.95, life: 1.3, box: [0.4, 0.06, 0.4], at: [0, 0.12, 0] })],
  bubbles: [rises('bubble', ['#6fc6ef', '#8fd8f5'], { n: 12, grow: 1.35 })],
  potion: [rises('bubble', ['#63d94a', '#9be85a', '#b06bff'], { n: 12, grow: 1.35 })],
  hearts: [rises('heart', ['#ff5d7e', '#ff8fb0', '#ff4568'], { grow: 1.25 })],
  notes: [rises('note', ['#5a7bff', '#ff7a45', '#36b58a'], { n: 5, size: 0.105, sway: 0.09 }), rises('notes', ['#e2559a', '#8f5bff', '#ffb52e'], { n: 5, size: 0.12, sway: 0.09 })],
  stars: [rises('star', ['#ffd23f', '#ffe680'], { n: 7, spin: 0.12 }), gleams(['#fff2b0', '#ffd84a'], { n: 5 })],
  night: [rounds('moon', ['#ffe36b'], { n: 1, size: 0.15 }), rises('star', ['#8fb6ff', '#ffe680', '#c3b2ff'], { n: 7, spin: 0.12 }), gleams(['#cfe0ff'], { n: 5 })],
  planets: [rounds('planet', ['#e98b4a', '#5fc3d8', '#c07be0'], { n: 3, size: 0.17 }), gleams(['#fff7d0', '#bfe3ff'], { n: 7, size: 0.09 })],
  flames: [rises('flame', ['#ff7a1f', '#ffab2e', '#ff4d2e'], { n: 13, size: 0.1, go: [0, 0.42, 0], life: 1.5, grow: 0.35, at: [0, 0.2, 0], box: [0.42, 0.2, 0.42] })],
  sparks: [rises('gleam', ['#ffb02e', '#ff7a1f', '#ffd84a'], { n: 18, size: 0.095, go: [0, 0.9, 0], fall: 0.8, life: 1.1, box: [0.42, 0.14, 0.42], at: [0, 0.28, 0], spin: 0.4 })],
  souls: [rounds('wisp', ['#9a5bff', '#c04dff'], { n: 4, size: 0.13, round: [0.5, 0.11, 0.12] }), rises('glow', ['#b98aff'], { n: 6, size: 0.05 })],
  foxfire: [rounds('wisp', ['#45a8ff', '#6fd0ff'], { n: 5, size: 0.13, round: [0.54, 0.11, 0.12] }), rises('glow', ['#8fd8ff'], { n: 6, size: 0.05 })],
  goblinfire: [rounds('wisp', ['#4bd17a', '#36b9d6'], { n: 4, size: 0.13, round: [0.5, 0.11, 0.12] }), rises('glow', ['#9af0b4'], { n: 6, size: 0.05 })],
  fireflies: [rises('glow', ['#b6f25a', '#e6f56a'], { n: 14, size: 0.075, go: [0, 0.07, 0], life: 3.2, sway: 0.13, at: [0, 0.55, 0], box: [0.46, 0.45, 0.46] })],
  butterflies: [rounds('butterfly', ['#8f6bff', '#ff8fc0', '#ffb53d', '#5cb8ff'], { n: 5, size: 0.13, flat: 3.2, round: [0.5, 0.1, 0.16], flies: true })],
  bees: [rounds('bee', ['#ffc62e'], { n: 5, size: 0.115, round: [0.5, 0.2, 0.13], flies: true })],
  bats: [rounds('bat', ['#4b3466', '#5d3f80'], { n: 6, size: 0.17, flat: 2.4, round: [0.54, 0.17, 0.14], at: [0, 0.74, 0], flies: true })],
  fish: [rounds('fish', ['#ff9a3c', '#5cc0e8', '#ffd24a', '#f47c9c'], { n: 5, size: 0.13, round: [0.52, 0.14, 0.12], flies: true }), rises('bubble', ['#8fd8f5'], { n: 5, size: 0.05 })],
  coins: [rises('coin', ['#ffc52e', '#ffd75e'], { n: 9, size: 0.09, go: [0, 0.8, 0], fall: 0.7, life: 1.5, flat: 0.9, box: [0.42, 0.08, 0.42], at: [0, 0.3, 0] }), gleams(['#ffe27a'], { n: 4 })],
  gears: [rounds('gear', ['#d2a045', '#b7bec9', '#c9793f'], { n: 5, size: 0.12, spin: 0.3 }), rises('puff', ['#eef2f6'], { n: 3, size: 0.1, grow: 1.6 })],
  cards: [rounds('card', ['#e23b4e', '#3a3f55'], { n: 5, size: 0.13, round: [0.5, 0.2, 0.1] }), gleams(['#ffe27a'], { n: 4 })],
  bolts: [gleams(['#ffe14d', '#fff2a8'], { mote: 'bolt', n: 8, size: 0.13, life: 0.8, spin: 0 }), gleams(['#fff2a8'], { n: 4 })],
  paws: [rises('paw', ['#c98452', '#f2a65e', '#e98aa6'], { n: 8, size: 0.085, sway: 0.02, go: [0, 0.2, 0] })],
  ask: [rises('ask', ['#4a90e2', '#ff8a3c', '#3fb58c'], { n: 6, size: 0.12, grow: 1.2 })],
  pixels: [rises('pixel', ['#ff4d6d', '#42c6ff', '#7be04d', '#ffd23f'], { n: 8, size: 0.09, sway: 0 })],
  steam: [rises('puff', ['#ffffff', '#f4f0ea'], { n: 9, size: 0.12, grow: 1.7, at: [0, 0.55, 0], box: [0.38, 0.3, 0.38], life: 2 })],
  clouds: [rounds('puff', ['#ffffff', '#eaf4ff'], { n: 5, size: 0.17, round: [0.52, 0.08, 0.06], at: [0, 0.2, 0] })],
  smoke: [rises('puff', ['#5b5f73', '#74788c', '#474a5c'], { n: 11, size: 0.12, grow: 1.9, at: [0, 0.1, 0], box: [0.42, 0.08, 0.42], go: [0, 0.2, 0], life: 1.8 })],
  siren: [gleams(['#ff3b4b', '#3b7bff'], { mote: 'glow', n: 10, size: 0.16, life: 0.9 })],
  rainbow: [gleams(RAINBOW, { n: 20, size: 0.14 })],
  gold: [gleams(['#ffd23f', '#ffe88a'], { n: 15, size: 0.14 })],
  silver: [gleams(['#ffffff', '#bfe0ff'], { n: 15, size: 0.14 })],
};
export const setFlow = (fx: SetFx, up = 0) => motes(`set:${fx}`, SET_FLOWS[fx], up, true);

// ---------------------------------------------------------------- what comes from one thing

/** a colour on its way to white (or, below 0, to black) */
const pale = (c: string, k = 0.45): string => {
  const [l, a, b] = labOf(c);
  const [r, g, u] = rgb(k >= 0 ? [l + (1 - l) * k, a * (1 - k * 0.55), b * (1 - k * 0.55)] : [l * (1 + k), a, b]);
  return `#${[r, g, u].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
};
const FIRE = ['#ff7a1f', '#ffab2e', '#ff4d2e'];
const WHITE = ['#ffffff'];
const GOLD = ['#ffd23f', '#ffefad'];
const GLOW = ['#b6f25a', '#e6f56a'];
type Of = (c: readonly string[]) => Flow[];

/** a gleam here and there on a hat, on a pack; over the whole of a pair of wings */
const onHat = (colors: readonly string[], n = 5, y = 0.92): Flow => gleams(colors, { n, at: [0, y, 0], box: [0.32, 0.16, 0.3], size: 0.095 });
const onPack = (colors: readonly string[], n = 4): Flow => gleams(colors, { n, at: [0, 0.32, -0.24], box: [0.15, 0.15, 0.05], size: 0.075 });
const onWings = (colors: readonly string[], n = 7): Flow => gleams(colors, { n, at: [0, 0.4, -0.24], box: [0.42, 0.2, 0.05], size: 0.08 });
const offHat = (mote: Mote, colors: readonly string[], more: More = {}) => rises(mote, colors, { n: 5, at: [0, 0.98, 0], box: [0.3, 0.1, 0.24], go: [0, 0.2, 0], life: 1.7, size: 0.06, ...more });
const offPack = (mote: Mote, colors: readonly string[], more: More = {}) => rises(mote, colors, { n: 4, at: [0, 0.5, -0.22], box: [0.12, 0.03, 0.05], go: [0, 0.2, -0.03], life: 1.6, size: 0.06, sway: 0.03, ...more });
const offWings = (mote: Mote, colors: readonly string[], more: More = {}) => falls(mote, colors, { n: 5, at: [0, 0.46, -0.22], box: [0.42, 0.1, 0.05], go: [0, -0.18, 0], life: 2.2, size: 0.06, sway: 0.05, ...more });
/** the flame of an engine and the smoke under it */
const engine = (x: number, y: number): Flow[] => [
  rises('flame', FIRE, { n: 5, at: [x, y, -0.2], box: [0.012, 0.01, 0.012], go: [0, -0.34, 0], life: 0.42, size: 0.1, grow: 0.45, sway: 0, lie: 0.5 }),
  rises('puff', ['#ffffff', '#e6e9f0'], { n: 3, at: [x, y - 0.13, -0.21], box: [0.03, 0.01, 0.03], go: [0, -0.06, -0.12], life: 0.9, size: 0.06, grow: 2.2 }),
];
const steam = (at: P3, wide = 0.08): Flow => rises('puff', ['#ffffff', '#f4f0ea'], { n: 4, at, box: [wide, 0.02, wide], go: [0, 0.18, 0], life: 1.8, size: 0.065, grow: 1.9, sway: 0.03 });

const UNDER_CLOUD: More = { at: [0, 1.03, -0.07], box: [0.27, 0.02, 0.13] };

/** What the legendary things (and a few others it belongs to) let fly; c: the colours of the colouring that is worn. */
const THING_FLOWS: Record<string, Of> = {
  hat_crown: (c) => [onHat([pale(c[0]), '#ffffff'])],
  hat_king: () => [onHat(GOLD, 6)],
  hat_laurel: (c) => [onHat([pale(c[0]), '#ffffff'])],
  hat_lobster: () => [offHat('bubble', ['#6fc6ef', '#a5e0f7'], { n: 6, size: 0.06, grow: 1.4 })],
  hat_tree: () => [gleams(['#ffe14d', '#ff6b6b', '#6fd0ff', '#9af06a'], { n: 9, at: [0, 0.92, 0], box: [0.26, 0.24, 0.26], size: 0.085, life: 1 })],
  hat_squirrel: () => [falls('maple', ['#e8622c', '#f0932b'], { n: 4, at: [0, 1.06, -0.06], box: [0.4, 0.06, 0.4], go: [0, -0.22, 0], life: 2.4, size: 0.065 })],
  hat_coral: (c) => [offHat('bubble', [pale(c[0]), '#8fd8f5'], { n: 6, grow: 1.4 })],
  hat_diver: () => [offHat('bubble', ['#6fc6ef', '#a5e0f7'], { n: 6, grow: 1.5 })],
  hat_lighthouse: () => [gleams(['#fff0a0'], { mote: 'glow', n: 2, at: [0, 1.23, 0], box: [0.02, 0.02, 0.02], size: 0.34, life: 2.2 })],
  hat_dragon: () => [rises('flame', FIRE, { n: 4, at: [0, 0.8, 0.27], box: [0.04, 0.02, 0.02], go: [0, 0.1, 0.24], life: 0.9, size: 0.065, grow: 1.6, sway: 0.01 })],
  hat_unicorn: () => [onHat(['#ffb3d1', '#b3d9ff', '#fff0a8', '#d3b8ff'], 7, 1)],
  hat_phoenix: (c) => [offHat('flame', c, { n: 8, size: 0.08, grow: 0.3, life: 1.1, go: [0, 0.28, 0] })],
  hat_flame: (c) => [offHat('flame', c, { n: 9, at: [0, 1, 0], size: 0.085, grow: 0.3, life: 1.1, go: [0, 0.28, 0] })],
  hat_icecrown: (c) => [falls('snow', [pale(c[1], 0.2)], { n: 6, at: [0, 1.08, 0], box: [0.38, 0.08, 0.36], go: [0, -0.16, 0], life: 2.4, size: 0.06 }), onHat(['#ffffff'], 3)],
  hat_aurora: () => [onHat(['#8fffd0', '#8fd0ff', '#d6a8ff'], 8)],
  hat_knight: () => [onHat(['#ffffff', '#cfe6ff'], 4, 0.85)],
  hat_darkknight: (c) => [offHat('wisp', c, { n: 5, size: 0.07, grow: 0.4 })],
  hat_crystal: (c) => [onHat([pale(c[0]), '#ffffff'], 7, 0.85)],
  hat_centurion: () => [onHat(GOLD, 5, 0.85)],
  hat_shogun: () => [onHat(GOLD, 4, 0.95)],
  hat_cloud: () => [onHat(RAINBOW, 8, 0.95)],
  hat_rosecrown: (c) => [falls('petal', [c[0], pale(c[0], 0.3)], { n: 6, at: [0, 0.9, 0], box: [0.4, 0.04, 0.38], go: [0, -0.24, 0], life: 2, size: 0.055 })],
  hat_antlers: () => [rises('glow', GLOW, { n: 7, at: [0, 0.98, 0], box: [0.38, 0.14, 0.26], go: [0, 0.04, 0], life: 2.6, sway: 0.06, size: 0.065 })],
  hat_racer: () => [onHat(WHITE, 3, 0.85)],
  hat_gumiho: () => [rounds('wisp', ['#45a8ff', '#6fd0ff'], { n: 3, at: [0, 0.92, 0], round: [0.56, 0.12, 0.05], size: 0.09 })],
  hat_liondance: () => [onHat(['#ffd23f', '#ff7a5c', '#ffffff'], 6)],
  hat_general: () => [onHat(GOLD, 4, 0.95)],
  hat_astronaut: () => [onHat(['#ffffff', '#bfe3ff'], 4, 0.8)],
  hat_ufo: () => [gleams(['#7dff9a', '#ffe14d', '#ff7a9c'], { mote: 'glow', n: 7, at: [0, 0.89, 0], box: [0.36, 0.02, 0.34], size: 0.11, life: 0.8 })],
  hat_saturn: () => [offHat('star', ['#ffd23f', '#ffe680'], { n: 4, size: 0.055, box: [0.42, 0.12, 0.4], spin: 0.12 }), onHat(['#fff2b0'], 3)],
  hat_moon: () => [offHat('star', ['#ffd23f', '#b9cdff'], { n: 5, size: 0.055, spin: 0.12 }), onHat(['#fff2b0'], 3)],
  hat_gear: () => [steam([0.05, 1.14, 0], 0.05)],
  hat_disco: () => [gleams(RAINBOW, { n: 13, at: [0, 0.86, 0], box: [0.5, 0.2, 0.5], size: 0.1, life: 0.9 })],
  hat_demonking: (c) => [offHat('wisp', c, { n: 6, size: 0.075, grow: 0.4 })],
  hat_ramen: () => [steam([0, 1.1, 0], 0.14)],
  hat_teapot: () => [steam([0, 1.12, 0], 0.05)],
  hat_candle: () => [gleams(['#ffd98a'], { mote: 'glow', n: 2, at: [0, 1.16, 0], box: [0.02, 0.02, 0.02], size: 0.26, life: 1.9 })],

  face_spirit: () => [rises('glow', GLOW, { n: 4, at: [0, 0.72, 0.28], box: [0.24, 0.2, 0.05], go: [0, 0.05, 0], life: 2.4, sway: 0.04, size: 0.055 })],
  face_flowerskull: () => [falls('petal', ['#ff7fa8', '#ffb347'], { n: 3, at: [0, 0.92, 0.24], box: [0.24, 0.03, 0.06], go: [0, -0.24, 0.03], life: 1.8, size: 0.045 })],
  face_visor: (c) => [gleams([pale(c[0], 0.3), pale(c[1] ?? c[0], 0.3)], { n: 4, at: [0, 0.655, 0.26], box: [0.24, 0.035, 0.05], size: 0.08, life: 0.9 })],
  face_vr: () => [rises('pixel', ['#ff4d6d', '#42c6ff', '#7be04d'], { n: 3, at: [0, 0.84, 0.16], box: [0.26, 0.02, 0.1], go: [0, 0.16, 0], life: 1.6, size: 0.055 })],

  neck_heartgem: (c) => [rises('heart', [pale(c[0], 0.2)], { n: 2, at: [0, 0.36, 0.2], box: [0.05, 0.02, 0.01], go: [0, 0.1, 0.05], life: 1.5, size: 0.045 })],
  neck_pearls: () => [gleams(WHITE, { n: 3, at: [0, 0.37, 0.16], box: [0.1, 0.05, 0.03], size: 0.065 })],
  neck_goldchain: (c) => [gleams([pale(c[0], 0.6), '#ffffff'], { n: 3, at: [0, 0.36, 0.17], box: [0.09, 0.05, 0.02], size: 0.065 })],

  pack_chest: () => [offPack('coin', ['#ffc52e', '#ffd75e'], { n: 4, at: [0, 0.44, -0.22], box: [0.08, 0.01, 0.04], go: [0, 0.5, -0.06], fall: 0.62, life: 1.1, size: 0.055, flat: 1 }), onPack(GOLD, 3)],
  pack_cabin: () => [steam([0.06, 0.52, -0.2], 0.02)],
  pack_fireplace: () => [offPack('glow', ['#ffb02e', '#ff7a1f'], { n: 7, at: [0, 0.32, -0.28], box: [0.08, 0.04, 0.01], go: [0, 0.22, -0.04], life: 1.3, size: 0.045 })],
  pack_angel: (c) => [offWings('feather', [pale(c[0], 0.5)], { n: 3, size: 0.075, life: 2.8 }), onWings(['#fff2b8', '#ffffff'], 5)],
  pack_devil: (c) => [offWings('flame', [c[0], pale(c[0], 0.3)], { go: [0, 0.2, 0], life: 1.2, grow: 0.4, spin: 0, sway: 0.02 })],
  pack_butterfly: (c) => [onWings([pale(c[0]), '#ffffff'], 9)],
  pack_fairy: () => [onWings(['#ffc4e6', '#c4e4ff', '#fff3b8', '#d8ffd0'], 10)],
  pack_dragon: (c) => [offWings('flame', [c[1], pale(c[1], 0.3)], { go: [0, 0.22, 0], life: 1.2, grow: 0.4, spin: 0, sway: 0.02 })],
  pack_phoenix: (c) => [offWings('flame', c, { n: 10, go: [0, 0.24, 0], life: 1.1, size: 0.075, grow: 0.35, spin: 0, sway: 0.02 })],
  pack_icewing: (c) => [offWings('snow', [pale(c[0], -0.12), pale(c[0], 0.1)], { n: 7, spin: 0.08 }), onWings(WHITE, 3)],
  pack_petal: (c) => [offWings('petal', [pale(c[0], -0.08), c[0]], { n: 7 })],
  pack_leafwing: (c) => [offWings('leaf', [c[0], pale(c[0], 0.3)], { n: 6, flat: 0.45 })],
  pack_eagle: (c) => [offWings('feather', [c[0], pale(c[0], 0.4)], { n: 4, size: 0.075, life: 2.8 })],
  pack_gearwing: () => [steam([0, 0.52, -0.2], 0.06), onWings(GOLD, 4)],
  pack_seraph: (c) => [offWings('feather', [pale(c[0], 0.4)], { n: 4, size: 0.075, life: 2.8 }), onWings(GOLD, 8)],
  pack_goldfish: () => [offPack('bubble', ['#6fc6ef', '#a5e0f7'], { n: 5, grow: 1.4 })],
  pack_longship: () => [offPack('drop', ['#4fb4ef', '#7cd0f7'], { n: 7, at: [0, 0.2, -0.22], box: [0.17, 0.01, 0.06], go: [0, 0.42, -0.05], fall: 0.6, life: 0.9, size: 0.045 })],
  pack_scallop: () => [onPack(['#ffffff', '#ffe0ea'], 5)],
  pack_beacon: () => [gleams(['#fff0a0'], { mote: 'glow', n: 2, at: [0, 0.45, -0.22], box: [0.02, 0.02, 0.02], size: 0.28, life: 2.2 })],
  pack_mushhouse: () => [offPack('glow', GLOW, { n: 6, at: [0, 0.36, -0.26], box: [0.2, 0.16, 0.06], go: [0, 0.06, 0], life: 2.4, size: 0.05 })],
  pack_sun: () => [gleams(['#fff0a0', '#ffc23d'], { n: 8, at: [0, 0.32, -0.21], box: [0.19, 0.18, 0.03], size: 0.09 })],
  pack_crescent: (c) => [offPack('star', [pale(c[0], 0.1), '#ffd23f'], { n: 4, box: [0.18, 0.16, 0.04], at: [0, 0.36, -0.2], spin: 0.12, size: 0.055 }), onPack(WHITE, 2)],
  pack_greatsword: (c) => [gleams([pale(c[1], 0.3), '#ffffff'], { n: 6, at: [0, 0.31, -0.17], box: [0.16, 0.2, 0.02], size: 0.085 })],
  pack_sword: () => [onPack(['#ffffff', '#cfe6ff'], 4)],
  pack_dragonegg: (c) => [offPack('glow', [pale(c[0], 0.35), '#ffd98a'], { n: 6, at: [0, 0.36, -0.24], box: [0.17, 0.17, 0.06], go: [0, 0.08, 0], life: 1.9, size: 0.06 })],
  pack_spellbook: (c) => [offPack('star', ['#ffd23f', pale(c[0], 0.3)], { n: 5, spin: 0.15, size: 0.06 }), onPack(GOLD, 3)],
  pack_trophy: (c) => [onPack([pale(c[0], 0.5), '#ffffff'], 6)],
  pack_gemheart: (c) => [offPack('heart', [c[0], pale(c[0], 0.3)], { n: 4, grow: 1.3 }), onPack(WHITE, 3)],
  pack_crystals: () => [onPack(['#9fffe0', '#a9d4ff', '#dcb4ff', '#ffffff'], 8)],
  pack_lamp: () => [offPack('puff', ['#b58cff', '#d8b8ff', '#8fb8ff'], { n: 5, at: [0.1, 0.48, -0.22], box: [0.02, 0.01, 0.02], grow: 2.2, size: 0.06, life: 1.8 }), onPack(GOLD, 2)],
  pack_folktiger: () => [offPack('paw', ['#e8a23c', '#c98452'], { n: 3, size: 0.055 })],
  pack_twinswords: () => [gleams(['#ffffff', '#cfe6ff'], { n: 5, at: [0, 0.32, -0.17], box: [0.18, 0.19, 0.02], size: 0.08 })],
  pack_jetpack: () => [...engine(0.095, 0.14), ...engine(-0.095, 0.14)],
  pack_rocket: () => engine(0, 0.16),
  pack_planet: () => [offPack('star', ['#ffd23f', '#ffe680'], { n: 4, box: [0.2, 0.12, 0.06], at: [0, 0.4, -0.24], spin: 0.12, size: 0.05 }), onPack(['#fff7d0'], 3)],
  pack_ufopack: () => [gleams(['#7dff9a', '#ffe14d', '#ff7a9c'], { mote: 'glow', n: 6, at: [0, 0.34, -0.24], box: [0.22, 0.03, 0.05], size: 0.09, life: 0.8 })],
  pack_eguitar: () => [offPack('note', ['#ff5d7e', '#5a7bff', '#ffb52e'], { n: 3, size: 0.075, at: [0, 0.52, -0.2], sway: 0.06 })],
  pack_carousel: () => [offPack('notes', ['#e2559a', '#8f5bff', '#ffb52e'], { n: 3, size: 0.075, at: [0, 0.54, -0.22], sway: 0.06 })],
  pack_coffin: () => [offPack('bat', ['#4b3466', '#5d3f80'], { n: 4, size: 0.09, flat: 2.6, go: [0, 0.26, -0.08], sway: 0.09 })],
  pack_cauldron: (c) => [offPack('bubble', [c[0], pale(c[0], 0.3)], { n: 7, grow: 1.5, size: 0.055 })],
  pack_cupramen: () => [steam([0, 0.46, -0.22], 0.05)],
  pack_potion: (c) => [offPack('bubble', [pale(c[0], 0.1)], { n: 5, grow: 1.4, size: 0.045, box: [0.03, 0.02, 0.03] })],
  pack_boombox: () => [offPack('note', ['#ff5d7e', '#5a7bff', '#36b58a'], { n: 3, size: 0.07, at: [0, 0.48, -0.2], sway: 0.06 })],

  // what is made in code and moves by itself (headthings, facethings, neckthings, capes, packthings)
  hat_halo: () => [gleams(['#fff2a8', '#ffffff'], { n: 5, at: [0, 1.04, 0], box: [0.17, 0.02, 0.15], size: 0.08 }), falls('feather', WHITE, { n: 2, at: [0, 1, 0], box: [0.3, 0.02, 0.28], go: [0, -0.2, 0], life: 3, size: 0.065, sway: 0.1, spin: 0.09 })],
  hat_aircrown: (c) => [gleams([pale(c[0], 0.3), '#ffffff'], { n: 7, at: [0, 1.05, 0], box: [0.24, 0.1, 0.22], size: 0.085 })],
  // (beside the head and behind it, none over the face)
  hat_raincloud: (c) => [{
    '#bfe0f6': falls('snow', ['#8fccf4', '#b4dff9'], { ...UNDER_CLOUD, n: 11, go: [0, -0.26, 0], life: 1.9, size: 0.055, sway: 0.02, spin: 0.08 }),
    '#ff7fa8': falls('heart', ['#ff5d7e', '#ff8fb0'], { ...UNDER_CLOUD, n: 9, go: [0, -0.3, 0], life: 1.7, size: 0.06, sway: 0.02, spin: 0 }),
    '#ffd84a': gleams(['#ffe14d', '#fff2a8'], { mote: 'bolt', n: 5, at: [0, 0.98, -0.05], box: [0.24, 0.04, 0.12], size: 0.12, life: 0.7, spin: 0 }),
  }[c[2]] ?? falls('drop', ['#4fb4ef', '#7cd0f7'], { ...UNDER_CLOUD, n: 15, go: [0, -0.85, 0], life: 0.75, size: 0.048, sway: 0, spin: 0 })],
  hat_solar: () => [gleams(['#fff7d0', '#bfe3ff'], { n: 6, at: [0, 1.08, 0], box: [0.32, 0.1, 0.3], size: 0.065 })],
  face_ledmask: (c) => [rises('pixel', [c[0], pale(c[0], 0.35)], { n: 3, at: [0, 0.8, 0.2], box: [0.24, 0.02, 0.06], go: [0, 0.16, 0.02], life: 1.6, size: 0.05 })],
  neck_windscarf: () => [falls('leaf', ['#8fd45a', '#f0b93f', '#6cbf45'], { n: 5, at: [0, 0.6, 0.1], box: [0.4, 0.24, 0.12], go: [0, -0.03, -0.42], life: 1.7, size: 0.05, sway: 0.05, spin: 0.5 })],
  pack_royalcape: () => [gleams(GOLD, { n: 7, at: [0, 0.28, -0.22], box: [0.22, 0.2, 0.05], size: 0.085 })],
  pack_starcape: () => [offPack('star', ['#ffe27a', '#fff6cf'], { n: 6, at: [0, 0.16, -0.26], box: [0.22, 0.08, 0.05], go: [0, -0.05, -0.12], life: 1.8, size: 0.05, spin: 0.12 }), gleams(WHITE, { n: 5, at: [0, 0.3, -0.22], box: [0.2, 0.18, 0.04], size: 0.065 })],
  pack_feathercape: (c) => [falls('feather', [pale(c[0], 0.3), pale(c[1], 0.3)], { n: 5, at: [0, 0.3, -0.24], box: [0.3, 0.1, 0.08], go: [0, -0.12, -0.06], life: 2.4, size: 0.07, sway: 0.07, spin: 0.09 })],
  pack_flamecape: (c) => [offPack('flame', [c[1], c[2], c[0]], { n: 11, at: [0, 0.16, -0.26], box: [0.24, 0.05, 0.05], go: [0, 0.3, -0.06], life: 1.1, size: 0.075, grow: 0.35, sway: 0.02 })],
  pack_scalecape: () => [offPack('bubble', ['#6fc6ef', '#a5e0f7'], { n: 6, at: [0, 0.24, -0.26], box: [0.24, 0.14, 0.05], grow: 1.4, size: 0.055 }), gleams(WHITE, { n: 4, at: [0, 0.28, -0.22], box: [0.2, 0.16, 0.04], size: 0.065 })],
  pack_ninetails: (c) => [rounds('wisp', [c[1], pale(c[1], 0.3)], { n: 4, at: [0, 0.52, -0.06], round: [0.52, 0.12, 0.07], size: 0.095 })],
  pack_dragontail: (c) => [offPack('glow', [pale(c[2], 0.25), '#ffd98a'], { n: 6, at: [0, 0.2, -0.34], box: [0.16, 0.1, 0.12], go: [0, 0.12, 0], life: 1.7, size: 0.055 }), gleams(WHITE, { n: 3, at: [0, 0.22, -0.34], box: [0.12, 0.08, 0.12], size: 0.065 })],
  pack_peacock: (c) => [gleams([pale(c[1], 0.3), pale(c[2], 0.4), '#ffffff'], { n: 11, at: [0, 0.6, -0.24], box: [0.44, 0.3, 0.04], size: 0.085 })],
  pack_neonwings: (c) => [onWings([pale(c[0], 0.3), pale(c[1], 0.3)], 9), offWings('glow', [c[0], c[1]], { n: 5, size: 0.05, spin: 0 })],
  pack_pixelwings: (c) => [offWings('pixel', [c[2], pale(c[0], 0.3)], { n: 6, go: [0, 0.18, 0], size: 0.06, spin: 0, sway: 0 })],
  pack_balloons: (c) => [falls('confetti', c, { n: 12, at: [0, 0.98, -0.26], box: [0.32, 0.1, 0.18], go: [0, -0.34, 0], life: 2.1, size: 0.042, spin: 0.4, flat: 1 })],
  pack_ferris: () => [gleams(['#fff0b0', '#ffffff', '#ffd0e4'], { n: 7, at: [0, 0.365, -0.275], box: [0.14, 0.14, 0.01], size: 0.07 })],
  pack_cuckoo: () => [offPack('notes', ['#e2559a', '#5a7bff', '#36b58a'], { n: 3, size: 0.07, at: [0, 0.5, -0.26], sway: 0.05 })],
  pack_paperplanes: () => [rounds('puff', ['#ffffff', '#eaf4ff'], { n: 4, at: [0, 0.4, 0], round: [0.5, 0.05, 0.05], size: 0.085 })],
  pack_magiccircle: (c) => [rises('glow', [c[0], c[1]], { n: 8, at: [0, 0.44, -0.27], box: [0.36, 0.22, 0.04], go: [0, 0.14, 0], life: 2, size: 0.05 }), gleams([c[0]], { n: 5, at: [0, 0.53, -0.28], box: [0.36, 0.34, 0.02], size: 0.08 })],
  pack_swordwings: (c) => [gleams([pale(c[0], 0.6), pale(c[2], 0.4)], { n: 8, at: [0, 0.55, -0.25], box: [0.4, 0.26, 0.03], size: 0.085 })],
};

/** what the store says of it */
const SAYS: Partial<Record<Mote, string>> = {
  gleam: '반짝반짝 빛나요', glow: '은은하게 빛나요', star: '별이 떠올라요', petal: '꽃잎이 흩날려요', snow: '눈송이가 내려요', heart: '하트가 떠올라요', note: '음표가 떠올라요', notes: '음표가 떠올라요', flame: '불꽃이 피어올라요', wisp: '신비한 불꽃이 피어올라요',
  leaf: '나뭇잎이 흩날려요', maple: '단풍잎이 흩날려요', bubble: '방울이 보글보글 올라가요', drop: '물방울이 튀어요', bat: '박쥐가 날아올라요', coin: '금화가 튀어 올라요', puff: '김이 모락모락 나요', feather: '깃털이 흩날려요', pixel: '게임 하트가 떠올라요', paw: '발자국이 떠올라요',
};
const ITS_OWN: Record<string, string> = {
  hat_tree: '전구가 반짝여요', hat_lighthouse: '등불이 빛나요', pack_beacon: '등불이 빛나요', hat_dragon: '입에서 불꽃을 뿜어요', hat_unicorn: '무지개처럼 반짝여요', hat_cloud: '무지개처럼 반짝여요', hat_aurora: '오로라처럼 반짝여요', hat_disco: '무지개빛 조명이 돌아요', hat_ufo: '불빛이 깜빡여요', pack_ufopack: '불빛이 깜빡여요',
  hat_antlers: '반딧불이가 날아다녀요', face_spirit: '반딧불이가 날아다녀요', pack_mushhouse: '반딧불이가 날아다녀요', hat_gumiho: '여우불이 맴돌아요', hat_gear: '증기가 푹푹 나와요', hat_candle: '촛불이 은은하게 빛나요', face_visor: '네온이 번쩍여요', pack_cabin: '굴뚝에서 연기가 나요', pack_fireplace: '불씨가 날려요',
  pack_sun: '햇살이 반짝여요', pack_greatsword: '검에서 빛이 나요', pack_dragonegg: '알이 신비하게 빛나요', pack_lamp: '요술 연기가 피어올라요', pack_jetpack: '불꽃을 뿜어요', pack_rocket: '불꽃을 뿜어요', pack_neonwings: '네온이 번쩍여요', pack_ninetails: '여우불이 맴돌아요', pack_dragontail: '불씨가 피어올라요',
  // (what moves by itself)
  hat_halo: '머리 위에 둥둥 떠 있어요', hat_aircrown: '머리 위에 둥둥 떠 있어요', hat_raincloud: '머리 위에만 내려요', hat_solar: '행성들이 빙글빙글 돌아요', hat_dizzy: '별이 빙글빙글 돌아요', hat_idea: '전구가 반짝 떠올라요', hat_propeller: '프로펠러가 빙글빙글 돌아요', hat_hearthop: '하트가 통통 흔들려요', hat_starhop: '별이 통통 흔들려요', hat_fightband: '끈이 바람에 휘날려요', hat_sprout: '새싹이 살랑거려요', hat_hairfly: '나비가 날갯짓해요', hat_daenggi: '댕기가 살랑거려요',
  hat_catears: '귀가 쫑긋거려요', hat_bunnyears: '귀가 쫑긋거려요', hat_foxears: '귀가 쫑긋거려요', hat_bearears: '귀가 쫑긋거려요', hat_frogeyes: '눈이 통통 흔들려요',
  face_monocle: '줄이 달랑거려요', face_ledmask: '표정이 계속 바뀌어요', face_bubblegum: '풍선껌을 불어요', face_fishbite: '물고기가 파닥거려요', face_partyhorn: '피리를 뿌 불어요', face_pacifier: '고리가 달랑거려요', face_tongue: '혀를 낼름거려요', face_snot: '콧방울이 커졌다 작아져요', face_grassblade: '풀잎이 까딱거려요',
  neck_windscarf: '바람에 길게 휘날려요', neck_norigae: '술이 찰랑거려요', neck_necktie: '바람에 살랑거려요', neck_stethoscope: '달랑달랑 흔들려요', neck_idcard: '달랑달랑 흔들려요', neck_dogtags: '달랑달랑 흔들려요', neck_lightstring: '꼬마전구가 깜빡여요', neck_popcornpail: '팝콘이 톡톡 튀어요',
  pack_balloons: '풍선이 둥실둥실 떠다녀요', pack_ferris: '관람차가 천천히 돌아요', pack_cuckoo: '뻐꾸기가 나와서 노래해요', pack_paperplanes: '종이비행기가 맴돌아요', pack_magiccircle: '마법진이 빛나며 돌아요', pack_swordwings: '칼날이 둥둥 떠 있어요',
  pack_windupkey: '태엽이 천천히 돌아요', pack_pinwheel: '달리면 쌩쌩 돌아요', pack_turntable: '레코드판이 빙글빙글 돌아요', pack_windmill: '풍차가 빙글빙글 돌아요', pack_flagpack: '깃발이 펄럭여요', pack_pirateflag: '깃발이 펄럭여요',
};
/** what everything of a kind does: said alone, and before something else */
const KIND_SAYS: Partial<Record<string, readonly [string, string]>> = { wing: ['날개가 펄럭여요', '날개가 펄럭이고'], cape: ['바람에 펄럭여요', '바람에 펄럭이고'], tail: ['꼬리가 살랑거려요', '꼬리가 살랑거리고'] };
/** What a thing does while it is worn, in a few words; null when it only lies there. */
export function thingSays(id: string): string | null {
  const flows = THING_FLOWS[id]?.(['#ffffff', '#ffffff', '#ffffff', '#ffffff']);
  const says = ITS_OWN[id] ?? (flows && (SAYS[flows[0].mote] ?? SAYS.gleam!));
  const kind = KIND_SAYS[PACKS.find((d) => wearId('pack', d.id) === id)?.theme ?? ''];
  if (!kind) return says ?? null;
  return says ? `${kind[1]} ${says}` : kind[0];
}

/** What flies from these things (what the store calls each, its colouring and that one's colours), all on one bone; null when nothing does. */
export function thingFlow(things: readonly (readonly [id: string, color: number, colors: readonly string[]])[], up: number): THREE.Points | null {
  const on = things.filter(([id]) => THING_FLOWS[id]);
  if (!on.length) return null;
  return motes(on.map(([id, k]) => `${id}:${k}`).join('|'), on.flatMap(([id, , c]) => THING_FLOWS[id](c)), up);
}

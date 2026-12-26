// Automatic rigs + procedural animation for the Higgsfield character and
// animal models. The skeleton is placed by measuring each mesh (crotch,
// shoulders, neck, belly, legs), skin weights come from those regions, and
// the motion (walk, run, hop, waddle, swim, attack...) is procedural.

import * as THREE from 'three';
import { getModel } from './models';

import { inkMat, outlineMat, toon } from './toon';
import { EMOTE_BY_ID } from '../../shared/data/emotes';
import type { AttackMove } from '../../shared/data/creatures';
export { outlineMat, toon } from './toon';

/** biped: people and robots; quad: four-legged animals; bird: two-legged
 * birds; hop: hares; seal: crawls; float: ghosts. */
export type RigKind = 'biped' | 'quad' | 'bird' | 'hop' | 'seal' | 'float';

export interface Rig {
  kind: RigKind;
  root: THREE.Group;
  body: THREE.SkinnedMesh;
  mats: THREE.Material[];
  /** biped: root,hips,spine,head,legL,legR,armL,armR
   *  quad/hop/seal: root,body,head,tail,FL,FR,BL,BR
   *  bird: root,body,head,tail,legL,legR,wingL,wingR */
  b: THREE.Bone[];
  restY: number;
  height: number;
  /** creatures: how far forward the body's own bone lies, and how far the nose reaches (unit height) */
  restZ?: number;
  nose?: number;
  /** the bones as the walk left them, while an attack is laid over it */
  under?: { p: THREE.Vector3; r: THREE.Euler }[];
  posed?: boolean;
  phase: number;
  lean: number;
  swing: number;
  /** shoulder to hand, unit height (bipeds) */
  armLen: number;
  /** the right hand's grip point relative to the right arm bone (unit height) */
  hand: THREE.Vector3;
  /** swimming (bipeds): how far into the swim pose (0..1), how much of it is the
   * front crawl rather than treading water, and the stroke's phase */
  swimW?: number;
  crawlW?: number;
  swimPh?: number;
  /** the parts-made player (chibi.ts): flattens the hair under a hat found in the game, folds a hood and lowers a tail under a backpack, and puts on an emote's face */
  chibi?: { look: import('./chibi').Look; wearing(hat: boolean, pack: boolean): void; face(kind: string | null, t: number): void };
  /** the model a rig made from a GLB was made from (its key) */
  model?: string;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const damp = (cur: number, to: number, k: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-k * dt));

interface Layout {
  joints: THREE.Vector3[]; // world-space joint positions per bone (unit height)
  parents: number[];
  weights: (x: number, y: number, z: number, out: Float32Array, i: number) => void;
}

// ---------------------------------------------------------------- measuring
function bounds(pos: THREE.BufferAttribute) {
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < pos.count; i++) {
    min.min(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    max.max(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  return { min, max };
}

/**
 * The sleeves, measured: in thin horizontal slices between hip and shoulder
 * a sleeve shows up as its own small loop of vertices at the side. Their
 * inner edge is where arm meets body; where the run of loops stops is the
 * shoulder. Null when the loops can't be followed far enough.
 */
function findSleeves(pos: THREE.BufferAttribute, crotch: number): { armX: number; shoulder: number } | null {
  const n = pos.count;
  const slices: { y: number; cx: number; inner: number }[] = [];
  for (let y = crotch + 0.03; y < 0.62; y += 0.015) {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) if (pos.getX(i) > 0 && Math.abs(pos.getY(i) - y) < 0.014) pts.push([pos.getX(i), pos.getZ(i)]);
    // group the slice's points into loops (points closer than 3cm join up)
    const lab = new Int32Array(pts.length).fill(-1);
    let best: { cx: number; inner: number } | null = null;
    for (let i = 0, c = 0; i < pts.length; i++, c++) {
      if (lab[i] >= 0) continue;
      lab[i] = c;
      const st = [i];
      const members: number[] = [];
      while (st.length) {
        const a = st.pop()!;
        members.push(a);
        for (let j = 0; j < pts.length; j++) {
          if (lab[j] >= 0) continue;
          const dx = pts[a][0] - pts[j][0];
          const dz = pts[a][1] - pts[j][1];
          if (dx * dx + dz * dz < 0.0009) {
            lab[j] = c;
            st.push(j);
          }
        }
      }
      if (members.length < 5) continue;
      let lo = Infinity;
      let hi = -Infinity;
      let sx = 0;
      for (const m of members) {
        lo = Math.min(lo, pts[m][0]);
        hi = Math.max(hi, pts[m][0]);
        sx += pts[m][0];
      }
      if (lo < 0.1 || hi - lo > 0.16) continue;
      const cx = sx / members.length;
      if (!best || cx > best.cx) best = { cx, inner: lo };
    }
    if (best) slices.push({ y, ...best });
  }
  const median = (a: number[]) => {
    const s = [...a].sort((p, q) => p - q);
    return s[Math.floor(s.length / 2)];
  };
  const mid = slices.filter((s) => s.y >= crotch + 0.1 && s.y <= crotch + 0.25);
  if (mid.length < 3) return null;
  const mcx = median(mid.map((s) => s.cx));
  // the longest run of slices that keep to the sleeve (one missing slice allowed)
  let run: typeof slices = [];
  let cur: typeof slices = [];
  for (const s of slices) {
    if (Math.abs(s.cx - mcx) >= 0.045 || s.inner <= 0.14) continue;
    if (cur.length && s.y - cur[cur.length - 1].y > 0.031) {
      if (cur.length > run.length) run = cur;
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length > run.length) run = cur;
  if (run.length < 5) return null;
  return {
    armX: Math.min(0.26, Math.max(0.17, median(run.map((s) => s.inner)) - 0.01)),
    shoulder: Math.min(0.5, Math.max(0.38, run[run.length - 1].y - 0.02)),
  };
}

function bipedLayout(pos: THREE.BufferAttribute): Layout {
  const n = pos.count;
  const X = (i: number) => pos.getX(i);
  const Y = (i: number) => pos.getY(i);
  // crotch: lowest height where the centre line is filled
  let crotch = 0.2;
  for (let s = 0.04; s < 0.42; s += 0.01) {
    let c = 0;
    for (let i = 0; i < n; i++) if (Math.abs(X(i)) < 0.025 && Math.abs(Y(i) - s) < 0.012) c++;
    if (c >= 3) {
      crotch = s;
      break;
    }
  }
  crotch = Math.min(0.34, Math.max(0.12, crotch));
  // arms: a gap in |x| between torso and hanging arms
  const bins = new Array(40).fill(0);
  for (let i = 0; i < n; i++) {
    const y = Y(i);
    if (y < crotch + 0.03 || y > crotch + 0.2) continue;
    const b = Math.floor(Math.abs(X(i)) / 0.01);
    if (b < 40) bins[b]++;
  }
  let armX = 0.19;
  let best = Infinity;
  for (let b = 11; b < 30; b++) {
    const v = bins[b] + bins[b + 1] * 0.5 + bins[b - 1] * 0.5;
    if (v < best && bins.slice(b + 1).some((c) => c > 4)) {
      best = v;
      armX = (b + 0.5) * 0.01;
    }
  }
  // shoulders: top of the arm region
  let shoulder = crotch + 0.2;
  for (let i = 0; i < n; i++) if (Math.abs(X(i)) > armX + 0.02 && Y(i) < 0.62 && Y(i) > shoulder) shoulder = Y(i);
  shoulder = Math.min(0.58, shoulder) - 0.02;
  // where that guess clearly failed (the arm line inside the jacket, or the
  // shoulder up at the head), measure the sleeves themselves instead
  if (armX < 0.16 || shoulder >= 0.55) {
    const sl = findSleeves(pos, crotch);
    if (sl) {
      armX = sl.armX;
      shoulder = sl.shoulder;
    }
  }
  // neck: narrowest torso slice just above the shoulders
  let neck = shoulder + 0.04;
  let minW = Infinity;
  for (let s = shoulder - 0.03; s < shoulder + 0.14; s += 0.01) {
    let w = 0;
    for (let i = 0; i < n; i++) if (Math.abs(Y(i) - s) < 0.008 && Math.abs(X(i)) < armX) w = Math.max(w, Math.abs(X(i)));
    if (w > 0 && w < minW) {
      minW = w;
      neck = s;
    }
  }
  const legX = Math.max(0.05, armX * 0.5);
  const joints = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, crotch, 0),
    new THREE.Vector3(0, (crotch + shoulder) / 2, 0),
    new THREE.Vector3(0, neck, 0),
    new THREE.Vector3(legX, crotch, 0),
    new THREE.Vector3(-legX, crotch, 0),
    new THREE.Vector3(armX, shoulder, 0),
    new THREE.Vector3(-armX, shoulder, 0),
  ];
  return {
    joints,
    parents: [-1, 0, 1, 2, 1, 1, 2, 2],
    weights: (x, y, _z, w) => {
      const leg = smooth(crotch + 0.035, crotch - 0.025, y);
      const side = smooth(-0.03, 0.03, x);
      w[4] = leg * side;
      w[5] = leg * (1 - side);
      const band = smooth(crotch - 0.01, crotch + 0.04, y) * smooth(shoulder + 0.05, shoulder - 0.01, y);
      const arm = band * smooth(armX - 0.025, armX + 0.02, Math.abs(x)) * (1 - leg);
      w[x > 0 ? 6 : 7] = arm;
      const rest = Math.max(0, 1 - leg - arm);
      const head = smooth(neck - 0.03, neck + 0.04, y);
      w[3] = rest * head;
      const lower = smooth(crotch + 0.1, crotch + 0.02, y);
      w[1] = rest * (1 - head) * lower;
      w[2] = rest * (1 - head) * (1 - lower);
    },
  };
}

/** Which vertices are one and the same point (the mesh is split along its texture seams). */
function weldMap(pos: THREE.BufferAttribute): { weld: Int32Array; count: number } {
  const at = new Map<string, number>();
  const weld = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(pos.getX(i) * 2e4) + ',' + Math.round(pos.getY(i) * 2e4) + ',' + Math.round(pos.getZ(i) * 2e4);
    let w = at.get(k);
    if (w === undefined) at.set(k, (w = at.size));
    weld[i] = w;
  }
  return { weld, count: at.size };
}

interface Legs {
  /** per vertex: which leg it is part of, -1 the body, -2 something else that hangs down (tail, beard) */
  of: Int8Array;
  /** where each leg leaves the body, and how thick it is there */
  at: { x: number; z: number; r: number }[];
  /** the height at which they part from the body */
  y: number;
}
/** Where a loose piece below the cut stands. */
type Piece = { k: number; x: number; z: number };
/**
 * The legs, found by following the surface: cut off below the belly, each leg is
 * a piece of its own that reaches the ground. The cut starts at `from` and goes
 * down until `pick` can name them (left before right, front before hind) among
 * the pieces; null when it never can.
 */
function findLegs(geo: THREE.BufferGeometry, from: number, to: number, pick: (pieces: Piece[]) => (Piece | undefined)[] | null): Legs | null {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const { weld, count } = weldMap(pos);
  const index = geo.index;
  const tris = (index ? index.count : pos.count) / 3;
  const corner = (t: number, c: number) => (index ? index.getX(t * 3 + c) : t * 3 + c);
  for (let y = from; y > to; y -= 0.015) {
    const up = Int32Array.from({ length: count }, (_, i) => i);
    const root = (a: number) => {
      while (up[a] !== a) a = up[a] = up[up[a]];
      return a;
    };
    for (let t = 0; t < tris; t++) {
      const c = [corner(t, 0), corner(t, 1), corner(t, 2)];
      if (c.some((i) => pos.getY(i) > y)) continue;
      up[root(weld[c[1]])] = root(weld[c[0]]);
      up[root(weld[c[2]])] = root(weld[c[0]]);
    }
    const parts = new Map<number, { x: number; z: number; n: number; low: number }>();
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > y) continue;
      const k = root(weld[i]);
      const p = parts.get(k) ?? { x: 0, z: 0, n: 0, low: Infinity };
      p.x += pos.getX(i);
      p.z += pos.getZ(i);
      p.n++;
      p.low = Math.min(p.low, pos.getY(i));
      parts.set(k, p);
    }
    const pieces = [...parts].filter(([, p]) => p.low < 0.05 && p.n > 20).map(([k, p]) => ({ k, x: p.x / p.n, z: p.z / p.n }));
    const legs = pick(pieces) as Piece[] | null;
    if (!legs || legs.some((l) => !l)) continue;
    const of = new Int8Array(pos.count).fill(-1);
    const at = legs.map(() => ({ x: 0, z: 0, r: 0, n: 0 }));
    const top = (i: number) => pos.getY(i) > y - 0.07;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > y) continue;
      const k = legs.findIndex((l) => l.k === root(weld[i]));
      of[i] = k < 0 ? -2 : k;
      if (k < 0 || !top(i)) continue;
      at[k].x += pos.getX(i);
      at[k].z += pos.getZ(i);
      at[k].n++;
    }
    for (const a of at) {
      if (!a.n) return null;
      a.x /= a.n;
      a.z /= a.n;
    }
    for (let i = 0; i < pos.count; i++) if (of[i] >= 0 && top(i)) at[of[i]].r = Math.max(at[of[i]].r, Math.hypot(pos.getX(i) - at[of[i]].x, pos.getZ(i) - at[of[i]].z));
    return { of, at, y };
  }
  return null;
}

/** Four-legged (and hopping / crawling) animals, head towards +z. */
function quadLayout(geo: THREE.BufferGeometry, kind: RigKind): Layout {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const { min, max } = bounds(pos);
  const L = max.z - min.z;
  const zc = (min.z + max.z) / 2;
  const top = max.y;
  // the feet: everything near the ground; the widest gap along the body parts the front pair from the hind pair
  const feet: number[] = [];
  let mid = 0;
  for (let i = 0; i < n; i++) if (pos.getY(i) < 0.05) feet.push(i);
  for (const i of feet) mid += pos.getX(i) / feet.length;
  const along = feet.map((i) => pos.getZ(i)).sort((a, b) => a - b);
  let cut = zc;
  let gap = 0;
  for (let i = 1; i < along.length; i++) {
    const d = along[i] - along[i - 1];
    if (d <= gap || along[i] < zc - L * 0.25 || along[i - 1] > zc + L * 0.25) continue;
    gap = d;
    cut = (along[i] + along[i - 1]) / 2;
  }
  const crawls = kind === 'seal' || gap < L * 0.05;
  const mean = (list: number[], of: (i: number) => number, none: number) => (list.length ? list.reduce((t, i) => t + of(i), 0) / list.length : none);
  const zF = mean(feet.filter((i) => pos.getZ(i) > cut), (i) => pos.getZ(i), zc + L * 0.25);
  const zB = mean(feet.filter((i) => pos.getZ(i) <= cut), (i) => pos.getZ(i), zc - L * 0.25);
  const legX = Math.max(0.03, mean(feet, (i) => Math.abs(pos.getX(i) - mid), 0.08));
  // belly: the lowest point of the underside between the two pairs of legs
  let belly = Infinity;
  for (let i = 0; i < n; i++) if (Math.abs(pos.getZ(i) - cut) < gap / 2 - 0.02 && Math.abs(pos.getX(i) - mid) < legX * 0.5 && pos.getY(i) > 0.07) belly = Math.min(belly, pos.getY(i));
  belly = crawls ? 0.02 : Math.min(0.6, isFinite(belly) ? belly : 0.3);
  const zNeck = Math.min(max.z - L * 0.12, zF + L * 0.08);
  const zTail = Math.max(min.z + L * 0.08, zB - L * 0.12);
  // the back's highest line between the legs: antlers reach back over it, but belong to the head
  let back = 0;
  for (let i = 0; i < n; i++) if (Math.abs(pos.getX(i)) < legX * 0.8 && pos.getZ(i) > zB && pos.getZ(i) < zF) back = Math.max(back, pos.getY(i));
  // a foot on either side, before and behind (a tail hanging down to the ground is behind the hind legs)
  const legs = crawls ? null : findLegs(geo, belly - 0.01, belly * 0.45, (l) => {
    const foot = (front: boolean, side: number) => l.filter((p) => p.z > cut === front && (p.x - mid) * side > legX * 0.35).sort((a, b) => Math.abs(a.z - cut) - Math.abs(b.z - cut))[0];
    return [foot(true, 1), foot(true, -1), foot(false, 1), foot(false, -1)];
  });
  const at = legs?.at ?? [[1, zF], [-1, zF], [1, zB], [-1, zB]].map(([k, z]) => ({ x: mid + legX * k, z, r: L * 0.08 }));
  // they turn at the shoulder and hip, a little way up inside the body
  const up = crawls ? 0 : Math.min(0.12, (back - belly) * 0.2);
  const joints = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, belly + (top - belly) * 0.35, zc),
    new THREE.Vector3(0, belly + (top - belly) * 0.55, zNeck),
    new THREE.Vector3(0, belly + (top - belly) * 0.5, zTail),
    ...at.map((l) => new THREE.Vector3(l.x, belly + up, l.z)),
  ];
  return {
    joints,
    parents: [-1, 0, 1, 1, 1, 1, 1, 1],
    weights: (x, y, z, w, i) => {
      // below the belly each leg moves whole; above it the shoulder or thigh around it gives a little
      const own = legs ? legs.of[i] : !crawls && y < belly - 0.03 ? (z > cut ? 0 : 2) + (x > mid ? 0 : 1) : -1;
      const give = crawls || own === -2 ? 0 : smooth(belly + up * 1.6, belly - 0.03, y);
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const l = at[k];
        const near = own >= 0 ? (own === k ? 1 : 0) : (x - mid) * (l.x - mid) < -0.0004 ? 0 : smooth(l.r + 0.09, l.r, Math.hypot(x - l.x, z - l.z));
        w[4 + k] = give * near;
        sum += w[4 + k];
      }
      if (sum > 1) for (let k = 4; k < 8; k++) w[k] /= sum;
      const leg = Math.min(1, sum);
      const rest = 1 - leg;
      const antler = z > zc ? smooth(legX, legX * 1.4, Math.abs(x)) * smooth(back + 0.01, back + 0.04, y) : 0;
      const head = Math.max(antler, smooth(zNeck - L * 0.04, zNeck + L * 0.05, z));
      const tail = kind === 'seal' ? smooth(zc + L * 0.05, zc - L * 0.15, z) : smooth(zTail + L * 0.04, zTail - L * 0.04, z);
      w[2] = rest * head;
      w[3] = rest * tail * (1 - head);
      w[1] = Math.max(0, rest - w[2] - w[3]);
    },
  };
}

/** Two-legged birds, head towards +z. */
function birdLayout(geo: THREE.BufferGeometry): Layout {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const { min, max } = bounds(pos);
  const L = max.z - min.z;
  const zc = (min.z + max.z) / 2;
  // one foot on either side, under the middle of the body (a long tail trails on the ground behind)
  const legs = findLegs(geo, 0.4, 0.05, (l) => {
    const foot = (side: number) => l.filter((p) => p.x * side > 0.03).sort((a, b) => Math.abs(a.z - zc) - Math.abs(b.z - zc))[0];
    return [foot(1), foot(-1)];
  });
  let belly = legs ? legs.y : Infinity;
  if (!legs) for (let i = 0; i < n; i++) if (Math.abs(pos.getZ(i) - zc) < L * 0.12 && Math.abs(pos.getX(i)) > 0.06) belly = Math.min(belly, pos.getY(i));
  belly = Math.min(0.4, Math.max(0.06, isFinite(belly) ? belly : 0.2));
  const at = legs?.at ?? [{ x: 0.05, z: zc, r: 0 }, { x: -0.05, z: zc, r: 0 }];
  const zNeck = zc + L * 0.18;
  const top = max.y;
  const joints = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, belly + (top - belly) * 0.3, zc),
    new THREE.Vector3(0, belly + (top - belly) * 0.55, zNeck),
    new THREE.Vector3(0, belly + (top - belly) * 0.3, zc - L * 0.2),
    new THREE.Vector3(at[0].x, belly + 0.02, at[0].z),
    new THREE.Vector3(at[1].x, belly + 0.02, at[1].z),
    new THREE.Vector3(0.1, belly + (top - belly) * 0.45, zc),
    new THREE.Vector3(-0.1, belly + (top - belly) * 0.45, zc),
  ];
  return {
    joints,
    parents: [-1, 0, 1, 1, 1, 1, 1, 1],
    weights: (x, y, z, w, i) => {
      const own = legs?.of[i] ?? -1;
      const near = !legs || own >= 0 ? 1 : own === -2 ? 0 : Math.max(...at.map((l) => smooth(l.r + 0.06, l.r, Math.hypot(x - l.x, z - l.z))));
      const leg = smooth(belly + 0.03, belly - 0.02, y) * near;
      const side = own >= 0 ? 1 - own : smooth(-0.015, 0.015, x);
      w[4] = leg * side;
      w[5] = leg * (1 - side);
      const rest = 1 - leg;
      const head = smooth(zNeck - L * 0.05, zNeck + L * 0.06, z) * smooth(belly + (top - belly) * 0.3, belly + (top - belly) * 0.5, y);
      const tail = smooth(zc - L * 0.15, zc - L * 0.3, z);
      w[2] = rest * head;
      w[3] = rest * tail * (1 - head);
      w[1] = Math.max(0, rest - w[2] - w[3]);
    },
  };
}

// ---------------------------------------------------------------- skinning
const skinned = new Map<string, { geo: THREE.BufferGeometry; layout: Layout }>();

/**
 * Normals for the ink outline: welded across texture seams (so the hull does
 * not split there) and smoothed over neighbours (the generated models are
 * bumpy, and their own normals drew a doubled, broken line).
 */
function outlineNormals(geo: THREE.BufferGeometry): THREE.BufferAttribute {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const { weld, count: W } = weldMap(pos);
  const index = geo.index;
  const tris = (index ? index.count : n) / 3;
  const corner = (t: number, c: number) => weld[index ? index.getX(t * 3 + c) : t * 3 + c];
  // area-weighted face normals, summed per welded point
  let N = new Float32Array(W * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < tris; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1).sub(a);
    c.fromBufferAttribute(pos, i2).sub(a);
    b.cross(c);
    for (const w of [weld[i0], weld[i1], weld[i2]]) {
      N[w * 3] += b.x;
      N[w * 3 + 1] += b.y;
      N[w * 3 + 2] += b.z;
    }
  }
  const norm = (A: Float32Array) => {
    for (let w = 0; w < W; w++) {
      const l = Math.hypot(A[w * 3], A[w * 3 + 1], A[w * 3 + 2]) || 1;
      A[w * 3] /= l;
      A[w * 3 + 1] /= l;
      A[w * 3 + 2] /= l;
    }
  };
  norm(N);
  // a few rounds of averaging with the neighbours along the triangle edges
  for (let round = 0; round < 3; round++) {
    const M = N.slice();
    for (let t = 0; t < tris; t++) {
      const p = [corner(t, 0), corner(t, 1), corner(t, 2)];
      for (let j = 0; j < 3; j++) {
        const to = p[j] * 3;
        for (const o of [p[(j + 1) % 3], p[(j + 2) % 3]]) {
          M[to] += N[o * 3] * 0.5;
          M[to + 1] += N[o * 3 + 1] * 0.5;
          M[to + 2] += N[o * 3 + 2] * 0.5;
        }
      }
    }
    norm(M);
    N = M;
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) out.set(N.subarray(weld[i] * 3, weld[i] * 3 + 3), i * 3);
  return new THREE.BufferAttribute(out, 3);
}

function skinnedGeometry(key: string, kind: RigKind) {
  const id = key + ':' + kind;
  const hit = skinned.get(id);
  if (hit) return hit;
  const model = getModel(key);
  if (!model || !model.fromAsset) return null;
  const geo = model.geometry.clone();
  const s = 1 / model.height;
  geo.scale(s, s, s);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const layout = kind === 'biped' || kind === 'float' ? bipedLayout(pos) : kind === 'bird' ? birdLayout(geo) : quadLayout(geo, kind);
  bindSkin(geo, layout, (i) => i);
  geo.computeBoundingSphere();
  // animated limbs stay well inside a slightly larger sphere, so culling is safe
  geo.boundingSphere!.radius *= 1.35;
  const out = { geo, layout };
  skinned.set(id, out);
  return out;
}

/** Ties a shape's corners to the bones, and gives it the normals of its ink line. `own`: which corner of the model's own mesh each is (-1 none). */
function bindSkin(geo: THREE.BufferGeometry, layout: Layout, own: (i: number) => number) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const w = new Float32Array(8);
  for (let i = 0; i < n; i++) {
    w.fill(0);
    layout.weights(pos.getX(i), pos.getY(i), pos.getZ(i), w, own(i));
    const order = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4);
    let sum = 0;
    for (const k of order) sum += w[k];
    order.forEach((k, j) => {
      skinIndex[i * 4 + j] = k;
      skinWeight[i * 4 + j] = sum > 0 ? w[k] / sum : j === 0 ? 1 : 0;
    });
    if (sum === 0) skinIndex[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setAttribute('olNormal', outlineNormals(geo));
}

/**
 * Something lying on an animal's skin (a saddle): shaped on the animal at rest (its own height as the unit, head
 * to +z), it moves with the skin under it. The shape is tied to the bones once; the next rig of its kind reuses it.
 */
export function layOnSkin(r: Rig, geo: THREE.BufferGeometry, mat: THREE.Material) {
  const sk = skinned.get(r.model + ':' + r.kind)!;
  if (!geo.attributes.skinIndex) {
    bindSkin(geo, sk.layout, () => -1);
    geo.boundingSphere = sk.geo.boundingSphere!.clone();
  }
  const m = new THREE.SkinnedMesh(geo, mat);
  m.bind(r.body.skeleton, r.body.bindMatrix);
  m.castShadow = true;
  r.root.add(m);
  if (outline) {
    const ol = new THREE.SkinnedMesh(geo, outline);
    ol.bind(r.body.skeleton, r.body.bindMatrix);
    r.root.add(ol);
  }
}

const matCache = new Map<string, THREE.MeshToonMaterial>();
let outline: THREE.MeshBasicMaterial | null = null;

/** A rigged, outlined, toon-shaded model, or null if the key has no GLB. */
export function makeRig(key: string, height: number, hue = 0, withOutline = true, kind: RigKind = 'biped', paint = ''): Rig | null {
  const sk = skinnedGeometry(key, kind);
  if (!sk) return null;
  const { geo, layout } = sk;
  const bones = layout.joints.map(() => new THREE.Bone());
  layout.joints.forEach((j, i) => {
    const p = layout.parents[i];
    bones[i].position.copy(p < 0 ? j : j.clone().sub(layout.joints[p]));
    if (p >= 0) bones[p].add(bones[i]);
  });
  const skeleton = new THREE.Skeleton(bones);
  const mkey = key + ':' + hue + ':' + paint;
  let mat = matCache.get(mkey);
  if (!mat) {
    const src = getModel(key)!.material as THREE.MeshToonMaterial;
    mat = toon({ map: src.map ?? null }, 0.45, hue, false, paint);
    matCache.set(mkey, mat);
  }
  const bodyMat = mat.clone();
  bodyMat.onBeforeCompile = mat.onBeforeCompile;
  bodyMat.customProgramCacheKey = mat.customProgramCacheKey;
  const body = new THREE.SkinnedMesh(geo, bodyMat);
  body.add(bones[0]);
  body.bind(skeleton);
  body.castShadow = true;
  const group = new THREE.Group();
  group.add(body);
  if (withOutline) {
    if (!outline) outline = inkMat();
    const ol = new THREE.SkinnedMesh(geo, outline);
    ol.bind(skeleton, body.bindMatrix);
    group.add(ol);
  }
  group.scale.setScalar(height);
  const armLen = kind === 'biped' || kind === 'float' ? (bones[2].position.y + bones[7].position.y) * 0.9 : 0;
  // where the mesh's right hand really is: the lowest point of the vertices the right arm carries,
  // as an offset from the shoulder joint (unit height, rest pose)
  const hand = new THREE.Vector3(0, -armLen, 0);
  if (kind === 'biped' || kind === 'float') {
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const j = layout.joints[7];
    let lowY = Infinity;
    const acc = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === 7) w += sw.getComponent(i, c);
      if (w < 0.6) continue;
      const y = pos.getY(i);
      if (y < lowY - 0.004) {
        lowY = y;
        acc.set(0, 0, 0);
        n = 0;
      }
      if (y <= lowY + 0.02) {
        acc.x += pos.getX(i);
        acc.z += pos.getZ(i);
        n++;
      }
    }
    if (n) hand.set(acc.x / n - j.x, lowY + 0.025 - j.y, acc.z / n - j.z);
  }
  if (!geo.boundingBox) geo.computeBoundingBox();
  return {
    kind, root: group, body, mats: [bodyMat], b: bones, restY: bones[1].position.y, restZ: bones[1].position.z, nose: geo.boundingBox!.max.z,
    height, phase: Math.random() * 6, lean: 0, swing: 0, armLen, hand, model: key,
  };
}

/** A creature's attack under way. */
export interface Attack {
  move: AttackMove;
  /** seconds since it began to draw back */
  t: number;
  /** the paw it strikes with: 1 its left, -1 its right */
  side: number;
  /** how far ahead of its nose the target is (units) */
  gap: number;
}

export interface AnimInput {
  /** ground speed in units per second */
  speed: number;
  walk: number;
  run: number;
  sprint: number;
  air?: boolean;
  attack?: boolean;
  swim?: boolean;
  sit?: boolean;
  /** in the saddle: half the width of the animal's back there (units; the legs go down either side of it) */
  ride?: number;
  /** tipped forward as a whole (radians): as the animal under it is */
  pitch?: number;
  /** an animal ridden: its head held this much lower (radians), clear of its rider's face */
  bow?: number;
  dead?: boolean;
  /** holding a gun: 1 one-handed, 2 two-handed */
  gun?: number;
  /** holding something else in the right hand */
  holds?: boolean;
  /** gun raised to shoot */
  aim?: boolean;
  /** rowing a boat: stroke phase (radians) */
  row?: number;
  rowing?: boolean;
  /** seated in a boat with a fishing rod held out in front (the oars let go) */
  rodOut?: boolean;
  /** one swing of an axe or pickaxe: 0..1 through wind-up, blow and recovery */
  strike?: number;
  /** the blow lands low (pickaxe on a rock) rather than at trunk height (axe) */
  strikeLow?: boolean;
  /** throwing: 0..1 drawing the arm back (held at 1 while aiming), 1..2 the throw itself */
  throwK?: number;
  /** gun kick right after a shot: 1 at the shot, fading to 0 */
  recoil?: number;
  /** one sideways slash (machete, hatchet): 0..1 through wind-up to the right, sweep across, recovery */
  slash?: number;
  /** a power tool: carried in the right hand, or (k -> 1) held out in front with both hands;
   * use: running it; jack: a hammer drill (thrusts) rather than a saw (sways) */
  power?: { use: boolean; jack: boolean; k?: number };
  /** an emote being acted out, and seconds since it started */
  emote?: string;
  emoteT?: number;
  /** a creature's attack: laid over the walk */
  atk?: Attack;
  t: number;
}

/**
 * Sideways slash keyframes at progress s. The arms are short, so the sweep comes
 * mostly from turning the upper body: tw is the torso twist (+ brings the right
 * shoulder forward, round to the left), psi the arm's swing about the right
 * shoulder in torso space (+ out to the right, 0 straight ahead, - across).
 * The blade crosses the front at STRIKE_HIT.
 */
type SlashKey = { tw: number; psi: number; lean: number; armX: number; armZ: number };
const SLASH_READY: SlashKey = { tw: 0, psi: 0.55, lean: 0.04, armX: -0.55, armZ: -0.15 };
const SLASH_BACK: SlashKey = { tw: -0.7, psi: 1.35, lean: 0, armX: -1.15, armZ: -1.25 }; // drawn back out to the right
const SLASH_ACROSS: SlashKey = { tw: 1.12, psi: -0.3, lean: 0.18, armX: -1.35, armZ: 0.4 }; // swept round to the left
function slashKey(s: number): SlashKey {
  const ease = (k: number) => k * k * (3 - 2 * k);
  const mix = (p: SlashKey, q: SlashKey, k: number): SlashKey => ({
    tw: p.tw + (q.tw - p.tw) * k, psi: p.psi + (q.psi - p.psi) * k, lean: p.lean + (q.lean - p.lean) * k,
    armX: p.armX + (q.armX - p.armX) * k, armZ: p.armZ + (q.armZ - p.armZ) * k,
  });
  if (s < 0.36) return mix(SLASH_READY, SLASH_BACK, ease(s / 0.36));
  if (s < 0.64) {
    const k = (s - 0.36) / 0.28;
    return mix(SLASH_BACK, SLASH_ACROSS, k * k * (2 - k)); // fast through the middle
  }
  if (s < 0.7) return SLASH_ACROSS;
  return mix(SLASH_ACROSS, SLASH_READY, ease((s - 0.7) / 0.3));
}
/** Sideways slash at progress s: [arm x, arm z, body twist, lean]. */
function slashPose(s: number): [number, number, number, number] {
  const k = slashKey(s);
  return [k.armX, k.armZ, k.tw, k.lean];
}

/** Wind-up, blow and recovery of an overhead strike, as [arm angle, body lean, dip] for progress s (0..1). */
export const STRIKE_HIT = 0.5; // the blow lands at this point of the swing

/** How a tool sits in the fist (relative to the arm bone, which hangs along -y): carried upright in front. */
export const TOOL_GRIP = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.95, 0, 0));
/** During a swing the handle runs on from the arms (wrist cocked a little), so the head goes over the shoulder and comes down in front. */
const STRIKE_COCK = Number((globalThis as { STRIKE_COCK?: number }).STRIKE_COCK ?? 0.55);
const STRIKE_GRIP = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI - STRIKE_COCK, 0, 0));
/** During a slash the blade lies flat to the swing, its edge leading (turned a quarter about the handle). */
const SLASH_TURN = Number((globalThis as { SLASH_TURN?: number }).SLASH_TURN ?? Math.PI / 2);
const SLASH_GRIP = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI - 0.35, 0, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SLASH_TURN));
/** Grip for a held tool at swing progress s (undefined: not swinging); slash: a sideways swing. */
export function toolGrip(s: number | undefined, out: THREE.Quaternion, slash = false): THREE.Quaternion {
  if (s === undefined || s < 0 || s > 1) return out.copy(TOOL_GRIP);
  if (slash) {
    const k = s < 0.2 ? s / 0.2 : s > 0.8 ? (1 - s) / 0.2 : 1;
    return out.copy(TOOL_GRIP).slerp(SLASH_GRIP, k * k * (3 - 2 * k));
  }
  // turn into the swing grip quickly, back to carrying at the end
  const k = s < 0.18 ? s / 0.18 : s > 0.8 ? (1 - s) / 0.2 : 1;
  const e = k * k * (3 - 2 * k);
  return out.copy(TOOL_GRIP).slerp(STRIKE_GRIP, e);
}
function strikePose(s: number, low: boolean): [number, number, number] {
  const ease = (k: number) => k * k * (3 - 2 * k);
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  const READY = -0.55;
  const UP = -2.85; // raised high over the head, tool behind
  const DOWN = low ? -0.5 : -1.0; // brought down in front: into a rock, or level into a trunk
  if (s < 0.38) {
    const k = ease(s / 0.38);
    return [lerp(READY, UP, k), lerp(0.04, -0.2, k), 0];
  }
  if (s < STRIKE_HIT) {
    const k = (s - 0.38) / (STRIKE_HIT - 0.38);
    return [lerp(UP, DOWN, k * k), lerp(-0.2, low ? 0.38 : 0.26, k * k), 0.05 * k];
  }
  const k = ease(Math.min(1, (s - STRIKE_HIT) / (1 - STRIKE_HIT)));
  return [lerp(DOWN, READY, k), lerp(low ? 0.38 : 0.26, 0.04, k), 0.05 * (1 - k)];
}

const _sv = new THREE.Vector3();
const _sx = new THREE.Vector3();
const _sy = new THREE.Vector3();
const _sz = new THREE.Vector3();
const _sm = new THREE.Matrix4();
/**
 * Where a slashing blade is at swing progress s (in `parent`'s space). The hand
 * stays at arm's length from the right shoulder (which the torso twist carries
 * round), so it never sinks into the body; the handle runs on outward from the
 * fist, tipped up a little, with the edge (tool +z when edge = 1, -z when -1)
 * leading the sweep. Returns how much of the swing applies (0 at rest .. 1
 * mid-swing) to blend with the carried pose.
 */
export function slashHold(r: Rig, s: number, edge: 1 | -1, parent: THREE.Object3D, pos: THREE.Vector3, quat: THREE.Quaternion): number {
  if (s < 0 || s > 1) return 0;
  const ease = (k: number) => k * k * (3 - 2 * k);
  const w = s < 0.15 ? ease(s / 0.15) : s > 0.9 ? ease((1 - s) / 0.1) : 1;
  const k = slashKey(s);
  r.b[7].getWorldPosition(_sv);
  parent.worldToLocal(_sv);
  // the arm's direction: psi about the shoulder in torso space, turned with the torso
  const ax = -Math.sin(k.psi);
  const az = Math.cos(k.psi);
  const c = Math.cos(k.tw);
  const sn = Math.sin(k.tw);
  _sy.set(ax * c + az * sn, -0.25, -ax * sn + az * c).normalize();
  pos.copy(_sv).addScaledVector(_sy, r.hand.length() * 0.97);
  // handle: on out from the fist, nearly level
  _sy.y = 0;
  _sy.normalize();
  _sy.y = 0.2;
  _sy.normalize();
  _sz.set(_sy.z, 0, -_sy.x).normalize().multiplyScalar(edge); // across the handle, the way it sweeps
  _sx.crossVectors(_sy, _sz).normalize();
  _sz.crossVectors(_sx, _sy).normalize();
  _sm.makeBasis(_sx, _sy, _sz);
  quat.setFromRotationMatrix(_sm);
  return w;
}

const _reach = new THREE.Vector3();
const _rest = new THREE.Vector3();
/**
 * Point an arm (6 = left, 7 = right) so its hand lands on `target` (world
 * space): the hand stays on a held tool or gun however it moves. Call after
 * animateRig, with the rig's world matrices up to date.
 */
export function reachFor(r: Rig, bone: 6 | 7, target: THREE.Vector3, stretch = 1) {
  const arm = r.b[bone];
  const parent = arm.parent;
  if (!parent) return;
  parent.updateWorldMatrix(true, false);
  _reach.copy(target);
  parent.worldToLocal(_reach).sub(arm.position);
  if (_reach.lengthSq() < 1e-8) return;
  _rest.copy(r.hand);
  if (bone === 6) _rest.x = -_rest.x;
  arm.scale.y = Math.min(stretch, Math.max(1, _reach.length() / _rest.length()));
  arm.quaternion.setFromUnitVectors(_rest.normalize(), _reach.normalize());
  arm.updateMatrixWorld(true);
}

export function animateRig(r: Rig, a: AnimInput, dt: number) {
  if (r.posed) {
    // the attack of the last frame comes off again: the walk goes on from where it was
    r.b.forEach((b, i) => {
      b.position.copy(r.under![i].p);
      b.rotation.copy(r.under![i].r);
      b.scale.setScalar(1);
    });
    r.posed = false;
  }
  if (r.kind === 'biped' || r.kind === 'float') animateBiped(r, a, dt);
  else if (r.kind === 'bird') animateBird(r, a, dt);
  else animateQuad(r, a, dt);
  if (a.atk && !a.dead && a.atk.t < a.atk.move.dur) {
    r.under ??= r.b.map(() => ({ p: new THREE.Vector3(), r: new THREE.Euler() }));
    r.b.forEach((b, i) => {
      r.under![i].p.copy(b.position);
      r.under![i].r.copy(b.rotation);
    });
    r.posed = true;
    if (r.kind === 'float') poseSwoop(r, a.atk);
    else poseAttack(r, a.atk, smooth(0.1, a.walk * 0.4, a.speed));
  }
}

/** in the saddle: how far ahead the legs hang (radians) */
const RIDE_LEG = 0.55;

function animateBiped(r: Rig, a: AnimInput, dt: number) {
  const [, hips, spine, head, legL, legR, armL, armR] = r.b;
  const float = r.kind === 'float';
  const sp = a.speed;
  const runK = smooth(a.walk, a.run, sp);
  const sprintK = smooth(a.run, a.sprint, sp);
  const ride = a.ride !== undefined && !a.dead;
  const moveK = smooth(0.15, a.walk * 0.5, sp) * (a.sit || ride || a.dead ? 0 : 1);
  r.phase += dt * ((sp / r.height) * 1.6 + (sp > 0.2 ? 2 : 0));
  const ph = r.phase;
  const air = a.air ? 1 : 0;
  const sit = a.sit ? 1 : 0;
  const legAmp = float ? 0 : (0.5 + 0.45 * runK + 0.15 * sprintK) * moveK * (1 - air);
  const armAmp = (0.45 + 0.6 * runK) * moveK * (1 - air) * (float ? 0.4 : 1);
  const idle = (1 - moveK) * (a.dead ? 0 : 1);
  const t = a.t;
  let aimLook = 0;
  let aimKick = 0;
  // a twist and stretch left by reachFor last frame are cleared; the poses below only use x and z
  armL.rotation.y = 0;
  armR.rotation.y = 0;
  armL.scale.y = 1;
  armR.scale.y = 1;
  legL.rotation.x = damp(legL.rotation.x, ride ? -RIDE_LEG : Math.sin(ph) * legAmp - air * 0.75 - sit * 1.3, 18, dt);
  legR.rotation.x = damp(legR.rotation.x, ride ? -RIDE_LEG : -Math.sin(ph) * legAmp + air * 0.35 - sit * 1.3, 18, dt);
  // astride: the legs go out round the animal's sides, as far as it is wide
  const astride = ride ? Math.asin(Math.min(0.94, Math.max(0.2, (a.ride! / r.height + 0.052 - legL.position.x) / r.restY))) : 0;
  legL.rotation.z = damp(legL.rotation.z, astride, 18, dt);
  legR.rotation.z = damp(legR.rotation.z, -astride, 18, dt);
  r.b[0].rotation.x = a.pitch ?? 0;
  r.swing = a.attack ? Math.min(1, r.swing + dt * 6) : Math.max(0, r.swing - dt * 4);
  const chop = a.attack ? Math.sin(t * 14) : 0;
  const armSwing = Math.sin(ph) * armAmp;
  armL.rotation.x = damp(armL.rotation.x, -armSwing + sprintK * 0.9 - air * 0.4, 14, dt);
  armR.rotation.x = damp(armR.rotation.x, armSwing + sprintK * 0.9 - air * 0.4 + r.swing * (-1.2 + chop * 0.9), 16, dt);
  const breathe = Math.sin(t * 2.1) * 0.03 * idle;
  armL.rotation.z = damp(armL.rotation.z, -0.12 - breathe - air * 0.6 - runK * 0.12, 10, dt);
  armR.rotation.z = damp(armR.rotation.z, 0.12 + breathe + air * 0.6 + runK * 0.12, 10, dt);
  if (a.row !== undefined && !a.dead) {
    // both hands on the oars, pulling together
    const k = a.rowing ? 1 : 0.12;
    const st = Math.sin(a.row);
    armL.rotation.x = damp(armL.rotation.x, -1.05 + st * 0.6 * k, 20, dt);
    armR.rotation.x = damp(armR.rotation.x, -1.05 + st * 0.6 * k, 20, dt);
    armL.rotation.z = damp(armL.rotation.z, -0.45, 12, dt);
    armR.rotation.z = damp(armR.rotation.z, 0.45, 12, dt);
    spine.rotation.x = r.lean + st * 0.16 * k;
  } else if (a.rodOut && !a.dead) {
    // the rod out over the bow: right hand forward on the grip, left hand under it
    armR.rotation.x = damp(armR.rotation.x, -0.95, 12, dt);
    armR.rotation.z = damp(armR.rotation.z, 0.18, 12, dt);
    armL.rotation.x = damp(armL.rotation.x, -0.7, 12, dt);
    armL.rotation.z = damp(armL.rotation.z, -0.42, 12, dt);
  } else if (ride && !a.gun) {
    // the hands on the saddle's horn (the right one a little higher, clear of the saddle, with something in it)
    armL.rotation.x = damp(armL.rotation.x, -0.72, 14, dt);
    armL.rotation.z = damp(armL.rotation.z, -0.42, 14, dt);
    armR.rotation.x = damp(armR.rotation.x, a.holds ? -0.95 : -0.72, 14, dt);
    armR.rotation.z = damp(armR.rotation.z, a.holds ? 0.1 : 0.42, 14, dt);
  } else if (a.gun && !a.swim && !a.dead) {
    // weapon poses: raised to the shoulder when shooting, else carried low at the right side
    // (a long gun a little out from the hip: its butt goes past the body, not into it)
    const two = a.gun === 2;
    const aim = a.aim ? 1 : 0;
    const sway = armSwing * 0.25 * (1 - aim);
    // the shot kicks the arms (and muzzle) up, then they settle back on target
    const kick = (a.recoil ?? 0) * aim;
    armR.rotation.x = damp(armR.rotation.x, aim ? -1.45 : -0.45 + sway, 18, dt) - kick * 0.32;
    armR.rotation.z = damp(armR.rotation.z, aim ? (two ? 0.18 : 0.08) : two ? -0.12 : 0.14, 18, dt);
    if (aim) {
      armL.rotation.x = damp(armL.rotation.x, two ? -1.35 : -1.4, 18, dt) - kick * 0.28;
      armL.rotation.z = damp(armL.rotation.z, two ? -0.55 : -0.7, 18, dt);
    }
    aimLook = aim;
    aimKick = kick;
  }
  let strikeLean = 0;
  let strikeDip = 0;
  let twist = 0;
  let slashTw = 0;
  if (a.power && !a.dead && !a.swim && !a.sit) {
    // carried: the right arm hangs a little out from the body with the weight and swings
    // less; working: right hand on the rear grip, left hand on the front handle, leaning in
    const u = a.power.use ? 1 : 0;
    const k = a.power.k ?? u;
    const buzz = u * (a.power.jack ? Math.abs(Math.sin(t * 26)) * 0.12 : Math.sin(t * 30) * 0.05);
    const carryX = armR.rotation.x * 0.45 - 0.08;
    armR.rotation.x = carryX + (-0.97 - carryX) * k - buzz * k;
    armR.rotation.z = 0.16 + (0.22 - 0.16) * k;
    if (k > 0.02) {
      armL.rotation.x = armL.rotation.x + (-1.38 - armL.rotation.x) * k - buzz * k;
      armL.rotation.z = armL.rotation.z + (-0.62 - armL.rotation.z) * k;
    }
    strikeLean = k * (a.power.jack ? 0.12 : 0.22); // the body stays steady; only the tool and hands shake
    twist = u && !a.power.jack ? Math.sin(t * 6) * 0.12 : 0;
  }
  if (a.slash !== undefined && a.slash >= 0 && a.slash <= 1 && !a.dead && !a.swim && !a.sit) {
    // drawn back out to the right, swept hard across the front to the left, then back to ready
    const [armX, armZ, tw, lean] = slashPose(a.slash);
    armR.rotation.x = armX;
    armR.rotation.z = armZ;
    armL.rotation.x = -0.5;
    armL.rotation.z = -0.35;
    twist = tw;
    strikeLean = lean;
    slashTw = tw;
  }
  if (a.throwK !== undefined && a.throwK >= 0 && a.throwK <= 2 && !a.dead && !a.swim && !a.sit) {
    const ease = (k: number) => k * k * (3 - 2 * k);
    let arm: number;
    let lean: number;
    let tw: number;
    let reach: number;
    if (a.throwK <= 1) {
      // wind up: throwing arm drawn back high, shoulders turned, free arm pointing at the target
      const k = ease(a.throwK);
      arm = -0.4 + (-2.75 + 0.4) * k;
      lean = -0.12 * k;
      tw = 0.45 * k;
      reach = k;
    } else {
      // the throw: whip the arm over and forward, turn through, then settle
      const r = a.throwK - 1;
      const f = Math.min(1, r / 0.35);
      const back = r > 0.35 ? ease((r - 0.35) / 0.65) : 0;
      arm = -2.75 + (-0.7 + 2.75) * (f * f) + (-0.4 + 0.7) * back;
      lean = -0.12 + 0.42 * f - 0.3 * back;
      tw = 0.45 - 0.75 * f + 0.3 * back;
      reach = 1 - f;
    }
    armR.rotation.x = arm;
    armR.rotation.z = 0.32;
    armL.rotation.x = -1.2 * reach;
    armL.rotation.z = -0.2 - 0.2 * reach;
    strikeLean = lean;
    twist = tw;
  }
  if (a.strike !== undefined && a.strike >= 0 && a.strike <= 1 && !a.dead && !a.swim && !a.sit) {
    // both hands on the handle: raise it high, bring it down hard, recover
    const [arm, lean, dip] = strikePose(a.strike, !!a.strikeLow);
    armR.rotation.x = arm;
    armR.rotation.z = 0.16;
    armL.rotation.x = arm * 0.88;
    armL.rotation.z = -0.42;
    strikeLean = lean;
    strikeDip = dip;
  }
  const bob = Math.abs(Math.sin(ph)) * (0.016 + 0.03 * runK) * moveK * (1 - air);
  hips.position.y = r.restY + bob + Math.sin(t * 2.1) * 0.004 * idle - (sit || ride ? 0.08 : 0) + (float ? 0.05 + Math.sin(t * 2.4) * 0.04 : 0) - strikeDip * r.height * 0.4;
  r.lean = damp(r.lean, 0.08 * moveK + 0.16 * runK + 0.2 * sprintK - air * 0.1 + r.swing * 0.12, 8, dt);
  // aiming: lean into the gun a little; a shot rocks the body back
  spine.rotation.x = r.lean + strikeLean + aimLook * 0.08 - aimKick * 0.12;
  hips.rotation.y = Math.sin(ph) * 0.12 * moveK * (1 - air);
  spine.rotation.y = -Math.sin(ph) * 0.1 * moveK * (1 - air) + r.swing * chop * 0.25 + twist;
  head.rotation.x = -r.lean * 0.6 + Math.sin(t * 2.1 + 0.6) * 0.03 * idle * (1 - aimLook) + aimLook * 0.1;
  // through a slash the head keeps looking ahead while the shoulders turn
  head.rotation.y = -slashTw * 0.65;
  // cheek down to the sights
  head.rotation.z = Math.sin(t * 0.9) * 0.04 * idle * (1 - aimLook) + aimLook * 0.08;
  if (a.power?.use && !a.dead) {
    // running a power tool: head held a little down on the work, steady
    head.rotation.x = 0.32 - (r.lean + strikeLean) * 0.6;
    head.rotation.z = 0;
  }
  if (a.emote && !a.dead && !a.swim && !a.sit && moveK < 0.3) poseEmote(r, a.emote, a.emoteT ?? 0);
  r.swimW = damp(r.swimW ?? 0, a.swim && !a.dead ? 1 : 0, 7, dt);
  r.crawlW = damp(r.crawlW ?? 0, a.swim && moveK > 0.35 ? 1 : 0, 5, dt);
  if (r.swimW > 0.005) poseSwim(r, a, dt);
  else {
    hips.rotation.x = 0;
    r.swimPh = 0;
  }
}

/**
 * One arm's front-crawl stroke at phase s: [x, z] (z for the right arm; the left
 * mirrors it). With the body lying forward, x = -pi reaches out ahead of the head,
 * -pi/2 is down in the water and +pi/2 up over the back, so the angle goes
 * right round: pulled through the water to the hip, then lifted out and over.
 */
function crawlArm(s: number): [number, number] {
  const u = (s % (Math.PI * 2)) / Math.PI;
  if (u < 1) {
    // the pull: in ahead of the head, down under the body to the hip
    const k = u * u * (3 - 2 * u);
    return [-Math.PI + Math.PI * k, 0.12 - 0.47 * (1 - k) * (1 - k)];
  }
  // the recovery: out at the hip, up over the back with the elbow out, forward again
  const v = u - 1;
  return [Math.PI * v, -0.35 - Math.sin(v * Math.PI) * 0.5];
}
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _ea = new THREE.Euler();
/** Pose a bone between two (x, z) rotations, k of the way, then w of the way from where it is (slerped: a stroke goes all the way round). */
function blendArm(bone: THREE.Bone, ax: number, az: number, bx: number, bz: number, k: number, w: number) {
  _qa.setFromEuler(_ea.set(ax, 0, az));
  _qb.setFromEuler(_ea.set(bx, 0, bz));
  _qa.slerp(_qb, k);
  bone.quaternion.slerp(_qa, w);
}

/**
 * Swimming, blended over the walking pose by r.swimW: on the move a front crawl
 * (lying forward, arms taking turns round over the water, a flutter kick, the
 * body rolling with each stroke); still, treading water (upright, arms sculling
 * out to the sides, legs pedalling, bobbing).
 */
function poseSwim(r: Rig, a: AnimInput, dt: number) {
  const [, hips, spine, head, legL, legR, armL, armR] = r.b;
  const w = r.swimW ?? 0;
  const c = r.crawlW ?? 0;
  // about one stroke (one arm) every 0.75 s; sculling a little slower
  r.swimPh = ((r.swimPh ?? 0) + dt * (4.2 * c + 3.4 * (1 - c))) % (Math.PI * 4);
  const ph = r.swimPh;
  const t = a.t;
  const mix = (o: THREE.Euler, x: number, y: number, z: number) => {
    o.x += (x - o.x) * w;
    o.y += (y - o.y) * w;
    o.z += (z - o.z) * w;
  };
  // treading water
  const sc = Math.sin(t * 4.2);
  const tread = {
    armX: -0.55 + sc * 0.35,
    armZ: 0.95 + Math.sin(t * 4.2 + 1.2) * 0.12,
    leg: Math.sin(t * 3.6) * 0.45,
  };
  const [rx, rz] = crawlArm(ph);
  const [lx, lz] = crawlArm(ph + Math.PI);
  blendArm(armR, tread.armX, -tread.armZ, rx, rz, c, w);
  blendArm(armL, tread.armX, tread.armZ, lx, -lz, c, w);
  const kick = Math.sin(ph * 3) * 0.4;
  mix(legL.rotation, tread.leg * (1 - c) + (0.12 + kick) * c, 0, -0.08 * (1 - c));
  mix(legR.rotation, -tread.leg * (1 - c) + (0.12 - kick) * c, 0, 0.08 * (1 - c));
  // lying forward along the water, rolling with the strokes; the head up out of it
  hips.rotation.x = w * c * 1.25;
  const roll = Math.sin(ph + Math.PI / 2) * 0.32 * c;
  mix(spine.rotation, 0.1 * (1 - c) + 0.05 * c, roll, Math.sin(t * 1.7) * 0.04 * (1 - c));
  mix(head.rotation, -0.05 * (1 - c) - 1.05 * c, -roll * 0.6, 0);
  hips.position.y += w * ((0.04 + Math.sin(t * 2.6) * 0.035) * (1 - c) + 0.13 * c) * r.height;
}

/**
 * The body acting out an emote, t seconds in. It blends in over the first
 * moments and, for one-off emotes, back out at the end.
 */
export function poseEmote(r: Rig, id: string, t: number) {
  const [, hips, spine, head, legL, legR, armL, armR] = r.b;
  const def = EMOTE_BY_ID[id];
  if (!def) return;
  const ease = (k: number) => {
    const c = Math.max(0, Math.min(1, k));
    return c * c * (3 - 2 * c);
  };
  const f = ease(t / 0.25) * (def.loop ? 1 : ease((def.dur - t) / 0.3));
  const set = (o: THREE.Euler, x?: number, y?: number, z?: number) => {
    if (x !== undefined) o.x += (x - o.x) * f;
    if (y !== undefined) o.y += (y - o.y) * f;
    if (z !== undefined) o.z += (z - o.z) * f;
  };
  // (arm z: + swings the right arm in towards the body, - out to the side;
  // the left arm the other way round. The head is wider than the shoulders,
  // so raised arms go up and out, not straight up.)
  let lift = 0; // hips up (+) or down (-), unit height
  switch (def.pose ?? id) {
    case 'wave': {
      // right hand up beside the head, waving side to side: out to the side
      // rather than over the top (the big head leaves no room above it),
      // the head tipped away from the hand
      set(armR.rotation, -0.3, 0, -1.68 - Math.sin(t * 9) * 0.24);
      set(armL.rotation, 0.05, 0, -0.1);
      set(head.rotation, 0, 0, -0.1);
      set(spine.rotation, undefined, undefined, -0.06);
      break;
    }
    case 'bow': {
      // down, a moment held, back up
      const p = t / def.dur;
      const k = p < 0.35 ? ease(p / 0.35) : p < 0.62 ? 1 : ease(1 - (p - 0.62) / 0.38);
      set(spine.rotation, 0.78 * k, 0, 0);
      set(head.rotation, 0.35 * k, 0, 0);
      set(armL.rotation, 0.15 * k, 0, -0.06);
      set(armR.rotation, 0.15 * k, 0, 0.06);
      break;
    }
    case 'dance': {
      const b = t * 6.5;
      const s = Math.sin(b);
      lift = Math.abs(Math.sin(b)) * 0.035;
      set(hips.rotation, undefined, Math.sin(b / 2) * 0.38, undefined);
      set(armL.rotation, -0.35, 0, 1.15 + 0.45 * Math.max(0, s));
      set(armR.rotation, -0.35, 0, -(1.15 + 0.45 * Math.max(0, -s)));
      set(legL.rotation, -Math.max(0, s) * 0.5, undefined, undefined);
      set(legR.rotation, -Math.max(0, -s) * 0.5, undefined, undefined);
      set(spine.rotation, 0, undefined, s * 0.14);
      set(head.rotation, 0, 0, -s * 0.12);
      break;
    }
    case 'sit': {
      // down on the ground, legs out in front, leaning back on the hands
      lift = -r.restY * 0.6;
      set(legL.rotation, -1.5, 0, -0.1);
      set(legR.rotation, -1.5, 0, 0.1);
      set(spine.rotation, -0.18, 0, 0);
      set(armL.rotation, 0.55, 0, 0.3);
      set(armR.rotation, 0.55, 0, -0.3);
      set(head.rotation, 0.05, Math.sin(t * 0.7) * 0.25, 0);
      break;
    }
    case 'cheer': {
      // both arms up and out in a V (straight up would go through the head), hopping
      const j = Math.abs(Math.sin(t * 5.5));
      lift = j * 0.07;
      set(armL.rotation, -0.3, 0, 1.66 + Math.sin(t * 11) * 0.1);
      set(armR.rotation, -0.3, 0, -1.66 - Math.sin(t * 11) * 0.1);
      set(legL.rotation, -j * 0.35, undefined, undefined);
      set(legR.rotation, -j * 0.35, undefined, undefined);
      set(head.rotation, -0.18, 0, 0);
      break;
    }
    case 'heart': {
      // both hands together in front of the chest, making a heart; swaying
      const s = Math.sin(t * 3.2);
      lift = Math.abs(s) * 0.012;
      set(armL.rotation, -1.3, 0, -0.6);
      set(armR.rotation, -1.3, 0, 0.6);
      set(spine.rotation, 0, 0, s * 0.12);
      set(head.rotation, 0, 0, s * 0.1);
      break;
    }
    case 'angry': {
      // stamping, fists out at the sides, head shaking
      const s = Math.sin(t * 12);
      lift = -Math.abs(s) * 0.01;
      set(legL.rotation, -Math.max(0, -s) * 0.55, undefined, undefined);
      set(legR.rotation, -Math.max(0, s) * 0.55, undefined, undefined);
      set(armL.rotation, 0.25, 0, 0.65 + Math.sin(t * 20) * 0.12);
      set(armR.rotation, 0.25, 0, -0.65 - Math.sin(t * 20) * 0.12);
      set(spine.rotation, 0.2, 0, 0);
      set(head.rotation, 0.15, Math.sin(t * 14) * 0.18, 0);
      break;
    }
    case 'rage': {
      // stamping, fists clenched at the sides and shaking; face up so it shows
      const s = Math.sin(t * 12);
      lift = -Math.abs(s) * 0.01;
      set(legL.rotation, -Math.max(0, -s) * 0.5, undefined, undefined);
      set(legR.rotation, -Math.max(0, s) * 0.5, undefined, undefined);
      set(armL.rotation, 0.15, 0, 0.42 + Math.sin(t * 22) * 0.1);
      set(armR.rotation, 0.15, 0, -0.42 - Math.sin(t * 22) * 0.1);
      set(spine.rotation, 0.04, 0, 0);
      set(head.rotation, -0.04, Math.sin(t * 9) * 0.1, 0);
      break;
    }
    case 'bellylaugh': {
      // doubled up laughing: bent a little, holding the belly, bouncing; face kept up
      const s = Math.sin(t * 16);
      lift = Math.abs(s) * 0.014;
      set(spine.rotation, 0.08 + s * 0.05, 0, 0);
      set(head.rotation, -0.06, 0, Math.sin(t * 5) * 0.08);
      set(armL.rotation, -0.75, 0, -0.45);
      set(armR.rotation, -0.75, 0, 0.45);
      break;
    }
    case 'cry': {
      // hands up at the face, head down, shoulders heaving with sobs
      const s = Math.sin(t * 9);
      lift = Math.abs(s) * 0.012;
      set(armL.rotation, -1.6, 0, -0.5);
      set(armR.rotation, -1.6, 0, 0.5);
      set(spine.rotation, 0.1 + Math.sin(t * 18) * 0.035, 0, 0);
      set(head.rotation, 0.04, Math.sin(t * 4.5) * 0.12, 0);
      break;
    }
    case 'laugh': {
      // leaning back, shaking, hands on the belly
      const s = Math.sin(t * 16);
      lift = s * 0.008;
      set(spine.rotation, -0.28 + s * 0.05, 0, 0);
      set(head.rotation, -0.3, 0, 0);
      set(armL.rotation, -0.75, 0, -0.45);
      set(armR.rotation, -0.75, 0, 0.45);
      break;
    }
  }
  hips.position.y += lift * f;
}

const _foot = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0);
/**
 * Keeps a leg on the ground while the body moves: from the shoulder or hip, wherever that is now, to where the
 * foot stands (`ahead` of its usual place and `up` off the ground, unit height). These legs have no knees, so
 * they get shorter in a crouch and a little longer in a stretch. `w`: how much of it, over the pose it has.
 */
function plant(r: Rig, leg: THREE.Bone, ahead: number, up: number, w: number) {
  const body = r.b[1];
  _foot.set(leg.position.x, up, (r.restZ ?? 0) + leg.position.z + ahead);
  _foot.sub(body.position).applyQuaternion(_turn.copy(body.quaternion).invert()).sub(leg.position);
  const long = _foot.length() / (r.restY + leg.position.y);
  leg.quaternion.slerp(_turn.setFromUnitVectors(_down, _foot.normalize()), w);
  leg.scale.y = 1 + (Math.min(1.35, Math.max(0.45, long)) - 1) * w;
}

const _free = new THREE.Euler();
/** Holds a leg off the ground at an angle to the body: `fore` swings it ahead (and up past PI / 2), `out` away from the body. */
function hold(leg: THREE.Bone, fore: number, out: number, w: number) {
  leg.quaternion.slerp(_turn.setFromEuler(_free.set(-fore, 0, leg.position.x > 0 ? out : -out)), w);
  leg.scale.y += (1 - leg.scale.y) * w;
}

/**
 * A four-legged animal's attack: it draws back, the blow lands at `hit`, and it is back on its feet by `dur`.
 * The body turns about the hind hips and springs ahead to its target; `run` (0..1): it is still running after
 * it, so the legs go on running and the pose is lower.
 */
function poseAttack(r: Rig, k: Attack, run: number) {
  const [, body, head, tail, FL, FR, BL, BR] = r.b;
  const { style, hit, dur } = k.move;
  const t = k.t;
  const gap = k.gap / r.height;
  const stand = 1 - run;
  // drawn back: in and held before the blow; let go: ever faster up to the blow, a moment there, and back
  const back = smooth(0, hit * 0.55, t) * (1 - smooth(hit * 0.66, hit * 0.96, t));
  const rush = Math.min(1, Math.max(0, (t - hit * 0.64) / (hit * 0.36)));
  const go = t < hit ? rush * rush : 1 - smooth(hit + 0.12, dur, t);
  const after = Math.max(0, t - hit);
  // in the air from the spring until just after the blow
  const leap = Math.sin(Math.PI * Math.min(1, Math.max(0, (t - hit * 0.64) / (hit * 0.36 + 0.2))));
  // what follows the blow: a quick jerk that dies away
  const jerk = t < hit ? 0 : Math.sin(after * 34) * Math.max(0, 1 - after / 0.3);
  let ahead = 0;
  let up = 0;
  let pitch = 0; // + chest down, - rearing
  let yaw = 0;
  let roll = 0;
  let nod = 0; // + head down
  let turn = 0;
  let tilt = 0;
  const near = k.side > 0 ? FL : FR; // the paw that strikes
  const far = k.side > 0 ? FR : FL;
  const legs: (() => void)[] = [];
  const planted = (w: number, fore = 0, hind = 0) =>
    legs.push(() => {
      for (const l of [FL, FR]) plant(r, l, fore, 0, w * stand);
      for (const l of [BL, BR]) plant(r, l, hind, 0, w * stand);
    });
  const on = smooth(0, 0.07, t) * (1 - smooth(dur - 0.12, dur, t));

  if (style === 'bite') {
    // low on its haunches, then a spring at the throat: jaws in, and shaken
    ahead = -0.2 * back + (gap + 0.12) * go;
    up = -0.1 * back + 0.2 * leap;
    pitch = 0.2 * back - 0.34 * leap;
    nod = -0.3 * back - 0.25 * leap + 0.5 * go;
    turn = 0.55 * jerk;
    roll = 0.16 * jerk;
    planted(on);
    legs.push(() => {
      for (const l of [FL, FR]) hold(l, 1.05, 0.1, Math.max(leap, go * 0.6));
      for (const l of [BL, BR]) hold(l, -0.75, 0, leap * 0.9 * stand);
    });
  } else if (style === 'pounce') {
    // flat to the ground, the rump wriggling, then a high leap with both paws out
    ahead = -0.22 * back + (gap + 0.1) * go;
    up = -0.14 * back + 0.42 * leap;
    pitch = 0.18 * back - 0.62 * leap;
    yaw = Math.sin(t * 42) * 0.09 * back;
    nod = -0.25 * back + 0.4 * leap + 0.1 * go;
    tilt = 0.2 * jerk;
    planted(on);
    legs.push(() => {
      for (const l of [FL, FR]) hold(l, 1.75 - 0.75 * smooth(hit * 0.85, hit + 0.1, t), 0.16, Math.max(leap, go * 0.5));
      for (const l of [BL, BR]) hold(l, -0.95, 0, leap * stand);
    });
  } else if (style === 'claw') {
    // up on its hind legs, one paw across and straight after it the other
    const second = Math.min(1, Math.max(0, (after - 0.03) / 0.15));
    const rear = smooth(0, hit * 0.7, t) * (1 - smooth(hit + 0.2, dur, t));
    ahead = -0.1 * back + (gap + 0.14) * go;
    pitch = -(0.35 + 0.3 * stand) * rear;
    yaw = k.side * (0.3 * back - 0.42 * go * (1 - second) + 0.42 * go * second);
    nod = 0.5 * rear;
    turn = -yaw * 0.7;
    planted(on);
    const swipe = (l: THREE.Bone, at: number) => {
      const s = Math.min(1, Math.max(0, (t - at + 0.1) / 0.16));
      hold(l, 2.2 - 1.5 * s, 0.75 - 1.25 * s, rear);
    };
    legs.push(() => {
      swipe(near, hit);
      swipe(far, hit + 0.17);
    });
  } else if (style === 'maul') {
    // rears up tall, a paw high over its head, and comes down with it
    const tall = smooth(0, hit * 0.6, t) * (1 - smooth(hit * 0.7, hit + 0.1, t));
    ahead = -0.06 * back + (gap + 0.1) * go;
    pitch = -(0.45 + 0.65 * stand) * tall + 0.1 * go;
    roll = k.side * (-0.1 * tall + 0.16 * go);
    yaw = -k.side * 0.3 * go;
    nod = (0.35 + 0.35 * stand) * tall + 0.12 * go;
    turn = k.side * 0.2 * go;
    planted(on, 0, 0.12 * go);
    legs.push(() => {
      const s = smooth(hit * 0.72, hit + 0.06, t);
      hold(near, 2.5 - 1.5 * s, 0.55 - 0.9 * s, Math.max(tall, go * (1 - smooth(hit + 0.1, hit + 0.3, t))));
      hold(far, 0.9, 0.2, tall);
    });
  } else if (style === 'antler' || style === 'tusk') {
    // head down and a foot scraping the ground, a short charge, then the head thrown up (a boar's to one side)
    const boar = style === 'tusk';
    const toss = smooth(hit - 0.03, hit + 0.1, t) * (1 - smooth(hit + 0.16, dur, t));
    const low = smooth(0, hit * 0.45, t) * (1 - smooth(hit - 0.02, hit + 0.08, t));
    ahead = (boar ? -0.2 : -0.24) * back + (gap + (boar ? 0.1 : 0.06)) * go;
    up = -0.05 * low + 0.05 * leap;
    pitch = 0.14 * low - (boar ? 0.3 : 0.26) * toss;
    nod = (boar ? 0.42 : 0.85) * low - (boar ? 0.55 : 0.5) * toss;
    tilt = boar ? k.side * 0.6 * toss : 0;
    turn = boar ? k.side * 0.3 * toss : 0.25 * jerk;
    roll = boar ? -k.side * 0.12 * toss : 0;
    planted(on, 0, 0);
    legs.push(() => {
      // the scrape, and the few steps of the charge
      const scrape = Math.sin(t * 26);
      plant(r, near, -0.1 - 0.12 * scrape, 0.05 * Math.max(0, scrape), back * stand);
      const step = Math.sin(t * 40);
      const w = rush * (t < hit ? 1 : 1 - smooth(hit, hit + 0.12, t));
      for (const l of [FL, BR]) hold(l, 0.7 * step, 0, w);
      for (const l of [FR, BL]) hold(l, -0.7 * step, 0, w);
      if (toss > 0) for (const l of [FL, FR]) hold(l, 0.55, 0, toss * 0.8 * stand);
    });
  }

  // the body turns about its hind hips
  const hipY = (BL.position.y + BR.position.y) / 2;
  const hipZ = (BL.position.z + BR.position.z) / 2;
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  body.position.y += up + hipY - (hipY * c - hipZ * s);
  body.position.z += ahead + hipZ - (hipY * s + hipZ * c);
  body.rotation.x += pitch;
  body.rotation.y += yaw;
  body.rotation.z += roll;
  // it looks at its target, not about
  head.rotation.y = head.rotation.y * (1 - on) + turn;
  head.rotation.x = head.rotation.x * (1 - on) + nod;
  head.rotation.z = tilt;
  tail.rotation.x += 0.35 * back - 0.3 * go;
  for (const l of legs) l();
}

/** A ghost's: it swells up with its arms over its head, then sweeps down on its target. */
function poseSwoop(r: Rig, k: Attack) {
  const [, hips, spine, head, , , armL, armR] = r.b;
  const { hit, dur } = k.move;
  const t = k.t;
  const gap = k.gap / r.height;
  const back = smooth(0, hit * 0.6, t) * (1 - smooth(hit * 0.68, hit, t));
  const rush = Math.min(1, Math.max(0, (t - hit * 0.64) / (hit * 0.36)));
  const go = t < hit ? rush * rush : 1 - smooth(hit + 0.1, dur, t);
  const claw = smooth(hit * 0.75, hit + 0.12, t);
  const on = smooth(0, hit * 0.4, t) * (1 - smooth(hit + 0.2, dur, t));
  hips.position.y += 0.2 * back + 0.02 * go;
  hips.position.z += -0.16 * back + Math.max(0, gap - 0.12) * go;
  hips.rotation.x += -0.3 * back + 0.5 * go;
  hips.rotation.y += k.side * (0.35 * back - 0.4 * go);
  hips.scale.set(1 - 0.06 * back, 1 + 0.16 * back - 0.06 * go, 1 - 0.06 * back + 0.14 * go);
  spine.rotation.x += -0.2 * back + 0.25 * go;
  head.rotation.x += 0.3 * back - 0.45 * go;
  head.rotation.y *= 1 - on;
  for (const arm of [armL, armR]) {
    const out = arm === armL ? 1 : -1;
    _turn.setFromEuler(_free.set(-2.7 + 1.9 * claw, 0, out * (0.7 - 0.9 * claw)));
    arm.quaternion.slerp(_turn, on);
  }
}

function animateQuad(r: Rig, a: AnimInput, dt: number) {
  const [, body, head, tail, FL, FR, BL, BR] = r.b;
  const sp = a.speed;
  const runK = smooth(a.walk, a.run, sp);
  const moveK = smooth(0.1, a.walk * 0.4, sp) * (a.dead ? 0 : 1);
  r.phase += dt * ((sp / r.height) * 1.3 + (sp > 0.2 ? 3 : 0));
  const ph = r.phase;
  const t = a.t;
  const idle = (1 - moveK) * (a.dead ? 0 : 1);
  if (r.kind === 'hop') {
    // hares: both pairs push off together, body arcs through the air
    const hop = Math.max(0, Math.sin(ph * 0.8));
    const legs = (Math.sin(ph * 0.8) * 0.7) * moveK;
    FL.rotation.x = damp(FL.rotation.x, -legs, 20, dt);
    FR.rotation.x = damp(FR.rotation.x, -legs, 20, dt);
    BL.rotation.x = damp(BL.rotation.x, legs, 20, dt);
    BR.rotation.x = damp(BR.rotation.x, legs, 20, dt);
    body.position.y = r.restY + hop * 0.22 * moveK + Math.sin(t * 3) * 0.006 * idle;
    body.rotation.x = -Math.cos(ph * 0.8) * 0.2 * moveK;
  } else if (r.kind === 'seal') {
    // seals: the body undulates, front half pushes, back half drags
    const u = Math.sin(ph * 0.7) * moveK;
    body.rotation.x = u * 0.12;
    tail.rotation.x = -u * 0.25 + Math.sin(t * 1.5) * 0.05 * idle;
    body.position.y = r.restY + Math.max(0, u) * 0.06;
    FL.rotation.x = FR.rotation.x = 0;
  } else {
    // walk: diagonal pairs; run: a looser gallop with a bigger stride
    const amp = (0.45 + 0.35 * runK) * moveK;
    const gallop = runK * 0.8;
    const sF = Math.sin(ph);
    const sB = Math.sin(ph + Math.PI * (1 - gallop) + gallop * 0.6);
    FL.rotation.x = damp(FL.rotation.x, sF * amp, 20, dt);
    BR.rotation.x = damp(BR.rotation.x, sB * amp, 20, dt);
    FR.rotation.x = damp(FR.rotation.x, -sF * amp * (1 - gallop) + sF * amp * gallop, 20, dt);
    BL.rotation.x = damp(BL.rotation.x, -sB * amp * (1 - gallop) + sB * amp * gallop, 20, dt);
    body.position.y = r.restY + Math.abs(Math.sin(ph)) * (0.015 + 0.04 * runK) * moveK + Math.sin(t * 2) * 0.004 * idle;
    body.rotation.x = Math.sin(ph * 2) * 0.03 * moveK * (1 + runK * 2);
  }
  // head: nods with the stride, looks around when idle
  head.rotation.x = damp(head.rotation.x, (a.bow ?? 0) + Math.sin(ph * 2) * 0.05 * moveK + Math.sin(t * 0.7) * 0.06 * idle, 10, dt);
  head.rotation.y = damp(head.rotation.y, Math.sin(t * 0.45) * 0.35 * idle, 3, dt);
  if (r.kind !== 'seal') tail.rotation.y = Math.sin(t * (moveK > 0.5 ? 9 : 2.5)) * (0.15 + 0.2 * moveK);
}

function animateBird(r: Rig, a: AnimInput, dt: number) {
  const [, body, head, tail, legL, legR, wingL, wingR] = r.b;
  const sp = a.speed;
  const runK = smooth(a.walk, a.run, sp);
  const moveK = smooth(0.1, a.walk * 0.4, sp) * (a.dead ? 0 : 1);
  r.phase += dt * ((sp / r.height) * 2.2 + (sp > 0.2 ? 4 : 0));
  const ph = r.phase;
  const t = a.t;
  const idle = (1 - moveK) * (a.dead ? 0 : 1);
  const amp = (0.5 + 0.3 * runK) * moveK;
  legL.rotation.x = damp(legL.rotation.x, Math.sin(ph) * amp, 20, dt);
  legR.rotation.x = damp(legR.rotation.x, -Math.sin(ph) * amp, 20, dt);
  body.rotation.z = Math.sin(ph) * 0.12 * moveK;
  body.position.y = r.restY + Math.abs(Math.sin(ph)) * 0.03 * moveK;
  // the head pecks forward with each step, and now and then when idle
  const peck = idle * Math.max(0, Math.sin(t * 0.9) - 0.85) * 4;
  head.rotation.x = Math.sin(ph * 2) * 0.12 * moveK + peck * 0.6;
  head.rotation.y = Math.sin(t * 0.6) * 0.3 * idle;
  tail.rotation.x = Math.sin(t * 3) * 0.05;
  const flap = runK * Math.sin(t * 22) * 0.5;
  wingL.rotation.z = flap;
  wingR.rotation.z = -flap;
}

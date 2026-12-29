// The shapes that draw the ink line round the player and round what is worn:
// the thing itself seen from behind and pushed out a set width on screen (the
// hull), and strips along its edges. A hull leaves a gap at a sharp edge (skin
// shows between the thing and its line) and breaks up into dots where it runs
// close over another surface; a strip is as deep as its edge all along, so the
// line there is whole. The player's body has a hull and strips along its sharp
// edges; what is worn lies close on the body everywhere, so it has strips only,
// one along each of its edges (`whole`). Drawn with lineMat (toon.ts).

import * as THREE from 'three';

/** How a shape's line is drawn (kept on the shape: geo.userData.ink). Lengths in the shape's own units. */
export interface InkOpts {
  /** how far behind its place the hull is drawn: it is hidden where something else is nearer behind it than that; below 0: in front */
  back?: number;
  /** the same for the strips along sharp edges */
  edge?: number;
  /** a round thing: the radius of a tube, 'ball', or 'axis' (turned round an upright one). Its line is then as deep as its middle all round, and ends cleanly where the thing goes into another */
  round?: number | 'ball' | 'axis';
  /** a round thing beside another: the near side of its line goes back to the middle too, or bits of it would come out through what is beside it */
  level?: boolean;
  /** strips along all its edges in place of the hull */
  whole?: boolean;
  /** a hat that is a model of its own, open below (border): how far behind its place its line is along the open end and just above it (the head bulges out below a hat, and would cover the line), and how far where something of the hat itself is in front of it there */
  low?: [free: number, covered: number];
  /** a model with a round part that has shallow dips (the ball it lies in: its middle, and how far it goes each way): an edge there with more of the thing up to `within` behind it, standing out past it by less than `rise`, has no line of its own (it would run beside the outline of what is behind) */
  dips?: { middle: [number, number, number]; size: [number, number, number]; within: number; rise: number };
  /** a hat with pleats, frills or folds (on a head: its middle, and how far it goes each way): where more of the hat is up to `within` behind an edge, as seen past it, that edge has no line of its own (there would be one on each of them) */
  folds?: { middle: [number, number, number]; size: [number, number, number]; within: number };
  /** the way up from the surface the thing lies on: on its way out the line keeps to that surface; seen aslant it would go under what is beside it */
  lies?: [number, number, number];
  /** edges sharper than this get a strip (radians; Infinity: none) */
  crease?: number;
  /** a bumpy model: its ways out are evened out over its neighbours this many times */
  even?: number;
  /** edges that get a line wherever their outer side is seen, also where they are close to what is behind them */
  rims?: Rim[];
  /** a sheet (in the same place): where it ends there is a line, as along the rims (within: on the sheet's side of its edge, not beyond it) */
  border?: THREE.BufferGeometry;
  within?: boolean;
  /** along the border the line is as wide as elsewhere however its edge is seen, and whole at its corners (a hem cut to points) */
  full?: boolean;
  /** a simpler shape (in the same place) whose line is drawn instead: ribs and tufts would each get one */
  like?: THREE.BufferGeometry;
  /** the line is never wider than this: seen from afar, small things close together would be all line */
  most?: number;
}

/**
 * A row of `count` corners along an edge, all the way round: from `start` on, `step` apart. `up`: from each to the corner
 * next to it, in from the edge. on: its line lies on this side of the edge, not beyond it (where it comes up out of another thing).
 * back: how far behind its place this line is, if not as far as the thing's other lines (below 0: in front).
 */
export interface Rim {
  start: number;
  count: number;
  step?: number;
  up: number;
  on?: boolean;
  back?: number;
}

/** Say how a shape's line is drawn. */
export function lined<G extends THREE.BufferGeometry>(geo: G, o: InkOpts): G {
  geo.userData = { ...geo.userData, ink: o };
  return geo;
}

/** the lengths that a full number (1) in olA (hull: the way to the middle), olB.w (how far back) and the length of olNormal (the widest the line gets; full: as wide as it likes) stands for */
export const INK_MID = 0.4;
export const INK_BACK = 0.3;
export const INK_MOST = 0.05;

/** which corners of a shape are the same place */
export function weldMap(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): { weld: Int32Array; count: number } {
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

/** The corners of a line as they are made (into arrays with room to spare: there are tens of thousands of them). */
class Lines {
  private pos = new Float32Array(3 * 1024);
  private nor = new Float32Array(3 * 1024);
  private a = new Int16Array(4 * 1024);
  private b = new Int16Array(4 * 1024);
  private n = 0;
  private idx: number[] = [];
  private most: number;
  constructor(most = Infinity, private lies: [number, number, number] = [0, 0, 0]) {
    this.most = Math.min(1, most / INK_MOST);
  }

  private put(x: number, y: number, z: number, nx: number, ny: number, nz: number, ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number): number {
    if (this.n * 3 === this.pos.length) {
      const more = <T extends Float32Array | Int16Array>(old: T): T => {
        const next = new (old.constructor as new (n: number) => T)(old.length * 2);
        next.set(old);
        return next;
      };
      [this.pos, this.nor, this.a, this.b] = [more(this.pos), more(this.nor), more(this.a), more(this.b)];
    }
    const i = this.n * 3;
    const k = this.n * 4;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    this.nor[i] = nx * this.most;
    this.nor[i + 1] = ny * this.most;
    this.nor[i + 2] = nz * this.most;
    this.a[k] = short(ax);
    this.a[k + 1] = short(ay);
    this.a[k + 2] = short(az);
    this.a[k + 3] = short(aw);
    this.b[k] = short(bx);
    this.b[k + 1] = short(by);
    this.b[k + 2] = short(bz);
    this.b[k + 3] = short(bw);
    return this.n++;
  }

  /** a corner of the hull: where it is, its way out, the way from it to the thing's middle (all: also from its near side) */
  corner(p: ArrayLike<number>, n: ArrayLike<number>, mid: ArrayLike<number>, all: boolean, back: number, i = 0): number {
    const [x, y, z] = this.lies;
    return this.put(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2], mid[i] / INK_MID, mid[i + 1] / INK_MID, mid[i + 2] / INK_MID, all ? 0.1 : 0, x, y, z, back / INK_BACK);
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  /**
   * A strip along the edge from p to q (each with its way out, and the way the two sides of the edge look there).
   * It shows where one side is seen and the other is turned away: 'sharp': as soon as the two sides are clearly apart
   * (thin at first), 'whole': always (one strip goes on where the last one ends). Or wherever the first side is seen,
   * whatever the other does: 'rim': always, 'soft': thinner where it is seen edge on. 'side': where the first side is
   * seen and the other is turned away.
   */
  strip(p: Edge, q: Edge, back: number, kind: keyof typeof STRIP) {
    const i = this.n;
    for (let k = 0; k < 4; k++) {
      const { at, out, f, g } = k % 2 ? q : p;
      this.put(at.x, at.y, at.z, out.x, out.y, out.z, f.x, f.y, f.z, k < 2 ? 1 : STRIP[kind], g.x, g.y, g.z, back / INK_BACK);
    }
    // seen from both sides
    this.idx.push(i, i + 1, i + 3, i, i + 3, i + 2, i, i + 3, i + 1, i, i + 2, i + 3);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.n * 3), 3));
    g.setAttribute('olNormal', new THREE.BufferAttribute(this.nor.slice(0, this.n * 3), 3));
    g.setAttribute('olA', new THREE.BufferAttribute(this.a.slice(0, this.n * 4), 4, true));
    g.setAttribute('olB', new THREE.BufferAttribute(this.b.slice(0, this.n * 4), 4, true));
    g.setIndex(this.idx);
    return g;
  }
}
/** what the outer row of a strip has in olA.w (its inner row: 1), by when it shows */
const STRIP = { sharp: -1, whole: -0.8, rim: -0.6, soft: -0.4, side: -0.3 };
interface Edge {
  at: THREE.Vector3;
  out: THREE.Vector3;
  f: THREE.Vector3;
  g: THREE.Vector3;
}
const short = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));

type Shape = ReturnType<typeof read>;
/** a shape's corners (those in one place are one: W of them), its faces with their ways out, and each corner's way out */
function read(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position;
  const index = geo.index;
  const { weld, count: W } = weldMap(pos);
  const tris = (index ? index.count : pos.count) / 3;
  const P = new Float32Array(W * 3);
  for (let i = 0; i < pos.count; i++) P.set([pos.getX(i), pos.getY(i), pos.getZ(i)], weld[i] * 3);
  // (faces squeezed to nothing are left out; a corner's way out comes from the faces round it, by the angle each takes up there)
  const F: number[] = [];
  const FN: number[] = [];
  const N = new Float32Array(W * 3);
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let t = 0; t < tris; t++) {
    const w = [0, 1, 2].map((c) => weld[index ? index.getX(t * 3 + c) : t * 3 + c]);
    if (w[0] === w[1] || w[1] === w[2] || w[2] === w[0]) continue;
    for (let c = 0; c < 3; c++) p[c].fromArray(P, w[c] * 3);
    n.crossVectors(e1.subVectors(p[1], p[0]), e2.subVectors(p[2], p[0]));
    if (n.lengthSq() < 1e-18) continue;
    n.normalize();
    F.push(...w);
    FN.push(n.x, n.y, n.z);
    for (let c = 0; c < 3; c++) {
      const k = e1.subVectors(p[(c + 1) % 3], p[c]).angleTo(e2.subVectors(p[(c + 2) % 3], p[c]));
      N[w[c] * 3] += n.x * k;
      N[w[c] * 3 + 1] += n.y * k;
      N[w[c] * 3 + 2] += n.z * k;
    }
  }
  unit(N);
  const point = (w: number) => new THREE.Vector3().fromArray(P, w * 3);
  return {
    W, weld, P, F, FN, N, point,
    /** a face's way out */
    side: (f: number) => new THREE.Vector3().fromArray(FN, f * 3),
    /** a face's corner that is not on the edge from a to b */
    third(f: number, a: number, b: number, to = new THREE.Vector3()) {
      let k = f * 3;
      while (F[k] === a || F[k] === b) k++;
      return to.fromArray(P, F[k] * 3);
    },
    /** the edges: their two corners and the faces on them */
    edges() {
      const at = new Map<number, number[]>();
      for (let f = 0; f < F.length / 3; f++) for (let c = 0; c < 3; c++) {
        const a = F[f * 3 + c];
        const b = F[f * 3 + ((c + 1) % 3)];
        const key = Math.min(a, b) * W + Math.max(a, b);
        const l = at.get(key);
        if (l) l.push(f);
        else at.set(key, [f]);
      }
      return [...at].map(([key, faces]) => ({ a: Math.floor(key / W), b: key % W, faces }));
    },
  };
}
function unit(A: Float32Array) {
  for (let i = 0; i < A.length; i += 3) {
    const l = Math.hypot(A[i], A[i + 1], A[i + 2]) || 1;
    A[i] /= l;
    A[i + 1] /= l;
    A[i + 2] /= l;
  }
}

/**
 * How the corners of a shape lie, where they lie in rows (geo.userData.grid): how many rows, how many in each,
 * whether a row goes all the way round, and whether the rows of its underside follow those of its top (a slab()).
 */
export type Grid = [rows: number, cols: number, wrap?: boolean, under?: boolean];

/** how far the shape of a line may be off the thing it goes round: about half a pixel, close up */
const FINE = 0.0005;

/**
 * The same shape with only the rows and columns of corners its outline needs (for one made of rows of corners: turned,
 * a tube, a ball, a surf(), a slab(); others stay as they are): there is a strip for each edge.
 */
function fewer(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const o = (geo as unknown as { parameters: Record<string, number> & { points: unknown[] } }).parameters;
  const [rows, cols, wrap, under]: Grid =
    geo.userData.grid ??
    (geo.type === 'LatheGeometry' ? [o.segments + 1, o.points.length]
    : geo.type === 'TubeGeometry' ? [o.tubularSegments + 1, o.radialSegments + 1]
    : geo.type === 'SphereGeometry' ? [o.heightSegments + 1, o.widthSegments + 1]
    : geo.type === 'TorusGeometry' ? [o.radialSegments + 1, o.tubularSegments + 1]
    : [0, 0]);
  const pos = geo.attributes.position;
  const index = geo.index;
  if (!index || !rows || (under ? pos.count < rows * cols * 2 : pos.count !== rows * cols)) return geo;
  // its corners row by row: over a slab's top and back along its underside, and across its two ends (by their middle)
  const ends = under && !wrap ? 1 : 0;
  const R = under ? rows * 2 + 1 : rows;
  const C = (wrap ? cols + 1 : cols) + 2 * ends;
  const P = new Float32Array(R * C * 3);
  const from = (r: number, c: number) => {
    const k = r % (rows * 2);
    return (k < rows ? k : rows * 3 - 1 - k) * cols + (c % cols);
  };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const here = from(r, Math.min(cols, Math.max(0, c - ends)) - (ends && c === C - 1 ? 1 : 0));
    const p = new THREE.Vector3().fromBufferAttribute(pos, here);
    if (ends && (c === 0 || c === C - 1)) {
      // (a hair outwards at its four corners, or the end and the side would not share the edge there)
      const across = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, k).add(new THREE.Vector3().fromBufferAttribute(pos, (k + rows * cols) % (rows * cols * 2))).multiplyScalar(0.5);
      p.copy(across(here));
      if (r % rows === 0 || r % rows === rows - 1) p.addScaledVector(p.clone().sub(across(here + (c ? -1 : 1))).normalize(), 1e-4);
    }
    p.toArray(P, (r * C + c) * 3);
  }
  // how far corner k is from the straight way from corner a to corner b
  const off = (k: number, a: number, b: number) => {
    const [x, y, z] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
    const [u, v, w] = [P[k] - P[a], P[k + 1] - P[a + 1], P[k + 2] - P[a + 2]];
    const t = Math.min(1, Math.max(0, (u * x + v * y + w * z) / (x * x + y * y + z * z || 1)));
    return Math.hypot(u - t * x, v - t * y, w - t * z);
  };
  // from each one kept as far as those left out stay on the straight way
  const keep = (n: number, m: number, at: (n: number, m: number) => number) => {
    const kept = [0];
    const straight = (a: number, b: number) => {
      for (let j = 0; j < m; j++) for (let k = a + 1; k < b; k++) if (off(at(k, j), at(a, j), at(b, j)) > FINE) return false;
      return true;
    };
    for (let a = 0; a < n - 1; ) {
      let b = a + 1;
      while (b < n - 1 && straight(a, b + 1)) b++;
      kept.push((a = b));
    }
    return kept;
  };
  const rs = keep(R, C, (r, c) => (r * C + c) * 3);
  const cs = keep(C, R, (c, r) => (r * C + c) * 3);
  // which way round its faces go (seen from one that is not across the seam)
  let way = 0;
  for (let t = 0; t < index.count && !way; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(t + k)).map((i) => [i % cols, Math.floor(i / cols)]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) === 1) way = area;
  }
  const xyz: number[] = [];
  const idx: number[] = [];
  for (const r of rs) for (const c of cs) xyz.push(...P.subarray((r * C + c) * 3, (r * C + c) * 3 + 3));
  const n = cs.length;
  for (let r = 0; r + 1 < rs.length; r++) for (let c = 0; c + 1 < n; c++) {
    const [a, b, d, e] = [r * n + c, r * n + c + 1, (r + 1) * n + c + 1, (r + 1) * n + c];
    idx.push(...(way > 0 ? [a, b, d, a, d, e] : [a, d, b, a, e, d]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setIndex(idx);
  return g;
}

/** The edges along the open end of a hat: the lowest of its long ends (it also ends inside, where it is on the head, and has small holes where its parts meet). */
function openEnd(s: Shape) {
  const edges = s.edges().filter((e) => e.faces.length === 1);
  const up = new Map<number, number>();
  const root = (w: number): number => (up.has(w) ? root(up.get(w)!) : w);
  for (const { a, b } of edges) if (root(a) !== root(b)) up.set(root(a), root(b));
  const ends = new Map<number, { edges: typeof edges; long: number; high: number }>();
  for (const e of edges) {
    const end = ends.get(root(e.a)) ?? { edges: [], long: 0, high: 0 };
    ends.set(root(e.a), end);
    const long = s.point(e.a).distanceTo(s.point(e.b));
    end.edges.push(e);
    end.long += long;
    end.high += long * (s.P[e.a * 3 + 1] + s.P[e.b * 3 + 1]);
  }
  const longest = Math.max(...[...ends.values()].map((e) => e.long));
  const [lowest] = [...ends.values()].filter((e) => e.long > longest / 2).sort((a, b) => a.high / a.long - b.high / b.long);
  return lowest?.edges ?? [];
}

/** A copy of a hat's shape whose open end is even: where it was cut off round the head its corners go up and down a little, and so would its line. */
export function evenEnd(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const s = read(geo);
  const beside = new Map<number, number[]>();
  for (const { a, b } of openEnd(s)) for (const [v, w] of [[a, b], [b, a]]) (beside.get(v) ?? beside.set(v, []).get(v)!).push(w);
  // (to and fro, so that it does not draw together)
  let at = new Map([...beside.keys()].map((w) => [w, s.point(w)]));
  for (let round = 0; round < 24; round++) {
    const by = round % 2 ? -0.52 : 0.5;
    at = new Map([...at].map(([w, p]) => {
      const two = beside.get(w)!;
      return [w, two.length === 2 ? p.clone().addScaledVector(at.get(two[0])!.clone().add(at.get(two[1])!).multiplyScalar(0.5).sub(p), by) : p];
    }));
  }
  const moved = [...at].map(([w, p]) => ({ from: s.point(w), by: p.clone().sub(s.point(w)) }));
  // what is close to the end goes along with it
  const NEAR = 0.03;
  const move = Array.from({ length: s.W }, (_, w) => {
    const p = s.point(w);
    let [near, by]: [number, THREE.Vector3 | null] = [NEAR, null];
    for (const m of moved) {
      const d = m.from.distanceTo(p);
      if (d < near) [near, by] = [d, m.by];
    }
    return by && by.clone().multiplyScalar((1 - near / NEAR) ** 2);
  });
  const pos = geo.attributes.position;
  const xyz = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const m = move[s.weld[i]];
    xyz.set([pos.getX(i) + (m?.x ?? 0), pos.getY(i) + (m?.y ?? 0), pos.getZ(i) + (m?.z ?? 0)], i * 3);
  }
  const g = geo.clone();
  g.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  return g;
}

/** Whether one of the shape's faces is on a way (of length 1) from a place, nearer than `far`. The faces are looked up by the small cells of space they are in. */
function meetsIn({ P, F }: Shape): (from: THREE.Vector3, way: THREE.Vector3, far: number) => boolean {
  const SIZE = 0.02;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], P[i]);
    hi[i % 3] = Math.max(hi[i % 3], P[i]);
  }
  const [nx, ny, nz] = lo.map((v, k) => Math.max(1, Math.floor((hi[k] - v) / SIZE) + 1));
  const cell = (v: number, k: number) => Math.floor((v - lo[k]) / SIZE);
  // the faces of all cells one after another, and where each cell's begin
  const at = new Uint32Array(nx * ny * nz + 1);
  const each = (f: number, go: (c: number) => void) => {
    const box = [0, 1, 2].map((k) => {
      const [a, b, c] = [P[F[f] * 3 + k], P[F[f + 1] * 3 + k], P[F[f + 2] * 3 + k]];
      return [cell(Math.min(a, b, c), k), cell(Math.max(a, b, c), k)];
    });
    for (let x = box[0][0]; x <= box[0][1]; x++) for (let y = box[1][0]; y <= box[1][1]; y++) for (let z = box[2][0]; z <= box[2][1]; z++) go((x * ny + y) * nz + z);
  };
  for (let f = 0; f < F.length; f += 3) each(f, (c) => at[c + 1]++);
  for (let c = 0; c < at.length - 1; c++) at[c + 1] += at[c];
  const faces = new Uint32Array(at[at.length - 1]);
  const next = at.slice();
  for (let f = 0; f < F.length; f += 3) each(f, (c) => (faces[next[c]++] = f));

  // (plain numbers: this is done millions of times for one hat)
  const on = (f: number, o: THREE.Vector3, d: THREE.Vector3, far: number) => {
    const a = F[f] * 3, b = F[f + 1] * 3, c = F[f + 2] * 3;
    const ax = P[a], ay = P[a + 1], az = P[a + 2];
    const ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az;
    const vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
    const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx;
    const det = ux * px + uy * py + uz * pz;
    if (!det) return false;
    const tx = o.x - ax, ty = o.y - ay, tz = o.z - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return false;
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
    const v = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (v < 0 || u + v > 1) return false;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    return t >= 0 && t < far;
  };
  // (a face can be in several cells: it is tried once)
  const tried = new Uint32Array(F.length / 3);
  let turn = 0;
  return (o, d, far) => {
    let [x, y, z] = [cell(o.x, 0), cell(o.y, 1), cell(o.z, 2)];
    const [sx, sy, sz] = [Math.sign(d.x), Math.sign(d.y), Math.sign(d.z)];
    // how far on the next cell each way begins, and how much further on the one after that
    const [wx, wy, wz] = [SIZE / Math.abs(d.x), SIZE / Math.abs(d.y), SIZE / Math.abs(d.z)];
    const to = (v: number, s: number, k: number, c: number, w: number) => (s ? (s > 0 ? c + 1 - (v - lo[k]) / SIZE : (v - lo[k]) / SIZE - c) * w : Infinity);
    let [tx, ty, tz] = [to(o.x, sx, 0, x, wx), to(o.y, sy, 1, y, wy), to(o.z, sz, 2, z, wz)];
    turn++;
    for (;;) {
      if (x >= 0 && x < nx && y >= 0 && y < ny && z >= 0 && z < nz) {
        const c = (x * ny + y) * nz + z;
        for (let i = at[c]; i < at[c + 1]; i++) {
          const f = faces[i];
          if (tried[f / 3] === turn) continue;
          tried[f / 3] = turn;
          if (on(f, o, d, far)) return true;
        }
      }
      if (Math.min(tx, ty, tz) >= far) return false;
      if (tx <= ty && tx <= tz) x += sx, tx += wx;
      else if (ty <= tz) y += sy, ty += wy;
      else z += sz, tz += wz;
    }
  };
}

/**
 * For a hat whose line is `low` nearer than its place where it is open below: how far behind its place the line of each
 * edge there is (`side`: just above the open end, undefined further up; `end`: along it). On its outside, with nothing
 * of the hat itself close behind, and nothing of it in front that near (the line would come out through that): `low`.
 */
function lowOn(s: Shape, meets: ReturnType<typeof meetsIn>, [low, covered]: [number, number], hem: { a: number; b: number }[]): { middle: THREE.Vector3; side: (a: number, b: number, n: THREE.Vector3) => number | undefined; end: (p: THREE.Vector3, q: THREE.Vector3, g: THREE.Vector3, f: THREE.Vector3) => number } {
  const [NEAR, FREE, OFF] = [0.05, 0.06, 0.003];
  const ends = [...new Set(hem.flatMap((e) => [e.a, e.b]))].map(s.point);
  const middle = new THREE.Box3().setFromPoints(ends).getCenter(new THREE.Vector3());
  const near = Array.from({ length: s.W }, (_, w) => {
    const p = s.point(w);
    return ends.some((q) => q.distanceToSquared(p) < NEAR * NEAR);
  });
  const front = Math.abs(low) * 1.5;
  return {
    middle,
    side(a, b, n) {
      if (!near[a] || !near[b]) return undefined;
      const [p, q] = [s.point(a), s.point(b)];
      // seen from outside, the way on past it goes in under the hat
      const on = q.clone().sub(p).cross(n).normalize();
      const from = p.add(q).multiplyScalar(0.5);
      // (its underside may be flat: it looks straight down there, or a little to the inside)
      if (n.x * (from.x - middle.x) + n.z * (from.z - middle.z) < -0.5 * Math.hypot(from.x - middle.x, from.z - middle.z)) return covered;
      if (on.dot(middle.clone().sub(from)) < 0) on.negate();
      from.addScaledVector(n, OFF);
      return meets(from, on, FREE) || meets(from, on.negate(), front) ? covered : low;
    },
    end(p, q, g, f) {
      const from = p.clone().add(q).multiplyScalar(0.5).addScaledVector(g, OFF).addScaledVector(f, OFF);
      const out = from.clone().sub(middle).setY(0).normalize();
      return [-0.6, 0, 0.6].some((turn) => meets(from, out.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn), front)) ? covered : low;
    },
  };
}

/**
 * For a model with `dips`: how far behind its place the line of an edge (with its way out) has to be for what stands out
 * again close behind it to cover it, 0 where there is no such thing.
 */
function dipsOn(s: Shape, { middle, size, within, rise }: NonNullable<InkOpts['dips']>): (a: number, b: number, n: THREE.Vector3) => number {
  const round = (w: number) => Math.hypot(...[0, 1, 2].map((k) => (s.P[w * 3 + k] - middle[k]) / size[k])) < 1;
  // the corners by the cells of space they are in, each cell with a ball round it
  const SIZE = 0.08;
  const cells = new Map<string, number[]>();
  for (let w = 0; w < s.W; w++) {
    const key = [0, 1, 2].map((k) => Math.floor(s.P[w * 3 + k] / SIZE)).join();
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(w);
  }
  const balls = [...cells.values()].map((all) => {
    const { center, radius } = new THREE.Box3().setFromPoints(all.map(s.point)).getBoundingSphere(new THREE.Sphere());
    return { x: center.x, y: center.y, z: center.z, r: radius, at: Float32Array.from(all.flatMap((w) => [...s.P.subarray(w * 3, w * 3 + 3)])) };
  });
  const [m, on, to] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  return (a, b, n) => {
    if (!round(a) || !round(b)) return 0;
    on.fromArray(s.P, b * 3).sub(m.fromArray(s.P, a * 3)).cross(n).normalize();
    m.add(to.fromArray(s.P, b * 3)).multiplyScalar(0.5);
    // on either side of it: how far the thing stands out past it, and how far off that is
    const high = [0, 0];
    const far = [0, 0];
    for (const c of balls) {
      const [x, y, z] = [c.x - m.x, c.y - m.y, c.z - m.z];
      if (x * n.x + y * n.y + z * n.z + c.r < 0.001 || x * x + y * y + z * z > (within + c.r) ** 2) continue;
      for (let i = 0; i < c.at.length; i += 3) {
        const x = c.at[i] - m.x;
        const y = c.at[i + 1] - m.y;
        const z = c.at[i + 2] - m.z;
        const h = x * n.x + y * n.y + z * n.z;
        if (h < 0.001) continue;
        const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - h * h));
        const along = x * on.x + y * on.y + z * on.z;
        const k = along > 0 ? 0 : 1;
        if (off > within || Math.abs(along) < off * 0.5 || h < high[k]) continue;
        high[k] = h;
        far[k] = off;
      }
    }
    return Math.max(high[0] < rise ? far[0] : 0, high[1] < rise ? far[1] : 0);
  };
}

/**
 * For a hat with `folds`: what is close behind an edge for someone who sees the face with the way out `f` there, but
 * not the one with `g`: more of the hat ('fold'), or the head, with nothing of the hat in front that near ('rim').
 */
function foldsOn(s: Shape, meets: ReturnType<typeof meetsIn>, { middle, size, within }: NonNullable<InkOpts['folds']>, front: number): (a: number, b: number, f: THREE.Vector3, g: THREE.Vector3) => 'fold' | 'rim' | undefined {
  const RIM = 0.06;
  // how far it is to the head (what is behind that is not seen)
  const [m, r] = [middle, size].map((v) => new THREE.Vector3(...v));
  const head = (from: THREE.Vector3, way: THREE.Vector3) => {
    const p = from.clone().sub(m).divide(r);
    const d = way.clone().divide(r);
    const [k, l] = [p.dot(d) / d.lengthSq(), (p.lengthSq() - 1) / d.lengthSq()];
    return k < 0 && k * k > l ? Math.max(0, -k - Math.sqrt(k * k - l)) : Infinity;
  };
  const [along, from] = [new THREE.Vector3(), new THREE.Vector3()];
  return (a, b, f, g) => {
    along.fromArray(s.P, b * 3).sub(from.fromArray(s.P, a * 3)).normalize();
    // past the edge: on from the face that is seen, or down along the one that is not, or between them
    const ends = [f, g].map((n) => {
      const on = new THREE.Vector3().crossVectors(along, n).normalize();
      return on.dot(g) - on.dot(f) < 0 ? on.negate() : on;
    });
    from.add(new THREE.Vector3().fromArray(s.P, b * 3)).multiplyScalar(0.5).addScaledVector(f, 0.0015).addScaledVector(g, 0.0015);
    const ways = [0.5, 0.15, 0.85].map((t) => ends[0].clone().lerp(ends[1], t).normalize());
    if (ways.some((way) => meets(from, way, Math.min(within, head(from, way))))) return 'fold';
    return ways.some((way) => head(from, way) < RIM) && !meets(from, ways[0].negate(), front) ? 'rim' : undefined;
  };
}

/** The shape that draws a thing's line: its hull with one way out per corner, and strips along its edges. */
export function inkLine(geo: THREE.BufferGeometry, o: InkOpts = geo.userData.ink ?? {}): THREE.BufferGeometry {
  if (o.like) return inkLine(o.like, { ...o.like.userData.ink, ...o, like: undefined });
  const back = o.back ?? 0.02;
  const edge = o.edge ?? (o.whole ? -0.004 : -0.001);
  const crease = o.crease ?? (o.round === undefined ? 0.6 : Infinity);
  const pos = geo.attributes.position;
  const plain = o.whole ? fewer(geo) : geo;
  const s = read(plain);
  const { W, P, F } = s;
  let N = s.N;
  for (let round = 0; round < (o.even ?? 0); round++) {
    const M = N.slice();
    for (let f = 0; f < F.length; f += 3) for (let c = 0; c < 3; c++) for (const d of [1, 2]) {
      const to = F[f + c] * 3;
      const from = F[f + ((c + d) % 3)] * 3;
      for (let k = 0; k < 3; k++) M[to + k] += N[from + k] * 0.5;
    }
    unit(M);
    N = M;
  }
  const out = new Lines(o.most, o.lies);
  const hem = o.low === undefined ? null : openEnd(s);
  const meets = hem || o.folds ? meetsIn(s) : null;
  const low = hem && lowOn(s, meets!, o.low!, hem);
  const foldsOf = o.folds && foldsOn(s, meets!, o.folds, Math.abs(o.low?.[0] ?? edge) * 1.5);

  if (!o.whole) {
    // from each corner to the middle of the thing (straight in from it: seen aslant, the outline of something flat is not as deep as its middle)
    const mid = new Float32Array(W * 3);
    const box = new THREE.Box3().setFromArray(P);
    if (o.round === 'axis') {
      const c = box.getCenter(new THREE.Vector3());
      for (let i = 0; i < W * 3; i += 3) {
        const l = Math.hypot(N[i], N[i + 2]) || 1;
        const in_ = ((c.x - P[i]) * N[i] + (c.z - P[i + 2]) * N[i + 2]) / l / l;
        mid.set([N[i] * in_, 0, N[i + 2] * in_], i);
      }
    } else if (o.round) {
      const r = o.round === 'ball' ? Math.min(...box.getSize(new THREE.Vector3()).toArray()) / 2 : o.round;
      for (let i = 0; i < W * 3; i++) mid[i] = -N[i] * r;
    }
    const used = new Int32Array(W).fill(-1);
    const corner = (w: number) => (used[w] < 0 ? (used[w] = out.corner(P, N, mid, !!o.level, back, w * 3)) : used[w]);
    for (let f = 0; f < F.length; f += 3) out.tri(corner(F[f]), corner(F[f + 1]), corner(F[f + 2]));
  }

  // along a rim the line goes out along the side that is seen, and a little off it for where that is seen edge on
  const off = (g: THREE.Vector3, f: THREE.Vector3) => g.clone().addScaledVector(f, 0.15).normalize();
  for (const { start, count, step = 1, up, on, back = edge } of o.rims ?? []) {
    const no = (i: number) => start + ((i + count) % count) * step;
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const row = Array.from({ length: count }, (_, i): Edge => {
      const here = at(no(i));
      const along = at(no(i + 1)).sub(at(no(i - 1))).normalize();
      const g = here.clone().sub(at(no(i) + up));
      g.addScaledVector(along, -g.dot(along)).normalize();
      const f = new THREE.Vector3().crossVectors(g, along).normalize();
      if (f.dot(new THREE.Vector3().fromBufferAttribute(geo.attributes.normal, no(i))) < 0) f.negate();
      if (on) g.negate();
      return { at: here, out: off(g, f), f, g };
    });
    for (let i = 0; i < count; i++) out.strip(row[i], row[(i + 1) % count], back, o.whole ? 'rim' : 'soft');
  }
  if (o.border) {
    const full = o.whole || o.full;
    const b = o.border === plain ? s : read(o.border);
    const ends = (hem ?? b.edges().filter((e) => e.faces.length === 1)).map((e) => {
      const at = b.point(e.a);
      const along = b.point(e.b).sub(at).normalize();
      const f = b.side(e.faces[0]);
      const g = at.clone().sub(b.third(e.faces[0], e.a, e.b));
      g.addScaledVector(along, -g.dot(along)).normalize();
      if (low) {
        // (the last faces of a hat are small and look every way: its open end is seen where it is on this side of the head, and its line lies below it)
        f.subVectors(at, low.middle).setY(0);
        f.addScaledVector(along, -f.dot(along)).normalize();
        const away = new THREE.Vector3().crossVectors(along, f);
        g.copy(away.dot(g) - 0.5 * away.y < 0 ? away.negate() : away);
      }
      return { ...e, f, g };
    });
    // (one way out where two of them meet, but round a corner each has its own)
    const at = Array.from({ length: b.W }, () => ({ f: new THREE.Vector3(), g: new THREE.Vector3() }));
    for (const e of ends) for (const w of [e.a, e.b]) {
      at[w].f.add(e.f);
      at[w].g.add(e.g);
    }
    for (const k of at) {
      k.f.normalize();
      k.g.normalize();
    }
    // (with folds: where the end lies in more of the hat for a good way, and not just at a scrap of its lining)
    const folded = new Set(ends.filter((e) => foldsOf?.(e.a, e.b, e.f, e.g) === 'fold'));
    for (const from of [...folded]) {
      const row = [from];
      for (const e of row) for (const next of folded) if (!row.includes(next) && [next.a, next.b].some((w) => w === e.a || w === e.b)) row.push(next);
      if (row.reduce((sum, e) => sum + b.point(e.a).distanceTo(b.point(e.b)), 0) < 0.07) for (const e of row) folded.delete(e);
    }
    const corners = new Map<number, [Edge, number][]>();
    for (const e of ends) {
      const [p, q] = [e.a, e.b].map((w): Edge => {
        const { f, g } = full && at[w].g.dot(e.g) > 0.8 && at[w].f.dot(e.f) > 0.8 ? at[w] : e;
        const way = o.within ? g.clone().negate() : g;
        return { at: b.point(w), out: off(full ? way : at[w].g, f), f, g: way };
      });
      const deep = !low ? edge : folded.has(e) ? o.folds!.within : low.end(p.at, q.at, e.g, e.f);
      out.strip(p, q, deep, full ? 'rim' : 'soft');
      if (full) for (const [w, k] of [[e.a, p], [e.b, q]] as const) corners.set(w, [...(corners.get(w) ?? []), [k, deep]]);
    }
    // (there, a piece from the one way out to the other: the line would have a small gap)
    for (const two of corners.values()) {
      if (two.length !== 2) continue;
      const [[p, a], [q, c]] = two;
      if (p.f !== q.f) out.strip(p, q, Math.min(a, c), 'rim');
    }
  }

  // the edges that stand out: where two faces meet, bent outwards (bent inwards, the other face comes up in front of this one)
  if (!o.whole && crease === Infinity) return out.done();
  // (whole: also where they hardly bend at all, or its line has a gap wherever its outline runs over such a place)
  const least = o.whole ? 0.99999999 : Math.cos(Math.min(Math.PI, crease));
  const [f, g, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const [p, q] = [0, 1].map((): Edge => ({ at: new THREE.Vector3(), out: new THREE.Vector3(), f, g }));
  const over = new THREE.Vector3();
  const ways = ({ faces }: { faces: number[] }) => {
    f.fromArray(s.FN, faces[0] * 3);
    g.fromArray(s.FN, faces[1] * 3);
    return n.addVectors(f, g).normalize();
  };
  const bent = s.edges().filter((e) => {
    if (e.faces.length !== 2) return false;
    ways(e);
    return f.dot(g) <= least && s.third(e.faces[1], e.a, e.b, over).sub(p.at.fromArray(P, e.a * 3)).dot(f) <= -1e-9;
  });
  // (how far back at each corner: the edges beside one over a dip go with it, or bits of the line would stay)
  const deep = new Float32Array(W).fill(edge);
  if (o.dips) {
    const dip = dipsOn(s, o.dips);
    for (const e of bent) {
      const far = dip(e.a, e.b, ways(e)) + edge;
      for (const w of [e.a, e.b]) deep[w] = Math.max(deep[w], far);
    }
  }
  // (what is behind each edge, from either side; one with folds all round it goes with them, or bits of the line would stay)
  const behind = o.folds ? bent.map((e) => { ways(e); const is = foldsOf!(e.a, e.b, f, g); return [is, foldsOf!(e.a, e.b, g, f)]; }) : null;
  if (behind) {
    const [folds, all] = [new Uint16Array(W), new Uint16Array(W)];
    bent.forEach((e, i) => { for (const w of [e.a, e.b]) { all[w]++; if (behind[i].includes('fold')) folds[w]++; } });
    const among = (w: number) => folds[w] >= all[w] * 0.6;
    bent.forEach((e, i) => { if (among(e.a) && among(e.b)) behind[i] = behind[i].map((is) => is ?? 'fold'); });
  }
  bent.forEach((e, i) => {
    const { a, b } = e;
    // (the lower side of a hat's open end has its line in any case)
    const end = low?.side(a, b, ways(e));
    const far = Math.max(deep[a], deep[b]);
    const back = far > edge && !(end! < 0) ? far : (end ?? edge);
    ways(e);
    p.at.fromArray(P, a * 3);
    q.at.fromArray(P, b * 3);
    p.out.fromArray(N, a * 3);
    q.out.fromArray(N, b * 3);
    const [here, there] = behind?.[i].map((is) => (is === 'fold' ? Math.max(back, o.folds!.within) : is === 'rim' ? (o.low?.[0] ?? back) : back)) ?? [back, back];
    if (here === there) out.strip(p, q, here, o.whole ? 'whole' : 'sharp');
    else {
      out.strip(p, q, here, 'side');
      out.strip({ ...p, f: g, g: f }, { ...q, f: g, g: f }, there, 'side');
    }
  });
  return out.done();
}

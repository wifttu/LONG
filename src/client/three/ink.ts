// The shapes that draw the ink line round the player and round what is worn:
// the thing itself seen from behind and pushed out a set width on screen (the
// hull), and a strip along each sharp edge. A hull alone leaves a gap at a
// sharp edge (skin shows between the thing and its line) and breaks up into
// dots where it runs close over another surface; a strip is as deep as its edge
// all along, so the line there is whole. Drawn with lineMat (toon.ts).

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
  /** the same for a round thing that bends, changes its thickness or has bumps: the middle of the ring each corner is on (x, y, z for each). All of its line is as deep as that: the bumps on its near side have none */
  middle?: Float32Array;
  /** the way up from the surface the thing lies on: on its way out the line keeps to that surface; seen aslant it would go under what is beside it */
  lies?: [number, number, number];
  /** edges sharper than this get a strip (radians; Infinity: none) */
  crease?: number;
  /** a bumpy model: its ways out are evened out over its neighbours this many times */
  even?: number;
  /** edges that get a line wherever their outer side is seen, also where they are close to what is behind them */
  rims?: Rim[];
  /** a sheet (in the same place): where it ends there is a line, as along the rims */
  border?: THREE.BufferGeometry;
  /** a simpler shape (in the same place) whose line is drawn instead: ribs and tufts would each get one */
  like?: THREE.BufferGeometry;
  /** the line is never wider than this: seen from afar, small things close together would be all line */
  most?: number;
}

/** A row of `count` corners along an edge, all the way round: from `start` on, `step` apart. `up`: from each to the corner next to it, in from the edge. */
export interface Rim {
  start: number;
  count: number;
  step?: number;
  up: number;
}

/** Say how a shape's line is drawn. */
export function lined<G extends THREE.BufferGeometry>(geo: G, o: InkOpts): G {
  geo.userData = { ...geo.userData, ink: o };
  return geo;
}

/** the lengths that a full number (1) in olA (hull: the way to the middle), olB.w (how far back) and the length of olNormal (the widest the line gets; full: as wide as it likes) stands for */
export const INK_MID = 0.4;
export const INK_BACK = 0.2;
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

/** The corners of a line as they are made. */
class Lines {
  private pos: number[] = [];
  private nor: number[] = [];
  private a: number[] = [];
  private b: number[] = [];
  private idx: number[] = [];
  private most: number;
  constructor(most = Infinity, private lies: [number, number, number] = [0, 0, 0]) {
    this.most = Math.min(1, most / INK_MOST);
  }

  /** a corner of the hull: where it is, its way out, the way from it to the thing's middle (all: also from its near side) */
  corner(p: ArrayLike<number>, n: ArrayLike<number>, mid: ArrayLike<number>, all: boolean, back: number, i = 0): number {
    this.pos.push(p[i], p[i + 1], p[i + 2]);
    this.nor.push(n[i] * this.most, n[i + 1] * this.most, n[i + 2] * this.most);
    this.a.push(short(mid[i] / INK_MID), short(mid[i + 1] / INK_MID), short(mid[i + 2] / INK_MID), all ? short(0.1) : 0);
    this.b.push(short(this.lies[0]), short(this.lies[1]), short(this.lies[2]), short(back / INK_BACK));
    return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  /**
   * A strip along the edge from p to q (each with its way out, and the way the two sides of the edge look there).
   * It shows where one side is seen and the other is turned away; soft: wherever the first is seen, thinner where
   * that is seen edge on.
   */
  strip(p: Edge, q: Edge, back: number, soft = false) {
    const i = this.pos.length / 3;
    for (const row of [1, soft ? -0.5 : -1]) for (const e of [p, q]) {
      this.pos.push(e.at.x, e.at.y, e.at.z);
      this.nor.push(e.out.x * this.most, e.out.y * this.most, e.out.z * this.most);
      this.a.push(short(e.f.x), short(e.f.y), short(e.f.z), short(row));
      this.b.push(short(e.g.x), short(e.g.y), short(e.g.z), short(back / INK_BACK));
    }
    // seen from both sides
    this.idx.push(i, i + 1, i + 3, i, i + 3, i + 2, i, i + 3, i + 1, i, i + 2, i + 3);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('olNormal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('olA', new THREE.Int16BufferAttribute(this.a, 4, true));
    g.setAttribute('olB', new THREE.Int16BufferAttribute(this.b, 4, true));
    g.setIndex(this.idx);
    return g;
  }
}
interface Edge {
  at: THREE.Vector3;
  out: THREE.Vector3;
  f: THREE.Vector3;
  g: THREE.Vector3;
}
const short = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));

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
    third: (f: number, a: number, b: number) => point([0, 1, 2].map((c) => F[f * 3 + c]).find((w) => w !== a && w !== b)!),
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

/** The shape that draws a thing's line: its hull with one way out per corner, and strips along its sharp edges. */
export function inkLine(geo: THREE.BufferGeometry, o: InkOpts = geo.userData.ink ?? {}): THREE.BufferGeometry {
  if (o.like) return inkLine(o.like, { ...o.like.userData.ink, ...o, like: undefined });
  const back = o.back ?? 0.02;
  const edge = o.edge ?? -0.001;
  const crease = o.crease ?? (o.round === undefined ? 0.6 : Infinity);
  const pos = geo.attributes.position;
  const s = read(geo);
  const { W, weld, P, F } = s;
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
  else if (o.middle) for (let i = 0; i < pos.count; i++) for (let k = 0; k < 3; k++) mid[weld[i] * 3 + k] = o.middle[i * 3 + k] - P[weld[i] * 3 + k];

  const out = new Lines(o.most, o.lies);
  const used = new Int32Array(W).fill(-1);
  const corner = (w: number) => (used[w] < 0 ? (used[w] = out.corner(P, N, mid, !!(o.middle || o.level), back, w * 3)) : used[w]);
  for (let f = 0; f < F.length; f += 3) out.tri(corner(F[f]), corner(F[f + 1]), corner(F[f + 2]));

  // along a rim the line goes out along the side that is seen, and a little off it for where that is seen edge on
  const off = (g: THREE.Vector3, f: THREE.Vector3) => g.clone().addScaledVector(f, 0.15).normalize();
  for (const { start, count, step = 1, up } of o.rims ?? []) {
    const no = (i: number) => start + ((i + count) % count) * step;
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
    const row = Array.from({ length: count }, (_, i): Edge => {
      const here = at(no(i));
      const along = at(no(i + 1)).sub(at(no(i - 1))).normalize();
      const g = here.clone().sub(at(no(i) + up));
      g.addScaledVector(along, -g.dot(along)).normalize();
      const f = new THREE.Vector3().crossVectors(g, along).normalize();
      if (f.dot(new THREE.Vector3().fromArray(N, weld[no(i)] * 3)) < 0) f.negate();
      return { at: here, out: off(g, f), f, g };
    });
    for (let i = 0; i < count; i++) out.strip(row[i], row[(i + 1) % count], edge, true);
  }
  if (o.border) {
    const b = read(o.border);
    const ends = b.edges().filter((e) => e.faces.length === 1).map((e) => {
      const at = b.point(e.a);
      const along = b.point(e.b).sub(at).normalize();
      const g = at.sub(b.third(e.faces[0], e.a, e.b));
      return { ...e, f: b.side(e.faces[0]), g: g.addScaledVector(along, -g.dot(along)).normalize() };
    });
    // (one way out where two of them meet)
    const g = Array.from({ length: b.W }, () => new THREE.Vector3());
    for (const e of ends) for (const w of [e.a, e.b]) g[w].add(e.g);
    for (const e of ends) {
      const [p, q] = [e.a, e.b].map((w): Edge => ({ at: b.point(w), out: off(g[w].normalize(), e.f), f: e.f, g: e.g }));
      out.strip(p, q, edge, true);
    }
  }

  // the sharp edges: where two faces meet, bent outwards
  if (crease === Infinity) return out.done();
  const least = Math.cos(Math.min(Math.PI, crease));
  for (const { a, b, faces } of s.edges()) {
    if (faces.length !== 2) continue;
    const [f, g] = faces.map(s.side);
    // (not one that is bent inwards: there the other face comes up in front of this one)
    if (f.dot(g) > least || s.third(faces[1], a, b).sub(s.point(a)).dot(f) > -1e-9) continue;
    const [p, q] = [a, b].map((w): Edge => ({ at: s.point(w), out: new THREE.Vector3().fromArray(N, w * 3), f, g }));
    out.strip(p, q, edge);
  }
  return out.done();
}

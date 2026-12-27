// Shapes for what a generated original leaves out (the popcorn in its bucket, the eggs in the nest) and for the few
// things that are built whole: tools/fit_wear.mjs joins them to it. A part: { g: geometry, c: colour, s?: light and
// shade of each corner, 0 (deep) to 1 (bright); 0.5 is the colour itself }.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI } = Math,
  TAU = PI * 2;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** always the same numbers */
export const dice = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const bare = (g) => {
  const n = g.index ? g : mergeVertices(g);
  for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k);
  return n;
};
/** turned (degrees, x then y then z), then moved */
export const put = (g, at = [0, 0, 0], turn = [0, 0, 0], size = 1) => {
  const s = Array.isArray(size) ? size : [size, size, size];
  g.scale(...s);
  const [a, b, c] = turn.map((d) => (d * PI) / 180);
  return g.rotateX(a).rotateY(b).rotateZ(c).translate(...at);
};

export const ball = (r, [x, y, z] = [1, 1, 1], nu = 20, nv = 14) => new THREE.SphereGeometry(r, nu, nv).scale(x, y, z);
export const ring = (r, thick, nu = 48, nv = 10) => new THREE.TorusGeometry(r, thick, nv, nu).rotateX(PI / 2);
export const stick = (from, to, r0, r1 = r0, n = 12) => {
  const a = V(...from), b = V(...to), d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), n).translate(0, d.length() / 2, 0);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(...from);
};
/** a cord through places; its ends are round */
export const cord = (points, r, { closed = false, n = points.length * 6, sides = 9, ends = true } = {}) => {
  const p = points.map((q) => (q.isVector3 ? q : V(...q))), curve = new THREE.CatmullRomCurve3(p, closed), t = new THREE.TubeGeometry(curve, n, r, sides, closed);
  return closed || !ends ? t : join([t, ball(r, [1, 1, 1], sides, 6).translate(...p[0]), ball(r, [1, 1, 1], sides, 6).translate(...p.at(-1))]);
};
/** a cord whose thickness changes along it: r(t), t from 0 to 1 */
export const horn = (points, r, sides = 14, n = 26) => {
  const curve = new THREE.CatmullRomCurve3(points.map((q) => (q.isVector3 ? q : V(...q)))), f = curve.computeFrenetFrames(n), pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n), k = r(i / n);
    for (let j = 0; j < sides; j++) { const a = (j / sides) * TAU, d = f.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i], Math.sin(a)); pos.push(c.x + d.x * k, c.y + d.y * k, c.z + d.z * k); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < sides; j++) { const a = i * sides + j, b = i * sides + ((j + 1) % sides); idx.push(a, b, a + sides, b, b + sides, a + sides); }
  const g = made(pos, idx), first = curve.getPointAt(0), last = curve.getPointAt(1);
  return join([g, ball(r(0), [1, 1, 1], sides, 8).translate(first.x, first.y, first.z), ball(Math.max(1e-4, r(1)), [1, 1, 1], sides, 6).translate(last.x, last.y, last.z)]);
};
/** a flat ribbon through places: wide(t) across it, along `across` (or turned with it: across(t)) */
export const band = (points, wide, thick, { across = [0, 0, 1], n = points.length * 6, closed = false } = {}) => {
  const curve = new THREE.CatmullRomCurve3(points.map((q) => (q.isVector3 ? q : V(...q))), closed), pos = [], idx = [], w = typeof wide === 'function' ? wide : () => wide;
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = curve.getPointAt(t), dir = curve.getTangentAt(t), a = V(...(typeof across === 'function' ? across(t) : across)).normalize(), out = a.clone().cross(dir).normalize();
    a.copy(dir).cross(out).normalize();
    for (const [u, v] of [[-1, -1], [-0.5, -1.15], [0, -1.2], [0.5, -1.15], [1, -1], [1, 1], [0.5, 1.15], [0, 1.2], [-0.5, 1.15], [-1, 1]]) { const q = c.clone().addScaledVector(a, (u * w(t)) / 2).addScaledVector(out, (v * thick) / 2); pos.push(q.x, q.y, q.z); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 10; j++) { const a = i * 10 + j, b = i * 10 + ((j + 1) % 10); idx.push(a, b, a + 10, b, b + 10, a + 10); }
  if (!closed) for (const [at, turn] of [[0, 1], [n * 10, 0]]) for (let j = 1; j < 9; j++) idx.push(at, at + (turn ? j + 1 : j), at + (turn ? j : j + 1));
  return made(pos, idx);
};
export const lathe = (profile, n = 40) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), n);
export const brick = (w, h, d, r = Math.min(w, h, d) * 0.2, n = 3) => {
  const g = new THREE.BoxGeometry(w, h, d, n * 2, n * 2, n * 2), p = g.attributes.position, half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < p.count; i++) {
    const q = [p.getX(i), p.getY(i), p.getZ(i)], c = q.map((v, k) => Math.max(-half[k] + r, Math.min(half[k] - r, v))), v = q.map((x, k) => x - c[k]), l = Math.hypot(...v);
    if (l > 0) p.setXYZ(i, ...c.map((x, k) => x + (v[k] / l) * r));
  }
  return g;
};
const starShape = (r, inner, points = 5) => {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) { const a = PI / 2 + (i * PI) / points, k = i % 2 ? inner : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); }
  s.closePath();
  return s;
};
/** a flat shape with round edges, facing +z */
export const plate = (shape, thick, round = thick * 0.4) => new THREE.ExtrudeGeometry([shape], { depth: thick - round * 2, bevelEnabled: true, bevelSize: round, bevelThickness: round, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, -(thick - round * 2) / 2);
export const star = (r, thick = r * 0.45, inner = r * 0.52, points = 5) => plate(starShape(r, inner, points), thick);
export const shapeOf = (list) => new THREE.Shape(list.map(([x, y]) => new THREE.Vector2(x, y)));
/** a leaf along +y from the origin, facing +z */
export const leaf = (len, wide, bend = 0.15, thick = len * 0.07) => {
  const N = 10, M = 6, pos = [], idx = [];
  for (const side of [1, -1]) for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
    const t = i / N, u = (j / M) * 2 - 1, w = Math.sin(PI * Math.min(1, t * 0.92 + 0.06)) ** 0.8 * wide * (1 - 0.25 * t);
    const edge = Math.abs(u) === 1 || t === 0 || t === 1 ? 0 : 1;
    pos.push(u * w, t * len, bend * len * Math.sin(t * PI) - Math.abs(u) * w * 0.25 + side * edge * thick * Math.sqrt(1 - u * u) * 0.5);
  }
  const row = M + 1, S = (N + 1) * row;
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * row + j; idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); const b = a + S; idx.push(b, b + row, b + 1, b + 1, b + row, b + row + 1); }
  return made(pos, idx);
};
export const made = (pos, idx) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
};
export const join = (list) => mergeGeometries(list.map((g) => bare(g.clone ? g.clone() : g)), false);

/** Places spread evenly over a ball's top (from its top down to the height `low`). */
export const spread = (n, low = 0, seed = 3, jitter = 0.35) => {
  const d = dice(seed), out = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5 + (d() - 0.5) * jitter) / n) * (1 - low), a = i * 2.399963 + (d() - 0.5) * jitter, r = Math.sqrt(Math.max(0, 1 - y * y));
    out.push(V(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return out;
};
/** A dome that is all lumps (popcorn, wool, a cloud, a bush): how far out a direction is without them, where they are, how wide and how high. */
export const lumps = ({ r = () => 1, at, wide = 0.3, high = 0.12, low = 0, nu = 88, nv = 34, close = false }) => {
  const pos = [], idx = [], s = [];
  for (let i = 0; i <= nv; i++) for (let j = 0; j < nu; j++) {
    const y = Math.cos((i / nv) * Math.acos(low)), a = (j / nu) * TAU, k = Math.sqrt(Math.max(0, 1 - y * y)), d = V(Math.sin(a) * k, y, Math.cos(a) * k);
    let near = 9, big = 1;
    at.forEach((q) => { const w = q.w ?? 1, e = q.distanceTo(d) / (wide * w); if (e < near) { near = e; big = w; } });
    const h = Math.sqrt(Math.max(0, 1 - Math.min(1, near * 0.92) ** 2)), R = r(d) + high * big * h;
    pos.push(d.x * R, d.y * R, d.z * R);
    s.push(0.12 + 0.5 * h ** 0.8 + 0.12 * Math.max(0, d.y));
  }
  for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) { const a = i * nu + j, b = i * nu + ((j + 1) % nu); idx.push(a, a + nu, b, b, a + nu, b + nu); }
  if (close) { const c = pos.length / 3; pos.push(0, low, 0); s.push(0.2); for (let j = 0; j < nu; j++) idx.push(nv * nu + j, c, nv * nu + ((j + 1) % nu)); }
  return { g: made(pos, idx), s };
};
/** the same dome without lumps */
export const dome = (R, low = 0, nu = 56, nv = 20, [sx, sy, sz] = [1, 1, 1]) => {
  const pos = [], idx = [];
  for (let i = 0; i <= nv; i++) for (let j = 0; j < nu; j++) { const y = Math.cos((i / nv) * Math.acos(low)), a = (j / nu) * TAU, k = Math.sqrt(Math.max(0, 1 - y * y)); pos.push(Math.sin(a) * k * R * sx, y * R * sy, Math.cos(a) * k * R * sz); }
  for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) { const a = i * nu + j, b = i * nu + ((j + 1) % nu); idx.push(a, a + nu, b, b, a + nu, b + nu); }
  return made(pos, idx);
};
/** g laid on a ball at a turn round it (degrees, 0: front) and a height (degrees up), standing away from it */
export const onBall = (g, turn, up, R = 1, spin = 0) => g.rotateZ((spin * PI) / 180).rotateX((-up * PI) / 180).rotateY((turn * PI) / 180).translate(Math.sin((turn * PI) / 180) * Math.cos((up * PI) / 180) * R, Math.sin((up * PI) / 180) * R, Math.cos((turn * PI) / 180) * Math.cos((up * PI) / 180) * R);

/** light and shade from how high a corner lies in its part */
export const byHeight = (g, lo = 0.25, hi = 0.75) => {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox, p = g.attributes.position, s = [];
  for (let i = 0; i < p.count; i++) s.push(lo + ((p.getY(i) - min.y) / (max.y - min.y || 1)) * (hi - lo));
  return s;
};
/** a part; with `flat` each of its faces has one shade of its own (cut stone, ice) */
export const part = (g, c, s) => ({ g: g.index ? g : mergeVertices(bare(g)), c, s });
export const cut = (g, c, from = 0.25, to = 0.95, seed = 5) => {
  const n = g.index ? g.toNonIndexed() : g, d = dice(seed), p = n.attributes.position, s = [];
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, e] = [0, 1, 2].map((k) => V(p.getX(i + k), p.getY(i + k), p.getZ(i + k))), nn = b.sub(a).cross(e.sub(a)).normalize(), v = from + (to - from) * Math.min(1, Math.max(0, 0.5 + 0.32 * nn.y + 0.2 * nn.x + 0.22 * nn.z + (d() - 0.5) * 0.22));
    s.push(v, v, v);
  }
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', p.clone());
  g2.setIndex([...Array(p.count).keys()]);
  return { g: g2, c, s, hard: true };
};
export { THREE, TAU, PI };

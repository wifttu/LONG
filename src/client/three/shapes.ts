// Shapes made of rows of corners, which the player's body, the clothes and the
// worn things are made with. (geo.userData.grid: their rows and columns, for
// their line: ink.ts)

import * as THREE from 'three';

/** One smooth surface over a grid: P(u, v) with u going to the character's left and v up, seen from outside. */
export function surf(nu: number, nv: number, P: (u: number, v: number) => THREE.Vector3, wrapU = true): THREE.BufferGeometry {
  const cols = wrapU ? nu : nu + 1;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    const p = P(i / nu, j / nv);
    pos.push(p.x, p.y, p.z);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * cols + i;
    const b = j * cols + (wrapU ? (i + 1) % nu : i + 1);
    idx.push(a, b, b + cols, a, b + cols, a + cols);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.grid = [nv + 1, cols, wrapU]; // (its rows and columns, for its line: ink.ts)
  return g;
}

/** A flat picture (facing +z) with points inside it too, so that it follows a
 * round surface when it is wrapped on one. The outline goes counter-clockwise and
 * can be seen whole from its middle. */
export function fan(pts: [number, number][], rings = 4): THREE.BufferGeometry {
  const n = pts.length;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of pts) {
    cx += x / n;
    cy += y / n;
  }
  const pos: number[] = [cx, cy, 0];
  const idx: number[] = [];
  for (let r = 1; r <= rings; r++) for (const [x, y] of pts) pos.push(cx + ((x - cx) * r) / rings, cy + ((y - cy) * r) / rings, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(0, 1 + i, 1 + j);
    for (let r = 1; r < rings; r++) {
      const a = 1 + (r - 1) * n;
      idx.push(a + i, a + n + i, a + n + j, a + i, a + n + j, a + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * A thin sheet with a thickness: P(u, v) gives its top face (u, v in 0..1),
 * its underside is `thick` below that, or where Q(u, v) says (for a rippled
 * sheet, whose underside would fold over itself). wrapU: u goes all the way
 * round. full: each of its fours of corners is cut the way that bulges (its
 * outline is smooth where it turns away). Carries uv (u, v) for cloth patterns.
 */
export function slab(nu: number, nv: number, P: (u: number, v: number) => THREE.Vector3, thick: number, wrapU = false, Q?: (u: number, v: number) => THREE.Vector3, full = false): THREE.BufferGeometry {
  const V = () => new THREE.Vector3();
  const cols = wrapU ? nu : nu + 1;
  const top: THREE.Vector3[] = [];
  const uvs: [number, number][] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    top.push(P(i / nu, j / nv));
    uvs.push([i / nu, j / nv]);
  }
  const idx = (i: number, j: number) => j * cols + (wrapU ? ((i % nu) + nu) % nu : i);
  // normals of a face from its neighbours (where a row is all one point, from those in the row next to it)
  const normals = (face: THREE.Vector3[]) => face.map((_, k) => {
    const i = k % cols;
    const j = Math.floor(k / cols);
    const across = (row: number) => V().subVectors(face[idx(wrapU ? i + 1 : Math.min(nu, i + 1), row)], face[idx(wrapU ? i - 1 : Math.max(0, i - 1), row)]);
    let du = across(j);
    if (du.lengthSq() < 1e-12) du = across(j ? j - 1 : 1);
    const dv = V().subVectors(face[idx(i, Math.min(nv, j + 1))], face[idx(i, Math.max(0, j - 1))]);
    return V().crossVectors(du, dv).normalize();
  });
  const nrm = normals(top);
  const bot = Q ? uvs.map(([u, v]) => Q(u, v)) : top.map((p, k) => p.clone().addScaledVector(nrm[k], -thick));
  const down = (Q ? normals(bot) : nrm).map((n) => n.clone().negate());
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const corner = (p: THREE.Vector3, n: THREE.Vector3, at: [number, number]) => {
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    uv.push(...at);
  };
  // two faces between four corners (their places, and their numbers), facing `o`
  const quad = (q: THREE.Vector3[], k: number[], o: THREE.Vector3) => {
    const f = V().crossVectors(V().subVectors(q[1], q[0]), V().subVectors(q[2], q[0]));
    const way = f.dot(o) >= 0;
    index.push(...(way ? [k[0], k[1], k[2], k[0], k[2], k[3]] : [k[0], k[2], k[1], k[0], k[3], k[2]]));
    return f.normalize().multiplyScalar(way ? 1 : -1);
  };
  // the corners of the two faces, then those of its edges (which are shaded by themselves)
  top.forEach((p, k) => corner(p, nrm[k], uvs[k]));
  bot.forEach((p, k) => corner(p, down[k], uvs[k]));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k4 = [idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)];
    for (const [face, out, from] of [[top, nrm, 0], [bot, down, top.length]] as [THREE.Vector3[], THREE.Vector3[], number][]) {
      const [a, b, c, d] = k4.map((k) => face[k]);
      const over = V().crossVectors(V().subVectors(c, a), V().subVectors(d, b)).dot(V().add(b).add(d).sub(a).sub(c));
      const ks = full && over * (from ? -1 : 1) > 0 ? [k4[1], k4[2], k4[3], k4[0]] : k4;
      quad(ks.map((k) => face[k]), ks.map((k) => k + from), out[k4[0]]);
    }
  }
  const edge = (ks: number[], out: (k: number) => THREE.Vector3) => {
    for (let e = 0; e + 1 < ks.length; e++) {
      const [a, b] = [ks[e], ks[e + 1]];
      const at = pos.length / 3;
      const q = [top[a], top[b], bot[b], bot[a]];
      const n = quad(q, [at, at + 1, at + 2, at + 3], out(a));
      q.forEach((p, k) => corner(p, n, uvs[k % 3 ? b : a]));
    }
  };
  const row = (j: number) => Array.from({ length: nu + 1 }, (_, i) => idx(i, j));
  const col = (i: number) => Array.from({ length: nv + 1 }, (_, j) => idx(i, j));
  const away = (k: number, toward: number) => V().subVectors(top[k], top[toward]);
  edge(row(0), (a) => away(a, idx(a % cols, 1)));
  edge(row(nv), (a) => away(a, idx(a % cols, nv - 1)));
  if (!wrapU) {
    edge(col(0), (a) => away(a, a + 1));
    edge(col(nu), (a) => away(a, a - 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.userData.grid = [nv + 1, cols, wrapU, true];
  return g;
}

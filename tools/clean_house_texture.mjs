// Bake the house models' siding into their texture, once, so the game can paint
// the walls without stains:
//
//  - which texels are siding (the greyish blue boards on the upright walls) goes
//    into the texture's alpha: 255 siding, 128 anything else (never 0, which some
//    encoders and browsers take as leave to drop the colour underneath);
//  - thin streaks and small specks of other colours lying inside the siding (the
//    generated picture's scratches, white flecks, dark smudges) count as siding;
//  - small flecks of siding colour inside windows, trim or doors count as theirs;
//  - the siding texels take one flat board colour (the boards' own), stored in
//    the material's extras as `siding`;
//  - the empty texels round every piece of the picture take the colour and alpha
//    of the nearest piece, so its edges never pick up the dark background;
//  - faces (triangles) wholly on the siding, faces mostly siding with siding all
//    round them in the model, and small bluish or dark faces the siding closes
//    round (stains at the edge of a piece of the picture) get all three corners
//    at one point deep inside the siding, so they read as siding however thin
//    they are on screen.
//
//   node tools/clean_house_texture.mjs <in.glb> <out.glb> [debug.png]
//   (FACE_DEBUG=1 shows the stains magenta and the closed-in faces yellow)

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [src, out, debugPng] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/clean_house_texture.mjs <in.glb> <out.glb> [debug.png]');
  process.exit(1);
}

/** non-siding marks this thin (2r + 1 texels across) or thinner inside the siding are painted over */
const THIN_R = 2;
/** enclosed non-siding marks smaller than this (texels) are painted over */
const HOLE_MAX = 160;
/** enclosed siding flecks smaller than this (texels) are left to what is round them */
const FLECK_MAX = 60;
/** how far (texels) the pieces spread into the empty space round them */
const PAD = 8;
/** the alpha of everything that isn't siding */
const OTHER = 128;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();
const mat = root.listMaterials()[0];
const tex = mat?.getBaseColorTexture();
if (!mat || !tex?.getImage()) throw new Error('no base colour texture');
const { data: rgba, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, N = W * H;

// ---------------------------------------------------------------- which texels the model uses
// 0 none, 1 an upright face (a wall), 2 any other face (roof, sills, ground)
const cov = new Uint8Array(N);
/** the face each texel is on (-1 none) */
const face = new Int32Array(N).fill(-1);
let faces = 0;
/** each face: its corners in the picture (texels) and in the model, and where its corners are stored */
const tris = [];
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0');
  const idx = prim.getIndices();
  const count = idx ? idx.getCount() : pos.getCount();
  const at = (k) => (idx ? idx.getScalar(k) : k);
  const p = [[], [], []], t = [[], [], []];
  for (let k = 0; k < count; k += 3) {
    for (let j = 0; j < 3; j++) {
      pos.getElement(at(k + j), p[j]);
      uv.getElement(at(k + j), t[j]);
    }
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2];
    const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const cls = Math.abs(ny / len) < 0.6 ? 1 : 2;
    const f = faces++;
    const x0 = t[0][0] * W, y0 = t[0][1] * H, x1 = t[1][0] * W, y1 = t[1][1] * H, x2 = t[2][0] * W, y2 = t[2][1] * H;
    tris.push({ uv: [x0, y0, x1, y1, x2, y2], p: p.map((v) => v.slice()), upright: cls === 1, uvAcc: uv, at: [at(k), at(k + 1), at(k + 2)] });
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
      const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const q = y * W + x;
      if (cov[q] !== 1) {
        cov[q] = cls;
        face[q] = f;
      }
    }
  }
}

// ---------------------------------------------------------------- the siding by its colour
const hsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const seed = new Uint8Array(N);
const boards = [];
for (let q = 0; q < N; q++) {
  if (cov[q] !== 1) continue;
  const [h, s, l] = hsl(rgba[q * 4], rgba[q * 4 + 1], rgba[q * 4 + 2]);
  // greyish blue boards and their darker joints (glass is greyer: s 0.08-0.13)
  if (h >= 175 && h <= 236 && s >= 0.145 && l >= 0.245) {
    seed[q] = 1;
    // the colour from the clearly blue boards only
    if (h >= 184 && h <= 228 && s >= 0.17 && l >= 0.27) boards.push([l, q]);
  }
}
// the boards' own colour: their lighter half (the joints left out)
boards.sort((a, b) => a[0] - b[0]);
let br = 0, bg = 0, bb = 0, bn = 0;
for (let k = boards.length >> 1; k < boards.length; k++) {
  const q = boards[k][1];
  br += rgba[q * 4]; bg += rgba[q * 4 + 1]; bb += rgba[q * 4 + 2]; bn++;
}
const board = bn ? [Math.round(br / bn), Math.round(bg / bn), Math.round(bb / bn)] : [0x86, 0xa1, 0xaf];
const boardHex = '#' + board.map((v) => v.toString(16).padStart(2, '0')).join('');

// how much of each face is siding
const faceUsed = new Float64Array(faces), faceSide = new Float64Array(faces);
for (let q = 0; q < N; q++) {
  if (face[q] < 0) continue;
  faceUsed[face[q]]++;
  faceSide[face[q]] += seed[q];
}

// ---------------------------------------------------------------- helpers
/** 1 where every texel within r (a square) is 1; outside the picture counts as 0 */
function erode(a, r) {
  const t = new Uint8Array(N), o = new Uint8Array(N), size = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = -r; x < W; x++) {
      const add = x + r < W && a[y * W + x + r] ? 1 : 0;
      const drop = x - r - 1 >= 0 && a[y * W + x - r - 1] ? 1 : 0;
      run += add - drop;
      if (x >= 0) t[y * W + x] = run === size ? 1 : 0;
    }
  }
  for (let x = 0; x < W; x++) {
    let run = 0;
    for (let y = -r; y < H; y++) {
      const add = y + r < H && t[(y + r) * W + x] ? 1 : 0;
      const drop = y - r - 1 >= 0 && t[(y - r - 1) * W + x] ? 1 : 0;
      run += add - drop;
      if (y >= 0) o[y * W + x] = run === size ? 1 : 0;
    }
  }
  return o;
}
/** 1 where any texel within r (a square) is 1 */
function dilate(a, r) {
  const t = new Uint8Array(N), o = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = -r; x < W; x++) {
      run += (x + r < W && a[y * W + x + r] ? 1 : 0) - (x - r - 1 >= 0 && a[y * W + x - r - 1] ? 1 : 0);
      if (x >= 0) t[y * W + x] = run > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < W; x++) {
    let run = 0;
    for (let y = -r; y < H; y++) {
      run += (y + r < H && t[(y + r) * W + x] ? 1 : 0) - (y - r - 1 >= 0 && t[(y - r - 1) * W + x] ? 1 : 0);
      if (y >= 0) o[y * W + x] = run > 0 ? 1 : 0;
    }
  }
  return o;
}
/** box sums over (2r + 1)^2 squares, by a summed-area table */
function boxSum(a, r) {
  const S = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += a[y * W + x];
      S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row;
    }
  }
  const o = new Float64Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xa = Math.max(0, x - r), xb = Math.min(W, x + r + 1), ya = Math.max(0, y - r), yb = Math.min(H, y + r + 1);
    o[y * W + x] = S[yb * (W + 1) + xb] - S[ya * (W + 1) + xb] - S[yb * (W + 1) + xa] + S[ya * (W + 1) + xa];
  }
  return o;
}
/** connected groups (8 neighbours) of texels where pick(q): calls each with its texels and whether it touches unused space */
function groups(pick, each) {
  const seen = new Uint8Array(N);
  const stack = new Int32Array(N);
  for (let s0 = 0; s0 < N; s0++) {
    if (seen[s0] || !pick(s0)) continue;
    let top = 0, n = 0, open = false;
    const members = [];
    stack[top++] = s0;
    seen[s0] = 1;
    while (top) {
      const q = stack[--top];
      members.push(q);
      n++;
      const x = q % W, y = (q / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) { open = true; continue; }
        const nq = ny * W + nx;
        if (!cov[nq]) { open = true; continue; }
        if (!seen[nq] && pick(nq)) { seen[nq] = 1; stack[top++] = nq; }
      }
    }
    each(members, open);
  }
}

// ---------------------------------------------------------------- clean up
const side = seed.slice();
const why = new Uint8Array(N); // debug: 1 thin mark painted over, 2 small mark painted over, 3 fleck dropped
// thin marks: other colours that a small square can't fit inside, where the siding is all round
// (or on a face that is mostly siding: a dark rim along the edge of a piece of wall)
const other = new Uint8Array(N);
for (let q = 0; q < N; q++) other[q] = cov[q] && !side[q] ? 1 : 0;
const kept = dilate(erode(other, THIN_R), THIN_R);
const sideNear = boxSum(seed, 5), usedNear = boxSum(cov.map((c) => (c ? 1 : 0)), 5);
for (let q = 0; q < N; q++) {
  const f = face[q];
  const onSiding = f >= 0 && faceSide[f] >= 0.5 * faceUsed[f];
  if (other[q] && !kept[q] && cov[q] === 1 && (sideNear[q] >= 0.45 * usedNear[q] || onSiding)) {
    side[q] = 1;
    why[q] = 1;
  }
}
// small marks the siding closes round
groups((q) => cov[q] && !side[q], (members, open) => {
  if (open || members.length >= HOLE_MAX) return;
  if (members.some((q) => cov[q] !== 1)) return;
  for (const q of members) { side[q] = 1; why[q] = 2; }
});
// small flecks of board colour in glass, trim or a door
groups((q) => side[q] === 1, (members, open) => {
  if (open || members.length >= FLECK_MAX) return;
  for (const q of members) { side[q] = 0; why[q] = 3; }
});

// ---------------------------------------------------------------- the new picture
const outPx = Buffer.alloc(N * 4);
for (let q = 0; q < N; q++) {
  if (side[q]) {
    outPx[q * 4] = board[0]; outPx[q * 4 + 1] = board[1]; outPx[q * 4 + 2] = board[2]; outPx[q * 4 + 3] = 255;
  } else {
    outPx[q * 4] = rgba[q * 4]; outPx[q * 4 + 1] = rgba[q * 4 + 1]; outPx[q * 4 + 2] = rgba[q * 4 + 2]; outPx[q * 4 + 3] = OTHER;
  }
}
// spread every piece into the empty space round it (nearest first)
let front = [];
const done = new Uint8Array(N);
for (let q = 0; q < N; q++) if (cov[q]) { done[q] = 1; front.push(q); }
for (let step = 0; step < PAD && front.length; step++) {
  const next = [];
  for (const q of front) {
    const x = q % W, y = (q / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nq = ny * W + nx;
      if (done[nq]) continue;
      done[nq] = 1;
      outPx.copy(outPx, nq * 4, q * 4, q * 4 + 4);
      next.push(nq);
    }
  }
  front = next;
}

// ---------------------------------------------------------------- whole faces
// A face lying wholly on the siding never needs the picture's detail: its corners
// all go to one point deep inside the siding, so however thin the face is, or
// however far the screen's look-up strays off its edges, it reads as siding (the
// thin pale lines on the walls were such faces, picking up the trim beside them).
// A face of a dark or bluish colour that the siding closes round in the model
// (not in the picture, where it may lie at the edge of a piece) is a stain: it
// goes to the same point.
const sideAt = (x, y) => x >= 0 && y >= 0 && x < W && y < H && outPx[(y * W + x) * 4 + 3] === 255;
function sampleFace(tr) {
  const [x0, y0, x1, y1, x2, y2] = tr.uv;
  const longest = Math.max(Math.hypot(x1 - x0, y1 - y0), Math.hypot(x2 - x1, y2 - y1), Math.hypot(x0 - x2, y0 - y2));
  const n = Math.min(96, Math.max(2, Math.ceil(longest * 1.5)));
  let all = 0, on = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
    const a = i / n, c = j / n, w = 1 - a - c;
    const u = x0 * w + x1 * a + x2 * c, v = y0 * w + y1 * a + y2 * c;
    // the four texels a smooth look-up here blends
    const fx = Math.floor(u - 0.5), fy = Math.floor(v - 0.5);
    all++;
    if (sideAt(fx, fy) && sideAt(fx + 1, fy) && sideAt(fx, fy + 1) && sideAt(fx + 1, fy + 1)) on++;
    const q = Math.min(H - 1, Math.max(0, Math.floor(v))) * W + Math.min(W - 1, Math.max(0, Math.floor(u)));
    r += rgba[q * 4]; g += rgba[q * 4 + 1]; b += rgba[q * 4 + 2];
  }
  return { frac: on / all, rgb: [r / all, g / all, b / all] };
}
const faceInfo = tris.map(sampleFace);
const whole = faceInfo.map((fi) => fi.frac === 1);
// faces that share an edge in the model
const corner = (v) => v.map((c) => c.toFixed(5)).join(',');
const edgeFaces = new Map();
const edgeKey = (tr, e) => {
  const a = corner(tr.p[e]), b = corner(tr.p[(e + 1) % 3]);
  return a < b ? a + '|' + b : b + '|' + a;
};
const unitNormal = ([a, b, c]) => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
tris.forEach((tr, f) => {
  tr.n = unitNormal(tr.p);
  for (let e = 0; e < 3; e++) {
    const k = edgeKey(tr, e);
    let list = edgeFaces.get(k);
    if (!list) edgeFaces.set(k, (list = []));
    list.push(f);
  }
});
/** 1 a stain (mostly some other colour), 2 mostly siding with siding all round it */
const stain = new Uint8Array(faces);
const sidingLike = (f) => whole[f] || stain[f] || faceInfo[f].frac >= 0.5;
for (let round = 0; round < 4; round++) {
  let changed = 0;
  tris.forEach((tr, f) => {
    if (!tr.upright || whole[f] || stain[f]) return;
    const mostly = faceInfo[f].frac >= 0.5;
    if (!mostly) {
      const [h, s, l] = hsl(...faceInfo[f].rgb);
      if (!((h >= 170 && h <= 250 && s >= 0.06) || l < 0.35)) return;
    }
    // how much of its edge the siding (on the same wall) runs along
    let per = 0, closed = 0, open = 0;
    for (let e = 0; e < 3; e++) {
      const a = tr.p[e], b = tr.p[(e + 1) % 3];
      const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      per += len;
      const by = edgeFaces.get(edgeKey(tr, e)).filter((g) => g !== f && sidingLike(g) && dot(tris[g].n, tr.n) > 0.7);
      if (by.length) closed += len;
      else open++;
    }
    if (mostly ? open === 0 : closed >= 0.6 * per) {
      stain[f] = mostly ? 2 : 1;
      changed++;
    }
  });
  if (!changed) break;
}

// the point deep inside the siding: the texel furthest from anything else
const far = new Int32Array(N).fill(-1);
let queue = [];
for (let q = 0; q < N; q++) if (outPx[q * 4 + 3] !== 255) { far[q] = 0; queue.push(q); }
for (let d = 1; queue.length; d++) {
  const next = [];
  for (const q of queue) {
    const x = q % W, y = (q / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nq = ny * W + nx;
      if (far[nq] >= 0) continue;
      far[nq] = d;
      next.push(nq);
    }
  }
  queue = next;
}
let deep = 0;
for (let q = 0; q < N; q++) if (far[q] > far[deep]) deep = q;
const deepUv = [((deep % W) + 0.5) / W, (((deep / W) | 0) + 0.5) / H];

// the whole siding faces and the stains take the point deep in the siding
// (FACE_DEBUG=1: the stains take a magenta spot instead, to see which they are)
const stainUv = [deepUv, deepUv, deepUv];
if (process.env.FACE_DEBUG) {
  const spots = [];
  for (let y = 4; y < H - 4 && spots.length < 2; y += 9) for (let x = 4; x < W - 4 && spots.length < 2; x += 9) {
    let free = true;
    for (let dy = -4; dy <= 4 && free; dy++) for (let dx = -4; dx <= 4 && free; dx++) if (done[(y + dy) * W + x + dx]) free = false;
    if (free) spots.push([x, y]);
  }
  spots.forEach(([sx, sy], k) => {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) outPx.set(k ? [255, 220, 0, OTHER] : [255, 0, 255, OTHER], ((sy + dy) * W + sx + dx) * 4);
    stainUv[k + 1] = [(sx + 0.5) / W, (sy + 0.5) / H];
  });
}
let nWhole = 0, nStain = 0, nClosed = 0;
tris.forEach((tr, f) => {
  if (!whole[f] && !stain[f]) return;
  if (whole[f]) nWhole++;
  else if (stain[f] === 1) nStain++;
  else nClosed++;
  for (const i of tr.at) tr.uvAcc.setElement(i, stainUv[stain[f]]);
});

const webp = await sharp(outPx, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, alphaQuality: 100, effort: 6, exact: true }).toBuffer();
tex.setImage(new Uint8Array(webp));
tex.setMimeType('image/webp');
mat.setExtras({ ...(mat.getExtras() ?? {}), siding: boardHex });
await io.write(out, doc);

let n1 = 0, n2 = 0, n3 = 0, ns = 0;
for (let q = 0; q < N; q++) { if (why[q] === 1) n1++; else if (why[q] === 2) n2++; else if (why[q] === 3) n3++; if (side[q]) ns++; }
console.log(`${src} -> ${out}: siding ${ns} texels, board ${boardHex}; thin marks ${n1}, small marks ${n2}, flecks ${n3}; faces ${faces}: whole siding ${nWhole}, stains ${nStain}, closed in ${nClosed} (deep point ${far[deep]} texels in); texture ${(webp.length / 1024) | 0}KB`);

if (debugPng) {
  // grey: the picture; blue: siding as coloured; green: thin marks painted over; yellow: small marks painted over; red: flecks dropped
  const dbg = Buffer.alloc(N * 3);
  for (let q = 0; q < N; q++) {
    const g = (rgba[q * 4] + rgba[q * 4 + 1] + rgba[q * 4 + 2]) / 3;
    let c = cov[q] ? [g * 0.6, g * 0.6, g * 0.6] : [90, 0, 90];
    if (seed[q] && side[q]) c = [60, 110, 200];
    if (why[q] === 1) c = [40, 220, 60];
    if (why[q] === 2) c = [250, 220, 40];
    if (why[q] === 3) c = [240, 40, 40];
    dbg[q * 3] = c[0]; dbg[q * 3 + 1] = c[1]; dbg[q * 3 + 2] = c[2];
  }
  await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(debugPng);
}

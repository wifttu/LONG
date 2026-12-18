// Cut painted water out of a generated model: triangles whose texture is pale
// blue (a sprinkler's spray, which the game now draws itself, moving) are
// dropped, then any small loose bits left floating where the water was.
//
//   node tools/strip_water.mjs <in.glb> <out.glb>
//   then: node tools/optimize_glb.mjs <out.glb> <key> ...

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import sharp from 'sharp';

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/strip_water.mjs <in.glb> <out.glb>');
  process.exit(1);
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const root = doc.getRoot();

/** Pale, clearly blue: the painted water (its white glints go with the loose bits below). */
function watery(r, g, b) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
  const l = (hi + lo) / 510;
  if (hi === lo || l < 0.45) return false;
  const s = (hi - lo) / 255 / (l > 0.5 ? 2 - 2 * l : 2 * l);
  let h;
  if (hi === r) h = ((g - b) / (hi - lo)) * 60;
  else if (hi === g) h = (2 + (b - r) / (hi - lo)) * 60;
  else h = (4 + (r - g) / (hi - lo)) * 60;
  if (h < 0) h += 360;
  return h > 180 && h < 225 && s > 0.35;
}

for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const tex = prim.getMaterial()?.getBaseColorTexture();
    if (!tex) continue;
    const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    const at = (u, v) => {
      const x = Math.min(W - 1, Math.max(0, Math.floor(u * W)));
      const y = Math.min(H - 1, Math.max(0, Math.floor(v * H)));
      const i = (y * W + x) * 4;
      return watery(data[i], data[i + 1], data[i + 2]);
    };
    const uv = prim.getAttribute('TEXCOORD_0');
    const pos = prim.getAttribute('POSITION');
    const idx = prim.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const vi = (k) => (idx ? idx.getScalar(k) : k);
    const t = [0, 0], a = [0, 0], b = [0, 0];
    const kept = [];
    let wet = 0;
    for (let k = 0; k < n; k += 3) {
      // the three corners and the middle vote
      let votes = 0;
      uv.getElement(vi(k), t); uv.getElement(vi(k + 1), a); uv.getElement(vi(k + 2), b);
      if (at(t[0], t[1])) votes++;
      if (at(a[0], a[1])) votes++;
      if (at(b[0], b[1])) votes++;
      if (at((t[0] + a[0] + b[0]) / 3, (t[1] + a[1] + b[1]) / 3)) votes++;
      if (votes >= 2) { wet++; continue; }
      kept.push(vi(k), vi(k + 1), vi(k + 2));
    }
    // loose bits: pieces of the surface not joined to the main body (by shared corners, or
    // corners in the same place), much smaller than it
    const nv = pos.getCount();
    const parent = new Int32Array(nv);
    for (let i = 0; i < nv; i++) parent[i] = i;
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const join = (i, j) => { const x = find(i), y = find(j); if (x !== y) parent[x] = y; };
    const same = new Map();
    const p = [0, 0, 0];
    for (let i = 0; i < nv; i++) {
      pos.getElement(i, p);
      const key = `${p[0].toFixed(5)},${p[1].toFixed(5)},${p[2].toFixed(5)}`;
      const o = same.get(key);
      if (o === undefined) same.set(key, i);
      else join(i, o);
    }
    for (let k = 0; k < kept.length; k += 3) { join(kept[k], kept[k + 1]); join(kept[k], kept[k + 2]); }
    const size = new Map();
    for (let k = 0; k < kept.length; k += 3) { const r = find(kept[k]); size.set(r, (size.get(r) ?? 0) + 1); }
    const biggest = Math.max(...size.values());
    const final = [];
    let loose = 0;
    for (let k = 0; k < kept.length; k += 3) {
      if (size.get(find(kept[k])) < biggest * 0.02) { loose++; continue; }
      final.push(kept[k], kept[k + 1], kept[k + 2]);
    }
    const acc = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(final)).setBuffer(root.listBuffers()[0]);
    prim.setIndices(acc);
    console.log(`${n / 3} tris: ${wet} water, ${loose} loose, ${final.length / 3} kept; pieces ${size.size}`);
  }
}
await doc.transform(prune());
await io.write(out, doc);

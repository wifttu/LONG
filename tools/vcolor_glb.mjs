// A model made of several flat-coloured parts (e.g. from a Sculta script): bake each part's
// colour into its vertices, give every part one plain material, compress, and register it in the
// model manifest. The client then loads it as one toon-shaded mesh with its colours.
//
//   node tools/vcolor_glb.mjs <in.glb> <key> [glow=1.0]
//
// glow: how much of a part's emissive colour is added to its colour (embers look lit).
// The model keeps its own size: the manifest height is its measured height.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [src, key, glowArg] = process.argv.slice(2);
if (!src || !key) {
  console.error('usage: node tools/vcolor_glb.mjs <in.glb> <key> [glow]');
  process.exit(1);
}
const glow = Number(glowArg ?? 1);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public/assets/models');

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const plain = doc.createMaterial('vcolor').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.9);
const buffer = doc.getRoot().listBuffers()[0];
let lo = Infinity, hi = -Infinity, tris = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const p of mesh.listPrimitives()) {
    const m = p.getMaterial();
    const base = m ? m.getBaseColorFactor() : [1, 1, 1, 1];
    const em = m ? m.getEmissiveFactor() : [0, 0, 0];
    const c = [0, 1, 2].map((i) => Math.min(1, base[i] + em[i] * glow));
    const pos = p.getAttribute('POSITION');
    const n = pos.getCount();
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(col).setBuffer(buffer));
    for (const sem of p.listSemantics()) if (sem.startsWith('TEXCOORD')) p.setAttribute(sem, null);
    p.setMaterial(plain);
    const idx = p.getIndices();
    tris += idx ? idx.getCount() / 3 : n / 3;
  }
}
// measured height, with every node's transform applied
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const wm = node.getWorldMatrix();
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const y = wm[1] * v[0] + wm[5] * v[1] + wm[9] * v[2] + wm[13];
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
}
await doc.transform(prune(), dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
const file = `${key}.glb`;
await io.write(join(outDir, file), doc);
const size = readFileSync(join(outDir, file)).length;
const height = Math.round((hi - lo) * 1000) / 1000;

const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
manifest[key] = { file, height };
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${key}: ${tris} tris, height ${height}, ${(size / 1024).toFixed(0)}KB`);

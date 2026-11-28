// Make a Higgsfield GLB game-ready: weld, simplify to a triangle budget,
// recompute normals, shrink the texture to WebP, and register it in the
// model manifest the client loads.
//
//   node tools/optimize_glb.mjs <in.glb> <key> [targetTris=3500] [height] [yawDegrees]

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, normals, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [src, key, targetArg, heightArg, yawArg] = process.argv.slice(2);
if (!src || !key) {
  console.error('usage: node tools/optimize_glb.mjs <in.glb> <key> [targetTris] [height] [yawDegrees]');
  process.exit(1);
}
const target = Number(targetArg ?? 3500);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public/assets/models');
mkdirSync(outDir, { recursive: true });

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);

const countTris = () => {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const idx = p.getIndices();
    n += idx ? idx.getCount() / 3 : p.getAttribute('POSITION').getCount() / 3;
  }
  return n;
};
const before = countTris();
// The generator marks everything fully metallic; make it matte clay.
for (const m of doc.getRoot().listMaterials()) {
  m.setMetallicFactor(0);
  m.setRoughnessFactor(0.9);
}
await doc.transform(weld());
const ratio = Math.min(1, target / Math.max(1, countTris()));
await doc.transform(
  simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }),
  normals({ overwrite: true }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [Number(process.env.TEX || 512), Number(process.env.TEX || 512)], quality: 86 }),
  prune(),
  dedup(),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
const after = countTris();
const file = `${key}.glb`;
await io.write(join(outDir, file), doc);
const size = readFileSync(join(outDir, file)).length;

const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
manifest[key] = { file, ...(heightArg ? { height: Number(heightArg) } : {}), ...(yawArg ? { yaw: (Number(yawArg) * Math.PI) / 180 } : {}) };
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${key}: ${before} -> ${after} tris, ${(size / 1024).toFixed(0)}KB`);

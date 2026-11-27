// Print a rough vertex-distribution map of a GLB (front and side views) to plan auto-rigging.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const pts = [];
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix();
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'); const e = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, e);
      pts.push([M[0]*e[0]+M[4]*e[1]+M[8]*e[2]+M[12], M[1]*e[0]+M[5]*e[1]+M[9]*e[2]+M[13], M[2]*e[0]+M[6]*e[1]+M[10]*e[2]+M[14]]);
    }
  }
}
const mn = [0,1,2].map(k => Math.min(...pts.map(p => p[k]))), mx = [0,1,2].map(k => Math.max(...pts.map(p => p[k])));
console.log('min', mn.map(v=>v.toFixed(3)), 'max', mx.map(v=>v.toFixed(3)), 'n', pts.length);
for (const [a, b, name] of [[0, 1, 'front x-y'], [2, 1, 'side z-y']]) {
  const W = 40, H = 30, g = Array.from({ length: H }, () => Array(W).fill(0));
  for (const p of pts) { const x = Math.floor((p[a]-mn[a])/(mx[a]-mn[a]+1e-9)*(W-1)); const y = H-1-Math.floor((p[b]-mn[b])/(mx[b]-mn[b]+1e-9)*(H-1)); g[y][x]++; }
  console.log(name); for (const r of g) console.log(r.map(v => v === 0 ? ' ' : v < 3 ? '.' : v < 10 ? 'o' : '#').join(''));
}

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
let tris = 0, verts = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const idx = prim.getIndices(); const pos = prim.getAttribute('POSITION');
  verts += pos.getCount(); tris += idx ? idx.getCount() / 3 : pos.getCount() / 3;
  console.log('prim attrs', prim.listSemantics().join(','), 'mode', prim.getMode());
  const min = pos.getMinNormalized ? null : null;
}
for (const t of root.listTextures()) console.log('texture', t.getMimeType(), t.getSize(), (t.getImage()?.byteLength/1024|0)+'KB');
for (const m of root.listMaterials()) console.log('material', m.getName(), m.getBaseColorFactor(), m.getMetallicFactor(), m.getRoughnessFactor());
const b = root.listScenes()[0];
console.log('meshes', root.listMeshes().length, 'verts', verts, 'tris', tris, 'nodes', root.listNodes().length);
for (const n of root.listNodes()) console.log('node', n.getName(), n.getTranslation(), n.getRotation(), n.getScale());
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) { const pos = prim.getAttribute('POSITION'); const mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9]; const el=[0,0,0]; for (let i=0;i<pos.getCount();i++){ pos.getElement(i, el); for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],el[k]);mx[k]=Math.max(mx[k],el[k]);} } console.log('bbox', mn.map(v=>v.toFixed(3)), mx.map(v=>v.toFixed(3))); }

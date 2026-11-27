import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  for (const m of doc.getRoot().listMaterials()) console.log(f.split('/').pop(), 'doubleSided', m.getDoubleSided(), 'alpha', m.getAlphaMode());
  // winding check: average dot(normal, position - center) using face normals
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'); const idx = p.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const c=[0,0,0], a=[0,0,0], b=[0,0,0], d=[0,0,0];
    for (let i=0;i<pos.getCount();i++){ pos.getElement(i,a); c[0]+=a[0]; c[1]+=a[1]; c[2]+=a[2]; }
    c[0]/=pos.getCount(); c[1]/=pos.getCount(); c[2]/=pos.getCount();
    let out=0, inn=0;
    for (let t=0;t<n;t+=3){
      const i0 = idx?idx.getScalar(t):t, i1=idx?idx.getScalar(t+1):t+1, i2=idx?idx.getScalar(t+2):t+2;
      pos.getElement(i0,a); pos.getElement(i1,b); pos.getElement(i2,d);
      const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], v=[d[0]-a[0],d[1]-a[1],d[2]-a[2]];
      const nx=u[1]*v[2]-u[2]*v[1], ny=u[2]*v[0]-u[0]*v[2], nz=u[0]*v[1]-u[1]*v[0];
      const mx=(a[0]+b[0]+d[0])/3-c[0], my=(a[1]+b[1]+d[1])/3-c[1], mz=(a[2]+b[2]+d[2])/3-c[2];
      if (nx*mx+ny*my+nz*mz>0) out++; else inn++;
    }
    console.log('  faces outward', out, 'inward', inn);
  }
}

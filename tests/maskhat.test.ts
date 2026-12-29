// Masks under hats: whatever the hat, the ears, horns and the forehead of a mask
// go in under it, and its eyes stay in sight. And the lines of hats with folds.

import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FACES, HATS } from '../src/shared/data/wardrobe';

// (the pictures on some things are painted on a canvas; one that draws nothing is enough here)
const nothing: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 8 }) : nothing), apply: () => nothing, set: () => true });
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => nothing }) } });

/** the shape of a wardrobe model, read from its file */
function modelShape(id: string): THREE.BufferGeometry {
  const file = readFileSync(`public/assets/models/wear_${id}.glb`), size = file.readUInt32LE(12), bin = file.subarray(28 + size);
  interface Packed { byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
  const gltf = JSON.parse(file.subarray(20, 20 + size).toString('utf8')) as {
    nodes: { mesh?: number; scale?: number[]; translation?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
    bufferViews: { extensions: { EXT_meshopt_compression: Packed } }[];
  };
  const read = (i: number) => {
    const a = gltf.accessors[i], z = gltf.bufferViews[a.bufferView].extensions.EXT_meshopt_compression, out = new Uint8Array(z.count * z.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, z.count, z.byteStride, bin.subarray(z.byteOffset ?? 0, (z.byteOffset ?? 0) + z.byteLength), z.mode, z.filter);
    return { a, wide: z.byteStride, data: new DataView(out.buffer, a.byteOffset ?? 0) };
  };
  const node = gltf.nodes.find((n) => n.mesh !== undefined)!, { attributes, indices } = gltf.meshes[node.mesh!].primitives[0];
  const p = read(attributes.POSITION), f = read(indices), at = new Float32Array(p.a.count * 3);
  if (p.a.componentType !== 5122) throw new Error(`${id}: places not in 16 bits`);
  for (let i = 0; i < at.length; i++) at[i] = Math.max(-1, p.data.getInt16(Math.floor(i / 3) * p.wide + (i % 3) * 2, true) / 32767) * (node.scale?.[i % 3] ?? 1) + (node.translation?.[i % 3] ?? 0);
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3));
  geo.setIndex(Array.from({ length: f.a.count }, (_, i) => (f.wide === 2 ? f.data.getUint16(i * 2, true) : f.data.getUint32(i * 4, true))));
  return geo;
}

describe('masks under hats', async () => {
  const { CORDS, MASKS, OUT, OVER, TUCKED, WINDOWS, faceOf, hatOf, masks } = await import('../src/client/three/dress');
  const { roomUnder, tucked, untied } = await import('../src/client/three/tuck');
  const { EYE_TH, HC, HR } = await import('../src/client/three/wearkit');
  await MeshoptDecoder.ready;
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const plain = new THREE.MeshBasicMaterial();
  const face = (id: string) => FACES.findIndex((d) => d.id === id);

  /** a hat as it is on the head bone */
  const hat = (i: number): THREE.Object3D => (HATS[i].model ? new THREE.Group().add(new THREE.Mesh(modelShape(`hat_${HATS[i].id}`), plain)) : hatOf(i, 0)!);
  const solid = (o: THREE.Object3D) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).side !== THREE.BackSide;

  /** how far off the head's middle each of these ways first comes out of a hat (Infinity: it does not meet it outside of the head) */
  const outOf = (h: THREE.Object3D, ways: THREE.Vector3[]) => {
    const out = new Float64Array(ways.length).fill(Infinity), skin = ways.map((w) => 1 / w.clone().divide(HR).length());
    const [a, b, c, ab, bc, ca, n] = Array.from({ length: 7 }, () => V());
    for (const m of h.children.filter(solid) as THREE.Mesh[]) {
      const pos = m.geometry.attributes.position, index = m.geometry.index!;
      for (let i = 0; i < index.count; i += 3) {
        [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, index.getX(i + k)).sub(HC));
        n.copy(ab.crossVectors(a, b)).add(bc.crossVectors(b, c)).add(ca.crossVectors(c, a));
        const far = a.dot(n);
        // (its outside looks away from the head)
        if (far > 0) ways.forEach((w, k) => {
          if (ab.dot(w) < 0 || bc.dot(w) < 0 || ca.dot(w) < 0) return;
          const r = far / n.dot(w);
          if (r > skin[k] && r < out[k]) out[k] = r;
        });
      }
    }
    return out;
  };

  // (a quarter of the hats at a time)
  it.each([1, 2, 3, 4])('no part of a mask, a mane or a ring of petals comes out through any hat, and the eyes of a mask stay in sight (%i of 4)', (part) => {
    // (bigger than any of them: most of a half ball in front of the head, out to where ears and horns end)
    const big = new THREE.SphereGeometry(0.4, 22, 14, 0, Math.PI, 0.1, 2.2).translate(HC.x, HC.y, HC.z), from = big.attributes.position;
    const ways = Array.from({ length: from.count }, (_, i) => V().fromBufferAttribute(from, i).sub(HC).normalize());
    const eyes = Object.entries(TUCKED).filter((e): e is [string, number] => typeof e[1] === 'number');
    const p = V(), ray = new THREE.Raycaster();
    let least = Infinity;
    for (let i = part; i < HATS.length; i += 4) {
      const { id } = HATS[i], h = hat(i), room = roomUnder(h), out = outOf(h, ways);
      let under = 0;
      for (const how of ['mask', 'ring'] as const) {
        const at = tucked(room, how)(big).attributes.position;
        ways.forEach((w, k) => {
          const far = p.fromBufferAttribute(at, k).sub(HC).dot(w);
          // (it goes straight in, never through to the other side of the head)
          expect(far, `${how} under ${id}`).toBeGreaterThan(0.05);
          if (out[k] < Infinity) under++, least = Math.min(least, out[k] - far);
        });
        expect(least, `${how} under ${id}`).toBeGreaterThan(0.01);
      }
      // (what hovers over the head has nothing under it)
      if (room.round) expect(under, id).toBeGreaterThan(20);
      if (WINDOWS[id] || OVER[id]) continue;
      for (const [mask, top] of eyes) for (const side of [-1, 1]) {
        const spot = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([side * Math.sin(EYE_TH) * HR.x, top - 0.035, 0.24], 3));
        p.fromBufferAttribute(tucked(room, 'mask', top)(spot).attributes.position, 0);
        ray.set(V(p.x, p.y, 1.5), V(0, 0, -1));
        ray.far = 1.5 - p.z;
        expect(ray.intersectObjects(h.children.filter(solid)).length, `an eye of ${mask} under ${id}`).toBe(0);
      }
    }
  });

  it('every whole mask knows its way under a hat, and a cord under the chin runs behind it', () => {
    for (const [id, fit] of Object.entries(MASKS)) {
      expect(face(id), id).toBeGreaterThan(0);
      // (what covers the whole face, and only that, says how high its eyes are)
      expect(typeof TUCKED[id] === 'number', id).toBe(!!fit);
    }
    for (const [id, how] of Object.entries(TUCKED)) {
      expect(face(id), id).toBeGreaterThan(0);
      expect(masks(face(id)), id).toBe(typeof how === 'number');
    }
    for (const [id, out] of Object.entries(OUT)) {
      expect(WINDOWS, id).toHaveProperty(id);
      for (const mask of out) expect(typeof TUCKED[mask], mask).toBe('number');
    }
    for (const [id, cord] of Object.entries(CORDS)) {
      expect(HATS.some((d) => d.id === id && d.model), id).toBe(true);
      const [on, off] = [(shape: THREE.BufferGeometry) => shape, (shape: THREE.BufferGeometry) => untied(shape, cord)].map((f) => f(modelShape(`hat_${id}`)).attributes.position);
      let moved = 0;
      for (let i = 0; i < on.count; i++) {
        const p = V().fromBufferAttribute(off, i);
        if (p.distanceTo(V().fromBufferAttribute(on, i)) < 1e-6) continue;
        moved++;
        expect(p.sub(HC).divide(HR).length(), id).toBeLessThan(1);
      }
      expect(moved, id).toBeGreaterThan(20);
      expect(moved, id).toBeLessThan(on.count * 0.25);
    }
  });

  it('a mask under a hat that is still on its way does not stop anything: it is there as soon as the hat is', () => {
    // (no model is loaded here)
    const i = face('foxmask'), h = HATS.findIndex((d) => d.model);
    const g = faceOf(i, 0, '#5a3a24', 0, { id: HATS[h].id, model: `hat_${HATS[h].id}`, hat: () => null });
    expect(g).not.toBeNull();
    expect(g!.children.length).toBe(0);
  });
});

describe('the lines of a hat with folds', async () => {
  const { INK_BACK, inkLine } = await import('../src/client/three/ink');

  it('a frill has no line along its lower edge where more of the hat is close behind it; the open end of the hat keeps its own', () => {
    // a cap down to the brow, open below, with a thick ring round it
    const turned = (...at: [number, number][]) => new THREE.LatheGeometry(at.map(([r, y]) => new THREE.Vector2(r, y)), 32);
    const [cap, frill] = [turned([0.27, 0.18], [0.27, 0.27], [0.27, 0.36]), turned([0.31, 0.29], [0.31, 0.36], [0.29, 0.36], [0.29, 0.29], [0.31, 0.29])];
    const hat = new THREE.BufferGeometry();
    hat.setAttribute('position', new THREE.Float32BufferAttribute([...cap.attributes.position.array, ...frill.attributes.position.array], 3));
    hat.setIndex([...cap.index!.array, ...[...frill.index!.array].map((i) => i + cap.attributes.position.count)]);
    const folds: { middle: [number, number, number]; size: [number, number, number]; within: number } = { middle: [0, 0.23, 0], size: [0.24, 0.215, 0.225], within: 0.08 };
    /** how far behind its place the line of each piece of the edge at this distance and height is drawn (a strip: its two ends twice, first those at its place) */
    const deep = (line: THREE.BufferGeometry, r: number, y: number) => {
      const { position: at, olA, olB } = line.attributes, on = (i: number) => Math.abs(at.getY(i) - y) < 1e-4 && Math.abs(Math.hypot(at.getX(i), at.getZ(i)) - r) < 1e-3;
      return Array.from({ length: at.count - 3 }, (_, i) => i).filter((i) => olA.getW(i) > 0.9 && olA.getW(i + 1) > 0.9 && olA.getW(i + 2) < 0 && on(i) && on(i + 1)).map((i) => olB.getW(i) * INK_BACK);
    };
    const [plain, folded] = [undefined, folds].map((f) => inkLine(hat, { whole: true, even: 3, edge: 0.016, border: hat, low: [-0.02, 0.0125], folds: f }));
    for (const [line, r, y, back] of [[plain, 0.31, 0.29, 0.016], [folded, 0.31, 0.29, 0.08], [plain, 0.27, 0.18, -0.02], [folded, 0.27, 0.18, -0.02]] as const) {
      const all = deep(line, r, y);
      expect(all.length).toBe(32);
      for (const x of all) expect(x).toBeCloseTo(back, 3);
    }
  });
});

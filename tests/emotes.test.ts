// The parts-made character has a big head right on its shoulders: every
// emote must keep both hands outside it (hair included), at every moment.

import { describe, expect, it } from 'vitest';

// the faces are painted on a canvas; one that draws nothing is enough here
const nothing: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === 'measureText' ? () => ({ width: 8 }) : nothing),
  apply: () => nothing,
  set: () => true,
});
const canvas = (): object => {
  const c: Record<string, unknown> = { width: 0, height: 0, style: {} };
  const pixels = (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
  c.getContext = () => new Proxy({}, { get: (_t, k) => (k === 'canvas' ? c : k === 'getImageData' ? pixels : nothing), set: () => true });
  return c;
};
Object.assign(globalThis, { document: { createElement: canvas } });

const THREE = await import('three');
const { makeChibiRig, DEFAULT_LOOK, CHIBI_SHAPE: S } = await import('../src/client/three/chibi');
const { animateRig } = await import('../src/client/three/rig');
const { EMOTES } = await import('../src/shared/data/emotes');
const { HAIR_STYLES } = await import('../src/shared/data/looks');

/** How deep a hand goes into the head: below 0 it is outside (in head radii). */
function deepest(emote: string, seconds: number): number {
  const rig = makeChibiRig(DEFAULT_LOOK, 1, 'low');
  const [, , , head, , , armL, armR] = rig.b;
  // the fullest hair puffs the head out by about 12%
  const [rx, ry, rz] = S.headR.map((r) => r * 1.12 + S.handR);
  const inv = new THREE.Matrix4();
  let worst = -Infinity;
  for (let t = 0; t <= seconds; t += 1 / 30) {
    animateRig(rig, { speed: 0, walk: 1.5, run: 3.5, sprint: 6, t, emote, emoteT: t }, 1 / 30);
    rig.root.updateMatrixWorld(true);
    inv.copy(head.matrixWorld).invert();
    [armL, armR].forEach((arm, k) => {
      const s = k ? -1 : 1;
      // the hand's centre at rest, from its shoulder joint
      const rest = new THREE.Matrix4().makeRotationZ(s * S.armTilt).setPosition(s * S.shoulder[0], S.shoulder[1], 0);
      const p = new THREE.Vector3(0, -S.handDown, 0).applyMatrix4(rest).sub(new THREE.Vector3(s * S.shoulder[0], S.shoulder[1], 0));
      // to the world, then into the head's own frame
      p.applyMatrix4(arm.matrixWorld).applyMatrix4(inv);
      p.y += S.neckY;
      const d = 1 - Math.hypot(p.x / rx, (p.y - S.headY) / ry, p.z / rz);
      worst = Math.max(worst, d);
    });
  }
  return worst;
}

/** How near a hand comes to the head or its hair (every part the head carries),
 * hand surface to the nearest point of them: below 0 it is in them. */
function nearest(hair: (typeof HAIR_STYLES)[number], emote: string, seconds: number): number {
  const rig = makeChibiRig({ ...DEFAULT_LOOK, hair }, 1, 'low');
  const geo = (rig.body as InstanceType<typeof THREE.SkinnedMesh>).geometry;
  const pos = geo.attributes.position;
  const bone = geo.attributes.skinIndex;
  const pts: number[] = [];
  for (let i = 0; i < pos.count; i++) if (bone.getX(i) === 3) pts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  const [, , , head, , , armL, armR] = rig.b;
  const inv = new THREE.Matrix4();
  let best = Infinity;
  for (let t = 0; t <= seconds; t += 1 / 30) {
    animateRig(rig, { speed: 0, walk: 1.5, run: 3.5, sprint: 6, t, emote, emoteT: t }, 1 / 30);
    rig.root.updateMatrixWorld(true);
    inv.copy(head.matrixWorld).invert();
    [armL, armR].forEach((arm, k) => {
      const s = k ? -1 : 1;
      const rest = new THREE.Matrix4().makeRotationZ(s * S.armTilt).setPosition(s * S.shoulder[0], S.shoulder[1], 0);
      const p = new THREE.Vector3(0, -S.handDown, 0).applyMatrix4(rest).sub(new THREE.Vector3(s * S.shoulder[0], S.shoulder[1], 0));
      p.applyMatrix4(arm.matrixWorld).applyMatrix4(inv);
      p.y += S.neckY;
      for (let i = 0; i < pts.length; i += 3) best = Math.min(best, Math.hypot(pts[i] - p.x, pts[i + 1] - p.y, pts[i + 2] - p.z) - S.handR);
    });
  }
  return best;
}

describe('emotes on the parts-made character', () => {
  for (const e of EMOTES) {
    it(`${e.name}: no hand goes into the head`, () => {
      expect(deepest(e.id, e.loop ? 4 : e.dur)).toBeLessThan(0);
    });
  }
  // the hair styles stand out from the head by different amounts (a bob hangs to the jaw)
  for (const hair of HAIR_STYLES) {
    it(`${hair} hair: no hand goes into it in any emote`, () => {
      for (const e of EMOTES) expect(nearest(hair, e.id, e.loop ? 4 : e.dur), e.id).toBeGreaterThan(0.005);
    });
  }
});

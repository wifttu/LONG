// The ground makes way for the player. The camera stays as they set it on
// slopes and under cliffs (camroom.ts), so the land can come between it and
// them. Whatever of it lies between the lens and their body is left out, just
// around the body: they show whole, standing on the ground they stand on. Only
// ground, never houses, and only where one looks out of it again on the
// player's side: nothing of its inside ever shows.

import * as THREE from 'three';
import { tileCorners } from '../../shared/world/height';
import type { WorldMap } from '../../shared/world/mapgen';

/** Tiles around the player whose heights the shaders know. */
const LAND = 32;
/** Room around the body (tiles). */
const ROOM = 0.44;

/** each tile's height at its four corners: nw, ne, se, sw */
const land = new Float32Array(LAND * LAND * 4);
const landTex = new THREE.DataTexture(land, LAND, LAND, THREE.RGBAFormat, THREE.FloatType);
landTex.needsUpdate = true;

const uniforms = {
  /** the player: x, feet, z; and how much room around them (0: nothing makes way) */
  uPeek: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** how high over the feet their head ends; the corner of the known tiles */
  uPeekTo: { value: new THREE.Vector3(1, 0, 0) },
  /** the ground they stand on: its height there, and how it rises along x and z */
  uPeekOn: { value: new THREE.Vector3() },
  uPeekLand: { value: landTex },
};

/**
 * `float peeks(vec3 at, float from)`: how far this bit of the ground is outside
 * of what makes way (0: it makes way itself). Below `from` over the player's
 * feet it never does.
 */
const GLSL = /* glsl */ `
#define EDGE 0.14
uniform vec4 uPeek; uniform vec3 uPeekTo; uniform vec3 uPeekOn; uniform highp sampler2D uPeekLand;
float landAt(vec2 g) {
  vec2 q = g - uPeekTo.yz;
  ivec2 t = ivec2(floor(q));
  if (t.x < 0 || t.y < 0 || t.x >= ${LAND} || t.y >= ${LAND}) return 1e6;
  vec4 h = texelFetch(uPeekLand, t, 0);
  q = fract(q);
  return mix(mix(h.x, h.y, q.x), mix(h.w, h.z, q.x), q.y);
}
float peeks(vec3 at, float from) {
  if (uPeek.w <= 0.0 || at.y < uPeek.y + from) return 9.0;
  vec3 v = at - cameraPosition;
  vec2 to = uPeek.xz - cameraPosition.xz;
  float far = length(to);
  float along = dot(v.xz, to) / far;
  // (behind the player it stays)
  if (along >= far || along <= 0.0) return 9.0;
  // where the line through it passes the player: beside, over or under them
  vec3 p = cameraPosition + v * (far / along);
  float side = dot(p.xz - uPeek.xz, vec2(-to.y, to.x)) / far;
  float up = p.y - clamp(p.y, uPeek.y + 0.28, uPeek.y + uPeekTo.x - 0.25);
  float lean = far / length(vec2(far, cameraPosition.y - uPeek.y - 0.5));
  float off = length(vec2(side, up * lean)) - uPeek.w;
  if (off > EDGE) return 9.0;
  // and is it out of the hill again on its way there, or where it comes down to the ground they stand on?
  float fall = v.y - dot(uPeekOn.yz, v.xz);
  float down = fall < -0.0001 ? (uPeekOn.x + dot(uPeekOn.yz, cameraPosition.xz - uPeek.xz) - cameraPosition.y) / fall : 1e6;
  float end = min(down, far / along);
  for (int i = 0; i < 6; i++) {
    vec3 g = cameraPosition + v * mix(end, 1.0, float(i) / 6.0);
    if (landAt(g.xz) < g.y + (i == 0 ? 0.02 : -0.02)) return max(off, 0.0);
  }
  return 9.0;
}
`;

/** The stones at a cliff's foot (no higher than 0.36) go down into the ground where they lie between the lens and the player's legs. */
const STONES = /* glsl */ `
if (uPeek.w > 0.0 && abs(normal.y) >= 0.001 && abs(transformed.y - uPeek.y - 0.14) < 0.24) {
  vec2 off = transformed.xz - uPeek.xz;
  float near = 1.0 - smoothstep(uPeek.w, uPeek.w + 0.5, length(off));
  float front = smoothstep(-0.1, 0.25, dot(off, normalize(cameraPosition.xz - uPeek.xz)));
  transformed.y = mix(transformed.y, uPeek.y - 0.1, near * front);
}`;

/** Let what this material draws make way (a built-in material, its geometry where it is in the world). `stones`: the cliffs' faces, with the stones at their foot. */
export function peeking<M extends THREE.Material>(m: M, stones = false): M {
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec4 vPeekAt;\nuniform vec4 uPeek;\nvoid main() {')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${stones ? STONES : ''}`)
      // (a cliff's face makes way down to its foot; the stones lying there stay whole)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPeekAt = vec4((modelMatrix * vec4(transformed, 1.0)).xyz, abs(normal.y) < 0.001 ? 0.004 : 0.37);');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec4 vPeekAt;\n${GLSL}\nvoid main() {\nfloat peekOff = peeks(vPeekAt.xyz, vPeekAt.w);\nif (peekOff <= 0.0) discard;`)
      // (a soft shade round the opening: it is seen through the edge, not on top of it)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, EDGE, peekOff));');
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-peek-${stones}`;
  return m;
}

/** For the grass, which has shaders of its own. */
export const peekUniforms = uniforms;
export const PEEK_GLSL = GLSL;

let around = '';
let of: WorldMap | null = null;

/** Each frame: where the player is. `rise`: how high over their feet their head ends; `wide`: how much wider than a person. */
export function peekAt(map: WorldMap, x: number, feet: number, z: number, rise: number, wide: number, on: boolean) {
  const p = uniforms.uPeek.value;
  if (!on) {
    p.w = 0;
    return;
  }
  const x0 = Math.floor(x) - LAND / 2;
  const z0 = Math.floor(z) - LAND / 2;
  if (of !== map || around !== `${x0},${z0}`) {
    of = map;
    around = `${x0},${z0}`;
    for (let j = 0; j < LAND; j++) for (let i = 0; i < LAND; i++) land.set(tileCorners(map, x0 + i, z0 + j), (j * LAND + i) * 4);
    landTex.needsUpdate = true;
    uniforms.uPeekTo.value.set(rise, x0, z0);
  }
  uniforms.uPeekTo.value.x = rise;
  const [nw, ne, se, sw] = tileCorners(map, Math.floor(x), Math.floor(z));
  const u = x - Math.floor(x);
  const v = z - Math.floor(z);
  const [ax, az] = [(ne - nw) * (1 - v) + (se - sw) * v, (sw - nw) * (1 - u) + (se - ne) * u];
  uniforms.uPeekOn.value.set(nw + (ne - nw) * u + ((sw - nw) * (1 - u) + (se - ne) * u) * v, ax, az);
  p.set(x, feet, z, ROOM + wide);
}

/** The map was edited: look at the ground again. */
export function peekForget() {
  around = '';
}

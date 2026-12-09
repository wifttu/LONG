// Fishing spots on the water: rings of ripples spreading out, a shoal of fish
// circling just under the surface with their tails beating, now and then one
// leaping out with a splash at both ends, and bubbles popping. The more fish
// a spot has left, the more swim in it. Every spot is drawn by the same four
// instanced meshes and moves on the GPU, so a lake full of them costs four
// draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Most fish shown circling one spot. */
export const SPOT_FISH = 5;

/** One spot to draw: world x and z, a random 0..1 of its own, fish shown (1..SPOT_FISH), and a rich spot (better odds). */
export interface SpotView {
  x: number;
  z: number;
  seed: number;
  fish: number;
  rich?: boolean;
}

// when one fish of a spot leaps: every P seconds, for D seconds, from A to B
// across the spot (a new way each time); the splash uses the same numbers
const LEAP_GLSL = /* glsl */ `
  const float LEAP_D = 0.78;
  const float LEAP_H = 0.56;
  void leapOf(vec4 spot, out float t, out vec2 a, out vec2 b) {
    float fish = mod(spot.w, 8.0);
    float period = mix(11.0, 5.5, (fish - 1.0) / 4.0) + 3.0 * fract(spot.z * 13.17);
    float clock = uTime + spot.z * 97.0;
    t = mod(clock, period);
    float n = floor(clock / period);
    float ang = n * 2.39996 + spot.z * 6.2832;
    vec2 dir = vec2(cos(ang), sin(ang));
    vec2 side = vec2(-dir.y, dir.x) * (fract(n * 0.618 + spot.z) - 0.5) * 0.4;
    a = side - dir * 0.36;
    b = side + dir * 0.36;
  }
`;

const COMMON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWaterY;
  attribute vec4 aSpot;
  #include <fog_pars_vertex>
`;

function material(opts: { vertex: string; fragment: string; transparent: boolean; uniforms: Record<string, THREE.IUniform> }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...opts.uniforms },
    vertexShader: opts.vertex,
    fragmentShader: opts.fragment,
    transparent: opts.transparent,
    depthWrite: !opts.transparent,
    side: THREE.DoubleSide,
    fog: true,
  });
}

/** Rings of ripples: three rings, each a strip from its inner edge (y 0) to its outer (y 1). */
function rippleShape(): THREE.BufferGeometry {
  const S = 40;
  const pos: number[] = [];
  const ring: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < 3; k++) {
    const base = pos.length / 3;
    for (let s = 0; s <= S; s++) {
      const a = (s / S) * Math.PI * 2;
      pos.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 1, Math.sin(a));
      ring.push(k, k);
    }
    for (let s = 0; s < S; s++) {
      const v = base + s * 2;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRing', new THREE.Float32BufferAttribute(ring, 1));
  g.setIndex(index);
  return g;
}

/** The shoal: a dim pool under the spot (aFish -1) and SPOT_FISH flat fish
 * shapes seen from above, nose to +x, with fins; aA is how dark each point is. */
function shoalShape(): THREE.BufferGeometry {
  const pos: number[] = [];
  const fishOf: number[] = [];
  const alpha: number[] = [];
  const index: number[] = [];
  const vert = (x: number, z: number, f: number, a: number) => {
    pos.push(x, 0, z);
    fishOf.push(f);
    alpha.push(a);
    return pos.length / 3 - 1;
  };
  // the pool: darker in the middle, fading out
  const S = 28;
  const mid = vert(0, 0, -1, 1);
  const rim0 = pos.length / 3;
  for (let s = 0; s < S; s++) {
    const a = (s / S) * Math.PI * 2;
    vert(Math.cos(a) * 1.0, Math.sin(a) * 1.0, -1, 0);
  }
  for (let s = 0; s < S; s++) index.push(mid, rim0 + s, rim0 + ((s + 1) % S));
  // a fish: the body as a strip of half-widths from the nose back, then the tail and two fins
  const body: [number, number][] = [[0.2, 0], [0.17, 0.034], [0.12, 0.053], [0.06, 0.06], [0, 0.056], [-0.06, 0.046], [-0.11, 0.031], [-0.15, 0.017]];
  for (let f = 0; f < SPOT_FISH; f++) {
    const l: number[] = [];
    const r: number[] = [];
    for (const [x, w] of body) {
      l.push(vert(x, -w, f, 1));
      r.push(vert(x, w, f, 1));
    }
    for (let k = 0; k < body.length - 1; k++) index.push(l[k], l[k + 1], r[k], r[k], l[k + 1], r[k + 1]);
    const tl = l[body.length - 1];
    const tr = r[body.length - 1];
    const notch = vert(-0.215, 0, f, 0.9);
    const tipL = vert(-0.27, -0.078, f, 0.75);
    const tipR = vert(-0.27, 0.078, f, 0.75);
    index.push(tl, notch, tr, tl, tipL, notch, tr, notch, tipR);
    // pectoral fins, a little fainter
    for (const s of [-1, 1]) {
      const a = vert(0.095, 0.05 * s, f, 0.8);
      const b = vert(0.025, 0.105 * s, f, 0.55);
      const c = vert(0.045, 0.048 * s, f, 0.8);
      index.push(a, b, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFish', new THREE.Float32BufferAttribute(fishOf, 1));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(alpha, 1));
  g.setIndex(index);
  return g;
}

/** The leaping fish, nose to +x and back up: a plump body, forked tail and a dorsal fin, blue-grey over a silver belly. */
function leaperShape(): THREE.BufferGeometry {
  const back = new THREE.Color('#33627f');
  const belly = new THREE.Color('#e3ecef');
  const fin = new THREE.Color('#355f78');
  const paint = (g: THREE.BufferGeometry, col: (y: number) => THREE.Color) => {
    const p = g.attributes.position;
    const c: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = col(p.getY(i));
      c.push(k.r, k.g, k.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const body = new THREE.SphereGeometry(1, 14, 10);
  body.scale(0.17, 0.062, 0.036);
  // a blunt head, a slimmer back half
  const bp = body.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    if (x < 0) {
      const k = 1 - 0.45 * (-x / 0.17);
      bp.setY(i, bp.getY(i) * k);
      bp.setZ(i, bp.getZ(i) * k);
    }
  }
  body.computeVertexNormals();
  paint(body, (y) => (y > -0.012 ? back.clone().lerp(belly, Math.max(0, 0.3 - y * 6)) : belly));
  const tri = (pts: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.computeVertexNormals();
    return paint(g, () => fin);
  };
  const tail = tri([-0.14, 0, 0, -0.27, 0.085, 0, -0.225, 0, 0, -0.14, 0, 0, -0.225, 0, 0, -0.27, -0.085, 0]);
  const dorsal = tri([0.04, 0.05, 0, -0.07, 0.045, 0, -0.035, 0.1, 0]);
  return mergeGeometries([body.toNonIndexed(), tail, dorsal], false)!;
}

/** Little quads for the splashes and bubbles: corner in position.xy (-0.5..0.5), what it is in aKind, randoms in aRand. */
function fxShape(): THREE.BufferGeometry {
  const pos: number[] = [];
  const kind: number[] = [];
  const rand: number[] = [];
  const index: number[] = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const quad = (k: number) => {
    const base = pos.length / 3;
    const r = [rnd(), rnd(), rnd()];
    for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      pos.push(x, y, 0);
      kind.push(k);
      rand.push(...r);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // 0: drops thrown up as it leaves the water, 1: as it falls back in,
  // 2: bubbles, 3: the ring where it falls back in, 4: where it left,
  // 5: glints of gold on a rich spot
  for (let i = 0; i < 7; i++) quad(0);
  for (let i = 0; i < 11; i++) quad(1);
  for (let i = 0; i < 4; i++) quad(2);
  quad(3);
  quad(4);
  for (let i = 0; i < 5; i++) quad(5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aRand', new THREE.Float32BufferAttribute(rand, 3));
  g.setIndex(index);
  return g;
}

/** The same shape drawn at every spot: the shape's own attributes, plus the spots' (one vec4 each). */
function perSpot(shape: THREE.BufferGeometry, spots: THREE.InstancedBufferAttribute): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, attr] of Object.entries(shape.attributes)) g.setAttribute(name, attr);
  if (shape.index) g.setIndex(shape.index);
  g.setAttribute('aSpot', spots);
  g.instanceCount = 0;
  return g;
}

export class FishSpots {
  readonly group = new THREE.Group();
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly geos: THREE.InstancedBufferGeometry[] = [];
  private readonly time = { value: 0 };
  private readonly light = { value: 1 };
  private readonly waterY: { value: number };
  private shown = 0;

  /** how many spots can be shown at once */
  get capacity(): number {
    return this.spots.count;
  }

  constructor(capacity: number, waterY: number) {
    this.waterY = { value: waterY };
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    const shared = { uTime: this.time, uLight: this.light, uWaterY: this.waterY };

    const ripples = material({
      transparent: true,
      uniforms: shared,
      vertex: /* glsl */ `
        ${COMMON_VERT}
        attribute float aRing;
        varying float vA;
        varying float vRich;
        void main() {
          float fish = mod(aSpot.w, 8.0);
          vRich = step(7.5, aSpot.w);
          // each ring grows from the middle and fades, one after another;
          // busier spots ripple a little faster
          float period = mix(3.0, 2.2, (fish - 1.0) / 4.0);
          float p = fract(uTime / period + aRing / 3.0 + aSpot.z * 5.0);
          float a = atan(position.z, position.x);
          float r = mix(0.16, 1.0, p) + 0.01 * (0.3 + p) * sin(a * 3.0 + uTime * 1.3 + aSpot.z * 40.0);
          float thick = mix(0.075, 0.03, p);
          r += (position.y - 0.5) * thick;
          vA = smoothstep(0.0, 0.14, p) * pow(1.0 - p, 1.4) * (0.75 + 0.25 * position.y);
          vec4 wp = modelMatrix * vec4(aSpot.x + position.x * r, uWaterY + 0.03, aSpot.y + position.z * r, 1.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragment: /* glsl */ `
        uniform float uLight;
        varying float vA;
        varying float vRich;
        #include <fog_pars_fragment>
        void main() {
          vec3 col = mix(vec3(0.93, 0.98, 1.0), vec3(1.0, 0.8, 0.28), vRich);
          gl_FragColor = vec4(col * max(uLight, 0.55), vA * (0.62 + 0.2 * vRich));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    const shoal = material({
      transparent: true,
      uniforms: shared,
      vertex: /* glsl */ `
        ${COMMON_VERT}
        attribute float aFish;
        attribute float aA;
        varying float vA;
        float rnd(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float fish = mod(aSpot.w, 8.0);
          vec2 p;
          if (aFish < 0.0) {
            // the pool under the spot
            p = position.xz * 0.95;
            vA = aA * 0.2;
          } else {
            float h = rnd(aSpot.z * 91.7 + aFish * 12.3);
            float h2 = rnd(h * 57.1 + 3.0);
            // most of the shoal goes round one way, the odd one the other
            float dir = h2 < 0.8 ? 1.0 : -1.0;
            float rad = 0.2 + 0.42 * rnd(h * 7.13);
            float speed = (0.25 + 0.2 * rnd(h * 3.7)) / rad;
            float ang = uTime * speed * dir + h * 6.2832;
            vec2 ell = vec2(1.0, 0.78 + 0.2 * h2);
            vec2 c = vec2(cos(ang), sin(ang)) * rad * ell + 0.05 * vec2(sin(uTime * 0.7 + aFish), cos(uTime * 0.53 + aFish * 2.0));
            vec2 fwd = normalize(vec2(-sin(ang), cos(ang)) * ell * dir);
            // up nearer the surface (darker, a touch bigger) and down again
            float depth = 0.5 + 0.5 * sin(uTime * (0.5 + 0.4 * h2) + h * 20.0);
            float size = 0.9 + 0.25 * depth + 0.15 * h;
            // the tail beats; the front barely moves
            float bend = smoothstep(0.1, -0.27, position.x);
            float beat = sin(uTime * (8.0 + 4.0 * h) - position.x * 13.0) * 0.05 * bend;
            vec2 l = vec2(position.x, position.z + beat) * size;
            p = c + vec2(l.x * fwd.x - l.y * fwd.y, l.x * fwd.y + l.y * fwd.x);
            // fish beyond the number left are not drawn
            float on = step(aFish + 0.5, fish);
            p *= on;
            vA = aA * (0.4 + 0.3 * depth) * on;
          }
          vec4 wp = modelMatrix * vec4(aSpot.x + p.x, uWaterY + 0.015, aSpot.y + p.y, 1.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragment: /* glsl */ `
        varying float vA;
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(0.04, 0.12, 0.2, vA);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    const leaper = material({
      transparent: false,
      uniforms: shared,
      vertex: /* glsl */ `
        ${COMMON_VERT}
        ${LEAP_GLSL}
        attribute vec3 color;
        varying vec3 vCol;
        varying float vShade;
        void main() {
          float t; vec2 a; vec2 b;
          leapOf(aSpot, t, a, b);
          float u = t / LEAP_D;
          float on = step(u, 1.0) * step(0.5, mod(aSpot.w, 8.0));
          // up and over: an arc, nose along it
          vec2 dir = normalize(b - a);
          float len = length(b - a);
          float y = 4.0 * u * (1.0 - u) * LEAP_H - 0.06;
          float pitch = clamp(atan(4.0 * LEAP_H * (1.0 - 2.0 * u) / len), -1.25, 1.25);
          // the tail flicks all the way
          vec3 q = position;
          float bend = smoothstep(0.0, -0.27, q.x);
          q.z += sin(uTime * 26.0 - q.x * 12.0) * 0.05 * bend;
          // a little bigger in the middle of the leap, as if it came nearer
          q *= on * 1.25 * (1.0 + 0.1 * sin(u * 3.1416));
          vec3 n = normal;
          float cp = cos(pitch);
          float sp = sin(pitch);
          q = vec3(q.x * cp - q.y * sp, q.x * sp + q.y * cp, q.z);
          n = vec3(n.x * cp - n.y * sp, n.x * sp + n.y * cp, n.z);
          // nose (+x) along dir; its right side (+z) to the right of dir
          vec3 w = vec3(q.x * dir.x - q.z * dir.y, q.y, q.x * dir.y + q.z * dir.x);
          vec3 wn = vec3(n.x * dir.x - n.z * dir.y, n.y, n.x * dir.y + n.z * dir.x);
          vec2 at = mix(a, b, u);
          vec4 wp = modelMatrix * vec4(aSpot.x + at.x + w.x, uWaterY + y + w.y, aSpot.y + at.y + w.z, 1.0);
          vCol = color;
          vShade = 0.62 + 0.38 * max(dot(normalize(wn), normalize(vec3(0.35, 1.0, 0.25))), 0.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragment: /* glsl */ `
        uniform float uLight;
        varying vec3 vCol;
        varying float vShade;
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(vCol * vShade * uLight, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    const fx = material({
      transparent: true,
      uniforms: shared,
      vertex: /* glsl */ `
        ${COMMON_VERT}
        ${LEAP_GLSL}
        attribute float aKind;
        attribute vec3 aRand;
        varying vec2 vUv;
        varying float vA;
        varying float vKind;
        float rnd(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float fish = mod(aSpot.w, 8.0);
          float t; vec2 a; vec2 b;
          leapOf(aSpot, t, a, b);
          vec3 centre = vec3(0.0);
          float size = 0.0;
          float alpha = 0.0;
          bool isFlat = true;
          if (aKind < 1.5) {
            // drops thrown up where it leaves and where it falls back
            float tau = aKind < 0.5 ? t : t - LEAP_D;
            float life = 0.6;
            vec2 at = aKind < 0.5 ? a : b;
            float ang = aRand.x * 6.2832;
            float sp = 0.35 + 0.55 * aRand.y;
            float up = (aKind < 0.5 ? 1.3 : 1.7) + 1.1 * aRand.z;
            if (tau > 0.0 && tau < life && fish > 0.5) {
              centre = vec3(at.x + cos(ang) * sp * tau, uWaterY + up * tau - 4.6 * tau * tau, at.y + sin(ang) * sp * tau);
              size = (0.05 + 0.03 * aRand.z) * (1.0 - 0.4 * tau / life);
              alpha = (1.0 - tau / life) * step(uWaterY - 0.02, centre.y);
            }
            isFlat = false;
          } else if (aKind < 2.5) {
            // a bubble comes up somewhere near the middle, swells and pops
            float period = 2.2 + 2.4 * aRand.z;
            float clock = uTime + aRand.x * 17.0 + aSpot.z * 31.0;
            float tb = mod(clock, period);
            float n = floor(clock / period);
            vec2 at = (vec2(rnd(n * 1.7 + aRand.y * 9.0 + aSpot.z), rnd(n * 2.3 + aRand.x * 7.0 + aSpot.z)) - 0.5) * 0.9;
            if (tb < 1.15 && fish > 0.5) {
              float r = tb < 0.95 ? 0.03 + 0.03 * tb : 0.06 + (tb - 0.95) * 0.45;
              centre = vec3(at.x, uWaterY + 0.035, at.y);
              size = r * 2.0;
              alpha = tb < 0.95 ? smoothstep(0.0, 0.2, tb) : 1.0 - (tb - 0.95) / 0.2;
            }
          } else if (aKind < 4.5) {
            // the ring where it went in (and a smaller one where it came out)
            float tau = aKind < 3.5 ? t - LEAP_D : t;
            float life = aKind < 3.5 ? 0.9 : 0.6;
            vec2 at = aKind < 3.5 ? b : a;
            if (tau > 0.0 && tau < life && fish > 0.5) {
              centre = vec3(at.x, uWaterY + 0.032, at.y);
              size = (0.16 + tau * (aKind < 3.5 ? 1.2 : 0.8)) * 2.0;
              alpha = pow(1.0 - tau / life, 1.5);
            }
          } else {
            // a rich spot glints gold here and there
            float period = 1.6 + 1.3 * aRand.z;
            float clock = uTime + aRand.x * 13.0 + aSpot.z * 23.0;
            float tg = mod(clock, period);
            float n = floor(clock / period);
            vec2 at = (vec2(rnd(n * 3.1 + aRand.y * 5.0 + aSpot.z), rnd(n * 1.9 + aRand.x * 11.0 + aSpot.z)) - 0.5) * 1.5;
            if (tg < 0.75 && aSpot.w > 7.5) {
              float k = sin(tg / 0.75 * 3.1416);
              centre = vec3(at.x, uWaterY + 0.07, at.y);
              size = 0.3 * k;
              alpha = k;
            }
            isFlat = false;
          }
          vec3 wpos;
          if (isFlat) {
            wpos = vec3(aSpot.x + centre.x + position.x * size, centre.y, aSpot.y + centre.z + position.y * size);
          } else {
            // drops always face the camera
            vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
            vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
            wpos = vec3(aSpot.x + centre.x, centre.y, aSpot.y + centre.z) + (right * position.x + up * position.y) * size;
          }
          vUv = position.xy * 2.0;
          vA = alpha;
          vKind = aKind;
          vec4 mvPosition = viewMatrix * modelMatrix * vec4(wpos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragment: /* glsl */ `
        uniform float uLight;
        varying vec2 vUv;
        varying float vA;
        varying float vKind;
        #include <fog_pars_fragment>
        void main() {
          float d = length(vUv);
          float a;
          if (vKind < 1.5) a = smoothstep(1.0, 0.45, d);
          else if (vKind < 2.5) a = smoothstep(1.0, 0.82, d) * (0.3 + 0.7 * smoothstep(0.5, 0.85, d)) + smoothstep(0.28, 0.1, length(vUv - vec2(-0.32, 0.32))) * 0.9;
          else if (vKind < 4.5) a = smoothstep(0.14, 0.0, abs(d - 0.84));
          else {
            // a four-pointed star
            vec2 q = abs(vUv);
            a = max(max((1.0 - q.x) * smoothstep(0.16, 0.0, q.y), (1.0 - q.y) * smoothstep(0.16, 0.0, q.x)), smoothstep(0.4, 0.0, d));
          }
          if (a * vA < 0.01) discard;
          vec3 col = vKind > 4.5 ? vec3(1.0, 0.85, 0.38) * max(uLight, 0.75) : vec3(0.94, 0.98, 1.0) * max(uLight, 0.55);
          gl_FragColor = vec4(col, min(1.0, a * vA * (vKind > 4.5 ? 1.2 : 0.85)));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    const parts: [THREE.BufferGeometry, THREE.ShaderMaterial, number][] = [
      [shoalShape(), shoal, 1],
      [rippleShape(), ripples, 2],
      [leaperShape(), leaper, 0],
      [fxShape(), fx, 3],
    ];
    for (const [shape, mat, order] of parts) {
      const g = perSpot(shape, this.spots);
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.geos.push(g);
      this.group.add(mesh);
    }
  }

  /** Draw these spots (and no others) from now on. */
  show(list: SpotView[]) {
    const n = Math.min(list.length, this.spots.count);
    const a = this.spots.array as Float32Array;
    let changed = n !== this.shown;
    for (let i = 0; i < n; i++) {
      const s = list[i];
      const w = Math.max(1, Math.min(SPOT_FISH, s.fish)) + (s.rich ? 8 : 0);
      const o = i * 4;
      if (a[o] !== s.x || a[o + 1] !== s.z || a[o + 2] !== s.seed || a[o + 3] !== w) {
        a[o] = s.x;
        a[o + 1] = s.z;
        a[o + 2] = s.seed;
        a[o + 3] = w;
        changed = true;
      }
    }
    if (!changed) return;
    this.shown = n;
    this.spots.needsUpdate = true;
    for (const g of this.geos) g.instanceCount = n;
  }

  /** Move the water on: seconds, and how bright the light is (as the water's). */
  update(time: number, light: number) {
    this.time.value = time;
    this.light.value = light;
  }
}

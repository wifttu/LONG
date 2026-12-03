// Falling weather around the camera: rain streaks or drifting snow. The drops
// live in a box that follows the camera target, wrapping round as it moves.

import * as THREE from 'three';

const SIZE = 34; // box width/depth around the camera target
const HEIGHT = 16;
const RAIN_N = 1100;
const SNOW_N = 900;

export type Fall = 'none' | 'rain' | 'snow';

export class WeatherFx {
  readonly group = new THREE.Group();
  private rain: THREE.LineSegments;
  private snow: THREE.Points;
  private rainPos: Float32Array;
  private snowPos: Float32Array;
  private rainMat: THREE.LineBasicMaterial;
  private snowMat: THREE.ShaderMaterial;
  /** how much of each is showing (fades in and out) */
  private k = { rain: 0, snow: 0 };
  private seeded = false;

  constructor() {
    this.rainPos = new Float32Array(RAIN_N * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xd6e6ff, transparent: true, opacity: 0, depthWrite: false });
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.snowPos = new Float32Array(SNOW_N * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    // soft round flakes, never bigger than a few pixels even right by the lens
    this.snowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uOpacity: { value: 0 }, uScale: { value: 1 } },
      vertexShader: `uniform float uScale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(0.11 * uScale / -mv.z, 1.5, 7.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uOpacity;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, uOpacity * (1.0 - smoothstep(0.15, 0.5, d)));
        }`,
    });
    this.snow = new THREE.Points(sg, this.snowMat);
    this.snow.frustumCulled = false;
    this.group.add(this.rain, this.snow);
    this.rain.visible = this.snow.visible = false;
  }

  /** How much rain (0..1) is falling right now: for darkening the light and the sound. */
  get rainK() {
    return this.k.rain;
  }

  private seed(cx: number, cy: number, cz: number) {
    for (let i = 0; i < RAIN_N; i++) {
      const x = cx + (Math.random() - 0.5) * SIZE;
      const y = cy - 4 + Math.random() * HEIGHT;
      const z = cz + (Math.random() - 0.5) * SIZE;
      this.rainPos.set([x, y, z, x - 0.06, y - 0.6, z], i * 6);
    }
    for (let i = 0; i < SNOW_N; i++) {
      this.snowPos.set([cx + (Math.random() - 0.5) * SIZE, cy - 4 + Math.random() * HEIGHT, cz + (Math.random() - 0.5) * SIZE], i * 3);
    }
    this.seeded = true;
  }

  /** Pixels per world unit at distance 1 (the drawing height over the field of view). */
  setScale(pxPerUnit: number) {
    this.snowMat.uniforms.uScale.value = pxPerUnit;
  }

  update(dt: number, center: THREE.Vector3, fall: Fall, t: number) {
    const fade = Math.min(1, dt * 0.6);
    this.k.rain += ((fall === 'rain' ? 1 : 0) - this.k.rain) * fade;
    this.k.snow += ((fall === 'snow' ? 1 : 0) - this.k.snow) * fade;
    this.rain.visible = this.k.rain > 0.01;
    this.snow.visible = this.k.snow > 0.01;
    if (!this.rain.visible && !this.snow.visible) return;
    const { x: cx, y: cy, z: cz } = center;
    if (!this.seeded) this.seed(cx, cy, cz);
    const half = SIZE / 2;
    const wrap = (v: number, c: number) => c + ((((v - c + half) % SIZE) + SIZE) % SIZE) - half;
    if (this.rain.visible) {
      this.rainMat.opacity = 0.5 * this.k.rain;
      const p = this.rainPos;
      const fallBy = 24 * dt;
      for (let i = 0; i < RAIN_N; i++) {
        const o = i * 6;
        let y = p[o + 1] - fallBy;
        if (y < cy - 4) y += HEIGHT;
        const x = wrap(p[o], cx);
        const z = wrap(p[o + 2], cz);
        p[o] = x;
        p[o + 1] = y;
        p[o + 2] = z;
        p[o + 3] = x - 0.06;
        p[o + 4] = y - 0.6;
        p[o + 5] = z;
      }
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.snow.visible) {
      this.snowMat.uniforms.uOpacity.value = 0.95 * this.k.snow;
      const p = this.snowPos;
      for (let i = 0; i < SNOW_N; i++) {
        const o = i * 3;
        let y = p[o + 1] - (1.1 + (i % 7) * 0.08) * dt;
        if (y < cy - 4) y += HEIGHT;
        p[o] = wrap(p[o] + Math.sin(t * 0.9 + i) * 0.35 * dt, cx);
        p[o + 1] = y;
        p[o + 2] = wrap(p[o + 2] + Math.cos(t * 0.7 + i * 1.3) * 0.25 * dt, cz);
      }
      (this.snow.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

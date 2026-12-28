// Wind-swayed grass blades on grass tiles near the player (instanced, built
// per 8x8-tile cell as the player moves). Blades lean away from the player.

import * as THREE from 'three';
import { TILE } from '../../shared/constants';
import { hash2 } from '../../shared/rng';
import { T, type WorldMap } from '../../shared/world/mapgen';
import { groundAt } from '../../shared/world/height';
import { PEEK_GLSL, peekUniforms } from './peek';

const CELL = 8;
const RADIUS = 24; // tiles
const PER_TILE = 30;

/** A piece of ground with something lying on it, in tiles. */
export interface Ground {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export class GrassField {
  group = new THREE.Group();
  uniforms = {
    uTime: { value: 0 },
    uPlayer: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Color() },
    uFogNear: { value: 16 },
    uFogFar: { value: 34 },
    uLight: { value: 1 },
    uRadius: { value: RADIUS },
    ...peekUniforms,
  };
  /** the grown cells, each with the covered ground it was grown around */
  private cells = new Map<string, { mesh: THREE.Mesh; around: string }>();
  /** ground under paving, rugs and floors, by the thing's id: no blade grows there */
  private covered = new Map<number, Ground>();
  private stale = false;
  private blade: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;

  constructor(private map: WorldMap, perTile = PER_TILE) {
    this.perTile = perTile;
    const b = new THREE.BufferGeometry();
    const H = 0.26;
    const v = [-0.035, 0, 0, 0.035, 0, 0, -0.027, H * 0.36, 0, 0.027, H * 0.36, 0, -0.016, H * 0.72, 0, 0.016, H * 0.72, 0, 0, H, 0];
    b.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    b.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
    this.blade = b;
    this.mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uPlayer; uniform float uFogNear; uniform float uFogFar; uniform float uRadius;
        attribute vec4 aOff; attribute vec3 aTint;
        varying float vH; varying float vFog; varying vec3 vTint;
        ${PEEK_GLSL}
        void main(){
          // what grows on a cliff's edge makes way with it, blade by blade (not what grows round the player's feet)
          if (min(peeks(aOff.xyz, 0.5), peeks(aOff.xyz + vec3(0.0, 0.26 * aOff.w, 0.0), 0.5)) <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec2 p = aOff.xz;
          float d = length(p - uPlayer.xz);
          float fade = 1.0 - smoothstep(uRadius * 0.7, uRadius, d);
          // (right in front of a lens that stands low over it, a blade would fill the picture)
          float h = position.y * aOff.w * fade * smoothstep(0.4, 1.6, distance(aOff.xyz, cameraPosition));
          float c = cos(p.x * 7.13 + p.y * 3.7), s = sin(p.x * 7.13 + p.y * 3.7);
          vec3 lp = vec3(position.x * c, h, position.x * s);
          float k = h * h * 14.0;
          vec2 wind = vec2(sin(uTime * 1.7 + p.x * 0.45 + p.y * 0.3), cos(uTime * 1.3 + p.y * 0.4)) * 0.06;
          vec2 away = p - uPlayer.xz; float ad = length(away);
          vec2 push = ad < 0.6 ? normalize(away + 1e-4) * (0.6 - ad) * 0.5 : vec2(0.0);
          lp.xz += (wind + push) * k;
          lp.y -= length(push) * k * 0.3;
          vec4 mv = modelViewMatrix * vec4(lp.x + p.x, lp.y + aOff.y, lp.z + p.y, 1.0);
          vH = position.y / 0.26; vTint = aTint;
          vFog = smoothstep(uFogNear, uFogFar, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor; uniform float uLight;
        varying float vH; varying float vFog; varying vec3 vTint;
        void main(){
          vec3 base = vTint * 0.62;
          vec3 tip = mix(vTint, vec3(0.95, 0.97, 0.6), 0.35);
          vec3 c = mix(base, tip, smoothstep(0.0, 1.0, vH)) * uLight;
          gl_FragColor = vec4(mix(c, uFogColor, vFog), 1.0);
          #include <colorspace_fragment>
        }`,
    });
  }
  private perTile: number;

  update(x: number, z: number, time: number) {
    this.uniforms.uTime.value = time;
    this.uniforms.uPlayer.value.set(x, 0, z);
    const want = new Set<string>();
    const r = Math.ceil(RADIUS / CELL) + 1;
    const ccx = Math.floor(x / CELL);
    const ccz = Math.floor(z / CELL);
    let built = 0;
    for (let cz = ccz - r; cz <= ccz + r; cz++) {
      for (let cx = ccx - r; cx <= ccx + r; cx++) {
        const dx = Math.max(0, Math.abs((cx + 0.5) * CELL - x) - CELL / 2);
        const dz = Math.max(0, Math.abs((cz + 0.5) * CELL - z) - CELL / 2);
        if (Math.hypot(dx, dz) > RADIUS) continue;
        const k = cx + ',' + cz;
        want.add(k);
        const have = this.cells.get(k);
        if (have && !(this.stale && have.around !== this.around(cx, cz))) continue;
        if (built < 2) this.grow(cx, cz);
        built++;
      }
    }
    if (built <= 2) this.stale = false;
    for (const [k, c] of this.cells) {
      if (want.has(k)) continue;
      this.group.remove(c.mesh);
      c.mesh.geometry.dispose();
      this.cells.delete(k);
    }
  }

  /** Something flat lies on this ground now (null: it is gone). The grass there follows in the next frames. */
  cover(id: number, ground: Ground | null) {
    if (!ground && !this.covered.has(id)) return;
    if (ground) this.covered.set(id, ground);
    else this.covered.delete(id);
    this.stale = true;
  }

  private coverOf(cx: number, cz: number): Ground[] {
    const x = cx * CELL, z = cz * CELL;
    return [...this.covered.values()].filter((g) => g.x1 > x && g.x0 < x + CELL && g.z1 > z && g.z0 < z + CELL);
  }

  private around(cx: number, cz: number): string {
    return this.coverOf(cx, cz).map((g) => `${g.x0},${g.z0},${g.x1},${g.z1}`).sort().join(' ');
  }

  private grow(cx: number, cz: number) {
    const k = cx + ',' + cz;
    const old = this.cells.get(k);
    if (old) {
      this.group.remove(old.mesh);
      old.mesh.geometry.dispose();
    }
    this.cells.set(k, { mesh: this.buildCell(cx, cz), around: this.around(cx, cz) });
  }

  /** Grow the grass again, at once, on the cells holding tiles x0..x1, y0..y1 (cells not grown yet wait). */
  refresh(x0: number, y0: number, x1: number, y1: number) {
    for (let cz = Math.floor(y0 / CELL); cz <= Math.floor(y1 / CELL); cz++) {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        if (this.cells.has(cx + ',' + cz)) this.grow(cx, cz);
      }
    }
  }

  private buildCell(cx: number, cz: number): THREE.Mesh {
    const m = this.map;
    const off: number[] = [];
    const tint: number[] = [];
    const col = new THREE.Color();
    const covered = this.coverOf(cx, cz);
    for (let ty = cz * CELL; ty < (cz + 1) * CELL; ty++) {
      for (let tx = cx * CELL; tx < (cx + 1) * CELL; tx++) {
        if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) continue;
        const t = m.tiles[ty * m.w + tx];
        if (t !== T.GRASS && t !== T.FOREST && t !== T.AUTUMN) continue;
        col.set(t === T.AUTUMN ? '#e0a64a' : t === T.FOREST ? '#5fa83e' : '#7cc554');
        for (let i = 0; i < this.perTile; i++) {
          const px = tx + hash2(tx * 31 + i, ty, 1);
          const pz = ty + hash2(tx, ty * 29 + i, 2);
          if (covered.some((g) => px > g.x0 && px < g.x1 && pz > g.z0 && pz < g.z1)) continue;
          const y = groundAt(m, px * TILE, pz * TILE);
          const tone = 0.88 + hash2(i, tx + ty, 3) * 0.24;
          off.push(px, y, pz, 0.6 + hash2(tx + i, ty - i, 4) * 0.8);
          tint.push(col.r * tone, col.g * tone, col.b * tone);
        }
      }
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.blade.index;
    geo.attributes.position = this.blade.attributes.position;
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 4));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tint), 3));
    geo.instanceCount = off.length / 4;
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }
}

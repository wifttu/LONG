// The house seen from outside: the one- or two-floor house model fitted to the
// house's footprint (4 x 3 tiles, 5 x 3 with two floors), its walls in the house's paint, and what its
// upgrades add on and around it (an antenna, solar panels, a small windmill, a
// generator that smokes while it has fuel). Front (door) faces +z.

import * as THREE from 'three';
import { getModel, hasAsset } from './models';
import { toon } from './toon';

/** the footprint's front (tiles): 4 with one floor, 5 with two (as in the simulation) */
const footW = (key: string) => (key === 'house2' ? 5 : 4);

interface Fit {
  geometry: THREE.BufferGeometry;
  /** the house's top (roof or chimney) over a point, in its own space */
  top: (x: number, z: number) => number;
  height: number;
  /** the footprint's front (tiles) */
  w: number;
  wallD: number;
  /** which side (+1 / -1 along x) the chimney is on */
  chimney: number;
  /** where the solar panels lie, once looked up */
  panels?: { x: number; y: number; tilt: number }[];
}
const fits = new Map<string, Fit>();

function fit(key: string): Fit | null {
  const cached = fits.get(key);
  if (cached) return cached;
  const base = getModel(key);
  if (!base) return null;
  const g = base.geometry.clone();
  g.computeBoundingBox();
  const H = g.boundingBox!.max.y;
  const pos = g.attributes.position as THREE.BufferAttribute;
  // the walls (low down, under the eaves) set the size: every edge's stretch
  // between those heights (a long straight board has no corner there itself)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const lo = H * 0.15, hi = H * 0.35;
  const corners = g.index ? g.index.count : pos.count;
  const corner = (i: number) => (g.index ? g.index.getX(i) : i);
  for (let i = 0; i < corners; i++) {
    const a = corner(i), b = corner(i % 3 === 2 ? i - 2 : i + 1);
    const ya = pos.getY(a), yb = pos.getY(b);
    if (Math.max(ya, yb) < lo || Math.min(ya, yb) > hi) continue;
    for (const y of [lo, hi]) {
      const t = ya === yb ? 0 : Math.min(1, Math.max(0, (y - ya) / (yb - ya)));
      const x = pos.getX(a) + (pos.getX(b) - pos.getX(a)) * t, z = pos.getZ(a) + (pos.getZ(b) - pos.getZ(a)) * t;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  }
  const W = footW(key);
  // one scale for every axis: the house keeps the model's own shape (never stretched to fit)
  const s = (W + 0.05) / (x1 - x0);
  g.translate(-(x0 + x1) / 2, 0, -(z0 + z1) / 2);
  g.scale(s, s, s);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  // the roof's height anywhere: a ray straight down onto the model
  const probe = new THREE.Mesh(g);
  probe.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const top = (x: number, z: number) => {
    ray.set(new THREE.Vector3(x, 50, z), down);
    const hit = ray.intersectObject(probe, false)[0];
    return hit ? hit.point.y : 0;
  };
  const p = g.attributes.position as THREE.BufferAttribute;
  let best = 0, chimneyX = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > best) { best = p.getY(i); chimneyX = p.getX(i); }
  }
  const f: Fit = { geometry: g, top, height: g.boundingBox!.max.y, w: W, wallD: (z1 - z0) * s, chimney: chimneyX < 0 ? -1 : 1 };
  fits.set(key, f);
  return f;
}

// ------------------------------------------------------------ wall paint

/** the paint that leaves the house as it was made (its pastel blue boards) */
const NATURAL = '#2f6fb5';

/**
 * What the model notes about its walls' painted boards: their own colour, and
 * how light its picture is where a board shows just its paint (the picture has
 * no colour there, only light and shade). Made by tools/remake_house.mjs.
 */
function boardsOf(key: string): { color: THREE.Color; plain: number } | null {
  const m = getModel(key);
  const note = m?.material.userData as { siding?: string; plain?: number } | undefined;
  if (!note?.siding || !note.plain || !m!.geometry.attributes._paint) return null;
  return { color: new THREE.Color(note.siding), plain: note.plain };
}

/** the boards' colour for a paint ('' or the blue swatch: the model's own) */
function boardColor(hex: string, natural: THREE.Color): THREE.Color {
  if (!hex || hex.toLowerCase() === NATURAL) return natural.clone();
  const th = { h: 0, s: 0, l: 0 };
  new THREE.Color(hex).getHSL(th, THREE.SRGBColorSpace);
  // soft like the boards it covers: a little less strong, a little lighter
  return new THREE.Color().setHSL(th.h, Math.min(0.62, th.s * 0.85), Math.min(0.85, Math.max(0.2, th.l * 0.6 + 0.6 * 0.4)), THREE.SRGBColorSpace);
}

/**
 * Light on a house. A shadow on a sunny wall is as deep as a wall turned away
 * from the sun, no deeper: two tones, so that a paint stays the same paint under
 * the gables. No shadow is looked up on what faces away: the map holds that very
 * wall there, so it came out now shaded, now not, in stripes and patches. Nor on
 * the boards right under the gables' outer ones (`_paint` = 0.25): always in shade.
 */
const SHADE = 90 / 255; // the toon ramp's darkest step
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(
  /( directLight\.visible && receiveShadow )\) \? (getShadow\( directionalShadowMap\[ i \].*?\)) : 1\.0;/,
  `$1&& dot( geometryNormal, directLight.direction ) > 0.0 ) ? ( vPaint > 0.12 && vPaint < 0.4 ? ${SHADE.toFixed(4)} : mix( ${SHADE.toFixed(4)}, 1.0, $2 ) ) : 1.0;`,
);

/** The sun's shadow of a house: its walls, roof, chimney and steps. The small boards and stones (`_paint` = 0.5) cast none: at the shadow map's size theirs come out as ragged scratches. */
const shadowCaster = new THREE.MeshDepthMaterial();
shadowCaster.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', 'attribute float _paint;\nvoid main() {')
    .replace('#include <project_vertex>', '#include <project_vertex>\nif (_paint > 0.4 && _paint < 0.75) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
};

/**
 * The house body's material: the model's picture, with its walls' boards in the
 * paint. The boards are pieces of their own that run on behind the white trim
 * (`_paint` = 1), so the paint ends exactly where a trim board covers it.
 */
function bodyMaterial(mk: (opts: THREE.MeshToonMaterialParameters, rim?: number) => THREE.MeshToonMaterial, map: THREE.Texture, paint: THREE.Color, plain: number): THREE.MeshToonMaterial {
  // sharp along the walls when they are seen at a slant
  if (map.anisotropy < 8) {
    map.anisotropy = 8;
    map.needsUpdate = true;
  }
  const m = mk({ map, color: 0xffffff }, 0); // no rim light: it whitens a flat wall seen at a slant from end to end
  m.shadowSide = THREE.DoubleSide; // a wall holds the sun off whichever way it faces
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    prev.call(m, sh, renderer);
    sh.uniforms.uBoards = { value: paint.clone().multiplyScalar(1 / plain) };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'attribute float _paint;\nvarying float vPaint;\nvoid main() {\nvPaint = _paint;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 uBoards;\nvarying float vPaint;\nvoid main() {')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (vPaint > 0.75) diffuseColor.rgb *= uBoards;')
      .replace('#include <lights_fragment_begin>', LIGHTS);
  };
  const key0 = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => key0() + '-boards';
  return m;
}

// ------------------------------------------------------------ upgrades

export interface HouseLook {
  floors: 1 | 2;
  color: string;
  transmitter?: boolean;
  solar?: boolean;
  windmill?: boolean;
  generator?: boolean;
  /** the generator has fuel and runs */
  running?: boolean;
}

let panelTex: THREE.Texture | null = null;
function solarTexture(): THREE.Texture {
  if (panelTex) return panelTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1f3f74';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#8fb3e6';
  g.lineWidth = 2;
  for (let i = 0; i <= 64; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
  }
  panelTex = new THREE.CanvasTexture(c);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  return panelTex;
}

/**
 * A panel lying on the roof round (x, z), `w` wide and `d` deep seen from above:
 * the slope there (front-back) and the height at which it rests on the tiles' tops.
 */
function onRoof(f: Fit, x: number, z: number, w: number, d: number): { y: number; tilt: number } {
  const row = (t: number) => {
    let y = 0;
    for (let i = 0; i <= 8; i++) y = Math.max(y, f.top(x + (i / 8 - 0.5) * w, z + t * d));
    return y;
  };
  const ts = [-0.5, 0, 0.5], ys = ts.map(row);
  const slope = (ys[0] - ys[2]) / d;
  return { y: Math.max(...ts.map((t, i) => ys[i] + slope * t * d)), tilt: Math.atan(slope) };
}

/**
 * The house as a group (front +z), with an update for the windmill's blades and
 * the generator's smoke; null when the house model isn't loaded. It stays solid
 * (never see-through, even while it hides the player); its materials are its
 * own, freed by `dispose`. A house in the world (`live`) casts a shadow.
 */
export function makeModelHouse(look: HouseLook, live: boolean): { group: THREE.Group; height: number; anim?: { update(dt: number): void; dispose(): void }; dispose: () => void } | null {
  const key = look.floors === 2 ? 'house2' : 'house1';
  if (!hasAsset(key)) return null;
  const f = fit(key);
  const base = getModel(key);
  if (!f || !base) return null;
  const owned: THREE.Material[] = [];
  const own = <M extends THREE.Material>(m: M): M => {
    owned.push(m);
    return m;
  };
  const mk = (opts: THREE.MeshToonMaterialParameters, rim = 0.25) => own(toon(opts, rim, 0, false));
  const metal = () => mk({ color: '#9aa3a8' });
  const dark = () => mk({ color: '#3d4347' }, 0.2);
  const bm = base.material as THREE.MeshToonMaterial;
  const boards = boardsOf(key);
  const mat = bm.map && boards ? bodyMaterial(mk, bm.map, boardColor(look.color, boards.color), boards.plain) : bm.map ? mk({ map: bm.map, color: 0xffffff }) : mk({ color: bm.color ?? 0xffffff, vertexColors: !!bm.vertexColors });
  const group = new THREE.Group();
  const body = new THREE.Mesh(f.geometry, mat);
  body.castShadow = live;
  body.receiveShadow = true;
  if (boards) body.customDepthMaterial = shadowCaster;
  group.add(body);
  const side = -f.chimney; // the roof half away from the chimney
  const front = f.wallD / 4;
  let blades: THREE.Object3D | null = null;
  let smoke: { mesh: THREE.Mesh; t: number }[] = [];
  let exhaust: THREE.Vector3 | null = null;
  if (look.transmitter) {
    // a mast with cross bars and a red light on the ridge
    const x = f.chimney * 0.2;
    const y = f.top(x, 0);
    const m = new THREE.Group();
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.5, 6), metal());
    mast.position.y = 0.75;
    m.add(mast);
    for (const [h, w] of [[0.8, 0.6], [1.15, 0.42]] as [number, number][]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), metal());
      bar.position.y = h;
      m.add(bar);
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), own(new THREE.MeshBasicMaterial({ color: '#ff4a3a' })));
    tip.position.y = 1.52;
    m.add(tip);
    m.position.set(x, y - 0.05, 0);
    group.add(m);
  }
  if (look.solar) {
    // two panels on the front slope, one on either side of the dormer
    const pm = mk({ map: solarTexture(), color: 0xffffff }, 0.3);
    const frame = metal();
    f.panels ??= [-0.33 * f.w, 0.33 * f.w].map((x) => ({ x, ...onRoof(f, x, front, 1, 0.56) }));
    for (const r of f.panels) {
      const p = new THREE.Group();
      const fr = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.8), frame);
      const pan = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.74), pm);
      pan.rotation.x = -Math.PI / 2;
      pan.position.y = 0.03;
      p.add(fr, pan);
      p.rotation.x = r.tilt;
      p.position.set(r.x, r.y + 0.045, front);
      p.castShadow = live;
      group.add(p);
    }
  }
  if (look.windmill) {
    // a small wind turbine on a pole at the gable end, its blades turning
    const x = side * (f.w / 2 - 0.35);
    const y = f.top(x, 0);
    const w = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.7, 7), metal());
    pole.position.y = 0.85;
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.36), mk({ color: '#e9e4da' }));
    hub.position.set(0, 1.72, 0);
    const rot = new THREE.Group();
    rot.position.set(0, 1.72, 0.22);
    const bladeMat = mk({ color: '#f4f1ea' });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.03), bladeMat);
      b.position.y = 0.42;
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / 3;
      arm.add(b);
      rot.add(arm);
    }
    w.add(pole, hub, rot);
    w.position.set(x, y - 0.05, 0);
    group.add(w);
    blades = rot;
  }
  if (look.generator) {
    // a generator against the back wall, smoking while it has fuel
    const gx = f.chimney * 0.24 * f.w;
    const gz = -f.wallD / 2 - 0.34;
    const gen = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.6), mk({ color: '#d9a53a' }));
    box.position.y = 0.31;
    const grill = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.02), dark());
    grill.position.set(0.1, 0.33, -0.31);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 6), dark());
    pipe.position.set(-0.3, 0.86, 0);
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.7), dark());
    base.position.y = 0.04;
    gen.add(base, box, grill, pipe);
    gen.position.set(gx, 0, gz);
    gen.castShadow = live;
    group.add(gen);
    if (look.running && live) exhaust = new THREE.Vector3(gx - 0.3, 1.12, gz);
  }
  let anim: { update(dt: number): void; dispose(): void } | undefined;
  if (live && (blades || exhaust)) {
    const puffMat = new THREE.MeshLambertMaterial({ color: '#8d8d8d', transparent: true, opacity: 0.6, depthWrite: false });
    const puffGeo = new THREE.SphereGeometry(0.12, 7, 5);
    let next = 0;
    anim = {
      update(dt) {
        if (blades) blades.rotation.z -= dt * 3.2;
        if (!exhaust) return;
        next -= dt;
        if (next <= 0) {
          next = 0.35;
          const m = new THREE.Mesh(puffGeo, puffMat.clone());
          m.position.copy(exhaust);
          group.add(m);
          smoke.push({ mesh: m, t: 0 });
        }
        smoke = smoke.filter((p) => {
          p.t += dt;
          p.mesh.position.y += dt * 0.55;
          p.mesh.position.x += dt * 0.12;
          p.mesh.scale.setScalar(1 + p.t * 1.4);
          (p.mesh.material as THREE.MeshLambertMaterial).opacity = Math.max(0, 0.6 - p.t * 0.3);
          if (p.t < 2) return true;
          group.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          return false;
        });
      },
      dispose() {
        for (const p of smoke) (p.mesh.material as THREE.Material).dispose();
        smoke = [];
        puffGeo.dispose();
        puffMat.dispose();
      },
    };
  }
  const dispose = () => {
    for (const m of owned) m.dispose();
    owned.length = 0;
  };
  return { group, height: f.height, anim, dispose };
}

// The house seen from outside: the one- or two-floor house model fitted to the
// house's footprint (4 x 4 tiles, 5 x 4 with two floors), its siding in the house's paint, and what its
// upgrades add on and around it (an antenna, solar panels, a small windmill, a
// generator that smokes while it has fuel). Front (door) faces +z.

import * as THREE from 'three';
import { getModel, hasAsset } from './models';
import { toon } from './toon';

/** the footprint's front (tiles): 4 with one floor, 5 with two (as in the simulation) */
const footW = (key: string) => (key === 'house2' ? 5 : 4);
const FOOT_D = 4;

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
  // the walls (low down, under the eaves) set the size
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < H * 0.15 || y > H * 0.35) continue;
    x0 = Math.min(x0, pos.getX(i));
    x1 = Math.max(x1, pos.getX(i));
    z0 = Math.min(z0, pos.getZ(i));
    z1 = Math.max(z1, pos.getZ(i));
  }
  const W = footW(key);
  const s = (W + 0.05) / (x1 - x0);
  // a little deeper than drawn, so the walls stand near the footprint's edge
  const sz = s * Math.min(1.3, (FOOT_D - 0.25) / ((z1 - z0) * s));
  g.translate(-(x0 + x1) / 2, 0, -(z0 + z1) / 2);
  g.scale(s, s, sz);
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
  const f: Fit = { geometry: g, top, height: g.boundingBox!.max.y, w: W, wallD: (z1 - z0) * sz, chimney: chimneyX < 0 ? -1 : 1 };
  fits.set(key, f);
  return f;
}

// ------------------------------------------------------------ wall paint

const texs = new Map<string, THREE.Texture | null>();
/** the paint that leaves the house as it was made (its pastel blue siding) */
const NATURAL = '#2f6fb5';
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The model's own picture with its blue siding repainted in the house's paint
 * (the orange roof, white trim and glass stay as they are). '' or the blue
 * swatch keep the model's own colours. null: the model has no picture.
 */
function paintTexture(key: string, hex: string): THREE.Texture | null {
  const base = getModel(key);
  if (!base) return null;
  const k = key + hex;
  if (texs.has(k)) return texs.get(k)!;
  const src = (base.material as THREE.MeshToonMaterial).map;
  const img = src?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!src || !img?.width || !hex || hex.toLowerCase() === NATURAL) {
    texs.set(k, src ?? null);
    return src ?? null;
  }
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, cv.width, cv.height);
  const d = data.data;
  const target = new THREE.Color(hex);
  const th = { h: 0, s: 0, l: 0 };
  target.getHSL(th, THREE.SRGBColorSpace);
  // the siding's own middle tone; the boards keep their light and dark around the new colour
  const Lm = 0.55;
  const Sm = 0.22;
  const lt = th.l * 0.6 + Lm * 0.4;
  const st = Math.min(0.62, th.s * 0.85);
  const c = new THREE.Color();
  const hs = { h: 0, s: 0, l: 0 };
  const o = { r: 0, g: 0, b: 0 };
  for (let i = 0; i < d.length; i += 4) {
    c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace);
    c.getHSL(hs, THREE.SRGBColorSpace);
    // the siding: a soft greyish blue, lighter than the dark window glass
    const hue = hs.h * 360;
    const wHue = Math.min(smooth(170, 185, hue), 1 - smooth(228, 242, hue));
    const wt = wHue * smooth(0.07, 0.15, hs.s) * smooth(0.36, 0.4, hs.l);
    if (wt <= 0) continue;
    c.setHSL(th.h, Math.min(0.9, (st * hs.s) / Sm), Math.min(0.9, Math.max(0.08, lt + (hs.l - Lm))), THREE.SRGBColorSpace);
    c.getRGB(o, THREE.SRGBColorSpace);
    d[i] += (o.r * 255 - d[i]) * wt;
    d[i + 1] += (o.g * 255 - d[i + 1]) * wt;
    d[i + 2] += (o.b * 255 - d[i + 2]) * wt;
  }
  g.putImageData(data, 0, 0);
  const tex = src.clone();
  tex.source = new THREE.Source(cv);
  tex.needsUpdate = true;
  texs.set(k, tex);
  return tex;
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

/** A thing standing on the roof at (x, z): its base height and the slope there (front-back). */
function onRoof(f: Fit, x: number, z: number): { y: number; tilt: number } {
  const a = f.top(x, z - 0.3);
  const b = f.top(x, z + 0.3);
  return { y: f.top(x, z), tilt: Math.atan2(a - b, 0.6) };
}

/** A house in the world: how see-through it is (1 solid), and freeing its materials. */
export interface HouseFade {
  set(opacity: number): void;
  dispose(): void;
}

/**
 * The house as a group (front +z), with an update for the windmill's blades and
 * the generator's smoke; null when the house model isn't loaded. Its materials
 * are its own and never cut a see-through hole: a house in the world (`live`)
 * fades as a whole instead, through `fade`, when it hides the player.
 */
export function makeModelHouse(look: HouseLook, live: boolean): { group: THREE.Group; height: number; anim?: { update(dt: number): void; dispose(): void }; fade: HouseFade } | null {
  const key = look.floors === 2 ? 'house2' : 'house1';
  if (!hasAsset(key)) return null;
  const f = fit(key);
  const base = getModel(key);
  if (!f || !base) return null;
  const owned: THREE.Material[] = [];
  const own = <M extends THREE.Material>(m: M): M => {
    if (live) m.transparent = true;
    owned.push(m);
    return m;
  };
  const mk = (opts: THREE.MeshToonMaterialParameters, rim = 0.25) => own(toon(opts, rim, 0, false));
  const metal = () => mk({ color: '#9aa3a8' });
  const dark = () => mk({ color: '#3d4347' }, 0.2);
  const tex = paintTexture(key, look.color);
  const bm = base.material as THREE.MeshToonMaterial;
  const mat = tex ? mk({ map: tex, color: 0xffffff }) : mk({ color: bm.color ?? 0xffffff, vertexColors: !!bm.vertexColors });
  const group = new THREE.Group();
  const body = new THREE.Mesh(f.geometry, mat);
  body.castShadow = live;
  body.receiveShadow = true;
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
    // two panels on the front slope
    const pm = mk({ map: solarTexture(), color: 0xffffff }, 0.3);
    const frame = metal();
    for (const x of [side * 0.11 * f.w, side * 0.33 * f.w]) {
      const r = onRoof(f, x, front);
      const p = new THREE.Group();
      const fr = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.8), frame);
      const pan = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.74), pm);
      pan.rotation.x = -Math.PI / 2;
      pan.position.y = 0.03;
      p.add(fr, pan);
      p.rotation.x = r.tilt;
      p.position.set(x, r.y + 0.06, front);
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
  let shown = 1;
  const fade: HouseFade = {
    set(a) {
      if (Math.abs(a - shown) < 0.004) return;
      shown = a;
      for (const m of owned) m.opacity = a;
    },
    dispose() {
      for (const m of owned) m.dispose();
      owned.length = 0;
    },
  };
  return { group, height: f.height, anim, fade };
}

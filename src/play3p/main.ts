// Third-person test map: a flat meadow to walk around with the Higgsfield
// player model, toon shading, a follow camera, joystick/keyboard controls
// and procedural walk / run / sprint / jump animation on an auto-rig.

import * as THREE from 'three';
import { getModel, loadModelManifest } from '../client/three/models';
import './style.css';

const mobile = matchMedia('(pointer:coarse)').matches;
const CHAR_H = 1.6; // metres
const WALK = 2.3;
const RUN = 5.2;
const SPRINT = 7.6;
const GRAVITY = 16;
const JUMP_V = 5.6;

// ---------------------------------------------------------------- renderer & scene
const host = document.getElementById('view')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#cfe8f7');
scene.fog = new THREE.Fog(HORIZON, 45, 170);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);

const hemi = new THREE.HemisphereLight(0xdff1ff, 0x6c8f4a, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dc, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
const sc = sun.shadow.camera as THREE.OrthographicCamera;
sc.left = -22;
sc.right = 22;
sc.top = 22;
sc.bottom = -22;
sc.near = 1;
sc.far = 120;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();

// ---------------------------------------------------------------- toon helpers
const gradientMap = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** Cel-shaded material with a soft rim light, the anime-game look. */
function toon(opts: THREE.MeshToonMaterialParameters, rim = 0.35): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ gradientMap, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimK = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
       outgoingLight += vec3(1.0, 0.96, 0.9) * rimK * ${rim.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
  return m;
}

/** Inverted-hull outline material (works with skinned meshes too). */
function outlineMat(thick: number, color = 0x2a2230): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = vec3(position) + normalize(normal) * ${thick.toFixed(4)};`);
  };
  return m;
}

// ---------------------------------------------------------------- sky
{
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color('#3f8fe0') }, mid: { value: new THREE.Color('#8ec5f0') }, bottom: { value: HORIZON } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = normalize(vP).y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.05, 0.6, h)) : bottom;
        c = mix(bottom, c, smoothstep(-0.02, 0.12, h));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  scene.add(sky);
  (window as unknown as { __sky: THREE.Object3D }).__sky = sky;
}

// clouds: soft billboard puffs
const clouds = new THREE.Group();
{
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (const [x, y, r] of [[40, 74, 30], [66, 60, 38], [92, 76, 28], [64, 84, 30]]) {
    const grd = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.7, 'rgba(255,255,255,0.9)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  for (let i = 0; i < 26; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, opacity: 0.92, depthWrite: false }));
    const a = Math.random() * Math.PI * 2;
    const d = 140 + Math.random() * 160;
    s.position.set(Math.cos(a) * d, 55 + Math.random() * 45, Math.sin(a) * d);
    const k = 40 + Math.random() * 50;
    s.scale.set(k, k * 0.55, 1);
    clouds.add(s);
  }
  scene.add(clouds);
}

// ---------------------------------------------------------------- ground
const WORLD = 300; // playable square, metres
{
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7cc554';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 4 + Math.random() * 18;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(100,170,62,0.18)' : 'rgba(160,210,90,0.16)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(WORLD / 8, WORLD / 8);
  tex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), toon({ map: tex }, 0));
  ground.geometry.rotateX(-Math.PI / 2);
  (tex.repeat as THREE.Vector2).set(900 / 8, 900 / 8);
  ground.receiveShadow = true;
  scene.add(ground);
}

// a dirt path loop for reference while walking
{
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r = 28 + Math.sin(a * 3) * 6;
    pts.push(new THREE.Vector3(Math.cos(a) * r, 0.02, Math.sin(a) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const segs = 256;
  const pos: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const p = curve.getPointAt(i / segs);
    const t = curve.getTangentAt(i / segs);
    const n = new THREE.Vector3(-t.z, 0, t.x).normalize().multiplyScalar(1.3);
    pos.push(p.x + n.x, 0.02, p.z + n.z, p.x - n.x, 0.02, p.z - n.z);
  }
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const path = new THREE.Mesh(geo, toon({ color: '#d9bf8c' }, 0));
  path.receiveShadow = true;
  scene.add(path);
}

// ---------------------------------------------------------------- grass blades (follow the player, sway in the wind)
const grassUniforms = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uPlayer: { value: new THREE.Vector3() }, uFogColor: { value: HORIZON } };
{
  const N = mobile ? 26000 : 46000;
  const SIZE = 44;
  const blade = new THREE.BufferGeometry();
  // 3-segment tapered blade, base at y=0
  const v = [-0.045, 0, 0, 0.045, 0, 0, -0.035, 0.11, 0, 0.035, 0.11, 0, -0.022, 0.22, 0, 0.022, 0.22, 0, 0, 0.3, 0];
  blade.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = blade.index;
  geo.attributes.position = blade.attributes.position;
  const off = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    off[i * 4] = (Math.random() - 0.5) * SIZE;
    off[i * 4 + 1] = (Math.random() - 0.5) * SIZE;
    off[i * 4 + 2] = Math.random() * Math.PI * 2;
    off[i * 4 + 3] = 0.6 + Math.random() * 0.8;
  }
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
  geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...grassUniforms, uSize: { value: SIZE } },
    vertexShader: `
      uniform float uTime; uniform vec3 uCenter; uniform vec3 uPlayer; uniform float uSize;
      attribute vec4 aOff; varying float vH; varying float vFog; varying float vTone;
      void main(){
        vec2 p = mod(aOff.xy - uCenter.xz + uSize * 0.5, uSize) - uSize * 0.5 + uCenter.xz;
        float d = length(p - uCenter.xz);
        float fade = 1.0 - smoothstep(uSize * 0.32, uSize * 0.5, d);
        float h = position.y * aOff.w * fade;
        float c = cos(aOff.z), s = sin(aOff.z);
        vec3 lp = vec3(position.x * c, h, position.x * s);
        float k = h * h;
        vec2 wind = vec2(sin(uTime * 1.7 + p.x * 0.35 + p.y * 0.2), cos(uTime * 1.3 + p.y * 0.3)) * 0.55;
        vec2 away = p - uPlayer.xz; float ad = length(away);
        vec2 push = ad < 0.9 ? normalize(away + 1e-4) * (0.9 - ad) * 2.2 : vec2(0.0);
        lp.xz += (wind * 0.5 + push) * k;
        lp.y -= length(push) * k * 0.4;
        vec4 mv = modelViewMatrix * vec4(lp.x + p.x, lp.y, lp.z + p.y, 1.0);
        vH = position.y / 0.3; vTone = fract(aOff.z * 3.7);
        vFog = smoothstep(45.0, 170.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uFogColor; varying float vH; varying float vFog; varying float vTone;
      void main(){
        vec3 base = mix(vec3(0.27, 0.55, 0.19), vec3(0.36, 0.62, 0.22), vTone);
        vec3 tip = mix(vec3(0.62, 0.84, 0.36), vec3(0.78, 0.88, 0.42), vTone);
        vec3 c = mix(base, tip, smoothstep(0.0, 1.0, vH));
        gl_FragColor = vec4(mix(c, uFogColor, vFog), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const grass = new THREE.Mesh(geo, mat);
  grass.frustumCulled = false;
  scene.add(grass);
}

// ---------------------------------------------------------------- props: trees, rocks, flowers
interface Collider { x: number; z: number; r: number }
const colliders: Collider[] = [];
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function scatterTrees() {
  const kinds = ['oak', 'pine', 'autumntree', 'cypress', 'oak'];
  const r = rand(7);
  const per = new Map<string, THREE.Matrix4[]>();
  for (let i = 0; i < 170; i++) {
    const x = (r() - 0.5) * WORLD;
    const z = (r() - 0.5) * WORLD;
    if (Math.hypot(x, z) < 12) continue;
    const pathR = 28 + Math.sin(Math.atan2(z, x) * 3) * 6;
    if (Math.abs(Math.hypot(x, z) - pathR) < 3) continue;
    const kind = kinds[Math.floor(r() * kinds.length)] + '|' + Math.floor(x / 50) + ',' + Math.floor(z / 50);
    const s = 2.3 + r() * 0.9;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28), new THREE.Vector3(s, s, s));
    if (!per.has(kind)) per.set(kind, []);
    per.get(kind)!.push(m);
    colliders.push({ x, z, r: 0.55 * s * 0.5 + 0.25 });
  }
  const matCache = new Map<string, THREE.Material>();
  for (const [key, mats] of per) {
    const kind = key.split('|')[0];
    const model = getModel(kind);
    if (!model) continue;
    const src = model.material as THREE.MeshLambertMaterial;
    const mat = matCache.get(kind) ?? toon({ map: src.map ?? null, color: src.map ? 0xffffff : src.color, vertexColors: !src.map }, 0.25);
    matCache.set(kind, mat);
    const im = new THREE.InstancedMesh(model.geometry, mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.computeBoundingSphere();
    im.castShadow = true;
    im.receiveShadow = true;
    scene.add(im);
  }
}

function scatterRocksAndFlowers() {
  const r = rand(99);
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  rockGeo.scale(1, 0.62, 0.9);
  rockGeo.computeVertexNormals(); // non-indexed: faceted
  const rocks = new THREE.InstancedMesh(rockGeo, toon({ color: '#a7a39a' }, 0.2), 60);
  for (let i = 0; i < 60; i++) {
    const x = (r() - 0.5) * WORLD;
    const z = (r() - 0.5) * WORLD;
    if (Math.hypot(x, z) < 10) {
      rocks.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      continue;
    }
    const s = 0.4 + r() * 1.3;
    rocks.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, s * 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r(), r() * 6, r() * 0.3)), new THREE.Vector3(s, s, s)));
    colliders.push({ x, z, r: s * 0.85 });
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);
  // flowers: tiny bright heads on stems
  const flowerGeo = new THREE.IcosahedronGeometry(0.07, 0);
  flowerGeo.translate(0, 0.32, 0);
  const n = 1400;
  const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const cols = ['#ffffff', '#ffe066', '#ff8fab', '#b197fc', '#ffa94d'].map((c) => new THREE.Color(c));
  for (let i = 0; i < n; i++) {
    const cx = (r() - 0.5) * 120;
    const cz = (r() - 0.5) * 120;
    flowers.setMatrixAt(i, new THREE.Matrix4().makeTranslation(cx, 0, cz));
    flowers.setColorAt(i, cols[Math.floor(r() * cols.length)]);
  }
  scene.add(flowers);
}

// ---------------------------------------------------------------- character with an automatic rig
interface Rig {
  root: THREE.Group;
  hips: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  legL: THREE.Bone;
  legR: THREE.Bone;
  armL: THREE.Bone;
  armR: THREE.Bone;
  hipsY: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function buildCharacter(): Rig {
  const model = getModel('player_orange');
  if (!model) throw new Error('player model missing');
  const geo = model.geometry.clone();
  geo.scale(CHAR_H / model.height, CHAR_H / model.height, CHAR_H / model.height);
  const H = CHAR_H;
  // bone layout for a two-heads-tall figure (proportions measured from the mesh)
  const J = {
    hips: new THREE.Vector3(0, 0.2 * H, 0),
    spine: new THREE.Vector3(0, 0.3 * H, 0),
    head: new THREE.Vector3(0, 0.46 * H, 0),
    legL: new THREE.Vector3(0.1 * H, 0.2 * H, 0),
    legR: new THREE.Vector3(-0.1 * H, 0.2 * H, 0),
    armL: new THREE.Vector3(0.19 * H, 0.4 * H, 0),
    armR: new THREE.Vector3(-0.19 * H, 0.4 * H, 0),
  };
  const pos = geo.attributes.position;
  const n = pos.count;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  // bone indices: 0 root, 1 hips, 2 spine, 3 head, 4 legL, 5 legR, 6 armL, 7 armR
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i) / H;
    const y = pos.getY(i) / H;
    const w = new Float32Array(8);
    const leg = smooth(0.235, 0.175, y);
    const side = smooth(-0.035, 0.035, x); // 0 right .. 1 left
    w[4] = leg * side;
    w[5] = leg * (1 - side);
    const armBand = smooth(0.19, 0.24, y) * smooth(0.46, 0.41, y);
    const arm = armBand * smooth(0.17, 0.235, Math.abs(x)) * (1 - leg);
    w[x > 0 ? 6 : 7] = arm;
    const rest = Math.max(0, 1 - leg - arm);
    const head = smooth(0.42, 0.5, y);
    w[3] = rest * head;
    const lower = smooth(0.3, 0.22, y);
    w[1] = rest * (1 - head) * lower;
    w[2] = rest * (1 - head) * (1 - lower);
    // keep the 4 largest weights
    const order = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4);
    let sum = 0;
    for (const k of order) sum += w[k];
    order.forEach((k, j) => {
      skinIndex[i * 4 + j] = k;
      skinWeight[i * 4 + j] = sum > 0 ? w[k] / sum : j === 0 ? 1 : 0;
    });
    if (sum === 0) skinIndex[i * 4] = 2;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));

  const bone = (p: THREE.Vector3, parent?: THREE.Bone, parentPos?: THREE.Vector3) => {
    const b = new THREE.Bone();
    b.position.copy(parentPos ? p.clone().sub(parentPos) : p);
    parent?.add(b);
    return b;
  };
  const root = bone(new THREE.Vector3());
  const hips = bone(J.hips, root, new THREE.Vector3());
  const spine = bone(J.spine, hips, J.hips);
  const head = bone(J.head, spine, J.spine);
  const legL = bone(J.legL, hips, J.hips);
  const legR = bone(J.legR, hips, J.hips);
  const armL = bone(J.armL, spine, J.spine);
  const armR = bone(J.armR, spine, J.spine);
  const skeleton = new THREE.Skeleton([root, hips, spine, head, legL, legR, armL, armR]);

  const src = model.material as THREE.MeshLambertMaterial;
  const body = new THREE.SkinnedMesh(geo, toon({ map: src.map ?? null }, 0.45));
  body.add(root);
  body.bind(skeleton);
  body.castShadow = true;
  const outline = new THREE.SkinnedMesh(geo, outlineMat(0.012));
  outline.bind(skeleton, body.bindMatrix);
  const group = new THREE.Group();
  group.add(body, outline);
  // soft contact shadow under the feet
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, 'rgba(20,40,10,0.45)');
  grd.addColorStop(1, 'rgba(20,40,10,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  blob.name = 'blob';
  scene.add(blob);
  scene.add(group);
  return { root: group, hips, spine, head, legL, legR, armL, armR, hipsY: hips.position.y };
}

// ---------------------------------------------------------------- input
const input = { mx: 0, my: 0, sprint: false, jump: false, keys: new Set<string>() };
const cam = { yaw: 0, pitch: 0.3, dist: 4.4, targetDist: 4.4 };

function buildHud() {
  const hud = document.getElementById('hud')!;
  hud.innerHTML = `
    <div class="title">노르빅 섬 · 3인칭 테스트</div>
    <div class="fps" id="fps"></div>
    <div class="hint" id="hint">${mobile ? '왼쪽: 이동 · 오른쪽 드래그: 시점 · 두 손가락: 확대/축소' : 'WASD 이동 · 마우스 드래그 시점 · 휠 확대 · Shift 질주 · Space 점프 · Ctrl 걷기'}</div>
    <div class="stick-zone" id="stick"><div class="stick-base"><div class="stick-knob"></div></div></div>
    <button class="btn jump" id="btn-jump">점프</button>
    <button class="btn sprint" id="btn-sprint">질주</button>`;
  // joystick
  const zone = hud.querySelector('#stick') as HTMLElement;
  const base = zone.querySelector('.stick-base') as HTMLElement;
  const knob = zone.querySelector('.stick-knob') as HTMLElement;
  let sid: number | null = null;
  let sx = 0;
  let sy = 0;
  const R = 56;
  zone.addEventListener('pointerdown', (e) => {
    if (sid !== null) return;
    sid = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    sx = e.clientX;
    sy = e.clientY;
    const r = zone.getBoundingClientRect();
    base.style.left = sx - r.left + 'px';
    base.style.top = sy - r.top + 'px';
    base.classList.add('on');
    e.preventDefault();
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return;
    let dx = e.clientX - sx;
    let dy = e.clientY - sy;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx = (dx / l) * R;
      dy = (dy / l) * R;
    }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    input.mx = dx / R;
    input.my = dy / R;
  });
  const up = (e: PointerEvent) => {
    if (e.pointerId !== sid) return;
    sid = null;
    input.mx = input.my = 0;
    knob.style.transform = 'translate(-50%,-50%)';
    base.style.left = base.style.top = '';
    base.classList.remove('on');
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  const jumpBtn = hud.querySelector('#btn-jump') as HTMLElement;
  jumpBtn.addEventListener('pointerdown', (e) => {
    input.jump = true;
    e.stopPropagation();
  });
  const sprintBtn = hud.querySelector('#btn-sprint') as HTMLElement;
  sprintBtn.addEventListener('pointerdown', (e) => {
    input.sprint = !input.sprint;
    sprintBtn.classList.toggle('on', input.sprint);
    e.stopPropagation();
  });

  // camera drag / pinch on the view
  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  host.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    host.setPointerCapture(e.pointerId);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  host.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (pts.size === 1) {
      cam.yaw -= (e.clientX - p.x) * 0.006;
      cam.pitch = Math.max(-0.2, Math.min(1.25, cam.pitch + (e.clientY - p.y) * 0.004));
    } else if (pts.size === 2) {
      p.x = e.clientX;
      p.y = e.clientY;
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) cam.targetDist = Math.max(2.4, Math.min(11, cam.targetDist * (pinch / d)));
      pinch = d;
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
  });
  const end = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    pinch = 0;
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  host.addEventListener('wheel', (e) => {
    cam.targetDist = Math.max(2.4, Math.min(11, cam.targetDist * (1 + Math.sign(e.deltaY) * 0.1)));
    e.preventDefault();
  }, { passive: false });
  host.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    input.keys.add(e.code);
    if (e.code === 'Space') {
      input.jump = true;
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  window.addEventListener('blur', () => input.keys.clear());
  if (!mobile) {
    zone.style.display = 'none';
    jumpBtn.style.display = 'none';
    sprintBtn.style.display = 'none';
  }
}

// ---------------------------------------------------------------- simulation & animation
const player = { pos: new THREE.Vector3(0, 0, 6), vel: new THREE.Vector3(), vy: 0, grounded: true, facing: Math.PI, speed: 0, phase: 0, landT: 0, lean: 0 };

function collide(p: THREE.Vector3) {
  const R = 0.32;
  for (const c of colliders) {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + R;
    if (d < min && d > 1e-4) {
      p.x = c.x + (dx / d) * min;
      p.z = c.z + (dz / d) * min;
    }
  }
  const lim = WORLD / 2;
  p.x = Math.max(-lim, Math.min(lim, p.x));
  p.z = Math.max(-lim, Math.min(lim, p.z));
}

const damp = (cur: number, to: number, k: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-k * dt));
function dampAngle(cur: number, to: number, k: number, dt: number) {
  let d = to - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * (1 - Math.exp(-k * dt));
}

function step(rig: Rig, dt: number, t: number) {
  // ---- intent from joystick / keys, relative to the camera
  let ix = input.mx;
  let iy = input.my;
  const k = input.keys;
  if (k.has('KeyW') || k.has('ArrowUp')) iy -= 1;
  if (k.has('KeyS') || k.has('ArrowDown')) iy += 1;
  if (k.has('KeyA') || k.has('ArrowLeft')) ix -= 1;
  if (k.has('KeyD') || k.has('ArrowRight')) ix += 1;
  let mag = Math.hypot(ix, iy);
  if (mag > 1) {
    ix /= mag;
    iy /= mag;
    mag = 1;
  }
  const keyboard = !input.mx && !input.my && mag > 0;
  const fwd = new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const dir = right.multiplyScalar(ix).add(fwd.multiplyScalar(-iy));
  let target = 0;
  if (mag > 0.08) {
    const sprint = input.sprint || k.has('ShiftLeft') || k.has('ShiftRight');
    const walk = k.has('ControlLeft') || k.has('ControlRight') || (!keyboard && mag < 0.55);
    target = sprint ? SPRINT : walk ? WALK : RUN;
    dir.normalize();
    player.facing = dampAngle(player.facing, Math.atan2(dir.x, dir.z), player.grounded ? 12 : 4, dt);
  }
  // ---- velocity with acceleration, faster stop than start
  const accel = target > player.speed ? 9 : 14;
  player.speed = damp(player.speed, target, accel, dt);
  const face = new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
  const moveDir = mag > 0.08 ? dir : face;
  player.vel.copy(moveDir).multiplyScalar(player.speed);
  player.pos.addScaledVector(player.vel, dt);
  collide(player.pos);
  // ---- jump & gravity
  if (input.jump && player.grounded) {
    player.vy = JUMP_V;
    player.grounded = false;
  }
  input.jump = false;
  if (!player.grounded) {
    player.vy -= GRAVITY * dt;
    player.pos.y += player.vy * dt;
    if (player.pos.y <= 0) {
      player.pos.y = 0;
      player.grounded = true;
      player.landT = 0.18;
    }
  }
  player.landT = Math.max(0, player.landT - dt);

  // ---- animation
  rig.root.position.copy(player.pos);
  rig.root.rotation.y = player.facing;
  const sp = player.speed;
  const runK = smooth(WALK, RUN, sp);
  const sprintK = smooth(RUN, SPRINT, sp);
  const moveK = smooth(0.15, 1.2, sp);
  player.phase += dt * (sp * 2.9 + (sp > 0.2 ? 2 : 0));
  const ph = player.phase;
  const air = player.grounded ? 0 : 1;
  const legAmp = (0.5 + 0.45 * runK + 0.15 * sprintK) * moveK * (1 - air);
  const armAmp = (0.45 + 0.6 * runK) * moveK * (1 - air);
  const idle = 1 - moveK;
  // legs swing, tuck in the air
  const legL = Math.sin(ph) * legAmp + air * -0.75;
  const legR = -Math.sin(ph) * legAmp + air * 0.35;
  rig.legL.rotation.x = damp(rig.legL.rotation.x, legL, 18, dt);
  rig.legR.rotation.x = damp(rig.legR.rotation.x, legR, 18, dt);
  // arms counter swing; raised while jumping; pulled back while sprinting (anime run)
  const armSwing = Math.sin(ph) * armAmp;
  rig.armL.rotation.x = damp(rig.armL.rotation.x, -armSwing + sprintK * 0.9 - air * 0.4, 14, dt);
  rig.armR.rotation.x = damp(rig.armR.rotation.x, armSwing + sprintK * 0.9 - air * 0.4, 14, dt);
  const breathe = Math.sin(t * 2.1) * 0.03 * idle;
  rig.armL.rotation.z = damp(rig.armL.rotation.z, -0.12 - breathe - air * 0.6 - runK * 0.12, 10, dt);
  rig.armR.rotation.z = damp(rig.armR.rotation.z, 0.12 + breathe + air * 0.6 + runK * 0.12, 10, dt);
  // body: bob with each step, lean into speed, squash on landing
  const bob = Math.abs(Math.sin(ph)) * (0.025 + 0.05 * runK) * moveK * (1 - air);
  const land = player.landT > 0 ? Math.sin((player.landT / 0.18) * Math.PI) * 0.08 : 0;
  rig.hips.position.y = rig.hipsY + bob - land + Math.sin(t * 2.1) * 0.006 * idle;
  player.lean = damp(player.lean, 0.08 * moveK + 0.16 * runK + 0.2 * sprintK - air * 0.1, 8, dt);
  rig.spine.rotation.x = player.lean;
  rig.hips.rotation.y = Math.sin(ph) * 0.12 * moveK * (1 - air);
  rig.spine.rotation.y = -Math.sin(ph) * 0.1 * moveK * (1 - air);
  rig.head.rotation.x = -player.lean * 0.6 + Math.sin(t * 2.1 + 0.6) * 0.03 * idle;
  rig.head.rotation.z = Math.sin(t * 0.9) * 0.04 * idle;
  const blob = scene.getObjectByName('blob')!;
  blob.position.set(player.pos.x, 0.03, player.pos.z);
  blob.scale.setScalar(1 - Math.min(0.5, player.pos.y * 0.25));
}

// ---------------------------------------------------------------- camera
const camTarget = new THREE.Vector3(0, 1.2, 6);
function updateCamera(dt: number) {
  cam.dist = damp(cam.dist, cam.targetDist, 8, dt);
  const want = new THREE.Vector3(player.pos.x, player.pos.y * 0.5 + 1.15, player.pos.z);
  camTarget.x = damp(camTarget.x, want.x, 10, dt);
  camTarget.z = damp(camTarget.z, want.z, 10, dt);
  camTarget.y = damp(camTarget.y, want.y, 6, dt);
  // keyboard users: the camera slowly swings behind a running character
  if (input.keys.size && player.speed > 1 && !input.mx) cam.yaw = dampAngle(cam.yaw, player.facing + Math.PI, 0.8, dt);
  const cp = Math.cos(cam.pitch);
  camera.position.set(camTarget.x + Math.sin(cam.yaw) * cp * cam.dist, camTarget.y + Math.sin(cam.pitch) * cam.dist, camTarget.z + Math.cos(cam.yaw) * cp * cam.dist);
  if (camera.position.y < 0.35) camera.position.y = 0.35;
  camera.lookAt(camTarget);
  // shadows and grass stay centred on the player
  sun.position.copy(player.pos).addScaledVector(SUN_DIR, 50);
  sun.target.position.copy(player.pos);
  grassUniforms.uCenter.value.set(player.pos.x, 0, player.pos.z);
  grassUniforms.uPlayer.value.copy(player.pos);
  clouds.position.set(player.pos.x * 0.9, 0, player.pos.z * 0.9);
}

function resize() {
  const w = host.clientWidth || innerWidth;
  const h = host.clientHeight || innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = w < h ? 65 : 55;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- boot
async function main() {
  buildHud();
  resize();
  window.addEventListener('resize', resize);
  await loadModelManifest();
  scatterTrees();
  scatterRocksAndFlowers();
  const rig = buildCharacter();
  cam.yaw = 0;
  player.facing = Math.PI;
  const fpsEl = document.getElementById('fps')!;
  let last = performance.now();
  let frames = 0;
  let fpsT = 0;
  (window as unknown as { __tps: unknown }).__tps = { player, cam, input, renderer };
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    grassUniforms.uTime.value = t;
    step(rig, dt, t);
    updateCamera(dt);
    renderer.render(scene, camera);
    frames++;
    fpsT += dt;
    if (fpsT > 0.5) {
      fpsEl.textContent = `${Math.round(frames / fpsT)} fps`;
      frames = 0;
      fpsT = 0;
    }
  });
  setTimeout(() => document.getElementById('hint')?.classList.add('fade'), 7000);
}

main().catch((e) => {
  console.error(e);
  document.getElementById('hud')!.innerHTML = '<div class="title">3D를 시작하지 못했습니다 (WebGL 필요)</div>';
});

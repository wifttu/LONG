// Fish displays, built in code: a glass tank on a wooden cabinet, and a fish
// mounted on a wooden plaque. The mounted fish is its item picture; the tank's
// fish swims about in 3D (tankfish.ts) and is added by the caller.
import * as THREE from 'three';

const mats = new Map<string, THREE.Material>();
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m;
}
const wood = (color: string) => mat(color, () => new THREE.MeshLambertMaterial({ color }));

/** A box standing on y (its bottom), centred on x, z. */
function box(g: THREE.Group, w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y + h / 2, z);
  b.castShadow = shadow;
  b.receiveShadow = true;
  g.add(b);
  return b;
}

/**
 * A fish tank or mount, front facing +z. `fish` is the mounted fish's picture,
 * or null when it is empty (a tank never takes one: its fish is a TankFish).
 */
export function makeFishShow(kind: string, fish: THREE.Texture | null): THREE.Group {
  const g = new THREE.Group();
  const frame = wood('#2b2f33');
  if (kind === 'fish_tank') {
    // the cabinet
    box(g, 0.92, 0.5, 0.5, wood('#6b4a32'));
    box(g, 0.96, 0.05, 0.54, wood('#4e3423'), 0, 0.5);
    for (const sx of [-1, 1]) {
      box(g, 0.4, 0.36, 0.012, wood('#7d5a3e'), sx * 0.22, 0.07, 0.252, false);
      box(g, 0.04, 0.04, 0.02, wood('#c9a227'), sx * 0.05, 0.3, 0.262, false);
    }
    // the tank: dark rims and corner posts, sand, weeds and a stone
    box(g, 0.9, 0.04, 0.48, frame, 0, 0.55);
    box(g, 0.84, 0.05, 0.42, wood('#cdb48a'), 0, 0.59, 0, false);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, 0.03, 0.48, 0.03, frame, px * 0.435, 0.59, pz * 0.225);
    box(g, 0.9, 0.04, 0.48, frame, 0, 1.07);
    const weed = (x: number, z: number, h: number, color: string) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.035, h, 5), wood(color));
      c.position.set(x, 0.64 + h / 2, z);
      g.add(c);
    };
    weed(-0.32, -0.1, 0.3, '#3f8f4a');
    weed(-0.24, -0.14, 0.2, '#5aa85a');
    weed(0.33, -0.12, 0.26, '#3f8f4a');
    const stone = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), wood('#8b8f86'));
    stone.position.set(0.18, 0.64, -0.1);
    stone.scale.y = 0.6;
    g.add(stone);
    // the water: its far walls and floor seen from inside, so it shows blue round the fish
    // and behind it but never over it; a faint sheen on top, and the glass (all drawn after the fish)
    const water = box(g, 0.84, 0.418, 0.42, mat('water', () => new THREE.MeshLambertMaterial({ color: '#4fa9cf', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.BackSide })), 0, 0.642, 0, false);
    water.renderOrder = 1;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.42), mat('water-top', () => new THREE.MeshLambertMaterial({ color: '#9ad8f0', transparent: true, opacity: 0.16, depthWrite: false })));
    top.rotation.x = -Math.PI / 2;
    top.position.set(0, 1.045, 0);
    top.renderOrder = 2;
    g.add(top);
    const glass = box(g, 0.87, 0.48, 0.45, mat('glass', () => new THREE.MeshLambertMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.08, depthWrite: false })), 0, 0.59, 0, false);
    glass.renderOrder = 3;
  } else {
    // the mount: a plaque on a post, a brass plate under the fish
    box(g, 0.56, 0.06, 0.34, wood('#4e3423'));
    box(g, 0.07, 0.62, 0.07, wood('#6b4a32'), 0, 0.06, -0.02);
    box(g, 0.9, 0.6, 0.05, wood('#4e3423'), 0, 0.62, 0);
    box(g, 0.82, 0.54, 0.02, wood('#8a6242'), 0, 0.65, 0.033, false);
    box(g, 0.28, 0.05, 0.012, wood('#c9a227'), 0, 0.665, 0.048, false);
    if (fish) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.64), new THREE.MeshLambertMaterial({ map: fish, alphaTest: 0.4 }));
      f.position.set(0, 0.97, 0.05);
      f.castShadow = true;
      g.add(f);
    }
  }
  return g;
}

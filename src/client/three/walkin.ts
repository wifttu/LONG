// The rooms inside the greenhouse and the sauna, in the look of the two
// buildings outside: green metal bars and glass round beds of soil; warm
// planks, two benches and a hot stove. All built here, like the house's room.

import * as THREE from 'three';
import { TILE } from '../../shared/constants';
import { ITEMS } from '../../shared/data/items';
import type { Plot, Struct } from '../../shared/sim/types';
import { BENCH_HIGH, BENCH_LOW, WALK_IN, fixtures, plotSpot, stoveSpot } from '../../shared/sim/walkin';
import { ROOM_WALL } from '../../shared/sim/world';
import { bedCrop } from './bedcrops';
import { SHAPES, getModel, hasAsset } from './models';
import { toon } from './toon';

const { box, boxAt, cyl, blob, pole, lump, merge } = SHAPES;
type Part = THREE.BufferGeometry;

/** A wall of a room: it drops to a low rim while it stands between the camera and the player. */
export interface RoomWall {
  g: THREE.Group;
  axis: 'x' | 'z';
  /** where it stands on that axis, and which way is out of the room */
  at: number;
  out: number;
  /** how low it drops (of its height) */
  rim: number;
  /** the piece over a door: it goes as soon as the wall starts down */
  lintel?: boolean;
  /** things hung on it, likewise */
  hung?: THREE.Object3D;
}

/** A room as the world draws it. */
export interface WalkinRoom {
  /** its walls are in userData.walls */
  group: THREE.Group;
  /** what shows behind it */
  background: THREE.Color;
  /** how far into the distance one sees (null: no haze) */
  haze: [number, number] | null;
  /** what a footstep at (x, y) sounds like (px) */
  underfoot(x: number, y: number): string;
  /** every frame: what grows, shines and steams. `day` is 0 at night, 1 in full daylight */
  update(s: Struct, time: number, dt: number, day: number): void;
  dispose(): void;
}

/** The land round a greenhouse, seen through its glass: the ground's colour and which trees stand there. */
export interface Yard {
  ground: string;
  trees: string[];
}

export function makeWalkin(s: Struct, floorY: number, yard: Yard): WalkinRoom {
  return s.kind === 'sauna' ? new SaunaRoom(s, floorY) : new GreenhouseRoom(s, floorY, yard);
}

const vertexMat = () => toon({ vertexColors: true }, 0.18);
const T = ROOM_WALL / TILE;

/** A square picture drawn once for a surface, repeating every `tiles` tiles. */
function drawn(size: number, draw: (g: CanvasRenderingContext2D, n: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A small steady random number (0..1). */
const rnd = (i: number, k = 1) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Flat ground from (x0, z0) to (x1, z1) at height y, its picture `per` tiles wide. */
function sheet(x0: number, z0: number, x1: number, z1: number, y: number, per: number): THREE.BufferGeometry {
  const w = x1 - x0;
  const d = z1 - z0;
  const g = new THREE.PlaneGeometry(w, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * w) / per, (-z1 + uv.getY(i) * d) / per);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

/** Everything a room made for itself goes with it. */
function disposeAll(root: THREE.Object3D, keep: Set<THREE.BufferGeometry | THREE.Material>) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !keep.has(m.geometry) && !(o as THREE.Sprite).isSprite) m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
      if (keep.has(mat)) continue;
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
    (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
  });
}

/**
 * The power box on a house's wall: a grey-green cabinet with a lightning sign,
 * a row of switches and a lamp that is green while there is power for
 * everything, orange when it falls short and dark without any. Its back is at
 * z 0, its middle at y 0.
 */
export function makePowerBox(): { obj: THREE.Group; show(state: 'ok' | 'short' | 'none'): void } {
  const obj = new THREE.Group();
  const lamp = new THREE.MeshBasicMaterial({ color: '#4a5450' });
  const parts: Part[] = [
    boxAt(0.66, 0.86, 0.16, '#6f8a80', 0, 0, 0.08),
    boxAt(0.58, 0.78, 0.03, '#86a297', 0, 0, 0.17),
    boxAt(0.7, 0.05, 0.2, '#5b746b', 0, 0.44, 0.09),
    // the pipe its cables go up in
    pole([-0.18, 0.44, 0.07], [-0.18, 1.4, 0.07], 0.045, '#8c979b', 8),
    // the yellow sign
    boxAt(0.36, 0.36, 0.015, '#f6c945', 0, 0.12, 0.19),
    // the switches under it
    boxAt(0.44, 0.17, 0.02, '#4b5f58', 0, -0.22, 0.19),
    ...[-0.14, -0.047, 0.047, 0.14].map((x, i) => boxAt(0.05, 0.08, 0.035, i === 2 ? '#e8743c' : '#f3efe2', x, i === 2 ? -0.24 : -0.2, 0.205)),
    // hinges and the handle
    boxAt(0.03, 0.1, 0.05, '#5b746b', -0.3, 0.26, 0.17),
    boxAt(0.03, 0.1, 0.05, '#5b746b', -0.3, -0.26, 0.17),
    boxAt(0.035, 0.12, 0.045, '#e9e4d2', 0.25, -0.02, 0.2),
  ];
  const body = new THREE.Mesh(merge(parts), vertexMat());
  body.castShadow = true;
  const bolt = new THREE.Shape([[0.02, 0.14], [-0.09, -0.02], [-0.015, -0.02], [-0.04, -0.14], [0.08, 0.035], [0.01, 0.035], [0.045, 0.14]].map(([x, y]) => new THREE.Vector2(x, y)));
  const mark = new THREE.Mesh(new THREE.ShapeGeometry(bolt).translate(0, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: '#4a3414' }));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8).translate(0.2, 0.33, 0.19), lamp);
  obj.add(body, mark, bulb);
  return {
    obj,
    show(state) {
      lamp.color.set(state === 'ok' ? '#6dff7a' : state === 'short' ? '#ffab3d' : '#4a5450');
    },
  };
}

// ================================================================ the greenhouse
const EAVE = 2.3;
const RIDGE = 3.6;
const FRAME = '#5f7f76';
const SOIL = 0.36;

class GreenhouseRoom implements WalkinRoom {
  readonly group = new THREE.Group();
  readonly background = new THREE.Color();
  haze: [number, number] | null = [15, 46];
  private keep = new Set<THREE.BufferGeometry | THREE.Material>();
  private tubes = new THREE.MeshBasicMaterial({ color: '#a9b8b4' });
  private lamp: THREE.PointLight;
  private crops = new THREE.Group();
  private drawnAt = -1;
  private drawnKey = '';
  private stars: THREE.Sprite[] = [];
  private t = 0;
  private yardMat: THREE.MeshBasicMaterial;
  private yardCol: THREE.Color;
  private boards: { x0: number; x1: number; y0: number };

  constructor(s: Struct, private floorY: number, yard: Yard) {
    const R = WALK_IN.greenhouse;
    const W = R.w / TILE;
    const D = R.h / TILE;
    const cx = s.x / TILE;
    const cz = s.y / TILE;
    const g = this.group;
    const bar = s.color ?? FRAME;
    const at = (o: THREE.Object3D) => {
      o.position.set(cx, floorY, cz);
      g.add(o);
      return o;
    };
    /** px in the room to tiles from its middle */
    const lx = (px: number) => (px - s.x) / TILE;

    // --- the floor: pale paving stones, and boards down the middle from the door
    const stones = drawn(512, (c, n) => {
      c.fillStyle = '#8f8b7e';
      c.fillRect(0, 0, n, n);
      const q = n / 4;
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const k = rnd(x + y * 7, 2);
          c.fillStyle = `hsl(${42 + k * 8}, ${12 + k * 5}%, ${70 + k * 9}%)`;
          c.beginPath();
          c.roundRect(x * q + 4, y * q + 4, q - 8, q - 8, 12);
          c.fill();
          c.fillStyle = 'rgba(255,255,255,.16)';
          c.fillRect(x * q + 10, y * q + 7, q - 20, 4);
          for (let i = 0; i < 5; i++) {
            c.fillStyle = `rgba(90,84,70,${0.06 + rnd(i, x + y * 5) * 0.07})`;
            c.beginPath();
            c.arc(x * q + 14 + rnd(i, x * 3 + y) * (q - 28), y * q + 14 + rnd(i + 9, x + y * 3) * (q - 28), 3 + rnd(i, 4) * 7, 0, 7);
            c.fill();
          }
        }
      }
    });
    const floor = new THREE.Mesh(sheet(-W / 2, -D / 2, W / 2, D / 2, 0, 4), toon({ map: stones }, 0.05));
    floor.receiveShadow = true;
    at(floor);
    const boards: Part[] = [];
    for (let i = 0, z = D / 2 - 0.36; z > -1.7; i++, z -= 0.4) boards.push(box(1.62, 0.025, 0.35, i % 3 ? '#b98f62' : '#ad8356', (rnd(i) - 0.5) * 0.05, 0, z));
    this.boards = { x0: s.x - 26, x1: s.x + 26, y0: s.y - 58 };
    const path = new THREE.Mesh(merge(boards), vertexMat());
    path.receiveShadow = true;
    at(path);

    // --- the walls: bars and glass
    const glass = this.glassMat();
    const frameMat = vertexMat();
    const walls: RoomWall[] = [];
    const pane = (pts: [number, number][]) => {
      const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      return new THREE.ShapeGeometry(sh);
    };
    const add = (parts: Part[], panes: THREE.BufferGeometry[], x: number, z: number, turned: boolean, o: Omit<RoomWall, 'g'>) => {
      const wg = new THREE.Group();
      wg.position.set(cx + x, floorY, cz + z);
      if (turned) wg.rotation.y = Math.PI / 2;
      const f = new THREE.Mesh(merge(parts), frameMat);
      f.castShadow = true;
      wg.add(f);
      for (const p of panes) {
        const m = new THREE.Mesh(p, glass);
        m.renderOrder = 4;
        wg.add(m);
      }
      g.add(wg);
      const w: RoomWall = { g: wg, ...o };
      walls.push(w);
      return w;
    };
    const base = '#b7b2a3';
    /** upright bars at `xs`, rails between them, on a low stone footing */
    const grid = (xs: number[], h: number, rails: number[]): Part[] => {
      const x0 = xs[0];
      const x1 = xs[xs.length - 1];
      const mid = (x0 + x1) / 2;
      return [
        box(x1 - x0 + 0.1, 0.26, 0.26, base, mid, 0, 0),
        ...xs.map((x, i) => box(i === 0 || i === xs.length - 1 ? 0.14 : 0.075, h - 0.26, 0.12, bar, x, 0.26, 0)),
        ...rails.map((y) => box(x1 - x0, 0.07, 0.1, bar, mid, y - 0.035, 0)),
      ];
    };
    const even = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    const half = W / 2 - T / 2;
    const roofAt = (x: number) => EAVE + (RIDGE - EAVE) * (1 - Math.abs(x) / half);
    /** the pointed end under the roof, above the eaves */
    const gable = (xs: number[]): Part[] => [
      box(half * 2 + 0.1, 0.15, 0.16, bar, 0, EAVE - 0.075, 0),
      pole([-half, EAVE, 0], [0, RIDGE, 0], 0.075, bar, 4),
      pole([half, EAVE, 0], [0, RIDGE, 0], 0.075, bar, 4),
      ...xs.filter((x) => Math.abs(x) < half - 0.2).map((x) => box(0.065, roofAt(x) - EAVE, 0.09, bar, x, EAVE, 0)),
    ];
    const backX = even(-half, half, 8);
    const back = add([...grid(backX, EAVE, [1.3]), ...gable(backX)], [pane([[-half, 0.26], [half, 0.26], [half, EAVE], [0, RIDGE], [-half, EAVE]])], 0, -D / 2 + T / 2, false, { axis: 'z', at: cz - D / 2 + T / 2, out: -1, rim: 0.26 / RIDGE });
    const side = D / 2 - T / 2;
    const sideX = even(-side, side, 6);
    const lampWalls: [RoomWall, number, number[]][] = [[back, 1, [-2.3, 2.3]]];
    for (const o of [-1, 1]) {
      const w = add([...grid(sideX, EAVE, [1.3]), box(side * 2 + 0.1, 0.15, 0.16, bar, 0, EAVE - 0.075, 0)], [pane([[-side, 0.26], [side, 0.26], [side, EAVE], [-side, EAVE]])], o * half, 0, true, { axis: 'x', at: cx + o * half, out: o, rim: 0.26 / EAVE });
      lampWalls.push([w, -o, [o * -0.05]]);
    }
    // the front: a doorway in the middle with its two glass doors standing open
    const door = 0.78;
    const frontZ = D / 2 - T / 2;
    for (const o of [-1, 1]) {
      const xs = o < 0 ? even(-half, -door, 4) : even(door, half, 4);
      add(grid(xs, EAVE, [1.3]), [pane([[xs[0], 0.26], [xs[4], 0.26], [xs[4], EAVE], [xs[0], EAVE]])], 0, frontZ, false, { axis: 'z', at: cz + frontZ, out: 1, rim: 0.26 / EAVE });
      const leaf = add([box(0.06, 2.02, 0.06, bar, 0.03, 0.03, 0), box(0.06, 2.02, 0.06, bar, 0.72, 0.03, 0), ...[0.06, 0.95, 1.98].map((y) => box(0.7, 0.07, 0.06, bar, 0.375, y, 0))], [pane([[0.05, 0.1], [0.7, 0.1], [0.7, 2], [0.05, 2]])], o * door, frontZ + 0.06, false, { axis: 'z', at: cz + frontZ, out: 1, rim: 0.26 / EAVE });
      leaf.g.rotation.y = o < 0 ? -1.85 : -1.29;
    }
    add([box(door * 2, 0.1, 0.12, bar, 0, 2.08, 0), ...gable(even(-half, half, 8).filter((x) => x !== 0)), box(0.065, RIDGE - EAVE, 0.09, bar, 0, EAVE, 0)], [pane([[-door, 2.1], [door, 2.1], [door, EAVE], [half, EAVE], [0, RIDGE], [-half, EAVE], [-door, EAVE]])], 0, frontZ, false, { axis: 'z', at: cz + frontZ, out: 1, rim: 0.26 / RIDGE, lintel: true });

    // --- lamps over the beds, on arms from the walls: they shine while the greenhouse has power
    const tubeMat = this.tubes;
    for (const [w, into, spots] of lampWalls) {
      const hung = new THREE.Group();
      const arms: Part[] = [];
      const tubes: Part[] = [];
      const long = w === back ? 3.5 : 4.6;
      for (const x of spots) {
        // (the side walls are turned a quarter: their own +z points along the room's x)
        const z = (w === back ? 0.92 : 0.95) * into;
        for (const e of [-long * 0.36, long * 0.36]) arms.push(pole([x + e, 2.08, 0], [x + e, 2.0, z], 0.022, '#4a5a56', 5));
        arms.push(box(long, 0.09, 0.2, '#46544f', x, 1.93, z));
        tubes.push(box(long - 0.12, 0.05, 0.13, '#ffffff', x, 1.885, z));
      }
      hung.add(new THREE.Mesh(merge(arms), frameMat), new THREE.Mesh(merge(tubes), tubeMat));
      w.g.add(hung);
      w.hung = hung;
    }
    g.userData.walls = walls;

    // --- the roof is left open to look in, but its bars still throw their shadow on the floor
    const roof: Part[] = [box(0.12, 0.12, D, bar, 0, RIDGE - 0.06, 0)];
    for (const z of even(-side, side, 6)) for (const o of [-1, 1]) roof.push(pole([o * half, EAVE, z], [0, RIDGE, z], 0.05, bar, 4));
    for (const o of [-1, 1]) roof.push(box(0.08, 0.08, D, bar, (o * half) / 2, (EAVE + RIDGE) / 2, 0));
    const shade = new THREE.Mesh(merge(roof), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    shade.castShadow = true;
    at(shade);

    // --- the beds: plank sides, dark soil, thin boards between the plots
    const wood: Part[] = [];
    const soil: THREE.BufferGeometry[] = [];
    const beds = fixtures(s).slice(0, 3).map((b) => ({ x0: lx(b.x), x1: lx(b.x + b.w), z0: (b.y - s.y) / TILE, z1: (b.y + b.h - s.y) / TILE }));
    const plank = (x0: number, z0: number, x1: number, z1: number, i: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const alongX = z0 === z1;
      for (const [k, y] of [0, 0.205].entries()) wood.push(box(alongX ? len : 0.07, 0.19, alongX ? 0.07 : len, (i + k) % 2 ? '#a87a4e' : '#9c6f45', (x0 + x1) / 2, y, (z0 + z1) / 2));
      wood.push(box(alongX ? len + 0.1 : 0.13, 0.04, alongX ? 0.13 : len + 0.1, '#bb8c5c', (x0 + x1) / 2, 0.395, (z0 + z1) / 2));
    };
    const [b0, b1, b2] = beds;
    plank(b0.x0, b0.z0, b0.x1, b0.z0, 0);
    plank(b1.x1, b0.z1, b2.x0, b0.z1, 1);
    for (const b of [b1, b2]) {
      plank(b.x0, b === b1 ? b0.z0 : b.z0, b.x0, b.z1, 2);
      plank(b.x1, b === b2 ? b0.z0 : b.z0, b.x1, b.z1, 3);
      plank(b.x0, b.z1, b.x1, b.z1, 4);
    }
    // corner posts
    for (const [x, z] of [[b0.x0, b0.z0], [b0.x1, b0.z0], [b1.x1, b0.z1], [b2.x0, b0.z1], [b1.x0, b1.z1], [b1.x1, b1.z1], [b2.x0, b2.z1], [b2.x1, b2.z1]]) wood.push(box(0.13, 0.46, 0.13, '#8a5f3a', x, 0, z));
    for (const b of beds) soil.push(sheet(b.x0, b.z0, b.x1, b.z1, SOIL, 2));
    const split = (x0: number, z0: number, x1: number, z1: number) => wood.push(box(Math.max(0.045, x1 - x0), 0.06, Math.max(0.045, z1 - z0), '#94683f', (x0 + x1) / 2, SOIL - 0.01, (z0 + z1) / 2));
    for (let i = 1; i < 6; i++) split(lx(s.x - R.w / 2 + 16 + i * 48), b0.z0, lx(s.x - R.w / 2 + 16 + i * 48), b0.z1);
    for (const b of [b1, b2]) for (let k = 0; k < 3; k++) split(b.x0, (58 + k * 44 - R.h / 2) / TILE, b.x1, (58 + k * 44 - R.h / 2) / TILE);
    const woodMesh = new THREE.Mesh(merge(wood), vertexMat());
    woodMesh.castShadow = woodMesh.receiveShadow = true;
    at(woodMesh);
    const soilMat = toon({
      map: drawn(256, (c, n) => {
        c.fillStyle = '#5b3f2c';
        c.fillRect(0, 0, n, n);
        for (let i = 0; i < 420; i++) {
          const k = rnd(i, 5);
          c.fillStyle = k < 0.5 ? 'rgba(38,24,15,.45)' : k < 0.93 ? 'rgba(133,96,68,.4)' : 'rgba(214,196,170,.5)';
          c.beginPath();
          c.arc(rnd(i, 1) * n, rnd(i, 2) * n, 1 + rnd(i, 3) * 4.5, 0, 7);
          c.fill();
        }
      }),
    }, 0.04);
    for (const q of soil) {
      const m = new THREE.Mesh(q, soilMat);
      m.receiveShadow = true;
      at(m);
    }

    // --- by the door: the rain barrel with a watering can beside it, and sacks of soil
    const props: Part[] = [];
    const [bx, bz] = [(27 - R.w / 2) / TILE, (213 - R.h / 2) / TILE];
    props.push(cyl(0.36, 0.33, 0.8, '#6f8fa3', bx, 0, bz, 14), cyl(0.375, 0.375, 0.06, '#55707f', bx, 0.2, bz, 14), cyl(0.385, 0.385, 0.07, '#55707f', bx, 0.76, bz, 14), cyl(0.3, 0.3, 0.012, '#7cc4e8', bx, 0.825, bz, 14));
    const [kx, kz] = [bx + 0.74, bz + 0.06];
    props.push(cyl(0.15, 0.17, 0.26, '#d9743c', kx, 0, kz, 12), cyl(0.13, 0.13, 0.012, '#7cc4e8', kx, 0.255, kz, 10), pole([kx + 0.13, 0.08, kz], [kx + 0.36, 0.3, kz], 0.028, '#d9743c', 6), cyl(0.055, 0.03, 0.05, '#c0622f', kx + 0.38, 0.29, kz, 8),
      pole([kx - 0.15, 0.06, kz], [kx - 0.24, 0.2, kz], 0.02, '#c0622f', 5), pole([kx - 0.24, 0.2, kz], [kx - 0.05, 0.36, kz], 0.02, '#c0622f', 5), pole([kx - 0.05, 0.36, kz], [kx + 0.1, 0.26, kz], 0.02, '#c0622f', 5));
    const [sx, sz] = [(290 - R.w / 2) / TILE, (214 - R.h / 2) / TILE];
    props.push(lump(0.5, 0.17, 0.33, '#8d6b4a', sx, 0.15, sz, 2, 0.05), lump(0.47, 0.16, 0.31, '#7f9a56', sx - 0.02, 0.42, sz - 0.02, 2, -0.12), boxAt(0.42, 0.012, 0.26, '#f3e8cc', sx - 0.02, 0.575, sz - 0.02, 0, -0.12, 0), boxAt(0.2, 0.014, 0.12, '#6b8f3f', sx - 0.02, 0.578, sz - 0.02, 0, -0.12, 0));
    const propMesh = new THREE.Mesh(merge(props), vertexMat());
    propMesh.castShadow = propMesh.receiveShadow = true;
    at(propMesh);

    // --- outside the glass: open ground, a path to the door and trees round about
    this.yardCol = new THREE.Color(yard.ground);
    this.yardMat = new THREE.MeshBasicMaterial({ color: yard.ground });
    const land = new THREE.Mesh(new THREE.RingGeometry(0.1, 70, 40, 1).rotateX(-Math.PI / 2).translate(0, -0.05, 0), this.yardMat);
    at(land);
    const track = new THREE.Mesh(sheet(-0.95, D / 2, 0.95, D / 2 + 26, -0.04, 1), toon({ color: '#c8a878' }, 0));
    at(track);
    const count = new Map<string, THREE.Matrix4[]>();
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd(i, 1) * 0.16;
      // (none on the path)
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.2) continue;
      const r = 9.5 + rnd(i, 2) * 8;
      const key = yard.trees[Math.floor(rnd(i, 3) * yard.trees.length)];
      const k = 0.85 + rnd(i, 4) * 0.4;
      m4.compose(new THREE.Vector3(Math.cos(a) * r * 1.1, -0.05, Math.sin(a) * r), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(i, 5) * 6.28), new THREE.Vector3(k, k, k));
      count.set(key, [...(count.get(key) ?? []), m4.clone()]);
    }
    for (const [key, list] of count) {
      const model = getModel(key);
      if (!model) continue;
      this.keep.add(model.geometry).add(model.material);
      const im = new THREE.InstancedMesh(model.geometry, model.material, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.computeBoundingSphere();
      at(im);
    }

    this.lamp = new THREE.PointLight(0xfff0d2, 0, W * 1.3, 1.1);
    this.lamp.position.set(cx, floorY + 2.5, cz - 0.6);
    g.add(this.lamp);
    this.crops.position.set(cx, floorY, cz);
    g.add(this.crops);
  }

  underfoot(x: number, y: number): string {
    // boards down the middle from the door, paving stones beside them
    const b = this.boards;
    return x > b.x0 && x < b.x1 && y > b.y0 ? 'wood' : 'stone';
  }

  private glassMat(): THREE.Material {
    // clear, a little blue, with slanting shines that tell it is glass
    const t = drawn(256, (c, n) => {
      c.fillStyle = 'rgba(196,228,236,.17)';
      c.fillRect(0, 0, n, n);
      for (const [x, w, a] of [[30, 26, 0.3], [70, 9, 0.22], [168, 40, 0.18]]) {
        c.fillStyle = `rgba(255,255,255,${a})`;
        for (const o of [-n, 0, n]) {
          c.beginPath();
          c.moveTo(x + o, 0);
          c.lineTo(x + o + w, 0);
          c.lineTo(x + o + w + n * 0.5, n);
          c.lineTo(x + o + n * 0.5, n);
          c.fill();
        }
      }
    });
    t.repeat.set(0.4, 0.4);
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  }

  update(s: Struct, time: number, dt: number, day: number) {
    this.t += dt;
    const on = !!s.powered;
    this.tubes.color.set(on ? '#fff3d6' : '#a9b8b4');
    // lit by its lamps at night; without power only a weak glow, enough to find one's way
    this.lamp.intensity = on ? 0.9 + 6.6 * (1 - day) : 1.1 * (1 - day);
    this.lamp.color.setHex(on ? 0xffedc4 : 0xbcd0ff);
    const k = 0.34 + 0.66 * day;
    this.background.setRGB(0.62, 0.82, 0.95).multiplyScalar(k);
    this.yardMat.color.copy(this.yardCol).multiplyScalar(k);
    this.grow(s, time);
    // what is ripe glints now and then
    for (const [i, q] of this.stars.entries()) {
      const at = (this.t * 0.55 + i * 0.37) % 1;
      const lap = Math.floor(this.t * 0.55 + i * 0.37);
      const [x, y, z] = q.userData.at as [number, number, number];
      q.position.set(x + (rnd(lap, i + 1) - 0.5) * 0.8, y + rnd(lap, i + 7) * 0.45, z + (rnd(lap, i + 3) - 0.5) * 0.6);
      q.scale.setScalar(0.34 * Math.sin(Math.min(1, at * 1.7) * Math.PI));
    }
  }

  /** The plants in the beds, as big as they have grown. */
  private grow(s: Struct, time: number) {
    const plots = s.plots ?? [];
    const done = (pl: Plot) => Math.max(0, Math.min(1, (time - pl.plantedAt) / pl.grow));
    const key = plots.map((pl) => (pl ? `${pl.seed}${done(pl) >= 1 ? '!' : ''}` : '-')).join() + (hasAsset('bush') ? 1 : 0) + (hasAsset('bush_berry') ? 1 : 0);
    if (key === this.drawnKey && this.t - this.drawnAt < 0.6) return;
    const fresh = key !== this.drawnKey;
    this.drawnAt = this.t;
    this.drawnKey = key;
    const want = new Map<string, THREE.Matrix4[]>();
    const ripeAt: [number, number, number][] = [];
    const up = new THREE.Vector3(0, 1, 0);
    plots.forEach((pl, i) => {
      if (!pl) return;
      const c = plotSpot(s, i);
      const x = (c.x - s.x) / TILE;
      const z = (c.y - s.y) / TILE;
      const f = done(pl);
      const look = plantLook(pl, f);
      look.spots.forEach(([dx, dz], n) => {
        const k = look.scale * (0.93 + rnd(i * 5 + n, 6) * 0.14);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x + dx, SOIL - 0.02, z + dz), new THREE.Quaternion().setFromAxisAngle(up, rnd(i * 5 + n, 8) * 6.28), new THREE.Vector3(k, k, k));
        want.set(look.key, [...(want.get(look.key) ?? []), m]);
      });
      if (f >= 1) ripeAt.push([x, SOIL + 0.35, z]);
    });
    // the same plants, only bigger: their places change, not the drawings
    const have = this.crops.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    const same = !fresh && have.length === want.size && have.every((m) => want.get(m.name)?.length === m.count);
    if (!same) {
      for (const m of have) {
        this.crops.remove(m);
        m.dispose();
      }
      for (const [id, list] of want) {
        const model = id.startsWith('bed:') ? bedCrop(id.slice(4).replace('!', ''), id.endsWith('!')) : getModel(id);
        if (!model) continue;
        this.keep.add(model.geometry).add(model.material);
        const m = new THREE.InstancedMesh(model.geometry, model.material, list.length);
        m.name = id;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        this.crops.add(m);
      }
    }
    for (const m of this.crops.children as THREE.InstancedMesh[]) {
      if (!m.isInstancedMesh) continue;
      want.get(m.name)?.forEach((x, i) => m.setMatrixAt(i, x));
      m.instanceMatrix.needsUpdate = true;
    }
    if (fresh) {
      for (const q of this.stars) this.crops.remove(q);
      this.stars = ripeAt.map((p) => {
        const q = new THREE.Sprite(glint());
        q.userData.at = p;
        q.scale.setScalar(0);
        q.renderOrder = 5;
        this.crops.add(q);
        return q;
      });
    }
  }

  dispose() {
    this.keep.add(glint());
    disposeAll(this.group, this.keep);
    this.tubes.dispose();
  }
}

const FOUR: [number, number][] = [[-0.3, -0.27], [0.31, -0.24], [-0.28, 0.27], [0.3, 0.3]];
const ONE: [number, number][] = [[0, 0]];
/** Bushes with the right berries on them, where there is a painted one. */
const BERRIES: Record<string, string> = { blueberry: 'bush_berry_blueberry', blackberry: 'bush_berry_blackberry', cloudberry: 'bush_berry_cloudberry' };

/** Which model stands in a plot, how big and how many, for how far along it is (0..1). */
function plantLook(pl: Plot, f: number): { key: string; scale: number; spots: [number, number][] } {
  const berry = ITEMS[pl.seed]?.cat === 'berry';
  if (f < 0.12 && !(berry && pl.cut)) return { key: 'sprout', scale: 0.9 + f * 5, spots: FOUR };
  if (berry) {
    const ripe = f >= 1;
    const bare = pl.cut ? 0.92 : 0.4 + 0.52 * f;
    if (!ripe) return { key: hasAsset('bush') ? 'bush' : 'bush_empty', scale: bare, spots: ONE };
    return { key: hasAsset('bush_berry') ? BERRIES[pl.seed] ?? 'bush_berry' : 'bush_' + pl.seed, scale: 1.02, spots: ONE };
  }
  // vegetables: green and smaller while they grow, with what there is to pick on them once ripe
  const big = pl.seed === 'pumpkin';
  if (bedCrop(pl.seed, false)) return { key: 'bed:' + pl.seed + (f >= 1 ? '!' : ''), scale: 1.15 * (f >= 1 ? 1 : 0.42 + 0.48 * f), spots: big ? ONE : FOUR };
  return { key: 'plant_' + pl.seed, scale: 1.5 * (f >= 1 ? 1 : 0.38 + 0.42 * f), spots: FOUR };
}

let glintMat: THREE.SpriteMaterial | null = null;
/** A little four-pointed star. */
function glint(): THREE.SpriteMaterial {
  if (!glintMat) {
    const t = drawn(64, (c) => {
      c.translate(32, 32);
      c.fillStyle = '#fff6c9';
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? 6 : 30;
        c.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
      }
      c.fill();
    });
    glintMat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false });
  }
  return glintMat;
}

// ================================================================ the sauna
class SaunaRoom implements WalkinRoom {
  readonly group = new THREE.Group();
  readonly background = new THREE.Color('#2a1b12');
  haze: [number, number] | null = null;
  private keep = new Set<THREE.BufferGeometry | THREE.Material>();
  private hot: THREE.MeshToonMaterial;
  private fire = new THREE.MeshBasicMaterial({ color: '#ff9a3c' });
  private embers = new THREE.MeshBasicMaterial({ color: '#3a2a24' });
  private pane = new THREE.MeshBasicMaterial({ color: '#bfe3f7' });
  private lamp: THREE.PointLight;
  private puffs: { s: THREE.Sprite; t: number; life: number; x: number; z: number; dx: number; dz: number; big: number; near: boolean }[] = [];
  private t = 0;

  constructor(s: Struct, private floorY: number) {
    const R = WALK_IN.sauna;
    const W = R.w / TILE;
    const D = R.h / TILE;
    const H = 2.5;
    const cx = s.x / TILE;
    const cz = s.y / TILE;
    const g = this.group;
    const at = (o: THREE.Object3D) => {
      o.position.set(cx, floorY, cz);
      g.add(o);
      return o;
    };
    const coat = (hex: string, k: number) => (s.color ? '#' + new THREE.Color(hex).lerp(new THREE.Color(s.color), k).getHexString() : hex);
    const WALL = coat('#d39a62', 0.75);
    const TRIM = coat('#8b5a33', 0.45);

    // --- boards: the floor's run away from the door, the walls' lie flat
    const boards = (tone: string, seed: number, seam: string) => drawn(512, (c, n) => {
      const rows = 8;
      const h = n / rows;
      const col = new THREE.Color(tone);
      for (let i = 0; i < rows; i++) {
        const k = 1 + (rnd(i, seed) - 0.5) * 0.14;
        c.fillStyle = '#' + col.clone().convertLinearToSRGB().multiplyScalar(k).convertSRGBToLinear().getHexString();
        c.fillRect(0, i * h, n, h);
        // the grain, and a knot here and there
        c.strokeStyle = 'rgba(95,52,22,.13)';
        c.lineWidth = 2;
        for (let q = 0; q < 4; q++) {
          const y = i * h + h * (0.2 + q * 0.2) + rnd(i * 4 + q, seed) * 4;
          c.beginPath();
          c.moveTo(0, y);
          c.bezierCurveTo(n * 0.3, y + 5 * (rnd(q, i) - 0.5), n * 0.7, y - 5 * (rnd(q, i) - 0.5), n, y);
          c.stroke();
        }
        if (rnd(i, seed + 3) > 0.35) {
          const kx = 40 + rnd(i, seed + 5) * (n - 80);
          const ky = i * h + h * (0.35 + rnd(i, seed + 6) * 0.3);
          c.fillStyle = 'rgba(105,58,26,.5)';
          c.beginPath();
          c.ellipse(kx, ky, 8, 5, 0, 0, 7);
          c.fill();
          c.strokeStyle = 'rgba(105,58,26,.25)';
          c.beginPath();
          c.ellipse(kx, ky, 15, 10, 0, 0, 7);
          c.stroke();
        }
        c.fillStyle = seam;
        c.fillRect(0, i * h, n, 4);
        c.fillStyle = 'rgba(255,240,210,.16)';
        c.fillRect(0, i * h + 4, n, 3);
        c.fillStyle = seam;
        c.fillRect(((i * 211 + seed * 57) % (n - 40)) + 20, i * h, 4, h);
      }
    });
    const floorTex = boards('#a87347', 3, 'rgba(50,26,12,.55)');
    const floor = new THREE.Mesh(sheet(-W / 2, -D / 2, W / 2, D / 2, 0, 2.4), toon({ map: floorTex }, 0.06));
    floor.receiveShadow = true;
    at(floor);

    // --- the walls
    const wallTex = boards(WALL, 9, 'rgba(84,42,16,.5)');
    const wallMat = toon({ map: wallTex }, 0.12);
    const trimMat = toon({ color: TRIM }, 0.15);
    const walls: RoomWall[] = [];
    const tiled = (w: number, h: number, d: number) => {
      const b = new THREE.BoxGeometry(w, h, d);
      const p = b.attributes.position;
      const n = b.attributes.normal;
      const uv = b.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i)) / 2, p.getY(i) / 2);
      return b;
    };
    const wall = (w: number, d: number, x: number, z: number, axis: 'x' | 'z', out: number, y0 = 0, lintel = false) => {
      const wg = new THREE.Group();
      wg.position.set(cx + x, floorY, cz + z);
      const m = new THREE.Mesh(tiled(w, H - y0, d), wallMat);
      m.position.y = (H + y0) / 2;
      m.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.1, d + 0.06), trimMat);
      cap.position.y = H;
      wg.add(m, cap);
      if (!y0) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.16, d + 0.05), trimMat);
        foot.position.y = 0.08;
        wg.add(foot);
      }
      g.add(wg);
      const o: RoomWall = { g: wg, axis, at: (axis === 'x' ? cx : cz) + (axis === 'x' ? x : z), out, rim: 0.3 / H, lintel };
      walls.push(o);
      return o;
    };
    const back = wall(W, T, 0, -D / 2 + T / 2, 'z', -1);
    const left = wall(T, D, -W / 2 + T / 2, 0, 'x', -1);
    wall(T, D, W / 2 - T / 2, 0, 'x', 1);
    const doorW = 1.4;
    const fw = (W - doorW) / 2;
    wall(fw, T, -W / 2 + fw / 2, D / 2 - T / 2, 'z', 1);
    wall(fw, T, W / 2 - fw / 2, D / 2 - T / 2, 'z', 1);
    wall(doorW + 0.02, T, 0, D / 2 - T / 2, 'z', 1, 2.05, true);
    const gap = new THREE.Mesh(sheet(-doorW / 2, D / 2 - T, doorW / 2, D / 2 + 0.02, 0.006, 1), new THREE.MeshBasicMaterial({ color: '#120b07' }));
    at(gap);
    const mat = new THREE.Mesh(sheet(-0.62, D / 2 - 1.05, 0.62, D / 2 - 0.42, 0.012, 1), toon({ color: '#e7dcc2' }, 0.05));
    mat.receiveShadow = true;
    at(mat);

    // --- two benches of slats along the back wall, one above the other
    const wood: Part[] = [];
    const x0 = -W / 2 + T;
    const x1 = W / 2 - T;
    const zb = -D / 2;
    const bench = (za: number, zz: number, top: number, from: number) => {
      const n = 3;
      const step = (zz - za) / n;
      for (let i = 0; i < n; i++) wood.push(box(x1 - x0, 0.07, step - 0.035, i % 2 ? '#e8bd88' : '#e2b47d', (x0 + x1) / 2, top - 0.07, za + step * (i + 0.5)));
      // its front: boards with gaps, and the posts behind them
      const rows = Math.max(1, Math.round((top - from - 0.1) / 0.15));
      const h = (top - from - 0.09) / rows;
      for (let i = 0; i < rows; i++) wood.push(box(x1 - x0, h - 0.045, 0.05, i % 2 ? '#cf9a63' : '#c9935b', (x0 + x1) / 2, from + 0.02 + i * h, zz - 0.05));
      for (let i = 0; i <= 4; i++) wood.push(box(0.1, top - 0.07, 0.1, '#a9733f', x0 + 0.06 + ((x1 - x0 - 0.12) * i) / 4, 0, zz - 0.12));
    };
    bench(zb + 10 / TILE, zb + 38 / TILE, BENCH_HIGH, BENCH_LOW);
    bench(zb + 38 / TILE, zb + 66 / TILE, BENCH_LOW, 0);
    const dark = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.36, 0.02).translate(0, 0.19, zb + 66 / TILE - 0.14), new THREE.MeshBasicMaterial({ color: '#3a2213' }));
    at(dark);
    const dark2 = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.36, 0.02).translate(0, 0.66, zb + 38 / TILE - 0.14), new THREE.MeshBasicMaterial({ color: '#3a2213' }));
    at(dark2);

    // --- the stove: black iron, a fire behind its little window, hot stones on top, a rail round it
    const st = stoveSpot(s);
    const sx = (st.x - s.x) / TILE;
    const sz = (st.y - s.y) / TILE;
    const iron: Part[] = [
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => box(0.08, 0.1, 0.08, '#2c2c30', sx + a * 0.26, 0, sz + b * 0.24))),
      box(0.7, 0.56, 0.66, '#3b3b41', sx, 0.1, sz),
      box(0.76, 0.06, 0.72, '#4a4a51', sx, 0.64, sz),
      ...[-1, 1].map((a) => box(0.05, 0.2, 0.72, '#4a4a51', sx + a * 0.355, 0.7, sz)),
      ...[-1, 1].map((b) => box(0.76, 0.2, 0.05, '#4a4a51', sx, 0.7, sz + b * 0.335)),
      box(0.46, 0.36, 0.03, '#2a2a2e', sx, 0.18, sz + 0.335),
      cyl(0.095, 0.095, H - 0.62, '#45454c', sx + 0.16, 0.66, sz - 0.2, 10),
      cyl(0.125, 0.125, 0.06, '#5a5a63', sx + 0.16, 1.3, sz - 0.2, 10),
    ];
    const rail: Part[] = [];
    const q = 0.6;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rail.push(box(0.075, 0.62, 0.075, '#d9a56b', sx + a * q, 0, sz + b * q));
    for (const y of [0.3, 0.56]) {
      rail.push(box(q * 2, 0.07, 0.045, '#e2b47d', sx, y, sz - q), box(q * 2, 0.07, 0.045, '#e2b47d', sx, y, sz + q));
      rail.push(box(0.045, 0.07, q * 2, '#e2b47d', sx - q, y, sz), box(0.045, 0.07, q * 2, '#e2b47d', sx + q, y, sz));
    }
    const stones: Part[] = [];
    for (let i = 0; i < 19; i++) {
      const a = i * 2.4;
      const r = i < 12 ? 0.29 * Math.sqrt((i + 0.5) / 12) : 0.17 * Math.sqrt((i - 11.5) / 7);
      stones.push(blob(0.074 + rnd(i, 2) * 0.03, i % 3 ? '#8d8781' : '#77716c', sx + Math.cos(a) * r, (i < 12 ? 0.85 : 0.95) + rnd(i, 4) * 0.03, sz + Math.sin(a) * r, 0.8, 0));
    }
    this.hot = toon({ vertexColors: true, emissive: new THREE.Color('#ff5a1a'), emissiveIntensity: 0 }, 0.1);
    const stoneMesh = new THREE.Mesh(merge(stones), this.hot);
    stoneMesh.castShadow = true;
    at(stoneMesh);
    const embers = new THREE.Mesh(sheet(sx - 0.33, sz - 0.31, sx + 0.33, sz + 0.31, 0.845, 1), this.embers);
    at(embers);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.24).translate(sx, 0.36, sz + 0.353), this.fire);
    at(glow);
    const bars = new THREE.Mesh(merge([box(0.34, 0.02, 0.02, '#2a2a2e', sx, 0.35, sz + 0.358), box(0.02, 0.24, 0.02, '#2a2a2e', sx - 0.06, 0.24, sz + 0.358), box(0.02, 0.24, 0.02, '#2a2a2e', sx + 0.06, 0.24, sz + 0.358)]), vertexMat());
    at(bars);

    // --- firewood by the door, the bucket and its ladle, towels on the upper bench
    const fx = (12 - R.w / 2) / TILE;
    const fz = (124 - R.h / 2) / TILE;
    for (let row = 0, i = 0; row < 3; row++) {
      for (let k = 0; k < 5 - row; k++, i++) {
        const z = fz + 0.13 + row * 0.11 + k * 0.222;
        const y = 0.11 + row * 0.19;
        const tone = ['#8a5c38', '#7a5030', '#94643e'][i % 3];
        wood.push(pole([fx + 0.03, y, z], [fx + 0.76 + rnd(i) * 0.04, y, z], 0.108, tone, 8), pole([fx + 0.02, y, z], [fx + 0.025, y, z], 0.088, '#e6c696', 8), pole([fx + 0.8 + rnd(i) * 0.02, y, z], [fx + 0.812 + rnd(i) * 0.02, y, z], 0.088, '#e6c696', 8));
      }
    }
    const kx = (197 - R.w / 2) / TILE;
    const kz = (53 - R.h / 2) / TILE;
    const props: Part[] = [
      cyl(0.24, 0.2, 0.34, '#c58a50', kx, BENCH_LOW, kz, 14), cyl(0.235, 0.232, 0.035, '#6d6f74', kx, BENCH_LOW + 0.24, kz, 14), cyl(0.218, 0.214, 0.035, '#6d6f74', kx, BENCH_LOW + 0.07, kz, 14), cyl(0.2, 0.2, 0.012, '#8fd0ea', kx, BENCH_LOW + 0.335, kz, 14),
      pole([kx - 0.1, BENCH_LOW + 0.3, kz + 0.02], [kx - 0.46, BENCH_LOW + 0.62, kz + 0.12], 0.022, '#e2b47d', 6), cyl(0.08, 0.06, 0.07, '#d9a56b', kx - 0.06, BENCH_LOW + 0.3, kz, 10),
      box(0.62, 0.075, 0.42, '#f7f2e6', x0 + 0.52, BENCH_HIGH, zb + 24 / TILE), box(0.63, 0.02, 0.1, '#2a8f89', x0 + 0.52, BENCH_HIGH + 0.03, zb + 24 / TILE), box(0.58, 0.07, 0.4, '#2a8f89', x0 + 0.53, BENCH_HIGH + 0.075, zb + 24 / TILE), box(0.54, 0.065, 0.38, '#f7f2e6', x0 + 0.52, BENCH_HIGH + 0.145, zb + 24 / TILE),
    ];

    // --- on the back wall: a board to lean on, a small window, a thermometer, a birch whisk; a lantern on the left
    const hung = new THREE.Group();
    const onWall: Part[] = [];
    for (const y of [1.22, 1.44]) onWall.push(box(x1 - x0 - 0.3, 0.13, 0.05, '#e2b47d', 0, y, T / 2 + 0.05));
    for (const x of [-2.6, -0.9, 0.9, 2.6]) onWall.push(box(0.1, 0.42, 0.05, '#c9935b', x, 1.18, T / 2 + 0.02));
    const wx = -1.35;
    onWall.push(box(1.16, 0.09, 0.09, TRIM, wx, 1.72, T / 2 + 0.03), box(1.16, 0.09, 0.09, TRIM, wx, 2.28, T / 2 + 0.03), box(0.09, 0.6, 0.09, TRIM, wx - 0.55, 1.74, T / 2 + 0.03), box(0.09, 0.6, 0.09, TRIM, wx + 0.55, 1.74, T / 2 + 0.03), box(0.05, 0.54, 0.05, TRIM, wx, 1.76, T / 2 + 0.03));
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.52).translate(wx, 2.04, T / 2 + 0.02), this.pane);
    // the thermometer: a round dial, its hand well up
    const dial = (r: number, d: number, col: string, z: number) => {
      const c = new THREE.CylinderGeometry(r, r, d, 20).rotateX(Math.PI / 2).translate(1.35, 2.0, z);
      const p = c.toNonIndexed();
      p.deleteAttribute('uv');
      const n = p.attributes.position.count;
      const k = new THREE.Color(col);
      p.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [k.r, k.g, k.b]).flat()), 3));
      return p;
    };
    onWall.push(dial(0.21, 0.06, '#8b5a33', T / 2 + 0.03), dial(0.17, 0.02, '#fbf6e8', T / 2 + 0.065), boxAt(0.022, 0.14, 0.012, '#d2402f', 1.39, 2.045, T / 2 + 0.08, 0, 0, -0.75), dial(0.025, 0.015, '#3b2a1c', T / 2 + 0.085));
    // birch twigs tied at the handle, leaves down
    onWall.push(pole([2.35, 2.3, T / 2 + 0.06], [2.35, 2.05, T / 2 + 0.08], 0.028, '#c9a06b', 6), box(0.09, 0.05, 0.08, '#e9dcbc', 2.35, 2.06, T / 2 + 0.08));
    for (let i = 0; i < 9; i++) onWall.push(lump(0.09, 0.055, 0.05, i % 2 ? '#6fa53f' : '#5b8f36', 2.35 + (rnd(i, 1) - 0.5) * 0.26, 2.0 - rnd(i, 2) * 0.34, T / 2 + 0.09 + rnd(i, 3) * 0.04, 1, i));
    const wallMesh = new THREE.Mesh(merge(onWall), vertexMat());
    wallMesh.castShadow = true;
    hung.add(wallMesh, sky);
    back.g.add(hung);
    back.hung = hung;
    const lantern = new THREE.Group();
    const lz = 0.35;
    const lit: Part[] = [box(0.12, 0.04, 0.3, '#3b3b41', T / 2 + 0.05, 2.02, lz - 0.0), box(0.2, 0.05, 0.2, '#3b3b41', T / 2 + 0.2, 1.93, lz), box(0.2, 0.04, 0.2, '#3b3b41', T / 2 + 0.2, 1.6, lz), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => box(0.025, 0.3, 0.025, '#3b3b41', T / 2 + 0.2 + a * 0.08, 1.63, lz + b * 0.08)))];
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.27, 0.13).translate(T / 2 + 0.2, 1.78, lz), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
    lantern.add(new THREE.Mesh(merge(lit), vertexMat()), bulb);
    left.g.add(lantern);
    left.hung = lantern;
    g.userData.walls = walls;

    for (const parts of [wood, iron, rail, props]) {
      const m = new THREE.Mesh(merge(parts), vertexMat());
      m.castShadow = m.receiveShadow = true;
      at(m);
    }

    this.lamp = new THREE.PointLight(0xffb068, 2.6, W * 1.7, 1.1);
    this.lamp.position.set(cx + 0.5, floorY + 2.1, cz + 0.5);
    g.add(this.lamp);

    // --- steam: puffs off the stones, and a thin mist through the room
    for (let i = 0; i < 26; i++) {
      const near = i < 12;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: steam(), transparent: true, depthWrite: false, opacity: 0, color: '#fff4e6' }));
      sp.renderOrder = 6;
      this.puffs.push({ s: sp, t: rnd(i, 3) * 6, life: 0, x: 0, z: 0, dx: 0, dz: 0, big: 1, near });
      g.add(sp);
      this.launch(this.puffs[i], s, i, true);
    }
  }

  private launch(p: SaunaRoom['puffs'][number], s: Struct, i: number, first = false) {
    const lap = Math.floor(this.t * 7) + i;
    const st = stoveSpot(s);
    const R = WALK_IN.sauna;
    if (p.near) {
      p.x = st.x / TILE + (rnd(lap, 1) - 0.5) * 0.4;
      p.z = st.y / TILE + (rnd(lap, 2) - 0.5) * 0.3;
      p.dx = -0.12 - rnd(lap, 3) * 0.2;
      p.dz = (rnd(lap, 4) - 0.6) * 0.22;
      p.life = 2.6 + rnd(lap, 5) * 1.6;
      p.big = 0.8 + rnd(lap, 6) * 0.5;
    } else {
      p.x = (s.x + (rnd(lap, 1) - 0.5) * (R.w - 60)) / TILE;
      p.z = (s.y + (rnd(lap, 2) - 0.5) * (R.h - 50)) / TILE;
      p.dx = (rnd(lap, 3) - 0.5) * 0.12;
      p.dz = (rnd(lap, 4) - 0.5) * 0.1;
      p.life = 6 + rnd(lap, 5) * 4;
      p.big = 1.5 + rnd(lap, 6) * 1.1;
    }
    p.t = first ? rnd(i, 9) * p.life : 0;
    p.s.material.rotation = rnd(lap, 7) * 6.28;
  }

  underfoot(): string {
    return 'wood';
  }

  update(s: Struct, _time: number, dt: number, day: number) {
    this.t += dt;
    const on = !!s.powered;
    const flick = 0.5 + 0.5 * Math.sin(this.t * 7.3) * Math.sin(this.t * 3.1 + 1);
    // with power the stones glow and the steam is thick
    this.hot.emissiveIntensity = on ? 0.1 + 0.05 * flick : 0;
    if (on) this.embers.color.setRGB(1, 0.2 + 0.1 * flick, 0.03);
    else this.embers.color.setRGB(0.16, 0.05, 0.02);
    this.fire.color.setRGB(1, 0.42 + 0.22 * flick, 0.1 + 0.08 * flick);
    this.pane.color.setRGB(0.75, 0.89, 0.97).multiplyScalar(0.2 + 0.8 * day);
    this.lamp.intensity = 2.3 + (on ? 0.7 : 0) + 0.25 * flick;
    for (const [i, p] of this.puffs.entries()) {
      p.t += dt;
      if (p.t > p.life) this.launch(p, s, i);
      const a = p.t / p.life;
      p.s.position.set(p.x + p.dx * p.t, this.floorY + (p.near ? 1.05 + a * 1.5 : 0.7 + (i % 5) * 0.22 + a * 0.5), p.z + p.dz * p.t);
      p.s.scale.setScalar(p.big * (p.near ? 0.35 + a * 0.9 : 0.8 + a * 0.5));
      const shape = Math.sin(Math.min(1, a) * Math.PI);
      p.s.material.opacity = shape * (p.near ? (on ? 0.42 : 0.2) : on ? 0.13 : 0.055);
    }
  }

  dispose() {
    for (const p of this.puffs) p.s.material.dispose();
    this.keep.add(glint());
    disposeAll(this.group, this.keep);
  }
}

let steamTex: THREE.Texture | null = null;
/** One soft round puff. */
function steam(): THREE.Texture {
  steamTex ??= drawn(128, (c) => {
    for (const [x, y, r, a] of [[64, 66, 60, 0.6], [46, 56, 36, 0.45], [82, 60, 34, 0.45], [62, 84, 32, 0.4]]) {
      const q = c.createRadialGradient(x, y, 1, x, y, r);
      q.addColorStop(0, `rgba(255,255,255,${a})`);
      q.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = q;
      c.fillRect(0, 0, 128, 128);
    }
  });
  return steamTex;
}

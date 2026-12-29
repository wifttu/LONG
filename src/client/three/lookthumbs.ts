// Small still pictures for the wardrobe and the store: a choice of hair or
// mouth on the character, or one thing by itself (a hat, a scarf, a backpack,
// a set of clothes with nobody in it). Made one at a time between frames, so
// the screen never stalls, and kept between visits.

import * as THREE from 'three';
import { decodeLook } from '../../shared/data/looks';
import { FACES, HATS } from '../../shared/data/wardrobe';
import { makeChibiRig, toLook } from './chibi';
import { clothesOf, comingFor, faceOf, hatOf, neckOf, packOf } from './dress';
import { FACE_PAINT } from './facepaint';
import { animateRig } from './rig';
import { inkUniforms } from './toon';
import { wear } from './wear';

/** on the character: the hair from a little behind the side, the mouth or a cheek close up, the whole figure (and from behind); by itself: a thing worn */
export type ThumbView = 'hair' | 'mouth' | 'cheek' | 'body' | 'behind' | 'hat' | 'mask' | 'neck' | 'pack' | 'clothes';

const IDLE = { speed: 0, walk: 1.5, run: 3.5, sprint: 6 };
/** field of view, camera height, distance, look-at height, and how far the figure is turned */
const FRAME: Record<'hair' | 'mouth' | 'cheek' | 'body' | 'behind', [number, number, number, number, number]> = {
  hair: [21, 0.8, 1.9, 0.7, 0.85],
  mouth: [14, 0.66, 1.72, 0.625, 0.12],
  cheek: [14.5, 0.68, 1.72, 0.655, -0.3],
  body: [22, 0.66, 2.95, 0.52, 0.4],
  behind: [22, 0.66, 2.95, 0.52, Math.PI - 0.5],
};
/** a thing by itself: how far it is turned, from how high it is seen, and the least width its picture shows (so small things stay small) */
const ALONE: Record<'hat' | 'mask' | 'neck' | 'pack' | 'clothes', [number, number, number]> = {
  hat: [0.5, 0.22, 0.46],
  mask: [0.42, 0.06, 0.4],
  neck: [0.35, 0.24, 0.27],
  pack: [Math.PI - 0.5, 0.16, 0.34],
  clothes: [0.4, 0.12, 0.46],
};
/** things on the face that tell what they are only when they are turned more, or less (what sticks out in front; figures to read) */
const TURNED: Record<string, number> = { newyear: 0.1, toucan: 0.95 };
/** hats that reach lower behind than in front are seen from higher up: the edge behind would be a loose line under the front one */
const HIGHER: Record<string, number> = { towel: 0.46 };
/** small things in the mouth or under the nose: by themselves nobody can tell what they are, so they are shown on the face, turned this far */
const AT_MOUTH: Record<string, number> = {
  lolly: 0.5, bubblegum: 0.55, toast: 0.5, icepop: 0.5, sugarcane: 0.45, partyhorn: 0.75, pacifier: 0.5, tongue: 0.3, snot: 0.4, roseteeth: 0.35, grassblade: 0.5, fishbite: 0.3, fangs: 0.15,
};

/** finished pictures by look and view, kept between visits to the screen */
const thumbs = new Map<string, string>();
const THUMBS_KEPT = 420;

interface Job {
  key: string;
  code: string;
  view: ThumbView;
  done: (url: string) => void;
  /** its model has been waited for */
  waited?: boolean;
}

/** a face thing whose picture is taken on the face: it is painted on the skin and has no shape of its own, or it is a small thing in the mouth */
export const shownOnFace = (face: number) => {
  const id = FACES[face]?.id ?? '';
  return !!FACE_PAINT[id] || id in AT_MOUTH;
};

export class LookThumbs {
  private r: THREE.WebGLRenderer;
  private own: boolean;
  private size: number;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(20, 1, 0.05, 20);
  private jobs: Job[] = [];
  /** pictures waiting for their model to come; `turn` changes when they are not wanted any more */
  private coming = 0;
  private turn = 0;
  private rt: THREE.WebGLRenderTarget | null = null;
  private pix: { buf: Uint8Array; g: CanvasRenderingContext2D; img: ImageData } | null = null;

  /** r: a renderer to share; without one it makes its own (and throws when the browser cannot draw 3D). size: how many dots across a picture is */
  constructor(r?: THREE.WebGLRenderer, size = Math.round(84 * Math.min(2, window.devicePixelRatio || 1))) {
    this.own = !r;
    if (!r) {
      r = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
      r.setPixelRatio(1);
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.setClearColor(0x000000, 0);
    }
    this.r = r;
    this.size = size;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.5, 3, 2.5);
    this.scene.add(sun);
  }

  /** The picture of a look (or of one thing in it), when its turn comes; at once if it was made before. */
  want(code: string, view: ThumbView, done: (url: string) => void) {
    const key = view + code;
    const hit = thumbs.get(key);
    if (hit) return done(hit);
    this.jobs.push({ key, code, view, done });
  }

  /** Forget the pictures still waiting (another tab was opened). */
  cancel() {
    this.jobs.length = 0;
    this.coming = 0;
    this.turn++;
  }

  /** Make the next waiting picture; false when none is waiting. */
  step(): boolean {
    const job = this.jobs.shift();
    if (!job) return this.coming > 0;
    let url = thumbs.get(job.key) ?? '';
    const look = !url && !job.waited ? decodeLook(job.code) : null;
    const late = look && comingFor(look);
    if (late) {
      const turn = this.turn;
      this.coming++;
      void late.then(() => {
        if (turn !== this.turn) return;
        this.coming--;
        this.jobs.push({ ...job, waited: true });
      });
      return true;
    }
    if (!url) {
      try {
        url = this.make(job.code, job.view);
      } catch (err) {
        console.warn('wardrobe picture', err);
      }
      if (url) {
        thumbs.set(job.key, url);
        for (const k of thumbs.keys()) {
          if (thumbs.size <= THUMBS_KEPT) break;
          thumbs.delete(k);
        }
      }
    }
    job.done(url);
    return true;
  }

  dispose() {
    this.cancel();
    this.rt?.dispose();
    this.rt = null;
    if (this.own) {
      this.r.dispose();
      this.r.forceContextLoss();
    }
  }

  private make(code: string, view: ThumbView): string {
    if (view === 'hair' || view === 'mouth' || view === 'cheek' || view === 'body' || view === 'behind') {
      const rig = makeChibiRig(code, 1, 'low');
      const worn = wear(rig, '|', undefined, true);
      for (let i = 0; i < 8; i++) animateRig(rig, { ...IDLE, t: 0 }, 1 / 30);
      const [fov, cy, dist, ly, yaw] = FRAME[view];
      // (what is in the mouth sticks out to one side: the picture moves over to it)
      const held = view === 'cheek' ? (AT_MOUTH[FACES[decodeLook(code)?.face ?? 0].id] ?? 0) : 0, aside = Math.sin(held) * 0.19;
      rig.root.rotation.y = held || yaw;
      // room above for a tall hat, or a flag
      const more = view === 'body' || view === 'behind' ? Math.max(0, (worn.top ?? 0) - 0.95, (worn.over ?? 0) - 0.95) : 0;
      this.cam.fov = fov;
      this.cam.position.set(aside, cy + more * 0.5 - aside * 0.3, dist + more * 2.4);
      this.cam.lookAt(aside, ly + more * 0.5 - aside * 0.3, 0);
      const url = this.shoot(rig.root);
      for (const m of rig.mats) m.dispose();
      return url;
    }
    const p = decodeLook(code)!;
    const g =
      view === 'hat' ? hatOf(p.hat, p.hatColor)
      : view === 'mask' ? faceOf(p.face, p.faceColor, toLook(code).hairColor)
      : view === 'neck' ? neckOf(p.neck, p.neckColor)
      : view === 'pack' ? packOf(p.pack, p.packColor)
      : clothesOf(code);
    if (!g) return '';
    const [yaw, high, least] = ALONE[view];
    const up = (view === 'hat' && HIGHER[HATS[p.hat].id]) || high;
    g.rotation.y = (view === 'mask' && TURNED[FACES[p.face].id]) || yaw;
    // (what flies far about the figure is drawn close together: Hat.gather)
    g.traverse((o) => o.userData.gather && new THREE.Matrix4().fromArray(o.userData.gather as number[]).decompose(o.position, o.quaternion, o.scale));
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g, true);
    if (box.isEmpty()) return '';
    const mid = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(least, size.x * 1.08, (size.y + size.z * up) * 1.08);
    this.cam.fov = 18;
    const dist = span / 2 / Math.tan((this.cam.fov * Math.PI) / 360) + size.z * 0.35;
    this.cam.position.set(mid.x, mid.y + dist * up, mid.z + dist);
    this.cam.lookAt(mid);
    const url = this.shoot(g);
    // clothes are made for their picture only; the rest is kept and shared (dress.ts)
    if (view === 'clothes') g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    return url;
  }

  private shoot(o: THREE.Object3D): string {
    const size = this.size;
    if (!this.rt || !this.pix) {
      this.rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
      this.rt.texture.colorSpace = THREE.SRGBColorSpace;
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const g = cv.getContext('2d')!;
      this.pix = { buf: new Uint8Array(size * size * 4), g, img: g.createImageData(size, size) };
    }
    const cam = this.cam;
    cam.aspect = 1;
    cam.updateProjectionMatrix();
    this.scene.add(o);
    o.updateMatrixWorld(true);
    const { buf, g, img } = this.pix;
    try {
      inked(size, size, size / 110, () => {
        this.r.setRenderTarget(this.rt);
        this.r.clear();
        this.r.render(this.scene, cam);
        this.r.readRenderTargetPixels(this.rt!, 0, 0, size, size, buf);
        this.r.setRenderTarget(null);
      });
    } finally {
      this.scene.remove(o);
    }
    // the picture comes out upside down
    const row = size * 4;
    for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * row, (size - y) * row), y * row);
    g.putImageData(img, 0, 0);
    return g.canvas.toDataURL('image/png');
  }
}

/** The character ink is sized for one screen at a time; set it for this picture and put it back after. */
export function inked(w: number, h: number, px: number, fn: () => void) {
  const res = inkUniforms.uInkRes.value.clone();
  const old = inkUniforms.uInkPx.value;
  inkUniforms.uInkRes.value.set(w, h);
  inkUniforms.uInkPx.value = px;
  try {
    fn();
  } finally {
    inkUniforms.uInkRes.value.copy(res);
    inkUniforms.uInkPx.value = old;
  }
}

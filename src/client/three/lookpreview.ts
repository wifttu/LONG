// The character on the customize screen (on the title, before any game runs):
// a WebGL canvas of its own that keeps drawing a slow idle, turns when dragged
// and leans in to the face while face parts are being chosen; and small still
// pictures of the choices (the same character with one part changed), made one
// at a time between frames so the screen never stalls.

import * as THREE from 'three';
import { isLookCode } from '../../shared/data/looks';
import { chibiReady, makeChibiRig, warmChibi } from './chibi';
import { loadOneModel } from './models';
import { animateRig, makeRig, type Rig } from './rig';
import { inkUniforms } from './toon';

export type Focus = 'head' | 'body';
/** the small pictures: the hair from a little behind the side, the face from the front, or the whole figure */
export type ThumbView = 'hair' | 'face' | 'body';

const IDLE = { speed: 0, walk: 1.5, run: 3.5, sprint: 6 };
/** camera height, distance and look-at height for the whole figure and the face */
const FRAME: Record<Focus, [number, number, number]> = { body: [0.7, 2.6, 0.49], head: [0.8, 1.95, 0.69] };
/** the same for the small pictures: field of view, camera height, distance, look-at height, and how far the figure is turned */
const THUMB_FRAME: Record<ThumbView, [number, number, number, number, number]> = {
  hair: [21, 0.8, 1.9, 0.7, 0.85],
  face: [20, 0.74, 1.72, 0.68, 0.2],
  body: [22, 0.6, 2.65, 0.48, 0.4],
};

/** finished pictures by look and view, kept between visits to the screen */
const thumbs = new Map<string, string>();
const THUMBS_KEPT = 160;

interface Job {
  key: string;
  code: string;
  view: ThumbView;
  done: (url: string) => void;
}

export class LookPreview {
  readonly canvas: HTMLCanvasElement;
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
  private thumbCam = new THREE.PerspectiveCamera(20, 1, 0.05, 20);
  private spot: THREE.Mesh;
  private rig: Rig | null = null;
  private skin = '';
  /** setLook calls, so a slow store-skin download never wins over a later pick */
  private seq = 0;
  /** looks likely to be picked next (the other choices on the open tab), made ahead between frames */
  private warm: string[] = [];
  /** a little bounce when one look gives way to another (0..1, 1: done) */
  private pop = 1;
  private yaw = 0.35;
  /** turning speed left from a flick (radians a second) */
  private spin = 0;
  /** an angle to ease round to (facing the camera for the face parts) */
  private turnTo: number | null = null;
  private drag: { x: number; id: number } | null = null;
  private focus: Focus = 'body';
  /** 0 = whole figure … 1 = face, eased */
  private zoom = 0;
  private t = 0;
  private last = 0;
  private raf = 0;
  private dead = false;
  /** when the canvas left the page (it lets itself go soon after) */
  private gone = 0;
  /** nothing is drawn while true (the store is open over it) */
  paused = false;
  private jobs: Job[] = [];
  private thumbSize: number;
  private rt: THREE.WebGLRenderTarget | null = null;
  private pix: { buf: Uint8Array; g: CanvasRenderingContext2D; img: ImageData } | null = null;

  /** Throws when the browser cannot draw 3D. */
  constructor() {
    const canvas = document.createElement('canvas');
    canvas.className = 'cz-canvas';
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.r.setPixelRatio(1);
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.setClearColor(0x000000, 0);
    this.thumbSize = Math.round(84 * Math.min(2, window.devicePixelRatio || 1));
    // the same light as the equipment window's figure
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.5, 3, 2.5);
    this.scene.add(sun);
    // a soft round shadow to stand on
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
    this.spot.position.y = 0.002;
    this.scene.add(this.spot);

    // drag sideways to turn it; let go and it eases to a stop
    canvas.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, id: e.pointerId };
      this.spin = 0;
      this.turnTo = null;
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.x;
      this.drag.x = e.clientX;
      this.yaw += dx * 0.012;
      this.spin = dx * 0.012 * 60;
    });
    const up = (e: PointerEvent) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Show a look code or a store skin; false if a store skin could not be loaded. */
  async setLook(skin: string): Promise<boolean> {
    if (this.dead) return false;
    const seq = ++this.seq;
    if (skin === this.skin) return true;
    if (isLookCode(skin)) {
      // straight to the fine shape (made ahead for the choices on show): one change, not a plain one and then the fine one
      this.show(skin, makeChibiRig(skin, 1, 'high'));
      return true;
    }
    const ok = await loadOneModel(skin).catch(() => false);
    if (this.dead || seq !== this.seq) return ok;
    const rig = ok ? makeRig(skin, 1, 0, true) : null;
    if (!rig) return false;
    this.show(skin, rig);
    return true;
  }

  private show(skin: string, rig: Rig) {
    if (this.rig) {
      this.scene.remove(this.rig.root);
      for (const m of this.rig.mats) m.dispose();
      this.pop = 0;
    }
    // settle into the idle pose before it first shows, so the swap does not jump
    for (let i = 0; i < 8; i++) animateRig(rig, { ...IDLE, t: this.t }, 1 / 30);
    rig.root.rotation.y = this.yaw;
    this.rig = rig;
    this.skin = skin;
    this.scene.add(rig.root);
  }

  /** The whole figure, or close to the face; `turn`: an angle to ease round to (the face or the back of the hair). */
  setFocus(f: Focus, turn: number | null = null) {
    this.focus = f;
    if (turn !== null) {
      const d = turn - this.yaw;
      this.turnTo = this.yaw + ((((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      this.spin = 0;
    }
  }

  /** A picture of a look (its hair, its face, or all of it), when its turn comes; cached. */
  thumb(code: string, view: ThumbView, done: (url: string) => void) {
    const key = view + code;
    const hit = thumbs.get(key);
    if (hit) return done(hit);
    this.jobs.push({ key, code, view, done });
  }

  /** Forget the pictures still waiting (another tab was opened). */
  cancelThumbs() {
    this.jobs.length = 0;
  }

  /** Make these looks ahead, one between frames, so picking one shows it at once. */
  prewarm(codes: string[]) {
    this.warm = codes.filter((c) => isLookCode(c) && !chibiReady(c, 'high'));
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.jobs.length = 0;
    this.warm.length = 0;
    if (this.rig) for (const m of this.rig.mats) m.dispose();
    this.rig = null;
    this.rt?.dispose();
    this.spot.geometry.dispose();
    (this.spot.material as THREE.Material).dispose();
    this.r.dispose();
    this.r.forceContextLoss();
  }

  private tick = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    if (!this.canvas.isConnected) {
      this.gone ||= now;
      if (now - this.gone > 2000) this.dispose();
      return;
    }
    this.gone = 0;
    if (document.hidden || this.paused) {
      this.last = 0;
      return;
    }
    // one picture of a choice a frame; when none is waiting, a look made ahead
    const job = this.jobs.shift();
    if (job) this.runJob(job);
    else {
      const code = this.warm.shift();
      if (code) {
        try {
          warmChibi(code, 'high');
        } catch (err) {
          console.warn('customize prewarm', err);
        }
      }
    }
    // about 30 pictures a second is plenty for a figure standing still
    if (now - this.last < 33) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 30;
    this.last = now;
    this.t += dt;
    try {
      this.draw(dt);
    } catch (err) {
      console.warn('customize preview', err);
    }
  };

  private draw(dt: number) {
    const rig = this.rig;
    const box = this.canvas.getBoundingClientRect();
    if (!rig || box.width < 4 || box.height < 4) return;
    const pr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(box.width * pr);
    const h = Math.round(box.height * pr);
    if (this.canvas.width !== w || this.canvas.height !== h) this.r.setSize(w, h, false);
    if (!this.drag) {
      if (this.turnTo !== null) {
        const d = this.turnTo - this.yaw;
        this.yaw += d * Math.min(1, dt * 6);
        if (Math.abs(d) < 0.005) this.turnTo = null;
      } else {
        this.yaw += this.spin * dt;
        this.spin *= Math.pow(0.04, dt);
      }
    }
    rig.root.rotation.y = this.yaw;
    animateRig(rig, { ...IDLE, t: this.t }, dt);
    // the new look springs up a little and settles (keeping its volume: taller is thinner)
    if (this.pop < 1) {
      this.pop = Math.min(1, this.pop + dt / 0.32);
      const up = 1 + 0.07 * Math.sin(this.pop * Math.PI * 2) * (1 - this.pop);
      rig.root.scale.set(1 / Math.sqrt(up), up, 1 / Math.sqrt(up));
    } else rig.root.scale.setScalar(1);
    this.zoom += ((this.focus === 'head' ? 1 : 0) - this.zoom) * Math.min(1, dt * 5);
    const k = this.zoom * this.zoom * (3 - 2 * this.zoom);
    const a = FRAME.body;
    const b = FRAME.head;
    const cam = this.cam;
    cam.aspect = w / h;
    // a narrow box moves back so the figure still fits across
    const dist = a[1] * Math.max(1, 0.62 / cam.aspect) * (1 - k) + b[1] * Math.max(1, 0.75 / cam.aspect) * k;
    cam.position.set(0, a[0] + (b[0] - a[0]) * k, dist);
    cam.lookAt(0, a[2] + (b[2] - a[2]) * k, 0);
    cam.updateProjectionMatrix();
    rig.root.updateMatrixWorld(true);
    this.spot.visible = true;
    this.inked(w, h, 1.5 * pr, () => {
      this.r.setRenderTarget(null);
      this.r.render(this.scene, cam);
    });
  }

  /** The character ink is sized for one screen at a time; set it for this picture and put it back after. */
  private inked(w: number, h: number, px: number, fn: () => void) {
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

  private runJob(job: Job) {
    let url = thumbs.get(job.key) ?? '';
    if (!url) {
      try {
        url = this.makeThumb(job.code, job.view);
      } catch (err) {
        console.warn('customize picture', err);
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
  }

  private makeThumb(code: string, view: ThumbView): string {
    const size = this.thumbSize;
    if (!this.rt || !this.pix) {
      this.rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
      this.rt.texture.colorSpace = THREE.SRGBColorSpace;
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const g = cv.getContext('2d')!;
      this.pix = { buf: new Uint8Array(size * size * 4), g, img: g.createImageData(size, size) };
    }
    const rig = makeChibiRig(code, 1, 'low');
    for (let i = 0; i < 8; i++) animateRig(rig, { ...IDLE, t: 0 }, 1 / 30);
    const [fov, cy, dist, ly, yaw] = THUMB_FRAME[view];
    rig.root.rotation.y = yaw;
    rig.root.updateMatrixWorld(true);
    const cam = this.thumbCam;
    cam.fov = fov;
    cam.aspect = 1;
    cam.position.set(0, cy, dist);
    cam.lookAt(0, ly, 0);
    cam.updateProjectionMatrix();
    const main = this.rig?.root;
    if (main) main.visible = false;
    this.spot.visible = view === 'body';
    this.scene.add(rig.root);
    const { buf, g, img } = this.pix;
    try {
      this.inked(size, size, size / 110, () => {
        this.r.setRenderTarget(this.rt);
        this.r.clear();
        this.r.render(this.scene, cam);
        this.r.readRenderTargetPixels(this.rt!, 0, 0, size, size, buf);
        this.r.setRenderTarget(null);
      });
    } finally {
      this.scene.remove(rig.root);
      if (main) main.visible = true;
      this.spot.visible = true;
      for (const m of rig.mats) m.dispose();
    }
    // the picture comes out upside down
    const row = size * 4;
    for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * row, (size - y) * row), y * row);
    g.putImageData(img, 0, 0);
    return g.canvas.toDataURL('image/png');
  }
}

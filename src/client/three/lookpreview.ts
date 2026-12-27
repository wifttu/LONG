// The character in the wardrobe (on the title, before any game runs): a WebGL
// canvas of its own that keeps drawing a slow idle in a small wooden dressing
// room, turns when dragged and leans in to the face while things for the head
// are being chosen; and the small pictures of the choices (lookthumbs.ts).

import * as THREE from 'three';
import { decodeLook, isLookCode } from '../../shared/data/looks';
import { chibiReady, makeChibiRig, warmChibi } from './chibi';
import { comingFor } from './dress';
import { inked, LookThumbs, type ThumbView } from './lookthumbs';
import { loadOneModel } from './models';
import { animateRig, makeRig, type Rig } from './rig';
import { wear } from './wear';

export type { ThumbView } from './lookthumbs';
export type Focus = 'head' | 'chest' | 'body';

const IDLE = { speed: 0, walk: 1.5, run: 3.5, sprint: 6 };
/** camera height, distance and look-at height for the whole figure, the shoulders and the face */
const FRAME: Record<Focus, [number, number, number]> = { body: [0.72, 2.7, 0.465], chest: [0.72, 2.05, 0.5], head: [0.84, 1.95, 0.67] };

export class LookPreview {
  readonly canvas: HTMLCanvasElement;
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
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
  /** where the camera is now: height, distance, look-at height, eased to the frame wanted */
  private at: [number, number, number] = [...FRAME.body];
  /** how high the worn hat reaches over a bare head (the camera moves back for it) */
  private tall = 0;
  private t = 0;
  private last = 0;
  private raf = 0;
  private dead = false;
  /** when the canvas left the page (it lets itself go soon after) */
  private gone = 0;
  /** nothing is drawn while true (the store is open over it) */
  paused = false;
  private thumbs: LookThumbs;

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
    this.thumbs = new LookThumbs(this.r);
    // the same light as the equipment window's figure
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.5, 3, 2.5);
    this.scene.add(sun);
    // a soft round shadow to stand on
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
    this.spot.position.y = 0.006;
    this.scene.add(this.spot, dressingRoom());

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
      // (clothes, a hat or a backpack that are models of their own come with it, once they are here)
      const late = comingFor(decodeLook(skin)!);
      if (late) {
        await late;
        if (this.dead || seq !== this.seq) return true;
      }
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
    // hats, glasses, scarves and backpacks picked in the wardrobe
    const { top = 0, over = 0 } = wear(rig, '|');
    this.tall = Math.max(0, top - 0.94, over - 0.94);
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

  /** Turn right round, to see the back or the front again. */
  turnRound() {
    this.turnTo = (this.turnTo ?? this.yaw) + Math.PI;
    this.spin = 0;
  }

  /** A picture of a look or of one thing in it, when its turn comes; cached. */
  thumb(code: string, view: ThumbView, done: (url: string) => void) {
    this.thumbs.want(code, view, done);
  }

  /** Forget the pictures still waiting (another tab was opened). */
  cancelThumbs() {
    this.thumbs.cancel();
  }

  /** Make these looks ahead, one between frames, so picking one shows it at once. */
  prewarm(codes: string[]) {
    this.warm = codes.filter((c) => isLookCode(c) && !chibiReady(c, 'high'));
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.thumbs.dispose();
    this.warm.length = 0;
    if (this.rig) for (const m of this.rig.mats) m.dispose();
    this.rig = null;
    this.spot.geometry.dispose();
    (this.spot.material as THREE.Material).dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      const mat = m.material as THREE.MeshBasicMaterial | undefined;
      if (m.isMesh && mat?.map && (mat as THREE.Material).type === 'MeshBasicMaterial') mat.map.dispose();
    });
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
    if (!this.thumbs.step()) {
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
    const cam = this.cam;
    cam.aspect = w / h;
    // a narrow box moves back so the figure still fits across; a tall hat moves it back and up
    const [fh, fd, fl] = FRAME[this.focus];
    const wide = this.focus === 'body' ? 0.68 : 0.78;
    const want = [fh + this.tall * 0.5, (fd + this.tall * 1.9) * Math.max(1, wide / cam.aspect), fl + this.tall * 0.42];
    const k = Math.min(1, dt * 5);
    for (let i = 0; i < 3; i++) this.at[i] += (want[i] - this.at[i]) * k;
    cam.position.set(0, this.at[0], this.at[1]);
    cam.lookAt(0, this.at[2], 0);
    cam.updateProjectionMatrix();
    rig.root.updateMatrixWorld(true);
    inked(w, h, 1.5 * pr, () => {
      this.r.setRenderTarget(null);
      this.r.render(this.scene, cam);
    });
  }
}

/** The room the character stands in: a plank wall, a wooden floor and a round rug. */
function dressingRoom(): THREE.Group {
  const room = new THREE.Group();
  const cloth = (w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    paint(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return new THREE.MeshBasicMaterial({ map: t });
  };
  const WALL = 512;
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 4),
    cloth(WALL, WALL, (g) => {
      // pale upright planks, a little different from one another
      const n = 16;
      for (let i = 0; i < n; i++) {
        g.fillStyle = ['#fbeccb', '#f8e6c0', '#fdf0d3', '#f9e9c6'][(i * 7) % 4];
        g.fillRect((i * WALL) / n, 0, WALL / n + 1, WALL);
        g.fillStyle = 'rgba(190, 146, 92, 0.42)';
        g.fillRect((i * WALL) / n, 0, 2, WALL);
        g.fillStyle = 'rgba(255, 255, 255, 0.5)';
        g.fillRect((i * WALL) / n + 2, 0, 1.5, WALL);
      }
      // brighter behind the character
      const l = g.createRadialGradient(256, 250, 20, 256, 250, 190);
      l.addColorStop(0, 'rgba(255, 253, 245, 0.95)');
      l.addColorStop(1, 'rgba(255, 253, 245, 0)');
      g.fillStyle = l;
      g.fillRect(0, 0, WALL, WALL);
    }),
  );
  wall.position.set(0, 0.6, -0.95);
  const board = new THREE.Mesh(new THREE.BoxGeometry(4, 0.11, 0.03), new THREE.MeshBasicMaterial({ color: '#d9ab6c' }));
  board.position.set(0, 0.055, -0.93);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(4, 0.018, 0.04), new THREE.MeshBasicMaterial({ color: '#edc88e' }));
  lip.position.set(0, 0.115, -0.93);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 3).rotateX(-Math.PI / 2),
    cloth(512, 384, (g) => {
      const n = 13;
      for (let j = 0; j < n; j++) {
        g.fillStyle = ['#d8a565', '#cf9a5a', '#dcab6e'][(j * 5) % 3];
        g.fillRect(0, (j * 384) / n, 512, 384 / n + 1);
        g.fillStyle = 'rgba(120, 74, 36, 0.45)';
        g.fillRect(0, (j * 384) / n, 512, 1.6);
        for (let i = 0; i < 3; i++) g.fillRect(((i * 190 + j * 83) % 512), (j * 384) / n, 1.6, 384 / n);
      }
    }),
  );
  floor.position.set(0, 0, 0.55);
  room.add(wall, board, lip, floor);
  const ring = (r0: number, r1: number, color: string, y: number) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
    m.position.y = y;
    room.add(m);
  };
  ring(0, 0.62, '#1f8f88', 0.002);
  ring(0.5, 0.545, '#fbefd3', 0.003);
  ring(0, 0.44, '#2aa39b', 0.0025);
  return room;
}

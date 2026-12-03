// Touch joysticks (left: move, right: aim/attack) plus keyboard and mouse.

import { settings } from './settings';

export interface ControlState {
  mx: number;
  my: number;
  run: boolean;
  ax: number;
  ay: number;
  fire: boolean;
}

class Controls {
  private move = { x: 0, y: 0 };
  private aim = { x: 1, y: 0 };
  private fireTouch = false;
  private fireMouse = false;
  private tapFireUntil = 0;
  private keys = new Set<string>();
  enabled = true;
  private lastAim = { x: 1, y: 0 };
  onKey: (key: string) => void = () => {};
  /** Screen-to-ground stretch of the vertical axis (tilted 3D camera). */
  aimYScale = 1;
  /** third-person mode: the view handles camera drag and taps; aim comes from the camera */
  tps = false;
  private fireHold = false;
  /** Is the attack button (or key, or mouse) held right now? */
  firing(): boolean {
    return this.enabled && (this.fireTouch || this.fireMouse || this.fireHold || this.keys.has('KeyF'));
  }
  setFireHold(on: boolean) {
    this.fireHold = on;
  }
  tapFire() {
    this.tapFireUntil = performance.now() + 140;
  }

  attach(root: HTMLElement, canvasHost: HTMLElement) {
    this.stick(root.querySelector('#stick-move') as HTMLElement, (x, y, active) => {
      this.move.x = x;
      this.move.y = y;
      if (!active) this.move.x = this.move.y = 0;
    });
    this.stick(root.querySelector('#stick-aim') as HTMLElement, (x, y, active, tapped) => {
      const len = Math.hypot(x, y);
      if (len > 0.25) {
        this.aim.x = x / len;
        this.aim.y = y / len;
        this.lastAim = { ...this.aim };
      }
      this.fireTouch = active && len > 0.35;
      if (tapped) this.tapFireUntil = performance.now() + 120;
    });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      this.keys.add(e.code);
      this.onKey(e.code);
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.fireMouse = false;
    });
    canvasHost.addEventListener('mousemove', (e) => {
      if (this.tps) return;
      const r = canvasHost.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = (e.clientY - (r.top + r.height / 2 - 20)) * this.aimYScale;
      const l = Math.hypot(dx, dy) || 1;
      this.aim.x = dx / l;
      this.aim.y = dy / l;
      this.lastAim = { ...this.aim };
    });
    canvasHost.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.tps) this.fireMouse = true;
    });
    window.addEventListener('mouseup', () => (this.fireMouse = false));
    canvasHost.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Floating joystick inside a zone element. */
  private stick(zone: HTMLElement, cb: (x: number, y: number, active: boolean, tapped?: boolean) => void) {
    if (!zone) return;
    const base = zone.querySelector('.stick-base') as HTMLElement;
    const knob = zone.querySelector('.stick-knob') as HTMLElement;
    let id: number | null = null;
    let cx = 0;
    let cy = 0;
    let startT = 0;
    let maxLen = 0;
    let R = 52;
    const home = () => {
      base.style.left = '';
      base.style.top = '';
      base.classList.remove('active');
      knob.style.transform = 'translate(-50%,-50%)';
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const r = zone.getBoundingClientRect();
      cx = e.clientX;
      cy = e.clientY;
      base.style.left = cx - r.left + 'px';
      base.style.top = cy - r.top + 'px';
      base.classList.add('active');
      startT = performance.now();
      maxLen = 0;
      R = 52 * settings.stickScale;
      cb(0, 0, true);
      e.preventDefault();
    });
    const moveH = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const l = Math.hypot(dx, dy);
      if (l > R) {
        dx = (dx / l) * R;
        dy = (dy / l) * R;
      }
      maxLen = Math.max(maxLen, l);
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      cb(dx / R, dy / R, true);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      const tapped = performance.now() - startT < 260 && maxLen < 14;
      home();
      cb(0, 0, false, tapped);
    };
    zone.addEventListener('pointermove', moveH);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
  }

  read(): ControlState {
    let mx = this.move.x;
    let my = this.move.y;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const run = k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.move.x, this.move.y) > 0.92;
    const fire = this.enabled && (this.fireTouch || this.fireMouse || this.fireHold || performance.now() < this.tapFireUntil || k.has('KeyF'));
    let ax = this.aim.x;
    let ay = this.aim.y;
    // when not aiming explicitly, aim where we walk
    if (!this.fireTouch && !this.fireMouse && (mx || my) && !matchMedia('(pointer:fine)').matches) {
      const l = Math.hypot(mx, my);
      ax = mx / l;
      ay = my / l;
      this.lastAim = { x: ax, y: ay };
    }
    if (!this.enabled) return { mx: 0, my: 0, run: false, ax, ay, fire: false };
    return { mx, my, run, ax: ax || this.lastAim.x, ay: ay || this.lastAim.y, fire };
  }
}

export const controls = new Controls();

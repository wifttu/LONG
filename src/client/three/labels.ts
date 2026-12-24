// DOM labels pinned to 3D positions: names, chat bubbles, emotes, health
// bars and floating numbers. Crisp Korean text on every phone.

import * as THREE from 'three';

export interface Label {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  visible: boolean;
  kind: string;
  /** part of the outside world: hidden while the viewer is in a room */
  outdoor?: boolean;
  /** names and world text kept from overlapping: where two meet, the higher number
   * (then the one further up the screen) moves up */
  avoid?: number;
  /** measured size (px), for `avoid` labels */
  w?: number;
  h?: number;
}

/** Labels that must not cover each other, by kind: lower numbers keep their place. */
const AVOID: Record<string, number> = {
  name: 0,
  'name npc': 0,
  'name owner': 0,
  'sign-text': 0,
  'gate-text': 0,
  'crate-label': 0,
  town: 1,
  qmark: 2,
  // the HP bar of a thing being hit (a tall tree's sat over the top buttons)
  'hpbar obj': 3,
};

type Box = { x0: number; x1: number; y0: number; y1: number };

/** The HUD drawn over the top of the screen: names and marks under it are moved down clear of it. */
const HUD_TOP = '.side-btns .round, .hud-left .chip, #minimap, #hud-clock';

export class LabelLayer {
  root: HTMLDivElement;
  private labels = new Set<Label>();
  private v = new THREE.Vector3();
  /** the top HUD's boxes in this layer's pixels, read again every half second */
  private hud: Box[] = [];
  private hudAt = -1e9;
  /** labels further than this from the camera are hidden (squared units) */
  maxDist2 = 22 * 22;
  /** the viewer is inside a tent or house: outdoor labels stay hidden */
  indoor = false;

  constructor(host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'labels3d';
    host.appendChild(this.root);
  }

  add(kind: string, html = ''): Label {
    const el = document.createElement('div');
    el.className = 'l3d ' + kind;
    if (html) el.innerHTML = html;
    // it shows once the next frame has put it in its place (until then it would lie in the screen's corner)
    el.style.display = 'none';
    this.root.appendChild(el);
    const l: Label = { el, pos: new THREE.Vector3(), visible: true, kind, avoid: AVOID[kind] };
    this.labels.add(l);
    return l;
  }
  /** Change a label's text; its size is measured again for the overlap check. */
  setHtml(l: Label, html: string) {
    if (l.el.innerHTML === html) return;
    l.el.innerHTML = html;
    l.w = 0;
  }

  remove(l: Label | null | undefined) {
    if (!l) return;
    l.el.remove();
    this.labels.delete(l);
  }

  /** A number or short text that floats up and fades. */
  float(pos: THREE.Vector3, text: string, cls: string) {
    const l = this.add('float ' + cls);
    l.el.textContent = text;
    l.pos.copy(pos);
    setTimeout(() => this.remove(l), 900);
  }

  private readHud() {
    const now = performance.now();
    if (now - this.hudAt < 500) return;
    this.hudAt = now;
    const base = this.root.getBoundingClientRect();
    this.hud = [];
    document.querySelectorAll(HUD_TOP).forEach((e) => {
      const r = e.getBoundingClientRect();
      // hidden ones, and anything below the top band
      if (!r.width || !r.height || r.top - base.top > base.height * 0.4) return;
      this.hud.push({ x0: r.left - base.left - 2, x1: r.right - base.left + 2, y0: r.top - base.top - 2, y1: r.bottom - base.top + 2 });
    });
  }

  update(camera: THREE.Camera, w: number, h: number) {
    this.readHud();
    const fixed: { l: Label; x: number; y: number }[] = [];
    for (const l of this.labels) {
      if (!l.visible || (this.indoor && l.outdoor)) {
        if (l.el.style.display !== 'none') l.el.style.display = 'none';
        continue;
      }
      const far = camera.position.distanceToSquared(l.pos) > this.maxDist2;
      this.v.copy(l.pos).project(camera);
      if (far || this.v.z > 1 || this.v.x < -1.2 || this.v.x > 1.2 || this.v.y < -1.2 || this.v.y > 1.2) {
        l.el.style.display = 'none';
        continue;
      }
      l.el.style.display = '';
      const x = (this.v.x * 0.5 + 0.5) * w;
      const y = (-this.v.y * 0.5 + 0.5) * h;
      if (l.avoid !== undefined) {
        fixed.push({ l, x, y });
        continue;
      }
      l.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
    this.spread(fixed);
  }

  /** Names, town names, signs and gate notes: one that would cover another moves up above it,
   * and one behind the top HUD (its buttons, the money and the minimap) moves down below it. */
  private spread(list: { l: Label; x: number; y: number }[]) {
    list.sort((a, b) => a.l.avoid! - b.l.avoid! || b.y - a.y);
    const placed: Box[] = [];
    for (const it of list) {
      const l = it.l;
      if (!l.w) {
        l.w = l.el.offsetWidth;
        l.h = l.el.offsetHeight;
      }
      const hw = l.w / 2 + 4;
      const over = (boxes: Box[], y: number) => boxes.find((r) => it.x - hw < r.x1 && it.x + hw > r.x0 && y - l.h! < r.y1 && y > r.y0);
      let y = it.y;
      // several passes: moving up past one label can meet the next (a row of machines)
      for (let k = 0; k < 8; k++) {
        const hit = over(placed, y);
        if (!hit) break;
        y = hit.y0 - 3;
      }
      if (over(this.hud, y)) {
        for (let k = 0; k < 8; k++) {
          const hit = over(this.hud, y) ?? over(placed, y);
          if (!hit) break;
          y = hit.y1 + l.h! + 3;
        }
      }
      placed.push({ x0: it.x - hw, x1: it.x + hw, y0: y - l.h!, y1: y });
      l.el.style.transform = `translate3d(${it.x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }
}

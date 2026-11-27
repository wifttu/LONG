// Procedural textures drawn on canvases at boot: terrain tiles, trees,
// plants, rocks, structures, crates and effects. Characters come from the
// Higgsfield-generated PNGs in public/assets/chars.

import Phaser from 'phaser';
import { TILE } from '../shared/constants';
import { ITEMS } from '../shared/data/items';
import { TILE_COUNT, T } from '../shared/world/mapgen';
import { mulberry32 } from '../shared/rng';

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

const BASE: Record<number, string> = {
  [T.DEEP]: '#1f5683', [T.WATER]: '#3c93d2', [T.SAND]: '#ead6a0', [T.GRASS]: '#88be4f', [T.FOREST]: '#609b3d',
  [T.SNOW]: '#eef4f8', [T.AUTUMN]: '#d9994c', [T.SWAMP]: '#6f8049', [T.ROCK]: '#a39e91', [T.CLIFF]: '#5e5851',
  [T.ROAD]: '#c6a675', [T.FLOOR]: '#ab7a4b', [T.CONCRETE]: '#9ca6ac', [T.CAVE]: '#4d443a', [T.ICE]: '#d2ebf7',
  [T.PLANK]: '#946130', [T.WALL]: '#6b5545', [T.SWAMP_WATER]: '#536e4a', [T.ARENA]: '#cbb07a',
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

/** 16 variants per tile type, laid out one row per type. */
export function tilesetCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(16 * TILE, TILE_COUNT * TILE);
  for (let t = 0; t < TILE_COUNT; t++) {
    for (let v = 0; v < 16; v++) {
      const ox = v * TILE;
      const oy = t * TILE;
      const rnd = mulberry32(t * 97 + v * 13 + 7);
      const base = BASE[t] ?? '#ff00ff';
      g.fillStyle = base;
      g.fillRect(ox, oy, TILE, TILE);
      const speck = (n: number, size: number, colors: string[], alpha = 1) => {
        g.globalAlpha = alpha;
        for (let i = 0; i < n; i++) {
          g.fillStyle = colors[Math.floor(rnd() * colors.length)];
          g.fillRect(ox + Math.floor(rnd() * (TILE - size)), oy + Math.floor(rnd() * (TILE - size)), size, size);
        }
        g.globalAlpha = 1;
      };
      switch (t) {
        case T.GRASS:
          speck(14, 2, [shade(base, -18), shade(base, 14), shade(base, -8)]);
          if (rnd() < 0.3) speck(2, 3, ['#f5f5dc', '#ffd54f'], 0.8);
          break;
        case T.FOREST:
          speck(16, 2, [shade(base, -20), shade(base, 12), '#4a7f2c']);
          break;
        case T.SNOW:
          speck(10, 2, ['#dfe9f1', '#ffffff', '#d5e2ee']);
          break;
        case T.AUTUMN:
          speck(16, 2, ['#c97b33', '#e8b05e', '#b5552e', '#efc36d']);
          break;
        case T.SWAMP:
          speck(14, 2, ['#5b6c3b', '#7f9256', '#4f5e35']);
          break;
        case T.SAND:
          speck(10, 1, ['#d8c48c', '#f4e3b5', '#cdb57c']);
          break;
        case T.ROCK:
          speck(10, 3, [shade(base, -15), shade(base, 10)]);
          break;
        case T.CLIFF:
          g.fillStyle = shade(base, -18);
          g.fillRect(ox, oy + TILE - 8, TILE, 8);
          speck(8, 3, [shade(base, -25), shade(base, 12)]);
          break;
        case T.ROAD:
          speck(12, 2, ['#b48f5f', '#d3b689', '#a98455']);
          break;
        case T.FLOOR:
          g.fillStyle = shade(base, -22);
          for (let k = 0; k < 4; k++) g.fillRect(ox, oy + k * 8 + 7, TILE, 1);
          g.fillRect(ox + ((v * 7) % 28), oy, 1, TILE);
          break;
        case T.CONCRETE:
          g.strokeStyle = shade(base, -16);
          g.strokeRect(ox + 0.5, oy + 0.5, TILE - 1, TILE - 1);
          speck(6, 1, [shade(base, -20)]);
          break;
        case T.CAVE:
          speck(12, 3, ['#3f372f', '#5a5045']);
          break;
        case T.ICE:
          g.strokeStyle = 'rgba(255,255,255,0.7)';
          g.beginPath();
          g.moveTo(ox + rnd() * 10, oy + rnd() * TILE);
          g.lineTo(ox + 20 + rnd() * 12, oy + rnd() * TILE);
          g.stroke();
          break;
        case T.PLANK:
          g.fillStyle = shade(base, -25);
          for (let k = 0; k < 4; k++) g.fillRect(ox + k * 8 + 7, oy, 1, TILE);
          g.fillStyle = 'rgba(0,0,0,0.15)';
          g.fillRect(ox, oy + TILE - 3, TILE, 3);
          break;
        case T.WALL:
          g.fillStyle = shade(base, 22);
          g.fillRect(ox, oy, TILE, 6);
          g.fillStyle = shade(base, -18);
          for (let k = 0; k < 3; k++) g.fillRect(ox, oy + 12 + k * 7, TILE, 1);
          break;
        case T.ARENA:
          speck(10, 2, ['#b89b63', '#dcc38f']);
          break;
        case T.WATER:
        case T.SWAMP_WATER:
        case T.DEEP: {
          // waves
          g.strokeStyle = t === T.DEEP ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.16)';
          g.lineWidth = 1;
          for (let k = 0; k < 2; k++) {
            const y = oy + 6 + rnd() * 20;
            const x = ox + rnd() * 16;
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + 4, y - 2, x + 8, y);
            g.stroke();
          }
          // edges: bit 1=N 2=E 4=S 8=W touch land (or shallow for deep)
          const edge = (bit: number, x: number, y: number, w: number, h: number) => {
            if (!(v & bit)) return;
            if (t === T.DEEP) {
              const grd = g.createLinearGradient(x, y, x + (bit === 2 ? -w : bit === 8 ? w : 0), y + (bit === 4 ? -h : bit === 1 ? h : 0));
              void grd;
              g.fillStyle = 'rgba(80,160,220,0.45)';
              g.fillRect(x, y, w, h);
            } else {
              g.fillStyle = 'rgba(255,255,255,0.55)';
              g.fillRect(x, y, w, h);
              g.fillStyle = 'rgba(160,220,235,0.35)';
              const inset = 4;
              g.fillRect(x + (bit === 2 ? -inset : bit === 8 ? w : 0), y + (bit === 4 ? -inset : bit === 1 ? h : 0), bit === 1 || bit === 4 ? w : inset, bit === 2 || bit === 8 ? h : inset);
            }
          };
          edge(1, ox, oy, TILE, 3);
          edge(4, ox, oy + TILE - 3, TILE, 3);
          edge(8, ox, oy, 3, TILE);
          edge(2, ox + TILE - 3, oy, 3, TILE);
          break;
        }
      }
    }
  }
  return c;
}

// ---------------------------------------------------------------- shapes
function shadow(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a = 0.22) {
  g.fillStyle = `rgba(0,0,0,${a})`;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, hi = 24) {
  const grd = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
  grd.addColorStop(0, shade(color, hi));
  grd.addColorStop(1, shade(color, -hi));
  g.fillStyle = grd;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function tree(kind: string): HTMLCanvasElement {
  const [c, g] = canvas(80, 104);
  shadow(g, 40, 96, 22, 7);
  g.fillStyle = kind === 'deadtree' ? '#5b4636' : '#7a5232';
  g.fillRect(35, 62, 10, 34);
  if (kind === 'pine' || kind === 'snowpine' || kind === 'juniper') {
    const col = kind === 'juniper' ? '#3f7f6b' : '#2f6b3a';
    for (let k = 0; k < 3; k++) {
      const y = 20 + k * 20;
      const w = 22 + k * 9;
      g.fillStyle = shade(col, k * 8);
      g.beginPath();
      g.moveTo(40, y - 18);
      g.lineTo(40 + w, y + 22);
      g.lineTo(40 - w, y + 22);
      g.closePath();
      g.fill();
      if (kind === 'snowpine') {
        g.fillStyle = '#f4f8fb';
        g.beginPath();
        g.moveTo(40, y - 18);
        g.lineTo(40 + w * 0.55, y + 4);
        g.lineTo(40 - w * 0.55, y + 4);
        g.closePath();
        g.fill();
      }
    }
  } else if (kind === 'deadtree') {
    g.strokeStyle = '#5b4636';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(40, 70);
    g.lineTo(40, 30);
    g.moveTo(40, 50);
    g.lineTo(22, 32);
    g.moveTo(40, 42);
    g.lineTo(58, 24);
    g.stroke();
  } else {
    const col = kind === 'autumntree' ? '#e07b2c' : kind === 'appletree' ? '#5aa33c' : '#4f9a36';
    blob(g, 28, 48, 22, col);
    blob(g, 52, 48, 22, col);
    blob(g, 40, 30, 26, col);
    if (kind === 'appletree') {
      for (let k = 0; k < 7; k++) blob(g, 24 + ((k * 37) % 34), 28 + ((k * 23) % 30), 4, '#e53935', 30);
    }
    if (kind === 'autumntree') for (let k = 0; k < 6; k++) blob(g, 22 + ((k * 31) % 38), 26 + ((k * 17) % 30), 6, '#c0392b', 20);
  }
  return c;
}

function stump(): HTMLCanvasElement {
  const [c, g] = canvas(40, 30);
  shadow(g, 20, 24, 14, 5);
  g.fillStyle = '#7a5232';
  g.fillRect(12, 10, 16, 14);
  g.fillStyle = '#c8a26d';
  g.beginPath();
  g.ellipse(20, 10, 8, 4, 0, 0, Math.PI * 2);
  g.fill();
  return c;
}

const BERRY_COLORS: Record<string, string> = {
  cloudberry: '#f5a623', mezereon: '#d0021b', raspberry: '#e94e77', blackberry: '#3d2b56', blueberry: '#3b5bdb', lingonberry: '#c62828',
};

function bush(berry: string | null): HTMLCanvasElement {
  const [c, g] = canvas(48, 40);
  shadow(g, 24, 34, 18, 5);
  blob(g, 16, 22, 12, '#4e8f35');
  blob(g, 32, 22, 12, '#4e8f35');
  blob(g, 24, 14, 13, '#5ea03f');
  if (berry) for (let k = 0; k < 8; k++) blob(g, 10 + ((k * 29) % 28), 10 + ((k * 17) % 18), 3.2, BERRY_COLORS[berry] ?? '#f00', 30);
  return c;
}

function plant(kind: string, ripe = true): HTMLCanvasElement {
  const [c, g] = canvas(32, 36);
  shadow(g, 16, 31, 9, 3, 0.18);
  const stalk = (col = '#4f8f32') => {
    g.strokeStyle = col;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(16, 31);
    g.lineTo(16, 16);
    g.stroke();
  };
  const leaves = (col = '#5aa33c') => {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(11, 22, 6, 3, -0.6, 0, Math.PI * 2);
    g.ellipse(21, 22, 6, 3, 0.6, 0, Math.PI * 2);
    g.fill();
  };
  if (!ripe) {
    leaves('#7cb342');
    return c;
  }
  const flower = (col: string, center = '#ffd54f') => {
    stalk();
    leaves();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      blob(g, 16 + Math.cos(a) * 5, 13 + Math.sin(a) * 5, 4, col, 20);
    }
    blob(g, 16, 13, 3, center, 10);
  };
  switch (kind) {
    case 'kingcup': flower('#ffca28', '#ff8f00'); break;
    case 'windflower': flower('#f8bbd0'); break;
    case 'hepatica': flower('#7e57c2'); break;
    case 'poppy': flower('#e53935', '#212121'); break;
    case 'black_lotus': flower('#263238', '#7e57c2'); break;
    case 'wheat':
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = '#c9a227';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(10 + k * 4, 31);
        g.lineTo(9 + k * 5, 8);
        g.stroke();
        blob(g, 9 + k * 5, 9, 3, '#e6c35c', 10);
      }
      break;
    case 'pumpkin':
      leaves();
      blob(g, 16, 23, 9, '#f57c00');
      g.fillStyle = '#5d4037';
      g.fillRect(15, 12, 2, 5);
      break;
    case 'cabbage': blob(g, 16, 22, 10, '#9ccc65'); blob(g, 16, 22, 6, '#c5e1a5'); break;
    case 'chanterelle':
      for (let k = 0; k < 3; k++) {
        g.fillStyle = '#f3e0c0';
        g.fillRect(8 + k * 7, 22, 3, 8);
        blob(g, 9.5 + k * 7, 21, 5, '#f39c12', 18);
      }
      break;
    case 'chili': stalk(); leaves(); blob(g, 12, 20, 3, '#d32f2f'); blob(g, 20, 18, 3, '#d32f2f'); break;
    case 'cucumber': leaves(); g.fillStyle = '#558b2f'; g.fillRect(9, 22, 14, 5); break;
    default: {
      // root vegetables: leafy tops with a hint of colour
      const top: Record<string, string> = { sugar_beet: '#8e244d', carrot: '#ef6c00', potato: '#a1887f', onion: '#d7ccc8' };
      blob(g, 16, 26, 5, top[kind] ?? '#8d6e63');
      g.fillStyle = '#4caf50';
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.ellipse(10 + k * 4, 15, 2, 7, (k - 1.5) * 0.3, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  return c;
}

function rock(kind: string): HTMLCanvasElement {
  const [c, g] = canvas(48, 40);
  shadow(g, 24, 34, 19, 6);
  blob(g, 20, 24, 13, '#9e9e9e', 30);
  blob(g, 30, 22, 11, '#8d8d8d', 30);
  if (kind === 'ore') for (let k = 0; k < 6; k++) blob(g, 14 + ((k * 13) % 22), 16 + ((k * 7) % 14), 2.5, '#c27c3a', 20);
  if (kind === 'titanium') for (let k = 0; k < 6; k++) blob(g, 14 + ((k * 13) % 22), 16 + ((k * 7) % 14), 2.5, '#b3e5fc', 20);
  return c;
}

/** A rounded tile with an emoji on top (generic furniture / item art). */
export function emojiTexture(emoji: string, size: number, bg?: string, base = false): HTMLCanvasElement {
  const [c, g] = canvas(size, size + (base ? 6 : 0));
  if (base) shadow(g, size / 2, size + 1, size * 0.38, 4);
  if (bg) {
    g.fillStyle = bg;
    roundRect(g, 2, 2, size - 4, size - 4, size * 0.22);
    g.fill();
  }
  g.font = `${Math.round(size * 0.68)}px ${EMOJI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(emoji, size / 2, size / 2 + size * 0.04);
  return c;
}

function crate(type: string, open: boolean): HTMLCanvasElement {
  const [c, g] = canvas(40, 40);
  shadow(g, 20, 35, 16, 4);
  const colors: Record<string, string> = { common: '#a0703f', military: '#56713d', orange: '#e67e22', vault: '#7f8c8d', casino: '#c9a227', airdrop: '#2f6fb5', heli: '#3d4b57', treasure: '#8e5b3a' };
  const col = colors[type] ?? '#a0703f';
  g.fillStyle = shade(col, -20);
  g.fillRect(6, 14, 28, 20);
  g.fillStyle = col;
  g.fillRect(6, open ? 6 : 10, 28, open ? 6 : 8);
  g.fillStyle = shade(col, 25);
  g.fillRect(6, 14, 28, 3);
  g.strokeStyle = shade(col, -45);
  g.lineWidth = 1.5;
  g.strokeRect(6.5, 14.5, 27, 19);
  if (type === 'airdrop') {
    g.strokeStyle = '#ecf0f1';
    g.beginPath();
    g.moveTo(8, 12);
    g.lineTo(20, 0);
    g.lineTo(32, 12);
    g.stroke();
  }
  if (open) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(8, 16, 24, 6);
  } else {
    g.fillStyle = '#f1c40f';
    g.fillRect(18, 19, 4, 5);
  }
  return c;
}

function vending(color: string): HTMLCanvasElement {
  const [c, g] = canvas(36, 52);
  shadow(g, 18, 49, 15, 4);
  g.fillStyle = shade(color, -30);
  roundRect(g, 4, 4, 28, 44, 4);
  g.fill();
  g.fillStyle = color;
  roundRect(g, 5, 5, 26, 41, 4);
  g.fill();
  g.fillStyle = 'rgba(200,235,255,0.85)';
  g.fillRect(8, 9, 14, 22);
  g.fillStyle = shade(color, 30);
  for (let k = 0; k < 3; k++) g.fillRect(9, 12 + k * 7, 12, 2);
  g.fillStyle = '#222';
  g.fillRect(24, 12, 4, 6);
  g.fillRect(9, 36, 18, 5);
  return c;
}

function tent(color: string): HTMLCanvasElement {
  const [c, g] = canvas(72, 60);
  shadow(g, 36, 54, 30, 7);
  g.fillStyle = shade(color, -30);
  g.beginPath();
  g.moveTo(36, 6);
  g.lineTo(66, 52);
  g.lineTo(6, 52);
  g.closePath();
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(36, 6);
  g.lineTo(58, 52);
  g.lineTo(14, 52);
  g.closePath();
  g.fill();
  g.fillStyle = '#5d4037';
  g.beginPath();
  g.moveTo(36, 24);
  g.lineTo(44, 52);
  g.lineTo(28, 52);
  g.closePath();
  g.fill();
  return c;
}

function houseRoof(color: string): HTMLCanvasElement {
  const [c, g] = canvas(176, 156);
  shadow(g, 88, 146, 84, 10, 0.25);
  // walls (front face)
  g.fillStyle = '#e8d8bf';
  g.fillRect(12, 70, 152, 76);
  g.fillStyle = '#5d4037';
  g.fillRect(70, 100, 36, 46);
  g.fillStyle = '#9fd3f0';
  g.fillRect(26, 92, 26, 20);
  g.fillRect(124, 92, 26, 20);
  // roof
  g.fillStyle = shade(color, -35);
  g.beginPath();
  g.moveTo(2, 78);
  g.lineTo(88, 6);
  g.lineTo(174, 78);
  g.closePath();
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(14, 74);
  g.lineTo(88, 14);
  g.lineTo(162, 74);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.15)';
  for (let k = 0; k < 4; k++) g.fillRect(30 + k * 30, 40 + (k % 2) * 8, 18, 3);
  g.fillStyle = '#6d4c41';
  g.fillRect(124, 18, 14, 30);
  return c;
}

function fence(vertical: boolean, color: string): HTMLCanvasElement {
  const [c, g] = canvas(vertical ? 16 : 36, vertical ? 44 : 28);
  g.fillStyle = color;
  if (vertical) {
    g.fillRect(5, 0, 6, 44);
    g.fillStyle = shade(color, -30);
    g.fillRect(4, 8, 8, 3);
    g.fillRect(4, 28, 8, 3);
  } else {
    g.fillRect(2, 4, 4, 22);
    g.fillRect(30, 4, 4, 22);
    g.fillRect(16, 4, 4, 22);
    g.fillStyle = shade(color, -25);
    g.fillRect(0, 9, 36, 4);
    g.fillRect(0, 18, 36, 4);
  }
  return c;
}

function turret(color: string): HTMLCanvasElement {
  const [c, g] = canvas(36, 44);
  shadow(g, 18, 40, 13, 4);
  g.fillStyle = '#546e7a';
  g.fillRect(12, 20, 12, 20);
  blob(g, 18, 18, 10, color, 20);
  g.fillStyle = '#263238';
  g.fillRect(18, 15, 16, 5);
  return c;
}

function townTurret(): HTMLCanvasElement {
  const [c, g] = canvas(40, 64);
  shadow(g, 20, 60, 15, 5);
  g.fillStyle = '#6d6d6d';
  g.fillRect(13, 22, 14, 38);
  g.fillStyle = '#8a8a8a';
  g.fillRect(8, 18, 24, 8);
  blob(g, 20, 14, 10, '#c0392b', 25);
  g.fillStyle = '#222';
  g.fillRect(20, 11, 18, 5);
  return c;
}

function campfire(big = false): HTMLCanvasElement {
  const s = big ? 48 : 40;
  const [c, g] = canvas(s, s);
  shadow(g, s / 2, s - 6, s * 0.38, 5);
  g.fillStyle = '#6d4c41';
  g.save();
  g.translate(s / 2, s - 10);
  for (const a of [-0.5, 0.5, 0]) {
    g.save();
    g.rotate(a);
    g.fillRect(-s * 0.32, -3, s * 0.64, 6);
    g.restore();
  }
  g.restore();
  for (let k = 0; k < 6; k++) blob(g, s / 2 - s * 0.3 + (k % 3) * s * 0.3, s - 8, 3, '#8d8d8d', 10);
  return c;
}

function flame(): HTMLCanvasElement {
  const [c, g] = canvas(24, 32);
  const grd = g.createRadialGradient(12, 22, 1, 12, 20, 14);
  grd.addColorStop(0, '#fff59d');
  grd.addColorStop(0.4, '#ffb300');
  grd.addColorStop(1, 'rgba(230,74,25,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(12, 0);
  g.quadraticCurveTo(24, 18, 18, 30);
  g.lineTo(6, 30);
  g.quadraticCurveTo(0, 18, 12, 0);
  g.fill();
  return c;
}

function glow(r: number, color = '255,220,150'): HTMLCanvasElement {
  const [c, g] = canvas(r * 2, r * 2);
  const grd = g.createRadialGradient(r, r, 0, r, r, r);
  grd.addColorStop(0, `rgba(${color},1)`);
  grd.addColorStop(0.5, `rgba(${color},0.6)`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, r * 2, r * 2);
  return c;
}

function fishRing(): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(32, 32, 22, 0, Math.PI * 2);
  g.stroke();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    g.save();
    g.translate(32 + Math.cos(a) * 22, 32 + Math.sin(a) * 22);
    g.rotate(a + Math.PI / 2);
    g.fillStyle = 'rgba(20,40,60,0.75)';
    g.beginPath();
    g.ellipse(0, 0, 6, 3, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-6, 0);
    g.lineTo(-10, -3);
    g.lineTo(-10, 3);
    g.fill();
    g.restore();
  }
  return c;
}

function planter(slab: boolean): HTMLCanvasElement {
  const w = slab ? 36 : 64;
  const h = slab ? 64 : 64;
  const [c, g] = canvas(w, h);
  g.fillStyle = '#8d6e63';
  roundRect(g, 1, 1, w - 2, h - 2, 4);
  g.fill();
  g.fillStyle = '#5d4037';
  roundRect(g, 5, 5, w - 10, h - 10, 3);
  g.fill();
  return c;
}

function bullet(color: string, len: number): HTMLCanvasElement {
  const [c, g] = canvas(len, 4);
  const grd = g.createLinearGradient(0, 0, len, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(1, color);
  g.fillStyle = grd;
  g.fillRect(0, 1, len, 2);
  return c;
}

function boat(): HTMLCanvasElement {
  const [c, g] = canvas(64, 36);
  g.fillStyle = '#8d5524';
  g.beginPath();
  g.moveTo(2, 12);
  g.lineTo(62, 12);
  g.lineTo(52, 32);
  g.lineTo(12, 32);
  g.closePath();
  g.fill();
  g.fillStyle = '#c68642';
  g.fillRect(6, 12, 52, 5);
  return c;
}

function house(): HTMLCanvasElement {
  // floor + walls (seen from above) for the inside view
  const [c, g] = canvas(160, 128);
  g.fillStyle = '#b5835a';
  g.fillRect(0, 0, 160, 128);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let k = 0; k < 16; k++) g.fillRect(0, k * 8, 160, 1);
  g.fillStyle = '#6b5545';
  g.fillRect(0, 0, 160, 10);
  g.fillRect(0, 0, 10, 128);
  g.fillRect(150, 0, 10, 128);
  g.fillRect(0, 118, 60, 10);
  g.fillRect(100, 118, 60, 10);
  return c;
}

function darkFloorHouse(): HTMLCanvasElement {
  const c = house();
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(30,30,40,0.75)';
  g.fillRect(10, 10, 140, 108);
  return c;
}

function gateBar(): HTMLCanvasElement {
  const [c, g] = canvas(64, 40);
  for (let k = 0; k < 8; k++) {
    g.fillStyle = k % 2 ? '#f1c40f' : '#2c3e50';
    g.fillRect(k * 8, 14, 8, 8);
  }
  g.fillStyle = '#7f8c8d';
  g.fillRect(0, 10, 4, 28);
  g.fillRect(60, 10, 4, 28);
  return c;
}

function sign(): HTMLCanvasElement {
  const [c, g] = canvas(44, 44);
  shadow(g, 22, 40, 12, 3);
  g.fillStyle = '#6d4c41';
  g.fillRect(20, 18, 4, 22);
  g.fillStyle = '#a1887f';
  roundRect(g, 4, 4, 36, 20, 3);
  g.fill();
  g.fillStyle = '#5d4037';
  for (let k = 0; k < 3; k++) g.fillRect(9, 9 + k * 5, 26, 2);
  return c;
}

function researchTable(): HTMLCanvasElement {
  const [c, g] = canvas(48, 36);
  shadow(g, 24, 32, 20, 4);
  g.fillStyle = '#546e7a';
  g.fillRect(4, 8, 40, 16);
  g.fillStyle = '#eceff1';
  g.fillRect(10, 10, 10, 8);
  g.fillRect(24, 11, 12, 6);
  g.fillStyle = '#37474f';
  g.fillRect(6, 24, 4, 10);
  g.fillRect(38, 24, 4, 10);
  return c;
}

function workbench(adv: boolean): HTMLCanvasElement {
  const [c, g] = canvas(48, 40);
  shadow(g, 24, 36, 20, 4);
  g.fillStyle = adv ? '#455a64' : '#8d6e63';
  g.fillRect(4, 10, 40, 14);
  g.fillStyle = adv ? '#90a4ae' : '#bcaaa4';
  g.fillRect(4, 10, 40, 4);
  g.fillStyle = '#5d4037';
  g.fillRect(6, 24, 5, 12);
  g.fillRect(37, 24, 5, 12);
  g.font = `14px ${EMOJI_FONT}`;
  g.fillText(adv ? '⚙️' : '🔨', 16, 12);
  return c;
}

function chest(color: string): HTMLCanvasElement {
  const [c, g] = canvas(36, 32);
  shadow(g, 18, 29, 14, 3);
  g.fillStyle = color;
  g.fillRect(4, 8, 28, 18);
  g.fillStyle = shade(color, 25);
  g.fillRect(4, 8, 28, 6);
  g.fillStyle = '#f1c40f';
  g.fillRect(16, 14, 4, 5);
  return c;
}

/** Build every texture once. */
export function buildTextures(scene: Phaser.Scene) {
  const tx = scene.textures;
  const add = (key: string, c: HTMLCanvasElement) => {
    if (!tx.exists(key)) tx.addCanvas(key, c);
  };
  add('tiles', tilesetCanvas());
  for (const k of ['oak', 'pine', 'snowpine', 'juniper', 'appletree', 'autumntree', 'deadtree']) add('node_' + k, tree(k));
  add('stump', stump());
  for (const b of Object.keys(BERRY_COLORS)) {
    add('node_bush_' + b, bush(b));
  }
  add('bush_empty', bush(null));
  for (const p of ['kingcup', 'windflower', 'hepatica', 'poppy', 'black_lotus', 'wheat', 'sugar_beet', 'pumpkin', 'potato', 'chili', 'carrot', 'onion', 'cucumber', 'cabbage', 'chanterelle']) {
    add('node_plant_' + p, plant(p));
  }
  add('sprout', plant('', false));
  for (const r of ['rock', 'ore', 'titanium']) add('node_' + r, rock(r));
  for (const t of ['common', 'military', 'orange', 'vault', 'casino', 'airdrop', 'heli', 'treasure']) {
    add('crate_' + t, crate(t, false));
    add('crate_' + t + '_open', crate(t, true));
  }
  add('tent', tent('#e9c46a'));
  for (const col of ['#c0392b', '#2f6fb5', '#8fd3c1', '#e8a0b4', '#f1c40f', '#e9c46a']) add('roof_' + col, houseRoof(col));
  add('house_floor', house());
  add('house_floor_dark', darkFloorHouse());
  for (const [k, col] of [['fence', '#a1887f'], ['fence_mint', '#8fd3c1'], ['fence_blush', '#e8a0b4'], ['stone_wall', '#9e9e9e'], ['gate', '#6d4c41'], ['lock_door', '#4e342e'], ['shooting_plate', '#607d8b']] as const) {
    add(k + '_h', fence(false, col));
    add(k + '_v', fence(true, col));
  }
  add('mini_turret', turret('#78909c'));
  add('auto_defender', turret('#c0392b'));
  add('marksman', turret('#8e44ad'));
  add('town_turret', townTurret());
  add('campfire', campfire());
  add('bonfire', campfire(true));
  add('flame', flame());
  add('glow', glow(96));
  add('glow_small', glow(48));
  add('glow_blue', glow(64, '150,200,255'));
  add('fishring', fishRing());
  add('planter', planter(false));
  add('slab_planter', planter(true));
  add('bullet', bullet('#ffe082', 18));
  add('arrow', bullet('#8d6e63', 22));
  add('tracer', bullet('#ff5252', 22));
  add('boat', boat());
  add('gatebar', gateBar());
  add('sign', sign());
  add('research_table', researchTable());
  add('workbench', workbench(false));
  add('adv_workbench', workbench(true));
  add('container', chest('#8d6e63'));
  add('cabinet', chest('#607d8b'));
  // generic item/furniture art from emoji
  for (const def of Object.values(ITEMS)) {
    add('icon_' + def.id, emojiTexture(def.icon, 40, def.tint ? def.tint + 'cc' : undefined));
    if (def.place && !tx.exists(def.place)) add('furn_' + def.place, emojiTexture(def.icon, 40, '#00000022', true));
  }
  add('icon_bag', emojiTexture('🎒', 40));
  add('icon_mk', emojiTexture('💰', 40));
  for (const v of Object.values(['vending'])) void v;
  // particles
  const [dot, dg] = canvas(8, 8);
  blob(dg, 4, 4, 3.5, '#ffffff', 0);
  add('dot', dot);
  const [snow, sg] = canvas(6, 6);
  sg.fillStyle = '#ffffff';
  sg.beginPath();
  sg.arc(3, 3, 2.4, 0, Math.PI * 2);
  sg.fill();
  add('snowflake', snow);
}

export function vendingTexture(scene: Phaser.Scene, color: string): string {
  const key = 'vend_' + color;
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, vending(color));
  return key;
}

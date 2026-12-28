// 3D world renderer (Three.js). Orthographic camera looking down at the
// terraced islands like the original game; reads ClientState and sends input.

import * as THREE from 'three';
import { CAVE_TOP, CLAIM_RADIUS, FISH_SPOT_MAX, MAP_W0, SURFACE_H, TILE } from '../../shared/constants';
import { CREATURES, type AttackMove } from '../../shared/data/creatures';
import { ITEMS } from '../../shared/data/items';
import { QUESTS } from '../../shared/data/progress';
import { SHOPS } from '../../shared/data/shops';
import { EntFlags, type EntSnap, type GameEvent, type Struct } from '../../shared/sim/types';
import { hitsWreck, type WreckState } from '../../shared/sim/wreck';
import { fmtSize } from '../../shared/sim/fishsize';
import { ROOM_WALL, STAIRS_RISE, doorDir, powerBox, roomHome, roomRect, stairsHeight, stairsRect, furnitureTopAt, onStruct, structTop } from '../../shared/sim/world';
import { isWalkIn, stoveSpot } from '../../shared/sim/walkin';
import { powerPlan } from '../../shared/sim/power';
import { hullClear, hullGap, hullNodes } from '../../shared/sim/hull';
import { ANYWHERE, WALLS, footprint, placeProblem, sowSpot, stackOnto, type PlaceCtx } from '../../shared/sim/placement';
import { throwDistance, throwMinDistance } from '../../shared/sim/combat';
import { isNightTime, spotToward } from '../../shared/sim/fishing';
import { Biome, DECK_EDGE, NODE_KINDS, T, TABLE_LUCK, fruitPicks, isWaterTile, nodeGap, onSquareTop, type NodeSpawn, type WorldMap } from '../../shared/world/mapgen';
import { MAX_STEP, WATER_Y, baseHeight, footLift, groundAt, standHeight, tileCorners } from '../../shared/world/height';
import { benchFacing } from '../../shared/world/facing';
import { hash2 } from '../../shared/rng';
import type { Connection } from '../net';
import { state } from '../state';
import { controls } from '../controls';
import { FenceLine, gridSlot, type FenceView, type Piece } from '../fenceline';
import { hasClip, playClip, sfx, startLoop, type ClipLoop } from '../sound';
import { LabelLayer, type Label } from './labels';
import { Terrain, WALL_H, topColor } from './terrain';
import { BED_SIZE, plotsKey, yardPlants } from './plots';
import { makePowerBox, makeWalkin, type RoomWall, type WalkinRoom, type Yard } from './walkin';
import { GrassField, type Ground } from './grass';
import { MUSHROOM_CAPS, getModel, hasAsset, loadModelManifest, type Model } from './models';
import { FishSpots, SPOT_FISH, type SpotView } from './fishspots';
import { loadSaddles, makeMount, seatNow, type Mount } from './mounts';
import { STRIKE_HIT, animateRig, makeRig, reachFor, slashHold, toolGrip, type Attack, type Rig, type RigKind } from './rig';
import { fadeUniforms, inkUniforms, toon } from './toon';
import { paintPiece } from './paint';
import { Lift, type HeightAt, type View } from './camroom';
import { peekAt, peekForget } from './peek';
import { comingFor } from './dress';
import { outline } from './hatkit';
import { wear, type Worn } from './wear';
import { WeatherFx, type Fall } from './weather';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { footstep, updateSoundscape } from '../ambience';
import { buzz, settings } from '../settings';
import { hasGunModel, hasHeldModel, makeHeld } from './guns';
import { EMOTE_BY_ID } from '../../shared/data/emotes';
import { DEFAULT_LOOK_CODE, decodeLook, isLookCode } from '../../shared/data/looks';
import { disposeFace, drawFace, makeFace, type Face } from './face';
import { makeChibiRig, type Detail } from './chibi';
import { makeModelHouse, type HouseLook } from './house';
import ATLAS from '../icon-atlas.json';
import { makeFishShow } from './fishshow';
import { TankFish } from './tankfish';
import { Sprinkler } from './sprinkler';
import { artHtml } from '../ui/core';
import { EMOJI_FONT, emojiCanvas } from '../emoji';
import { MOUNT_SPEED, RUN_SPEED, WALK_SPEED } from '../../shared/constants';

const HORIZON = new THREE.Color('#cfe8f7');
const FOG_NEAR = 16;
const FOG_FAR = 34;
const NODE_CHUNK = 6; // tiles

const px2w = (v: number) => v / TILE;

// ---------------------------------------------------------------- instancing
class Instancer {
  mesh: THREE.InstancedMesh;
  private free: number[] = [];
  private used = 0;
  private static zero = new THREE.Matrix4().makeScale(0, 0, 0);
  constructor(model: Model, private cap: number) {
    this.mesh = new THREE.InstancedMesh(model.geometry, model.material, cap);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  }
  add(m: THREE.Matrix4, color?: THREE.Color): number {
    const i = this.free.pop() ?? (this.used < this.cap ? this.used++ : -1);
    if (i < 0) return -1;
    this.mesh.setMatrixAt(i, m);
    this.mesh.setColorAt(i, color ?? WHITE);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    return i;
  }
  setMatrix(i: number, m: THREE.Matrix4) {
    if (i < 0) return;
    this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  remove(i: number) {
    if (i < 0) return;
    this.mesh.setMatrixAt(i, Instancer.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.free.push(i);
  }
}
const WHITE = new THREE.Color(1, 1, 1);

// ---------------------------------------------------------------- helpers
const texCache = new Map<string, THREE.Texture>();
const texLoader = new THREE.TextureLoader();
function charTexture(key: string): THREE.Texture {
  let t = texCache.get(key);
  if (!t) {
    t = texLoader.load(`assets/chars/${key}.webp`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(key, t);
  }
  return t;
}
function emojiTexture(emoji: string, bg?: string, color?: string): THREE.Texture {
  const key = 'e:' + emoji + (bg ?? '') + (color ?? '');
  let t = texCache.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d')!;
    if (bg) {
      g.fillStyle = bg;
      g.beginPath();
      g.arc(48, 48, 44, 0, Math.PI * 2);
      g.fill();
    }
    if (color) {
      // the glyph repainted (drawn at 80px there, 64px here)
      g.drawImage(emojiCanvas(emoji, color), 9.6, 9.6, 76.8, 76.8);
    } else {
      g.font = `64px ${EMOJI_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(emoji, 48, 52);
    }
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return t;
}
// painted item icons from the generated atlas (falls back to the emoji)
let atlasImg: HTMLImageElement | null = null;
const atlasWaiting: (() => void)[] = [];
function loadAtlas() {
  if (atlasImg) return;
  atlasImg = new Image();
  atlasImg.onload = () => atlasWaiting.splice(0).forEach((f) => f());
  atlasImg.src = 'assets/icons.webp';
}
/** Run `f` with the icon sheet once it has loaded. */
function withAtlas(f: (img: HTMLImageElement) => void) {
  loadAtlas();
  if (atlasImg!.complete && atlasImg!.naturalWidth) f(atlasImg!);
  else atlasWaiting.push(() => f(atlasImg!));
}
function itemTexture(id: string, bg?: string): THREE.Texture {
  const k = (ATLAS.ids as Record<string, number>)[id];
  if (k === undefined) return emojiTexture(ITEMS[id]?.icon ?? '❔', bg, ITEMS[id]?.emojiColor);
  const key = 'i:' + id + (bg ?? '');
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, tex);
  const draw = () => {
    const g = c.getContext('2d')!;
    if (bg) {
      g.fillStyle = bg;
      g.beginPath();
      g.arc(64, 64, 60, 0, Math.PI * 2);
      g.fill();
    }
    const cell = ATLAS.cell;
    g.drawImage(atlasImg!, (k % ATLAS.cols) * cell, Math.floor(k / ATLAS.cols) * cell, cell, cell, 10, 10, 108, 108);
    tex.needsUpdate = true;
  };
  loadAtlas();
  if (atlasImg!.complete && atlasImg!.naturalWidth) draw();
  else atlasWaiting.push(draw);
  t = tex;
  return t;
}
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  if (k > 0) c.lerp(new THREE.Color('#ffffff'), k);
  else c.multiplyScalar(1 + k);
  return '#' + c.getHexString();
}
function chainlinkTexture(): THREE.Texture {
  const key = 'chainlink';
  let t = texCache.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(235,240,240,0.95)';
    g.lineWidth = 2;
    for (let k = -64; k < 128; k += 12) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k + 64, 64);
      g.stroke();
      g.beginPath();
      g.moveTo(k + 64, 0);
      g.lineTo(k, 64);
      g.stroke();
    }
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    texCache.set(key, t);
  }
  return t;
}

/** How each Higgsfield model is rigged and animated. */
export const RIG_KIND: Record<string, RigKind> = {
  bear: 'quad', boar: 'quad', fox: 'quad', goat: 'quad', lynx: 'quad', moose: 'quad', reindeer: 'quad', snow_reindeer: 'quad', wolf: 'quad', wolverine: 'quad',
  hare: 'hop', seal: 'seal', duck: 'bird', chicken: 'bird', seagull: 'bird', capercaillie: 'bird', hazel_hen: 'bird', ptarmigan: 'bird', peacock: 'bird', ghost: 'float',
};
const HUMANOIDS = new Set(['soldier', 'soldier_boss', 'bunker_guard', 'casino_guard', 'commander', 'hermit', 'traveler']);
export const MODEL_ALIAS: Record<string, string> = { ghost_big: 'ghost', polar_bear: 'bear', deer: 'reindeer' };
/** Animals drawn as another one's model in other colours (see PAINTS). */
export const RIG_PAINT: Record<string, string> = { polar_bear: 'polar', deer: 'deer' };
/** Small animals made in code rather than from a picture: how tall they stand against their sprite size. */
export const MADE_ANIMALS: Record<string, number> = { crab: 0.45 };
/** Model height relative to the sprite size (sprites include empty margins). */
const KIND_SCALE: Partial<Record<RigKind, number>> = { quad: 0.85, hop: 0.75, bird: 0.7, seal: 0.6, float: 0.95 };

/** Hue rotation (radians) from the orange base model to each player skin. */
/** Small drawn pictures for emote effects: a heart, a puff of steam. */
const fxTex = new Map<string, THREE.Texture>();
function fxTexture(kind: 'heart' | 'puff' | 'anger'): THREE.Texture {
  let t = fxTex.get(kind);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  if (kind === 'anger') {
    // the cartoon anger mark: four bent strokes round a cross
    g.strokeStyle = '#e8243a';
    g.lineWidth = 7;
    g.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      g.save();
      g.translate(32, 32);
      g.rotate((k * Math.PI) / 2);
      g.beginPath();
      g.moveTo(6, -22);
      g.quadraticCurveTo(7, -7, 22, -6);
      g.stroke();
      g.restore();
    }
  } else if (kind === 'heart') {
    g.beginPath();
    g.moveTo(32, 54);
    g.bezierCurveTo(2, 34, 10, 6, 32, 20);
    g.bezierCurveTo(54, 6, 62, 34, 32, 54);
    g.fillStyle = '#ff4d70';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#a3163a';
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.beginPath();
    g.ellipse(22, 22, 6, 4, -0.6, 0, Math.PI * 2);
    g.fill();
  } else {
    for (const [x, y, r] of [[24, 36, 16], [40, 32, 18], [32, 22, 14]]) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  fxTex.set(kind, t);
  return t;
}

/** What a creature's blow shows for a moment where it lands: three claw strokes, a row of teeth (one jaw), a burst. */
type BlowMark = 'claw' | 'jaw' | 'bump';
const markTex = new Map<BlowMark, THREE.Texture>();
function markTexture(kind: BlowMark): THREE.Texture {
  let t = markTex.get(kind);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const g = c.getContext('2d')!;
  g.lineJoin = 'round';
  const shape = (fill: string) => {
    g.lineWidth = 9;
    g.strokeStyle = '#40242b';
    g.stroke();
    g.fillStyle = fill;
    g.fill();
  };
  const star = (scale: number) => {
    g.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 - Math.PI / 2;
      const r = (i % 2 ? 36 : i % 4 ? 58 : 72) * scale;
      g.lineTo(80 + Math.cos(a) * r, 80 + Math.sin(a) * r);
    }
    g.closePath();
  };
  if (kind === 'claw') {
    // each stroke is thin where it starts, widest in the middle and drawn out to a point
    for (const [dx, k] of [[-40, 0.84], [0, 1], [40, 0.84]]) {
      g.beginPath();
      g.moveTo(98 + dx, 80 - 68 * k);
      g.quadraticCurveTo(104 + dx, 84, 62 + dx, 80 + 68 * k);
      g.quadraticCurveTo(76 + dx, 74, 98 + dx, 80 - 68 * k);
      g.closePath();
      shape('#fffdf5');
    }
  } else if (kind === 'jaw') {
    // the gum's arch over the top, the teeth down to the middle, longest at the corners
    const n = 6;
    const gum = (x: number) => 60 - 14 * Math.sin((Math.PI * (x - 14)) / 132);
    g.beginPath();
    g.moveTo(14, 60);
    g.quadraticCurveTo(80, 2, 146, 60);
    for (let i = n; i > 0; i--) {
      const x1 = 14 + (132 * i) / n;
      const x0 = 14 + (132 * (i - 1)) / n;
      g.lineTo((x0 + x1) / 2, gum((x0 + x1) / 2) + (i === n || i === 1 ? 34 : 24));
      g.lineTo(x0, gum(x0));
    }
    g.closePath();
    shape('#fffdf5');
  } else {
    star(1);
    shape('#ffd84f');
    star(0.6);
    g.fillStyle = '#fffdf5';
    g.fill();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  markTex.set(kind, t);
  return t;
}

/** The moment of each emote shown in its picture on the emote wheel (seconds in). */
const EMOTE_SNAP: Record<string, number> = { wave: 0.9, bow: 0.8, dance: 0.24, sit: 1, cheer: 0.29, heart: 1, angry: 0.13, laugh: 0.6, r_heart: 1, r_cry: 1.1, r_laugh: 0.6, r_rage: 1.6 };
const SKIN_HUE: Record<string, number> = {
  player_orange: 0, player_green: 1.75, player_blue: 3.3, player_purple: 4.3, player_red: -0.42, player_yellow: 0.48, player_grey: 3.0, player_pink: -0.95,
};

interface GearView {
  skin: string;
  rig: Rig;
  scene: THREE.Scene;
  spot: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cam: THREE.PerspectiveCamera;
  rt: THREE.WebGLRenderTarget | null;
  img: ImageData | null;
  buf: Uint8Array | null;
  worn: Worn;
  yaw: number;
  /** turning speed left from a flick (radians a second) */
  spin: number;
  last: number;
  /** when the canvas left the page */
  gone: number;
  raf: number;
  drag: { x: number; id: number } | null;
}

/** A player character's rig: the character they made from parts, or a store
 * skin's own model (the first one recoloured while that is not loaded). */
function playerRig(skin: string, size: number, detail: Detail = 'low'): Rig | null {
  if (isLookCode(skin)) return makeChibiRig(skin, size, detail);
  return hasAsset(skin) ? makeRig(skin, size, 0, true) : makeRig('player_orange', size, SKIN_HUE[skin] ?? 0, true);
}

/** From the arm bone (hanging along -y) to a tool held in the fist: handle forward, tipped up a little. */
const gripQ = new THREE.Quaternion();

/** Furniture with a 3D model made from its painted icon (Higgsfield image-to-3D). */
const FURNITURE_3D = new Set(['sofa', 'stool', 'vase', 'grill', 'gas_stove', 'trimmed_bush', 'scarecrow', 'fountain', 'elec_well', 'sprinkler', 'portable_gen', 'solar_panel', 'disassembler', 'greenhouse', 'sauna']);


const CRATE_TINT: Record<string, string> = {
  common: '#d9a066', military: '#7f9a5a', orange: '#f3a14a', vault: '#aab4b8', casino: '#e8c34a', airdrop: '#6f9fdc', heli: '#7c8790', treasure: '#c8955a',
  wreck: '#8a6a48',
};

/** rock model tints for the veins (plain rock: none) */
const VEIN_TINT: Record<string, string> = {
  ore: '#d9a066', titanium: '#9fd0f2', coal: '#45403a', gold: '#f2c94c', quartz: '#eaf6ff', amethyst: '#a970e6', cave_rock: '#8f877c',
};

const BARREL_COLORS = ['#f2c14e', '#5b9bd5', '#e05a47', '#6cc26a', '#f2c14e', '#5b9bd5'];
const TREE_MODEL: Record<string, string> = { oak: 'oak', pine: 'pine', snowpine: 'snowpine', juniper: 'cypress', appletree: 'appletree', autumntree: 'autumntree', deadtree: 'deadtree', old_tree: 'oldtree' };
/** A bigger stump where a thick trunk was cut: the old trees of the hunting island. */
const STUMP_SCALE: Record<string, number> = { old_tree: 1.8 };
/** A dead tree leaves a dead stump, not a living tree's orange one with moss. */
const STUMP_MODEL: Record<string, string> = { deadtree: 'stump_dead' };
/** What flies off a felled tree when it lands: [crown bits, wood chips]. A dead tree has no leaves. */
const FALL_BITS: Record<string, [number, number]> = { deadtree: [0x7a6158, 0x9c8378] };
/** The berry bush asset with its berries the colour of the berry it gives (the asset's own are red). */
const BERRY_MODEL: Record<string, string> = { bush_blueberry: 'bush_berry_blueberry', bush_blackberry: 'bush_berry_blackberry', bush_cloudberry: 'bush_berry_cloudberry' };
/** Veins with a model of their own rather than a tinted rock. */
const VEIN_MODEL: Record<string, string> = { frost_crystal: 'node_frost_crystal', sulfur: 'node_sulfur', obsidian: 'node_obsidian' };

interface NodeVisual {
  key: string;
  color?: THREE.Color;
  scale: number;
  /** stood on: drawn exactly its height, no random stretch */
  exact?: boolean;
  /** turned any way (natural things), not to the grid */
  free?: boolean;
  /** on the water: this far above its surface instead of on the ground */
  float?: number;
}

function nodeVisual(kind: string, down: boolean, id: number): NodeVisual | null {
  // taken away in the map editor
  if (kind === 'gone') return null;
  const k = NODE_KINDS[kind];
  const s = 0.85 + hash2(id, 3, 9) * 0.3;
  if (kind.startsWith('deco_')) {
    const d = kind.slice(5);
    if (d === 'barrel') return { key: 'barrel', color: new THREE.Color(BARREL_COLORS[id % BARREL_COLORS.length]), scale: 1 };
    if (d === 'lamp') return { key: 'lamp', scale: 1 };
    if (d === 'picnic') return { key: 'picnic', scale: 1 };
    // by the lake
    if (d === 'flatrock') return { key: 'flatrock', scale: 1, exact: true, free: true };
    if (d === 'stump') return { key: 'stump', scale: 1, exact: true, free: true };
    if (d === 'hut') return { key: 'fishhut', scale: 1, exact: true };
    if (d === 'fishrack') return { key: 'fishrack', scale: 1, exact: true };
    if (d === 'logbench') return { key: 'logbench', scale: 1, exact: true };
    if (d === 'boat') return { key: 'boat', scale: 1, exact: true, float: -0.12 };
    if (d === 'reed') return { key: 'reed', scale: 0.85 + hash2(id, 4, 1) * 0.35, free: true };
    if (d === 'lily') return { key: 'lily', scale: 0.8 + hash2(id, 4, 2) * 0.5, exact: true, free: true, float: 0.012 };
    return { key: d, scale: 1 };
  }
  // a fruit tree being picked: fewer fruit on it each time, bare at the end
  const left = k.fruit && !down ? state.fruitLeft.get(id) : undefined;
  if (left !== undefined) {
    const f = left / fruitPicks(id, kind);
    return { key: kind + (f <= 0 ? '_bare' : f > 0.6 ? '_m3' : f > 0.4 ? '_m2' : '_m1'), scale: s };
  }
  if (k.tool === 'axe') {
    if (down) return { key: STUMP_MODEL[kind] ?? 'stump', scale: s * (STUMP_SCALE[kind] ?? 1) };
    return { key: TREE_MODEL[kind] ?? 'oak', scale: s };
  }
  if (k.tool === 'pickaxe') {
    if (down) return null;
    if (VEIN_MODEL[kind]) return { key: VEIN_MODEL[kind], scale: s, free: true };
    // plain rocks on the volcano are dark basalt
    const tint = kind === 'rock' && (state.map.nodes[id - 1]?.x ?? 0) >= MAP_W0 * TILE ? '#8c8682' : VEIN_TINT[kind];
    const color = tint ? new THREE.Color(tint) : undefined;
    return { key: 'rock', color, scale: s };
  }
  // oysters picked off the shore leave nothing behind
  if (kind === 'pearl_oyster') return down ? null : { key: 'pearl_oyster', scale: s, free: true };
  // cloudberries grow in the snow: cold, muted bushes rather than summer green
  const frost = kind === 'bush_cloudberry' ? new THREE.Color('#b9cdd0') : undefined;
  if (kind.startsWith('bush_')) return { key: down ? (hasAsset('bush') ? 'bush' : 'bush_empty') : hasAsset('bush_berry') ? BERRY_MODEL[kind] ?? 'bush_berry' : kind, color: frost, scale: s * 0.95 };
  return { key: down ? 'sprout' : kind, scale: 1 };
}

/** A boat tied up at a pier lies alongside it, bow out or in. */
function mooredYaw(px: number, py: number, geo: THREE.BufferGeometry, id: number): number {
  const m = state.map;
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  const plank = (x: number, y: number) => m.tiles[y * m.w + x] === T.PLANK;
  // planks beside it to the north or south: the pier runs east-west, and so does the boat
  const alongX = plank(tx, ty - 1) || plank(tx, ty + 1);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const longX = bb.max.x - bb.min.x > bb.max.z - bb.min.z;
  return (alongX === longX ? 0 : Math.PI / 2) + (hash2(id, 9, 4) < 0.5 ? Math.PI : 0);
}

interface EntView {
  root: THREE.Group;
  body: THREE.Object3D;
  rig?: Rig | null;
  speed?: number;
  lastX?: number;
  lastZ?: number;
  jumpT?: number;
  /** when its last hop started (ms) */
  jumpAt?: number;
  /** rendered height and vertical speed (gravity) */
  ry?: number;
  vy?: number;
  /** where it stood last frame (sim px), to tell walking along a slope from a drop */
  gx?: number;
  gz?: number;
  /** drawn this far (tiles) from where it is, to keep clear of a wall beside it (eased) */
  offX?: number;
  offZ?: number;
  mats: THREE.Material[];
  glb: boolean;
  shadow: THREE.Mesh;
  under: THREE.Object3D | null;
  /** the animal they ride */
  mount?: Mount | null;
  mountId?: string;
  /** how far it stands back from a wall, nose up on a slope (radians), and up or down on it (tiles) */
  mountBack?: number;
  mountTilt?: number;
  mountLift?: number;
  held: THREE.Sprite | null;
  heldId: string;
  gun?: THREE.Group | null;
  aimUntil?: number;
  /** a power tool counts as running until then (ms) */
  powerUntil?: number;
  /** its engine sound while it runs */
  powerLoop?: ClipLoop | null;
  /** sounds: the flags last frame (to hear changes), when this animal calls next and called last (ms), the oar stroke count */
  sndSt?: number;
  callAt?: number;
  callLast?: number;
  oarK?: number;
  /** a power tool running now, and how far into the two-handed work stance (0..1) */
  powerOn?: boolean;
  powerK?: number;
  /** swimming: seconds to the next ripple, and the stroke phase last frame (splashes) */
  swimT?: number;
  swimLast?: number;
  /** the emote being acted out ('id:seq') and when it started (ms) */
  emoteKey?: string;
  emoteT0?: number;
  /** the face a rare emote puts on, and the hearts / steam rising from it */
  face?: Face;
  fx?: { s: THREE.Sprite; t0: number; vx: number; vz: number; life: number }[];
  /** which half of the walk cycle (or of the swim stroke) my last footstep or stroke fell in */
  stepK?: number;
  strokeK?: number;
  /** hat and backpack on the rig */
  worn?: Worn;
  /** the red anger mark popping beside an angry head */
  angerMark?: THREE.Sprite;
  fxNext?: number;
  /** an overhead strike in progress (axe, pickaxe): start time and length (ms) */
  strikeT0?: number;
  strikeDur?: number;
  /** a throw was let go at this time (ms) */
  tossT0?: number;
  /** when another player was first seen drawing back a throw */
  aimSeen0?: number;
  /** last shot fired (ms), for the kick */
  shotT0?: number;
  /** how hard that gun kicks (1 = rifle) */
  kickAmp?: number;
  /** a creature's attack under way: since when (ms), on whom, with which paw, and how far off its target was last */
  atkT0?: number;
  atkOn?: number;
  atkSide?: number;
  atkGap?: number;
  /** struck by a creature: when (ms), and which way that knocks it */
  knockT0?: number;
  knockX?: number;
  knockZ?: number;
  /** 0 carried .. 1 shouldered (eases between) */
  aimBlend?: number;
  aimT?: number;
  /** progress of that strike this frame (undefined when not swinging) */
  strikeK?: number;
  gunT?: number;
  label: Label | null;
  bubble: Label | null;
  bar: Label | null;
  size: number;
  walkT: number;
  rowT?: number;
  rowLast?: number;
  hurtUntil: number;
  /** when it fell (ms): it lies down, then shrinks and fades away in a puff of smoke (-Infinity: it was
   *  already down when first seen, so it isn't drawn at all) */
  deadT0?: number;
  /** seen standing at least once, so a fall seen happening gets its smoke */
  seenAlive?: boolean;
  /** its ink outline is hidden while it vanishes (everyone shares the ink, so it can't fade) */
  inkOff?: boolean;
  yaw: number;
  sayUntil: number;
  bubbleKind: string;
}

interface StructView {
  obj: THREE.Object3D;
  key: string;
  roof?: THREE.Object3D;
  label?: Label;
  light?: { x: number; y: number; z: number; r: number; when: 'night' | 'always'; color?: number };
  /** picture boards that lean toward the camera around their placed heading */
  boards?: THREE.Object3D[];
  /** something on it that moves while it is near: the fish in a tank, a running sprinkler */
  anim?: { update(dt: number): void; dispose(): void };
  /** a house: frees its own materials when it goes */
  dispose?: () => void;
  /** a house, tent, sauna or greenhouse: the camera doesn't stand in it */
  block?: Block;
}

/** Something big: the space it takes (tiles) and the height of its top. */
interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  top: number;
}

interface LightSrc {
  x: number;
  y: number;
  z: number;
  r: number;
  when: 'night' | 'always';
  color: number;
}

export interface SceneApi {
  zoomMul: number;
  /** where the camera looks around the player (radians); the attack button can turn it */
  camYaw: number;
  quality: 'high' | 'low';
  setQuality(q: 'high' | 'low'): void;
  setZoomMul(m: number): void;
  /** what is being placed; a seed for the ground is a 'crop' of its plant */
  placing: { slot: number; kind: string; rot: number; seed?: string } | null;
  startPlacing(slot: number, kind: string, seed?: string): void;
  stopPlacing(): void;
  ghostTarget(): { x: number; y: number };
  /** Photo mode: the camera may go closer, further and higher; touching the view never attacks. */
  readonly photo: boolean;
  setPhotoMode(on: boolean): void;
  /** The view as it is drawn right now, as a PNG. */
  capture(): Promise<Blob | null>;
  /** fence chains: the next piece waits at the end of the last one */
  readonly chainActive: boolean;
  notePlaced(x: number, y: number, rot: number): void;
  /** a seed was just sent there: the next one goes beside it */
  noteSown(x: number, y: number): void;
  flipChain(): void;
  /** Aiming a throwable: show where it lands while held; on release (thrown=true) play the throw. */
  setThrowAim(on: boolean, thrown?: boolean): void;
  readonly throwAiming: boolean;
  /** how far the aimed throw goes, as a share of the full reach (0.25..1) */
  readonly throwFrac: number;
  setThrowFrac(f: number): void;
  /** Direction (sim x,y, unit) a throw goes: where the camera looks. */
  throwDir(): { x: number; y: number };
  /** The fishing spot my cast would go to, ringed on the water (null: none). */
  setFishAim(spotId: number | null): void;
  /** the fishing spot picked by tapping its ripples (0: none, the one ahead is used) */
  fishPick: number;
  /** Pictures of my character doing each emote (data URLs), for the emote wheel. */
  emotePreviews(ids: string[]): Map<string, string>;
  /** My character standing in what I wear, for the equipment window (the same canvas each call). */
  gearCanvas(): HTMLCanvasElement | null;
  /** A still picture of a house with these upgrades (a data URL, made between frames and kept), for the upgrade window. */
  housePicture(look: HouseLook, done: (url: string) => void): void;
  /** Screen point (CSS px) where something just gathered comes from: the node just hit, else my character. */
  gatherScreenPos(): { x: number; y: number } | null;
  /** why the current placement spot is not allowed (null = fine) */
  placeProblem: string | null;
}

export class World3D implements SceneApi {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  private sky!: THREE.Mesh;
  private clouds = new THREE.Group();
  private frustum = new THREE.Frustum();
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpV2 = new THREE.Vector3();
  private tmpQ2 = new THREE.Quaternion();
  private projView = new THREE.Matrix4();
  terrain!: Terrain;
  private grass!: GrassField;
  labels: LabelLayer;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  zoomMul = 1;
  quality: 'high' | 'low' = 'high';
  placing: { slot: number; kind: string; rot: number; seed?: string } | null = null;
  private ghost: THREE.Object3D | null = null;
  private ghostKind = '';
  private inst = new Map<string, Instancer>();
  private nodeSlots = new Map<number, { key: string; idx: number; m: THREE.Matrix4 }>();
  /** nodes wobbling from a hit: start time and the way the blow pushed them (world x,z) */
  private nodeShakes = new Map<number, { t0: number; dx: number; dz: number }>();
  /** trees falling over and rocks breaking apart after the last hit */
  private fallers: { obj: THREE.Object3D; t0: number; axis: THREE.Vector3; base: THREE.Quaternion; rock: boolean; s: THREE.Vector3; kind: string }[] = [];
  private nodeChunks = new Map<string, number[]>();
  /** when each shown node chunk was last in view (ms): chunks linger a while after turning away */
  private nodeChunkSeen = new Map<string, number>();
  /** node chunks near the player whose models have been set up (whichever way the camera faces) */
  private nodeChunkReady = new Set<string>();
  private nodeLights = new Map<number, LightSrc>();
  private ents = new Map<number, EntView>();
  private structs = new Map<number, StructView>();
  /** struct views with a fish swimming in them */
  private anims = new Set<StructView>();
  private crates = new Map<number, { obj: THREE.Object3D; key: string; label?: Label }>();
  /** shipwrecks on the beach; one that has sunk keeps going down for a few seconds */
  private wrecks: { id: number; g: THREE.Group; sinkAt: number }[] = [];
  private fishFx: FishSpots | null = null;
  private spotViews: SpotView[] = [];
  private fishGroup = new THREE.Group();
  private npcLabels: { shop: string; name: Label; marker: Label; x: number; y: number; z: number }[] = [];
  private staticLights: LightSrc[] = [];
  /** the rock roof over the caves (hidden while the map editor looks down into the cave) */
  private caveRoof: THREE.Mesh | null = null;
  /** from this high up the camera looks down into the cave as if it had none */
  private caveRoofY = 0;
  /** the ways out of the caves, each in a wall facing (nx, nz): gone while that wall is down */
  private caveDoors: { g: THREE.Object3D; nx: number; nz: number }[] = [];
  private inCave = false;
  private pointLights: THREE.PointLight[] = [];
  private flames: THREE.Mesh[] = [];
  private ferries: THREE.Object3D[] = [];
  private biteMark: Label | null = null;
  private reelGauge: Label | null = null;
  private weatherFx = new WeatherFx();
  private tmpGrey = new THREE.Color();
  /** how foggy it is (0..1, eased) and when the weather was last stepped */
  private fogK = 0;
  private weatherT = 0;
  private wasPulling = false;
  /** fishing sounds: was my line out, was it near snapping */
  private fishOn = false;
  private wasTight = false;
  /** a fuelled generator nearby: its engine loop, and when to look again (ms) */
  private genLoop: ClipLoop | null = null;
  private genCheckAt = 0;
  private tmpBox = new THREE.Box3();
  private tmpV3 = new THREE.Vector3();
  private billboardMats = new Set<THREE.MeshBasicMaterial>();
  private billboards = new Set<THREE.Mesh>();
  /** NPCs and the traveler: rigged, idle, turning to face a player who comes close */
  private idleRigs: EntView[] = [];
  private lightK = 1;
  camYaw = 0;
  camPitch = 0.38;
  camDist = 4.6;
  private camDistTarget = 4.6;
  /** how much steeper than camPitch the camera looks, to see the player over a house or a wall behind them */
  private lift = new Lift();
  private camPitchWas = 0.38;
  /** where my body was drawn last frame, and how it moves (tiles a second) */
  private bodyWas = { x: 0, z: 0, vx: 0, vz: 0 };
  /** the camera takes its place at once (after a jump), not gliding there */
  private camSnap = true;
  /** the walled buildings on the map and their roofs */
  private roofs: (Block & { obj: THREE.Object3D })[] = [];
  private particles: { m: THREE.Mesh; v: THREE.Vector3; life: number; max: number }[] = [];
  private tracers: { l: THREE.Line; life: number }[] = [];
  /** marks of creatures' blows: when they landed (ms), how large (units), which are jaws snapping shut, and whom
   *  they are on (they go with them, `at` from their feet) */
  private marks: { s: THREE.Sprite; t0: number; size: number; jaw: boolean; on: THREE.Object3D; at: THREE.Vector3 }[] = [];
  private fishLine: THREE.Mesh;
  private bobber: THREE.Mesh;
  private snow: THREE.Points;
  private travelerView: EntView | null = null;
  private camTarget = new THREE.Vector3();
  private shake = 0;
  private lastInputKey = '';
  private lastInputSent = 0;
  private lastSlow = 0;
  private lastFrame = performance.now();
  private viewW = 1;
  private viewH = 1;
  private myX = 0;
  private myZ = 0;
  private unsub: (() => void)[] = [];
  private partGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  private shadowTex: THREE.Texture;

  constructor(private host: HTMLElement, private conn: Connection) {
    const mobile = matchMedia('(pointer:coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 2.25 : 2.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 400);
    this.labels = new LabelLayer(host);
    this.scene.fog = new THREE.Fog(HORIZON.clone(), FOG_NEAR, FOG_FAR);
    this.scene.add(this.weatherFx.group);
    this.buildSky();

    this.hemi = new THREE.HemisphereLight(0xd8ecff, 0x5a7d3c, 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 1.9);
    this.sun.castShadow = true;
    const sm = mobile ? 2048 : 4096;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -20;
    sc.right = 20;
    sc.top = 20;
    sc.bottom = -20;
    sc.near = 1;
    sc.far = 120;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffb560, 0, 7, 1.6);
      this.scene.add(l);
      this.pointLights.push(l);
    }
    // blob shadow texture for billboards
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grd.addColorStop(0, 'rgba(0,0,0,0.45)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    this.shadowTex = new THREE.CanvasTexture(c);

    // a thin tube rather than a 1px GL line: it reads the same from every camera angle
    this.fishLine = new THREE.Mesh(FISH_LINE_GEO, new THREE.MeshBasicMaterial({ color: 0xf4f4f4 }));
    this.fishLine.frustumCulled = false;
    this.fishLine.visible = false;
    this.scene.add(this.fishLine);
    this.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
    this.bobber.visible = false;
    this.scene.add(this.bobber);
    // snow
    const sp = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      sp[i * 3] = (Math.random() - 0.5) * 40;
      sp[i * 3 + 1] = Math.random() * 14;
      sp[i * 3 + 2] = (Math.random() - 0.5) * 40;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.9 }));
    this.snow.visible = false;
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);

    window.addEventListener('resize', this.onResize);
    this.onResize();
    controls.tps = true;
    this.bindCameraInput();
  }

  async init(onProgress?: (done: number, total: number) => void) {
    // (and the hat and backpack I put on in the wardrobe, if they are models of their own)
    const mine = decodeLook(state.myEnt()?.snap.s);
    await Promise.all([loadModelManifest('assets/models/', onProgress), loadSaddles(), mine && comingFor(mine)]);
    this.terrain = new Terrain(state.map);
    this.scene.add(this.terrain.group);
    this.grass = new GrassField(state.map, matchMedia('(pointer:coarse)').matches ? 20 : 30);
    this.scene.add(this.grass.group);
    this.buildStatic();
    for (const s of state.structs.values()) this.upsertStruct(s);
    for (const c of state.crates.values()) this.upsertCrate(c.id);
    this.unsub.push(state.on('struct', (s) => {
      const st = s as Struct;
      if (!this.structs.has(st.id)) this.placedSound(st);
      this.upsertStruct(st);
    }));
    this.unsub.push(state.on('unstruct', (id) => this.removeStruct(id as number)));
    this.unsub.push(state.on('node', (id) => this.refreshNode(id as number)));
    this.unsub.push(state.on('crate', (id) => this.upsertCrate(id as number)));
    this.guard('wreck', () => this.setWreck(state.wreck));
    this.unsub.push(state.on('wreck', (wr) => this.guard('wreck', () => this.setWreck(wr as WreckState | null))));
    this.unsub.push(state.on('fx', (ev) => this.fx(ev as Extract<GameEvent, { k: 'fx' }>)));
    this.unsub.push(state.on('me', () => this.refreshNpcMarkers()));
    this.unsub.push(state.on('chat', (ev) => this.speech(ev as Extract<GameEvent, { k: 'chat' }>)));
    const me = state.myEnt();
    if (me) {
      this.myX = px2w(me.snap.x);
      this.myZ = px2w(me.snap.y);
      this.camTarget.set(this.myX, 0, this.myZ);
    }
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('nordvik-quality');
    } catch {
      /* ignore */
    }
    if (saved === 'low') this.setQuality('low');
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------------------------------------------------------- camera
  onResize = () => {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.viewW = w;
    this.viewH = h;
    this.inkSize();
    this.applyZoom();
  };

  /** Character ink lines: the same width on screen at any resolution. */
  private inkSize() {
    this.renderer.getDrawingBufferSize(inkUniforms.uInkRes.value);
    inkUniforms.uInkPx.value = 1.35 * this.renderer.getPixelRatio();
  }
  private applyZoom() {
    const aspect = this.viewW / Math.max(1, this.viewH);
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? 68 : 56;
    this.camera.updateProjectionMatrix();
    this.camDistTarget = 4.6 / this.zoomMul;
  }
  /** low: no shadows, grass or outlines and a lower resolution, for older phones */
  setQuality(q: 'high' | 'low') {
    this.quality = q;
    try {
      localStorage.setItem('nordvik-quality', q);
    } catch {
      /* ignore */
    }
    const mobile = matchMedia('(pointer:coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'low' ? 1 : mobile ? 2.25 : 2.5));
    this.inkSize();
    this.renderer.shadowMap.enabled = q === 'high';
    this.sun.castShadow = q === 'high';
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
    });
    this.grassOn = q === 'high';
    if (this.grass) this.grass.group.visible = this.grassOn && !this.editMode;
    this.onResize();
  }
  /** the grass blades are drawn (best quality), except over the map editor's ground */
  private grassOn = true;

  setZoomMul(m: number) {
    this.zoomMul = Math.max(0.6, Math.min(1.6, m));
    this.applyZoom();
  }

  // ---------------------------------------------------------------- static map content
  private instancer(key: string): Instancer | null {
    let i = this.inst.get(key);
    if (i) return i;
    const model = getModel(key);
    if (!model) return null;
    i = new Instancer(model, key.startsWith('plant_') || key === 'sprout' ? 600 : 1600);
    this.inst.set(key, i);
    this.scene.add(i.mesh);
    if (this.interior) {
      i.mesh.visible = false;
      this.interior.hidden.push(i.mesh);
    }
    return i;
  }

  /** A cave mouth in the cliff up top, and down below the way out: a tunnel opening bright with daylight in a passage's end wall. */
  private buildCave(c: WorldMap['caves'][number]) {
    const m = state.map;
    const rock = toon({ color: 0x6f6a62 }, 0.35);
    // the mouth: a black opening under a rough stone arch, set into the rock face
    const mouth = new THREE.Group();
    const ox = px2w(c.out.x);
    const oz = px2w(c.out.y);
    mouth.position.set(ox, groundAt(m, c.out.x, c.out.y) - 0.02, oz);
    mouth.rotation.y = Math.atan2(Math.cos(c.face), Math.sin(c.face));
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 24, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    hole.scale.set(1.15, 1.35, 1);
    hole.position.z = -0.25;
    mouth.add(hole);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.32, 6, 14, Math.PI), rock);
    arch.scale.set(1, 1.15, 1);
    arch.position.z = -0.2;
    arch.castShadow = true;
    mouth.add(arch);
    for (const [x, s] of [[-1.5, 0.55], [1.55, 0.45], [-1.1, 0.35]] as const) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock);
      b.position.set(x, s * 0.6, 0.1);
      b.castShadow = true;
      mouth.add(b);
    }
    // behind the arch, rock up to the top of the crag: no gap behind it to walk into or look down through
    // (the sim keeps walkers out of it too)
    // It is made of the terrain's own top and cliff side, its top level with the crag's, so it reads as the crag going on.
    const fx = Math.cos(c.face);
    const fy = Math.sin(c.face);
    let crest = mouth.position.y;
    for (const [a, p] of [[-2.5, 0], [-2, 2.5], [-2, -2.5], [0, 2.5], [0, -2.5]] as const) {
      crest = Math.max(crest, groundAt(m, c.out.x + (fx * a - fy * p) * TILE, c.out.y + (fy * a + fx * p) * TILE));
    }
    const top = Math.max(1.2, crest - mouth.position.y + 0.01); // a hair above, over the old notch's cliff lips
    const [fw, fd, fz] = [3.6, 2.4, -0.32 - 1.2];
    const geo = new THREE.BoxGeometry(fw, top, fd);
    geo.translate(0, top / 2, fz);
    mouth.updateMatrix();
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const cols: number[] = [];
    const crown = new THREE.Color('#a09a8f');
    const face = new THREE.Color('#958c80');
    const v = new THREE.Vector3();
    // BoxGeometry: 4 vertices a face, in the order +x, -x, +y, -y, +z, -z
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mouth.matrix);
      const f = Math.floor(i / 4);
      if (f === 2) {
        uv.setXY(i, v.x * 0.35, v.z * 0.35); // the terrain top's own texture scale, in world space
        cols.push(crown.r, crown.g, crown.b);
      } else {
        const span = f < 2 ? fd : fw;
        uv.setXY(i, uv.getX(i) * span * 0.5, (v.y - mouth.position.y) * 0.5);
        const shade = 0.8 + 0.2 * Math.min(1, Math.max(0, (v.y + 0.9) / 3));
        cols.push(face.r * shade, face.g * shade, face.b * shade);
      }
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const sideMat = this.terrain.sideMat;
    const fill = new THREE.Mesh(geo, [sideMat, sideMat, this.terrain.topMat, sideMat, sideMat, sideMat]);
    fill.castShadow = true;
    fill.receiveShadow = true;
    mouth.add(fill);
    // a rough brow of rock over the arch
    for (const [x, y, s] of [[-0.95, -0.28, 0.5], [0.85, -0.2, 0.46], [0, -0.05, 0.42]] as const) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock);
      b.position.set(x, top + y, -0.45);
      b.rotation.set(x, y * 3, 0.4);
      b.castShadow = true;
      mouth.add(b);
    }
    this.scene.add(mouth);
    const sign = this.labels.add('name npc', c.name);
    sign.outdoor = true;
    sign.pos.set(ox, groundAt(m, c.out.x, c.out.y) + 3, oz);
    // the way out: a tunnel opening in the rock wall beside it, daylight at its far end
    const ix = px2w(c.in.x);
    const iz = px2w(c.in.y);
    const gy = groundAt(m, c.in.x, c.in.y);
    const tx = Math.floor(c.in.x / TILE);
    const ty = Math.floor(c.in.y / TILE);
    const wall = ([[-1, 0], [0, -1], [0, 1], [1, 0]] as const).find(([dx, dy]) => m.tiles[(ty + dy) * m.w + tx + dx] === T.CLIFF) ?? [-1, 0];
    const door = new THREE.Group();
    door.position.set(ix + wall[0] * 0.5, gy, iz + wall[1] * 0.5);
    door.rotation.y = Math.atan2(-wall[0], -wall[1]); // facing into the passage
    const lit = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, fog: false, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    // the light at the end of the tunnel: warm round the rim, near white in the middle
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1, 28, 0, Math.PI), lit(0xffdf96));
    glow.scale.set(1.02, 1.55, 1);
    glow.position.z = 0.06;
    door.add(glow);
    const core = new THREE.Mesh(new THREE.CircleGeometry(1, 28, 0, Math.PI), lit(0xfffcea));
    core.scale.set(0.62, 1.12, 1);
    core.position.z = 0.07;
    door.add(core);
    // the tunnel's sides, dark against the light
    const side = toon({ color: 0x2e2924 }, 0.05);
    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.5, 0.5), side);
      jamb.position.set(sx * 0.98, 0.75, 0.2);
      door.add(jamb);
    }
    // steps going up into the light
    for (let k = 0; k < 3; k++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.7 - k * 0.2, 0.16, 0.34), toon({ color: k ? 0x8a8173 : 0x6f685e }, 0.1));
      step.position.set(0, 0.08 + k * 0.16, 0.5 - k * 0.22);
      step.receiveShadow = true;
      door.add(step);
    }
    // a rough stone arch round it, boulders at its feet
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.3, 6, 14, Math.PI), rock);
    rim.scale.set(1, 1.42, 1);
    rim.position.z = 0.12;
    door.add(rim);
    for (const [x, s] of [[-1.35, 0.42], [1.4, 0.36], [1.0, 0.24]] as const) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock);
      b.position.set(x, s * 0.55, 0.35);
      door.add(b);
    }
    // daylight spilling out across the floor
    const halo = new THREE.Mesh(new THREE.CircleGeometry(2.1, 28, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.set(1, 1.3, 1);
    halo.position.z = 0.4;
    door.add(halo);
    const spill = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    spill.rotation.x = -Math.PI / 2;
    spill.scale.set(1.3, 2.2, 1);
    spill.position.set(0, 0.03, 1.6);
    door.add(spill);
    this.scene.add(door);
    this.caveDoors.push({ g: door, nx: -wall[0], nz: -wall[1] });
    const lx = ix - wall[0] * 1.2;
    const lz = iz - wall[1] * 1.2;
    this.staticLights.push({ x: lx, y: gy + 1.6, z: lz, r: 8, when: 'always', color: 0xfff3c4 });
    const exit = this.labels.add('name npc', '출구');
    exit.pos.set(ix + wall[0] * 0.4, gy + 2.9, iz + wall[1] * 0.4);
    this.buildCaveRoof();
  }

  /**
   * Underground: a rough rock roof over the whole cave (no sky); dark, patchy
   * rock lumps set into the walls so they aren't flat cliff faces.
   */
  private buildCaveRoof() {
    if (this.caveRoof) return;
    const m = state.map;
    let x0 = m.w, x1 = 0, y0 = m.h, y1 = 0;
    for (let y = CAVE_TOP; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (m.tiles[y * m.w + x] !== T.CAVE) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < x0) return;
    x0 -= 6; y0 -= 6; x1 += 7; y1 += 7;
    // the roof hangs a little above the walls
    let wallTop = 0;
    for (let x = x0; x <= x1 && !wallTop; x++) if (m.tiles[(y0 + 1) * m.w + x] === T.CLIFF) wallTop = groundAt(m, x * TILE + 16, (y0 + 1) * TILE + 16);
    if (!wallTop) wallTop = 3.2;
    const top = wallTop + 0.45;
    this.caveRoofY = top - 0.3;
    const W = x1 - x0;
    const H = y1 - y0;
    const geo = new THREE.PlaneGeometry(W, H, Math.round(W / 1.5), Math.round(H / 1.5)).toNonIndexed();
    geo.rotateX(Math.PI / 2); // facing down
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const bump = (x: number, z: number) => Math.sin(x * 0.7) * Math.cos(z * 0.6) * 0.18 + hash2(Math.round(x), Math.round(z), 77) * 0.3;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + x0 + W / 2;
      const z = pos.getZ(i) + y0 + H / 2;
      pos.setXYZ(i, x, top + bump(x, z), z);
      const k = 0.75 + hash2(Math.round(x * 2), Math.round(z * 2), 31) * 0.35;
      const rc = new THREE.Color().setRGB(0.3 * k, 0.26 * k, 0.23 * k, THREE.SRGBColorSpace);
      col[i * 3] = rc.r;
      col[i * 3 + 1] = rc.g;
      col[i * 3 + 2] = rc.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const roofMesh = new THREE.Mesh(geo, toon({ color: 0xffffff, vertexColors: true }, 0.1));
    roofMesh.visible = !this.editMode;
    this.caveRoof = roofMesh;
    this.scene.add(roofMesh);
    // fallen rocks at the foot of the walls, half sunk into wall and floor
    const spots: { x: number; y: number; z: number; s: number; r: number }[] = [];
    for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) {
      if (m.tiles[y * m.w + x] !== T.CAVE) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (m.tiles[(y + dy) * m.w + x + dx] !== T.CLIFF) continue;
        const h = hash2(x * 4 + dx, y * 4 + dy, 501);
        if (h > 0.3) continue;
        const along = (hash2(x, y * 3 + dx, 502) - 0.5) * 0.7;
        const g = groundAt(m, x * TILE + 16, y * TILE + 16);
        spots.push({ x: x + 0.5 + dx * 0.5 + (dy ? along : 0), y: g - 0.06, z: y + 0.5 + dy * 0.5 + (dx ? along : 0), s: 0.3 + h * 1.0, r: h * 21 });
        // now and then a small one rolled a bit further out
        if (h < 0.08) spots.push({ x: x + 0.5 + dx * 0.05 - (dy ? along : 0) * 0.6, y: g - 0.02, z: y + 0.5 + dy * 0.05 - (dx ? along : 0) * 0.6, s: 0.14 + h, r: h * 37 });
      }
    }
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), toon({ color: 0xffffff }, 0.05), spots.length);
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    spots.forEach((p, k) => {
      q.setFromEuler(e.set(p.r * 0.3, p.r * 1.7, p.r * 0.2));
      mtx.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s * (0.55 + (k % 4) * 0.08), p.s * 0.9));
      rocks.setMatrixAt(k, mtx);
      const v = 0.3 + hash2(k, 3, 9) * 0.1;
      rocks.setColorAt(k, c.setRGB(v * 1.04, v * 0.94, v * 0.84, THREE.SRGBColorSpace));
    });
    rocks.castShadow = false;
    rocks.receiveShadow = true;
    this.scene.add(rocks);
  }

  private buildStatic() {
    const m = state.map;
    for (const c of m.caves) this.guard('cave ' + c.id, () => this.buildCave(c));
    const y = (x: number, z: number) => groundAt(m, x * TILE, z * TILE);
    for (const n of m.npcs) {
      const def = SHOPS[n.shop];
      if (!def) continue;
      const x = px2w(n.x);
      const z = px2w(n.y);
      const gy = Math.max(WATER_Y, y(x, z), y(x, z - 0.45), y(x, z + 0.45), y(x - 0.45, z), y(x + 0.45, z));
      if (n.kind === 'vending') {
        const v = makeVending(shopVendLook(n.shop));
        v.position.set(x, gy, z);
        this.scene.add(v);
      } else if (n.kind === 'board') {
        const b = makeRequestBoard(def.special === 'auction');
        b.position.set(x, gy, z);
        this.scene.add(b);
      } else {
        const view = this.makeCharacter(def.sprite ?? 'npc_clerk', 1.3);
        view.root.position.set(x, gy, z);
        this.scene.add(view.root);
        if (view.rig) this.idleRigs.push(view);
      }
      const name = this.labels.add('name npc', def.name);
      name.outdoor = true;
      const top = n.kind === 'vending' ? 2.3 : n.kind === 'board' ? 2.55 : 1.75;
      name.pos.set(x, gy + top, z);
      name.visible = false;
      const marker = this.labels.add('qmark');
      marker.outdoor = true;
      marker.pos.set(x, gy + top + 0.55, z);
      this.npcLabels.push({ shop: n.shop, name, marker, x, y: gy, z });
    }
    for (const c of m.campfires) {
      const x = px2w(c.x);
      const z = px2w(c.y);
      this.addFire(x, y(x, z), z, 1);
    }
    for (const s of m.signs) {
      const x = px2w(s.x);
      const z = px2w(s.y);
      this.placeModel('sign', x, y(x, z), z, 0);
      const l = this.labels.add('sign-text', escapeHtml(String(state.cfg.ServerMOTD ?? '')));
      l.outdoor = true;
      l.pos.set(x, y(x, z) + 1.55, z);
    }
    for (const t of m.towns) {
      for (const tu of t.turrets) {
        const x = px2w(tu.x);
        const z = px2w(tu.y);
        this.placeModel('town_turret', x, y(x, z), z, Math.PI);
      }
      const l = this.labels.add('town', t.name);
      l.outdoor = true;
      l.pos.set(px2w(t.x), y(px2w(t.x), px2w(t.y)) + 0.5, px2w(t.y) - (t.r / TILE) * 0.6);
    }
    for (const g of m.gates) {
      const x = px2w(g.x);
      const z = px2w(g.y);
      const obj = this.placeModel('gatebar', x, y(x, z), z, g.h > g.w ? Math.PI / 2 : 0);
      if (obj) obj.scale.setScalar(Math.max(g.w, g.h) / TILE / 2);
      const l = this.labels.add('gate-text', '🔒 ' + g.label);
      l.outdoor = true;
      l.pos.set(x, y(x, z) + 1.6, z);
    }
    for (const r of m.researchTables) {
      const x = px2w(r.x);
      const z = px2w(r.y);
      this.placeModel('research_table', x, y(x, z), z, 0);
    }
    for (const d of m.docks) {
      // a ferry moored at every dock (decoration)
      const x = px2w(d.x);
      const z = px2w(d.y);
      for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
        const tx = Math.floor(x + dx);
        const tz = Math.floor(z + dz);
        const t = m.tiles[tz * m.w + tx];
        if (t === T.DEEP || t === T.WATER) {
          const f = this.placeModel('ferry', x + dx * 1.45, WATER_Y - 0.3, z + dz * 1.45, dx !== 0 ? 0 : Math.PI / 2);
          if (f) this.ferries.push(f);
          break;
        }
      }
    }
    for (const b of m.buildings) this.addRoof(b);
    this.addPierPosts();
    // fishing spots live in one group (a house interior hides it in one go);
    // each is drawn only when near, since far ones are lost in the fog anyway
    this.scene.add(this.fishGroup);
    this.fishFx = new FishSpots(m.fishSpots.length, WATER_Y);
    this.fishGroup.add(this.fishFx.group);
    this.refreshNpcMarkers();
  }

  private addPierPosts() {
    const m = state.map;
    const mats: THREE.Matrix4[] = [];
    const water = (x: number, y: number) => x < 0 || y < 0 || x >= m.w || y >= m.h || isWaterTile(m.tiles[y * m.w + x]);
    for (let ty = 0; ty < m.h; ty++) {
      for (let tx = 0; tx < m.w; tx++) {
        if (m.tiles[ty * m.w + tx] !== T.PLANK || (tx + ty) % 2) continue;
        const top = groundAt(m, tx * TILE + 16, ty * TILE + 16);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!water(tx + dx, ty + dy)) continue;
          const px = tx + 0.5 + dx * 0.47;
          const pz = ty + 0.5 + dy * 0.47;
          mats.push(new THREE.Matrix4().makeTranslation(px, top, pz));
        }
      }
    }
    const model = getModel('pier_post');
    if (this.pierPosts) {
      this.scene.remove(this.pierPosts);
      this.pierPosts.dispose();
      this.pierPosts = null;
    }
    if (!model || !mats.length) return;
    const im = new THREE.InstancedMesh(model.geometry, model.material, mats.length);
    mats.forEach((mt, i) => im.setMatrixAt(i, mt));
    im.castShadow = true;
    im.receiveShadow = true;
    this.scene.add(im);
    this.pierPosts = im;
  }
  private pierPosts: THREE.InstancedMesh | null = null;

  private placeModel(key: string, x: number, y: number, z: number, yaw: number, color?: string): THREE.Mesh | null {
    const model = getModel(key);
    if (!model) return null;
    const mat = color ? (model.material as THREE.MeshLambertMaterial).clone() : model.material;
    if (color) (mat as THREE.MeshLambertMaterial).color.set(color);
    const mesh = new THREE.Mesh(model.geometry, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private addFire(x: number, y: number, z: number, scale: number, parent?: THREE.Object3D): THREE.Object3D {
    const g = new THREE.Group();
    const logs = getModel('campfire')!;
    const lm = new THREE.Mesh(logs.geometry, logs.material);
    lm.castShadow = true;
    g.add(lm);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 7), new THREE.MeshBasicMaterial({ color: 0xffa03a, transparent: true, opacity: 0.9 }));
    flame.position.y = 0.35;
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 6), new THREE.MeshBasicMaterial({ color: 0xfff2a0 }));
    core.position.y = 0.28;
    g.add(flame, core);
    this.flames.push(flame, core);
    g.scale.setScalar(scale);
    g.position.set(x, y, z);
    (parent ?? this.scene).add(g);
    if (!parent) this.staticLights.push({ x, y: y + 0.6, z, r: 7, when: 'always', color: 0xffa040 });
    return g;
  }

  private addRoof(b: { x: number; y: number; w: number; h: number }) {
    const m = state.map;
    const cx = b.x + b.w / 2;
    const cz = b.y + b.h / 2;
    const base = groundAt(m, cx * TILE, cz * TILE) + 1.55;
    const roof = new THREE.Group();
    const color = hash2(b.x, b.y, 4) < 0.5 ? '#c0503a' : '#4a7fb5';
    const slab = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.25, b.h + 0.3), new THREE.MeshLambertMaterial({ color, transparent: true }));
    slab.position.set(cx, base + 0.12, cz);
    slab.castShadow = true;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.1, 0.35, Math.max(1, b.h * 0.35)), new THREE.MeshLambertMaterial({ color: new THREE.Color(color).offsetHSL(0, 0, 0.08), transparent: true }));
    ridge.position.set(cx, base + 0.4, cz);
    ridge.castShadow = true;
    roof.add(slab, ridge);
    this.scene.add(roof);
    this.roofs.push({ obj: roof, x0: b.x, z0: b.y, x1: b.x + b.w, z1: b.y + b.h, top: base + 0.6 });
  }

  refreshNpcMarkers() {
    const me = state.me;
    if (!me) return;
    for (const l of this.npcLabels) {
      const def = SHOPS[l.shop];
      let txt = '';
      for (const qid of def.quests ?? []) {
        if (!QUESTS[qid] || me.questsDone.includes(qid)) continue;
        txt = me.quests.find((q) => q.id === qid) ? '?' : txt || '!';
      }
      this.labels.setHtml(l.marker, txt);
      l.marker.visible = !!txt;
    }
  }

  /** Only fishing spots with fish, and near enough to see, are drawn; the
   * more fish left, the more swim there. */
  private cullFishSpots() {
    const fx = this.fishFx;
    if (!fx) return;
    const tx = this.camTarget.x;
    const tz = this.camTarget.z;
    const views = this.spotViews;
    let n = 0;
    for (const f of state.map.fishSpots) {
      const x = px2w(f.x);
      const z = px2w(f.y);
      if ((x - tx) ** 2 + (z - tz) ** 2 >= this.viewR(46) ** 2) continue;
      const left = state.fishLeft.get(f.id) ?? FISH_SPOT_MAX;
      if (left <= 0) continue;
      const v = views[n] ?? (views[n] = { x: 0, z: 0, seed: 0, fish: 0 });
      v.x = x;
      v.z = z;
      v.seed = hash2(f.id, 3, 7);
      v.fish = Math.max(1, Math.round((left * SPOT_FISH) / FISH_SPOT_MAX));
      v.rich = (TABLE_LUCK[f.table] ?? 1) > 1;
      n++;
    }
    views.length = n;
    fx.show(views);
    // time wraps every 20 minutes so the shaders keep their precision
    fx.update((performance.now() / 1000) % 1200, this.terrain.waterMat.uniforms.uLight.value as number);
  }

  // ---------------------------------------------------------------- resource nodes (streamed)
  // ---------------------------------------------------------------- third-person camera
  private buildSky() {
    const geo = new THREE.SphereGeometry(300, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color('#3f8fe0') }, mid: { value: new THREE.Color('#8ec5f0') }, bottom: { value: HORIZON.clone() }, k: { value: 1 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform float k; varying vec3 vP;
        void main(){ float h = normalize(vP).y;
          vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.05, 0.6, h)) : bottom;
          c = mix(bottom, c, smoothstep(-0.02, 0.12, h));
          gl_FragColor = vec4(c * k, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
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
    for (let i = 0; i < 22; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, opacity: 0.9, depthWrite: false }));
      const a = Math.random() * Math.PI * 2;
      const d = 120 + Math.random() * 120;
      sp.position.set(Math.cos(a) * d, 45 + Math.random() * 40, Math.sin(a) * d);
      const k = 35 + Math.random() * 45;
      sp.scale.set(k, k * 0.55, 1);
      this.clouds.add(sp);
    }
    this.scene.add(this.clouds);
  }

  /** Drag to orbit, pinch / wheel to zoom, tap (or hold without dragging) to attack. */
  private bindCameraInput() {
    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    const pts = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; drag: boolean }>();
    let pinch = 0;
    let holdTimer = 0;
    let canvasFiring = false; // the fire hold was started here (not by the attack button)
    el.addEventListener('pointerdown', (e) => {
      if (this.editMode) return;
      // a new first finger means no other finger is down: drop any touch whose lift was missed
      // (a stale one made every later drag count as a pinch, so the camera wouldn't turn)
      if (e.isPrimary && pts.size) {
        pts.clear();
        pinch = 0;
      }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), drag: false });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        a.drag = b.drag = true;
        if (canvasFiring) controls.setFireHold(false);
        canvasFiring = false;
        clearTimeout(holdTimer);
      } else {
        // holding still for a moment = keep attacking (guns, chopping)
        holdTimer = window.setTimeout(() => {
          const p = pts.get(e.pointerId);
          if (p && !p.drag && pts.size === 1 && !state.me?.fishing && !this.photo) {
            controls.setFireHold(true);
            canvasFiring = true;
          }
        }, 220);
      }
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p || this.editMode) return;
      if (!p.drag && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) {
        p.drag = true;
        clearTimeout(holdTimer);
      }
      if (pts.size === 1 && p.drag) {
        this.camYaw -= (e.clientX - p.x) * 0.0065 * settings.camSens;
        this.camPitch = Math.max(this.pitchMin, Math.min(this.pitchMax, this.camPitch + (e.clientY - p.y) * 0.0045 * settings.camSens));
      } else if (pts.size === 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.camDistTarget = Math.max(this.distMin, Math.min(this.distMax, this.camDistTarget * (pinch / Math.max(1, d))));
        pinch = d;
        return;
      }
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      pinch = 0;
      clearTimeout(holdTimer);
      if (canvasFiring) controls.setFireHold(false);
      canvasFiring = false;
      if (p && !p.drag && performance.now() - p.t < 220 && e.type === 'pointerup') {
        // (a rod in hand: tapping a fishing spot's ripples picks it to cast at)
        if (!state.me?.fishing && !this.photo && !this.tapFishSpot(e.clientX, e.clientY)) controls.tapFire();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      this.camDistTarget = Math.max(this.distMin, Math.min(this.distMax, this.camDistTarget * (1 + Math.sign(e.deltaY) * 0.1)));
      e.preventDefault();
    }, { passive: false });
  }

  /** Down in the cave (not in a room there)? By where I stand, so the camera knows in the very frame I get there. */
  private get underground(): boolean {
    return !this.interior && this.myZ >= CAVE_TOP;
  }

  /** How high things around the player are, for the camera: the ground, walls and houses (not the cave's rock, which makes way). */
  private camHeights(): Pick<View, 'height' | 'ground' | 'built'> {
    if (this.interior) return { height: (x, z) => this.roomTop(x * TILE, z * TILE) };
    // houses and the like nearby, and the walled buildings (not the one the player is in)
    const near: Block[] = [];
    const reach = this.camDist + 1.5;
    const { x: tx, z: tz } = this.camTarget;
    const close = (b: Block) => b.x0 < tx + reach && b.x1 > tx - reach && b.z0 < tz + reach && b.z1 > tz - reach;
    for (const v of this.structs.values()) if (v.block && close(v.block)) near.push(v.block);
    for (const r of this.roofs) if (close(r) && (tx < r.x0 || tx > r.x1 || tz < r.z0 || tz > r.z1)) near.push(r);
    const m = state.map;
    const cave = this.underground;
    const tile = (x: number, z: number) => m.tiles[Math.floor(z) * m.w + Math.floor(x)];
    const ground: HeightAt = (x, z) => (cave && tile(x, z) === T.CLIFF ? baseHeight(T.CAVE) : groundAt(m, x * TILE, z * TILE));
    let walls = near.length > 0;
    for (let z = Math.floor(tz - reach); !walls && z <= tz + reach; z++) for (let x = Math.floor(tx - reach); !walls && x <= tx + reach; x++) walls = tile(x, z) === T.WALL;
    if (!walls) return { height: ground, ground };
    const built: HeightAt = (x, z) => {
      let h = tile(x, z) === T.WALL ? ground(x, z) + WALL_H : -9;
      for (const b of near) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) h = Math.max(h, b.top);
      return h;
    };
    return { height: (x, z) => Math.max(ground(x, z), built(x, z)), ground, built };
  }

  /** How far over my feet the camera looks: higher in the saddle of a tall animal. */
  private eyeUp(): number {
    return 0.95 + Math.max(0, ((this.ents.get(state.myId)?.mount?.rise ?? 0) - 0.55) * 0.8);
  }

  private updateCamera(dt: number, gy: number) {
    const k = this.editMode ? 1 : 1 - Math.exp(-10 * dt);
    this.camTarget.x += (this.myX - this.camTarget.x) * k;
    this.camTarget.z += (this.myZ - this.camTarget.z) * k;
    this.camTarget.y += (gy + this.eyeUp() - this.camTarget.y) * (1 - Math.exp(-6 * dt));
    this.camDist += (this.camDistTarget - this.camDist) * (1 - Math.exp(-8 * dt));
    // always as far away as the player set it, and on slopes and under cliffs at
    // the angle they set. With a house or a wall between them it goes up, just
    // enough to see the player over it (not in the map editor, which looks down
    // from high above anyway)
    const dist = this.camDist;
    const cave = this.underground;
    if (this.editMode) this.lift.set(0);
    else {
      // my body as it is drawn: a little off a wall it walks along
      const body = this.ents.get(state.myId)?.root.position;
      const x = body?.x ?? this.myX;
      const z = body?.z ?? this.myZ;
      const was = this.bodyWas;
      const vk = this.camSnap ? 0 : 1 - Math.exp(-12 * dt);
      was.vx = vk ? was.vx + ((x - was.x) / Math.max(dt, 0.004) - was.vx) * vk : 0;
      was.vz = vk ? was.vz + ((z - was.z) / Math.max(dt, 0.004) - was.vz) * vk : 0;
      was.x = x;
      was.z = z;
      const view: View = {
        ...this.camHeights(), x, z, feet: gy, vx: was.vx, vz: was.vz, tx: this.camTarget.x, ty: this.camTarget.y, tz: this.camTarget.z,
        yaw: this.camYaw, pitch: this.camPitch, dist, gap: 0.22,
      };
      this.lift.tilt(this.camPitch - this.camPitchWas);
      this.lift.follow(view, dt, this.camSnap);
    }
    const pitch = this.camPitch + this.lift.up;
    this.camPitchWas = this.camPitch;
    const snap = this.camSnap;
    this.camSnap = false;
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const back = Math.cos(pitch) * dist;
    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      sx = (Math.random() - 0.5) * this.shake * 0.4;
      sy = (Math.random() - 0.5) * this.shake * 0.4;
      this.shake = Math.max(0, this.shake - dt * 1.5);
    }
    this.camera.position.set(this.camTarget.x + sinY * back + sx, this.camTarget.y + Math.sin(pitch) * dist + sy, this.camTarget.z + cosY * back);
    const floor = cave && !this.editMode ? gy : this.floorAt(this.camera.position.x * TILE, this.camera.position.z * TILE);
    if (this.camera.position.y < Math.max(floor, WATER_Y) + 0.3) this.camera.position.y = Math.max(floor, WATER_Y) + 0.3;
    if (cave && !this.editMode) {
      const me = this.ents.get(state.myId)?.root.position;
      this.terrain.caveRock.update(me?.x ?? this.myX, me?.z ?? this.myZ, this.camera.position.x, this.camera.position.z, dt, snap);
      if (this.caveRoof) this.caveRoof.visible = this.camera.position.y < this.caveRoofY;
      for (const d of this.caveDoors) d.g.visible = this.terrain.caveRock.at(Math.floor(d.g.position.x - d.nx * 0.5), Math.floor(d.g.position.z - d.nz * 0.5)) < 0.3;
    }
    // looking down from above, it looks a little ahead of the player: more of the way in front shows
    const ahead = this.lift.up ? Math.max(0.25 * dist * Math.min(1, this.lift.up / 0.9), 0.02 * dist - back) : 0;
    this.camera.lookAt(this.camTarget.x - sinY * ahead, this.camTarget.y, this.camTarget.z - cosY * ahead);
    // the ground between us makes way for my body, where it is drawn
    const mine = this.ents.get(state.myId);
    const at = mine?.root.position;
    peekAt(state.map, at?.x ?? this.myX, gy, at?.z ?? this.myZ, 1 + (mine?.mount?.rise ?? 0), mine?.mount ? 0.25 : 0, !this.interior && !cave && !this.editMode);
    this.camera.updateMatrixWorld();
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    fadeUniforms.uFadeOn.value = 1;
    fadeUniforms.uFadeTarget.value.set(this.myX, this.camTarget.y - 0.2, this.myZ).applyMatrix4(this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    this.sky.position.copy(this.camera.position);
    this.clouds.position.set(this.camTarget.x * 0.9, 0, this.camTarget.z * 0.9);
    // character outlines only close to the camera (they double the triangles)
    const olR = this.quality === 'high' ? 260 : 0;
    for (const v of this.ents.values()) {
      const ink = !v.inkOff && v.root.position.distanceToSquared(this.camera.position) < olR;
      if (v.rig?.root.children[1]) v.rig.root.children[1].visible = ink;
      for (const o of v.mount?.inks ?? []) o.visible = ink;
    }
    for (const v of this.idleRigs) if (v.rig!.root.children[1]) v.rig!.root.children[1].visible = v.root.position.distanceToSquared(this.camera.position) < olR;
    const wp = this.tmpV;
    for (const b of this.billboards) {
      b.rotation.y = this.camYaw;
      // flat pictures right in front of the lens would fill the screen
      b.getWorldPosition(wp);
      wp.y += 0.6;
      b.visible = wp.distanceToSquared(this.camera.position) > 2.2;
    }
  }

  private updateNodes() {
    // stream node chunks in view (plus a ring around the player for shadows)
    const R = this.viewR(30);
    const box = new THREE.Box3();
    const want = new Set<string>();
    const cx0 = Math.floor((this.myX - R) / NODE_CHUNK);
    const cx1 = Math.floor((this.myX + R) / NODE_CHUNK);
    const cz0 = Math.floor((this.myZ - R) / NODE_CHUNK);
    const cz1 = Math.floor((this.myZ + R) / NODE_CHUNK);
    const now = performance.now();
    let prepared = 0;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const mx = (cx + 0.5) * NODE_CHUNK - this.myX;
        const mz = (cz + 0.5) * NODE_CHUNK - this.myZ;
        const d = Math.hypot(mx, mz);
        if (d > R + NODE_CHUNK) continue;
        // set up the models of everything around (behind the camera too), a chunk or two a frame,
        // so turning round never has to create them on the spot
        const key = cx + ',' + cz;
        if (!this.nodeChunkReady.has(key) && prepared < 2) {
          this.nodeChunkReady.add(key);
          prepared++;
          for (const id of nodesInChunk(cx, cz)) {
            const n = state.map.nodes[id - 1];
            const vis = nodeVisual(n.kind, false, id);
            if (vis) this.instancer(vis.key);
            const down = nodeVisual(n.kind, true, id);
            if (down) this.instancer(down.key);
          }
        }
        if (d > 9) {
          box.min.set(cx * NODE_CHUNK - 2, -1, cz * NODE_CHUNK - 2);
          box.max.set((cx + 1) * NODE_CHUNK + 2, 7, (cz + 1) * NODE_CHUNK + 2);
          if (!this.frustum.intersectsBox(box)) continue;
        }
        want.add(cx + ',' + cz);
      }
    }
    for (const k of want) this.nodeChunkSeen.set(k, now);
    for (const [k, ids] of this.nodeChunks) {
      // out of view: kept for a few seconds, so swinging the camera back and forth doesn't rebuild them
      if (want.has(k) || now - (this.nodeChunkSeen.get(k) ?? 0) < 4000) continue;
      for (const id of ids) this.hideNode(id);
      this.nodeChunks.delete(k);
      this.nodeChunkSeen.delete(k);
    }
    let built = 0;
    for (const k of want) {
      if (this.nodeChunks.has(k) || built > 14) continue;
      const [cx, cz] = k.split(',').map(Number);
      const ids = nodesInChunk(cx, cz);
      for (const id of ids) this.showNode(id);
      this.nodeChunks.set(k, ids);
      built++;
    }
  }

  private showNode(id: number) {
    const n = state.map.nodes[id - 1];
    const vis = nodeVisual(n.kind, state.nodesDown.has(id), id);
    if (!vis) return;
    const inst = this.instancer(vis.key);
    if (!inst) return;
    const x = px2w(n.x);
    const z = px2w(n.y);
    const y = vis.float !== undefined ? WATER_Y + vis.float : groundAt(state.map, n.x, n.y) - 0.02;
    const yaw = this.nodeYaw(id, vis, inst.mesh.geometry);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(vis.scale, vis.scale * (vis.exact ? 1 : 0.92 + hash2(id, 1, 3) * 0.16), vis.scale));
    const idx = inst.add(m, vis.color);
    this.nodeSlots.set(id, { key: vis.key, idx, m });
    if (n.kind === 'deco_lamp') this.nodeLights.set(id, { x, y: y + 2.1, z, r: 6, when: 'night', color: 0xfff0c0 });
  }

  /** Which way a prop faces: turned by hand in the map editor, or as the map code would have it. */
  private nodeYaw(id: number, vis: { free?: boolean }, geo: THREE.BufferGeometry): number {
    const n = state.map.nodes[id - 1];
    if (n.rot !== undefined) return n.rot;
    // a hut, a rack, a log: as the map code laid its rectangle
    if (n.face !== undefined) return n.face;
    if (n.kind === 'deco_boat') return mooredYaw(n.x, n.y, geo, id);
    // the bench model's seat faces +z, which is +y on the map
    const look = n.kind === 'deco_bench' ? benchFacing(state.map, n.x, n.y) : null;
    if (look) return Math.atan2(look.dx, look.dy);
    // one not turned by the map code: along the map's x
    if (NODE_KINDS[n.kind]?.box) return 0;
    return n.kind.startsWith('deco_') && !vis.free ? (Math.round(hash2(id, 7, 1) * 4) * Math.PI) / 2 : hash2(id, 5, 2) * Math.PI * 2;
  }

  private hideNode(id: number) {
    const s = this.nodeSlots.get(id);
    if (!s) return;
    this.inst.get(s.key)?.remove(s.idx);
    this.nodeSlots.delete(id);
    this.nodeLights.delete(id);
  }

  private refreshNode(id: number) {
    const slot = this.nodeSlots.get(id);
    if (!slot) return;
    // the last blow: a tree topples, a rock breaks apart (the stump appears at once)
    if (state.nodesDown.has(id)) this.startFall(id, slot);
    this.nodeShakes.delete(id);
    this.hideNode(id);
    this.showNode(id);
  }

  /** Which way a blow on node `id` pushes it: away from my character when I'm the one near it. */
  private pushDir(id: number): { dx: number; dz: number } {
    const n = state.map.nodes[id - 1];
    const me = state.myEnt();
    let dx = me ? n.x - me.rx : 0;
    let dz = me ? n.y - me.ry : 0;
    const d = Math.hypot(dx, dz);
    if (!me || d > 160 || d < 1) {
      const a = hash2(id, 9, 4) * Math.PI * 2;
      return { dx: Math.cos(a), dz: Math.sin(a) };
    }
    dx /= d;
    dz /= d;
    return { dx, dz };
  }

  // ---------------------------------------------------------------- aimed throwing
  private throwAim: { t0: number; arc: THREE.Line; ring: THREE.Group } | null = null;
  get throwAiming(): boolean {
    return !!this.throwAim;
  }
  throwFrac = 1;
  setThrowFrac(f: number) {
    this.throwFrac = Math.max(0, Math.min(1, f));
  }
  /** My character acting out each emote, as small transparent pictures (data
   * URLs) for the emote wheel; made once per skin. */
  private emotePics: { key: string; urls: Map<string, string> } | null = null;
  emotePreviews(ids: string[], size = 168): Map<string, string> {
    const skin = state.myEnt()?.snap.s ?? DEFAULT_LOOK_CODE;
    const key = skin + '|' + ids.join(',');
    if (this.emotePics?.key === key) return this.emotePics.urls;
    const urls = new Map<string, string>();
    const rig = playerRig(skin, 1);
    if (!rig) return urls;
    wear(rig, '', undefined, true);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.5, 3, 2.5);
    scene.add(sun, rig.root);
    // seen a little from the side and above, the whole body in frame
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    cam.position.set(0.25, 0.85, 2.7);
    cam.lookAt(0, 0.5, 0);
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const buf = new Uint8Array(size * size * 4);
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d')!;
    const r = this.renderer;
    // the ink lines are sized for the screen; these pictures are small
    const ink = { res: inkUniforms.uInkRes.value.clone(), px: inkUniforms.uInkPx.value };
    inkUniforms.uInkRes.value.set(size, size);
    inkUniforms.uInkPx.value = size / 110;
    const clear = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    let face: Face | undefined;
    for (const id of ids) {
      // held at a telling moment of the motion (the damped joints settle first)
      const t = EMOTE_SNAP[id] ?? 1;
      // a bow and sitting read best from the side
      rig.root.rotation.y = id === 'sit' || id === 'bow' ? 1.15 : 0.45;
      for (let k = 0; k < 30; k++) animateRig(rig, { speed: 0, walk: 1.5, run: 3.5, sprint: 6, t, emote: id, emoteT: t }, 1 / 30);
      // rare emotes: the face too
      const def = EMOTE_BY_ID[id];
      // rare emotes are shown closer, so the face reads
      if (def?.face) {
        cam.position.set(0.12, 0.72, 1.55);
        cam.lookAt(0, 0.56, 0);
        rig.root.rotation.y = 0.25;
      } else {
        cam.position.set(0.25, 0.85, 2.7);
        cam.lookAt(0, 0.5, 0);
      }
      if (def?.face && rig.chibi) rig.chibi.face(def.face, t);
      else if (def?.face) {
        face ??= makeFace(rig);
        drawFace(face, def.face, t, 1);
      } else {
        rig.chibi?.face(null, 0);
        if (face) drawFace(face, 'hearts', 0, 0);
      }
      rig.root.updateMatrixWorld(true);
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(scene, cam);
      r.readRenderTargetPixels(rt, 0, 0, size, size, buf);
      const img = g.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      g.putImageData(img, 0, 0);
      urls.set(id, cv.toDataURL());
    }
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
    inkUniforms.uInkRes.value.copy(ink.res);
    inkUniforms.uInkPx.value = ink.px;
    rt.dispose();
    for (const m of rig.mats) m.dispose();
    if (face) disposeFace(face);
    // (made again next time if a hat or backpack was still on its way)
    this.emotePics = rig.chibi && comingFor(rig.chibi.look) ? null : { key, urls };
    return urls;
  }

  // ---------------------------------------------------------------- house pictures (upgrade window)
  private housePics = new Map<string, string>();
  private houseJobs: { key: string; look: HouseLook; done: ((url: string) => void)[] }[] = [];
  housePicture(look: HouseLook, done: (url: string) => void) {
    const key = JSON.stringify([look.floors, look.color, !!look.transmitter, !!look.solar, !!look.windmill, !!look.generator]);
    const have = this.housePics.get(key);
    if (have) return done(have);
    const job = this.houseJobs.find((j) => j.key === key);
    if (job) return void job.done.push(done);
    this.houseJobs.push({ key, look, done: [done] });
    if (this.houseJobs.length === 1) requestAnimationFrame(() => this.nextHousePicture());
  }
  private nextHousePicture() {
    const j = this.houseJobs.shift();
    if (!j) return;
    let url: string | null = null;
    try {
      url = this.drawHouse(j.look);
    } catch (e) {
      console.warn('house picture', e);
    }
    if (url) {
      this.housePics.set(j.key, url);
      for (const d of j.done) d(url);
    }
    if (this.houseJobs.length) requestAnimationFrame(() => this.nextHousePicture());
  }
  /** The house a little from the left and above, on a soft round shadow, with a clear background. */
  private drawHouse(look: HouseLook): string | null {
    const mh = makeModelHouse({ ...look, running: false }, false);
    if (!mh) return null;
    const W = 224;
    const H = 168;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(-3, 6, 5);
    scene.add(sun);
    scene.add(mh.group);
    const box = new THREE.Box3().setFromObject(mh.group);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const spot = new THREE.Mesh(new THREE.CircleGeometry(Math.max(size.x, size.z) * 0.62, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.14, depthWrite: false }));
    spot.position.set(c.x, 0.01, c.z);
    scene.add(spot);
    const cam = new THREE.PerspectiveCamera(22, W / H, 0.1, 200);
    const d = Math.max(size.x * 1.05, size.y * 1.45, size.z) * 2.7;
    cam.position.set(c.x - d * 0.5, c.y + d * 0.42, c.z + d * 0.8);
    cam.lookAt(c.x, c.y * 0.92, c.z);
    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const r = this.renderer;
    const ink = { res: inkUniforms.uInkRes.value.clone(), px: inkUniforms.uInkPx.value };
    inkUniforms.uInkRes.value.set(W, H);
    inkUniforms.uInkPx.value = 1.2;
    const clear = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, cam);
    const buf = new Uint8Array(W * H * 4);
    r.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
    inkUniforms.uInkRes.value.copy(ink.res);
    inkUniforms.uInkPx.value = ink.px;
    rt.dispose();
    mh.anim?.dispose();
    mh.dispose();
    spot.geometry.dispose();
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(W, H);
    for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    g.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }

  // ---------------------------------------------------------------- equipment window picture
  private gear: GearView | null = null;

  /**
   * My character standing for the equipment window, wearing what I have on: a
   * canvas that keeps drawing a slow idle while it is on the page and turns when
   * dragged. The window is redrawn often, so the same canvas is handed back each
   * time; once it has left the page it is let go.
   */
  gearCanvas(): HTMLCanvasElement | null {
    const me = state.me;
    const skin = state.myEnt()?.snap.s ?? DEFAULT_LOOK_CODE;
    const worn = me && (me.equip.hat || me.equip.back) ? `${me.equip.hat?.id ?? ''}|${me.equip.back?.id ?? ''}` : '';
    if (this.gear && this.gear.skin !== skin) this.dropGear();
    if (!this.gear) {
      const rig = playerRig(skin, 1, 'high');
      if (!rig) return null;
      this.gear = this.makeGear(skin, rig);
    }
    const g = this.gear;
    if (g.worn.key !== worn) g.worn = wear(g.rig, worn, g.worn);
    return g.canvas;
  }

  private makeGear(skin: string, rig: Rig): GearView {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1.5, 3, 2.5);
    scene.add(sun, rig.root);
    // a soft round shadow to stand on
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
    spot.position.y = 0.002;
    scene.add(spot);
    const canvas = document.createElement('canvas');
    canvas.className = 'gear-canvas';
    const g: GearView = {
      skin, rig, scene, spot, canvas, ctx: canvas.getContext('2d')!, cam: new THREE.PerspectiveCamera(26, 0.75, 0.1, 20),
      rt: null, img: null, buf: null, worn: wear(rig, ''), yaw: 0.45, spin: 0, last: 0, gone: 0, raf: 0, drag: null,
    };
    // drag sideways to turn it; let go and it eases to a stop
    canvas.addEventListener('pointerdown', (e) => {
      g.drag = { x: e.clientX, id: e.pointerId };
      g.spin = 0;
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!g.drag || g.drag.id !== e.pointerId) return;
      const dx = e.clientX - g.drag.x;
      g.drag.x = e.clientX;
      g.yaw += dx * 0.012;
      g.spin = dx * 0.012 * 60;
    });
    const up = (e: PointerEvent) => {
      if (g.drag?.id === e.pointerId) g.drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    const tick = (now: number) => {
      if (this.gear !== g) return;
      if (!canvas.isConnected) {
        g.gone ||= now;
        if (now - g.gone > 1500) return this.dropGear();
      } else {
        g.gone = 0;
        // about 30 pictures a second is plenty for a figure standing still
        if (now - g.last > 33) {
          const dt = Math.min(0.1, (now - (g.last || now)) / 1000);
          g.last = now;
          this.guard('gear', () => this.drawGear(g, now / 1000, dt));
        }
      }
      g.raf = requestAnimationFrame(tick);
    };
    g.raf = requestAnimationFrame(tick);
    return g;
  }

  private drawGear(g: GearView, t: number, dt: number) {
    const box = g.canvas.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) return;
    const pr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(box.width * pr);
    const h = Math.round(box.height * pr);
    if (!g.rt || g.rt.width !== w || g.rt.height !== h) {
      g.rt?.dispose();
      g.rt = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
      g.rt.texture.colorSpace = THREE.SRGBColorSpace;
      g.canvas.width = w;
      g.canvas.height = h;
      g.buf = new Uint8Array(w * h * 4);
      g.img = g.ctx.createImageData(w, h);
    }
    if (!g.drag) {
      g.yaw += g.spin * dt;
      g.spin *= Math.pow(0.04, dt);
    }
    g.rig.root.rotation.y = g.yaw;
    animateRig(g.rig, { speed: 0, walk: 1.5, run: 3.5, sprint: 6, t }, dt);
    // the whole figure with room for a hat, a little from above
    const cam = g.cam;
    cam.aspect = w / h;
    const fit = Math.max(1, 0.62 / cam.aspect);
    cam.position.set(0, 0.78, 3.05 * fit);
    cam.lookAt(0, 0.56, 0);
    cam.updateProjectionMatrix();
    g.rig.root.updateMatrixWorld(true);
    const r = this.renderer;
    const ink = { res: inkUniforms.uInkRes.value.clone(), px: inkUniforms.uInkPx.value };
    inkUniforms.uInkRes.value.set(w, h);
    inkUniforms.uInkPx.value = 1.5 * pr;
    const clear = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.setRenderTarget(g.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(g.scene, cam);
    r.readRenderTargetPixels(g.rt, 0, 0, w, h, g.buf!);
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
    inkUniforms.uInkRes.value.copy(ink.res);
    inkUniforms.uInkPx.value = ink.px;
    // the picture comes out upside down
    const row = w * 4;
    for (let y = 0; y < h; y++) g.img!.data.set(g.buf!.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    g.ctx.putImageData(g.img!, 0, 0);
  }

  private dropGear() {
    const g = this.gear;
    if (!g) return;
    this.gear = null;
    cancelAnimationFrame(g.raf);
    g.rt?.dispose();
    for (const m of g.rig.mats) m.dispose();
    g.spot.geometry.dispose();
    (g.spot.material as THREE.Material).dispose();
    g.canvas.remove();
  }

  throwDir(): { x: number; y: number } {
    return { x: -Math.sin(this.camYaw), y: -Math.cos(this.camYaw) };
  }

  // ---------------------------------------------------------------- fishing aim
  /** a ring of four arcs on the water round the spot my cast would go to */
  private fishAim: THREE.Group | null = null;
  fishPick = 0;

  /** A tap on the view with a rod in hand: the fishing spot in reach drawn nearest the finger (within a thumb's width) is picked. */
  private tapFishSpot(cx: number, cy: number): boolean {
    const me = state.me;
    const ent = state.myEnt();
    const rod = me?.equip.hand ? ITEMS[me.equip.hand.id]?.rod : undefined;
    if (!me || !ent || !rod || me.inside) return false;
    const r = this.renderer.domElement.getBoundingClientRect();
    let pick = 0;
    let best = 60;
    for (const f of state.map.fishSpots) {
      if (Math.hypot(f.x - ent.rx, f.y - ent.ry) >= rod.range + 10) continue;
      if (!rod.noDeplete && (state.fishLeft.get(f.id) ?? FISH_SPOT_MAX) <= 0) continue;
      const v = this.tmpV.set(px2w(f.x), WATER_Y, px2w(f.y)).project(this.camera);
      if (v.z > 1) continue; // behind the camera
      const d = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - cx, r.top + ((1 - v.y) / 2) * r.height - cy);
      if (d < best) {
        best = d;
        pick = f.id;
      }
    }
    if (!pick) return false;
    this.fishPick = pick;
    this.setFishAim(pick);
    return true;
  }
  setFishAim(spotId: number | null) {
    const spot = spotId && !this.photo ? state.map.fishSpots.find((s) => s.id === spotId) : undefined;
    if (!spot) {
      if (this.fishAim) this.fishAim.visible = false;
      return;
    }
    if (!this.fishAim) {
      const g = new THREE.Group();
      const gold = new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, fog: false });
      for (let i = 0; i < 4; i++) {
        const arc = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.02, 14, 1, (i * Math.PI) / 2 + 0.2, Math.PI / 2 - 0.4), gold);
        arc.rotation.x = -Math.PI / 2;
        g.add(arc);
      }
      const inner = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.6, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      inner.rotation.x = -Math.PI / 2;
      g.add(inner);
      this.scene.add(g);
      this.fishAim = g;
    }
    this.fishAim.visible = true;
    this.fishAim.position.set(px2w(spot.x), WATER_Y + 0.04, px2w(spot.y));
  }

  /** The aim ring breathes and turns slowly, so it reads as "this one". */
  private pulseFishAim(now: number) {
    const g = this.fishAim;
    if (!g?.visible) return;
    const t = now / 1000;
    g.scale.setScalar(1 + 0.06 * Math.sin(t * 3.4));
    g.rotation.y = t * 0.5;
  }
  setThrowAim(on: boolean, thrown = false) {
    if (on && !this.throwAim) {
      const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 28 }, () => new THREE.Vector3())), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.22, gapSize: 0.14, transparent: true, opacity: 0.9, depthTest: false }));
      arc.renderOrder = 30;
      arc.frustumCulled = false;
      const ring = new THREE.Group();
      const edge = new THREE.Mesh(new THREE.RingGeometry(0.84, 1, 48), new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 1, depthTest: false, side: THREE.DoubleSide }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(0.84, 48), new THREE.MeshBasicMaterial({ color: 0xff6b4a, transparent: true, opacity: 0.32, depthTest: false, side: THREE.DoubleSide }));
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.08, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, side: THREE.DoubleSide }));
      for (const m of [edge, fill, dot]) {
        m.rotation.x = -Math.PI / 2;
        m.renderOrder = 30;
        ring.add(m);
      }
      dot.scale.setScalar(1);
      this.scene.add(arc, ring);
      this.throwAim = { t0: performance.now(), arc, ring };
      this.updateThrowAim();
    } else if (!on && this.throwAim) {
      this.scene.remove(this.throwAim.arc, this.throwAim.ring);
      this.throwAim.arc.geometry.dispose();
      this.throwAim = null;
      const v = this.ents.get(state.myId);
      if (thrown && v) v.tossT0 = performance.now();
    }
  }
  /** Arc from the hand to where it lands, and the blast circle there. */
  private updateThrowAim() {
    const ta = this.throwAim;
    const me = state.myEnt();
    const wpn = ITEMS[state.me?.equip.hand?.id ?? '']?.weapon;
    if (!ta || !me || !wpn || wpn.kind !== 'throw') {
      if (ta) this.setThrowAim(false);
      return;
    }
    const d = this.throwDir();
    const dist = Math.max(throwMinDistance(wpn), throwDistance(wpn) * this.throwFrac);
    const sx = me.rx;
    const sy = me.ry;
    const ex = sx + d.x * dist;
    const ey = sy + d.y * dist;
    const y0 = this.floorAt(sx, sy) + 1.3;
    const y1 = this.interior ? this.interior.floor : Math.max(WATER_Y, groundAt(state.map, ex, ey));
    const pos = ta.arc.geometry.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    const peak = 0.6 + dist / TILE / 6;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      pos.setXYZ(i, px2w(sx + (ex - sx) * t), y0 + (y1 - y0) * t + peak * 4 * t * (1 - t), px2w(sy + (ey - sy) * t));
    }
    pos.needsUpdate = true;
    ta.arc.computeLineDistances();
    ta.ring.position.set(px2w(ex), y1 + 0.05, px2w(ey));
    ta.ring.scale.setScalar((wpn.radius ?? 40) / TILE);
  }

  /** ms until the blow of the axe or pickaxe swinging nearest (x,y) (sim px) lands; 0 when none. */
  private strikeDelay(x: number, y: number): number {
    let best = 0;
    let bd = 90;
    for (const [id, e] of state.ents) {
      if (e.snap.k !== 'p' || !STRIKE_TOOLS.has(e.snap.e ?? '')) continue;
      const d = Math.hypot(e.rx - x, e.ry - y);
      if (d >= bd) continue;
      bd = d;
      const rate = ITEMS[e.snap.e!]?.weapon?.rate ?? 1.5;
      best = Math.min(800, 920 / rate) * STRIKE_HIT;
      void id;
    }
    return best;
  }

  private lastGather: { x: number; y: number; z: number; t: number } | null = null;
  gatherScreenPos(): { x: number; y: number } | null {
    const v = this.tmpV2;
    const g = this.lastGather;
    if (g && performance.now() - g.t < 900) v.set(g.x, g.y, g.z);
    else {
      const me = this.ents.get(state.myId);
      if (!me) return null;
      v.copy(me.root.position);
      v.y += 1.2;
    }
    v.project(this.camera);
    if (v.z > 1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }

  private hitNode(id: number) {
    const n = state.map.nodes[id - 1];
    if (n) this.lastGather = { x: px2w(n.x), y: groundAt(state.map, n.x, n.y) + 1.1, z: px2w(n.y), t: performance.now() };
    if (!this.nodeSlots.has(id)) return;
    const p = this.pushDir(id);
    this.nodeShakes.set(id, { t0: performance.now(), ...p });
  }

  private startFall(id: number, slot: { key: string; m: THREE.Matrix4 }) {
    const model = getModel(slot.key);
    const n = state.map.nodes[id - 1];
    const kind = NODE_KINDS[n.kind];
    if (!model || !kind || (kind.tool !== 'axe' && kind.tool !== 'pickaxe')) return;
    const obj = new THREE.Mesh(model.geometry, model.material);
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    slot.m.decompose(pos, q, sc);
    obj.position.copy(pos);
    obj.quaternion.copy(q);
    obj.scale.copy(sc);
    obj.castShadow = true;
    this.scene.add(obj);
    const p = this.pushDir(id);
    // topple away from the chopper: rotate about the horizontal axis across the push
    const axis = new THREE.Vector3(p.dz, 0, -p.dx).normalize();
    const rock = kind.tool === 'pickaxe';
    this.fallers.push({ obj, t0: performance.now(), axis, base: q.clone(), rock, s: sc.clone(), kind: n.kind });
    if (rock) {
      // chunks and dust
      this.burst(pos.x, pos.y + 0.5, pos.z, 0x8d8d8d, 14);
      this.burst(pos.x, pos.y + 0.4, pos.z, 0xbdb5a6, 8);
      if (!playClip('rock_break', this.volAtW(pos.x, pos.z))) sfx('mine', 0.8);
    }
  }

  /** Per frame: wobble hit nodes, animate falling trees and breaking rocks. */
  private updateNodeFx(now: number) {
    const q = this.tmpQ;
    const pos = this.tmpV;
    const sc = new THREE.Vector3();
    const base = new THREE.Quaternion();
    const tilt = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const [id, sh] of this.nodeShakes) {
      const slot = this.nodeSlots.get(id);
      const t = (now - sh.t0) / 1000;
      if (!slot || t > 0.45) {
        if (slot) this.inst.get(slot.key)?.setMatrix(slot.idx, slot.m);
        this.nodeShakes.delete(id);
        continue;
      }
      slot.m.decompose(pos, base, sc);
      const kind = NODE_KINDS[state.map.nodes[id - 1].kind];
      const fade = 1 - t / 0.45;
      if (kind?.tool === 'pickaxe') {
        // a rock jolts and squashes a little
        const k = Math.sin(t * 60) * 0.05 * fade;
        sc.multiply(this.tmpV2.set(1 + k, 1 - k, 1 + k));
        pos.x += sh.dx * 0.04 * fade;
        pos.z += sh.dz * 0.04 * fade;
        m.compose(pos, base, sc);
      } else {
        // a tree sways away from the blow and springs back
        axis.set(sh.dz, 0, -sh.dx).normalize();
        tilt.setFromAxisAngle(axis, Math.sin(t * 22) * 0.09 * fade);
        m.compose(pos, q.copy(tilt).multiply(base), sc);
      }
      this.inst.get(slot.key)?.setMatrix(slot.idx, m);
    }
    for (let i = this.fallers.length - 1; i >= 0; i--) {
      const f = this.fallers[i];
      const t = (now - f.t0) / 1000;
      if (f.rock) {
        // breaks apart: shrinks and sinks fast
        const k = Math.max(0, 1 - t / 0.35);
        f.obj.scale.copy(f.s).multiplyScalar(0.2 + 0.8 * k);
        f.obj.position.y -= 0.01;
        if (t > 0.35) {
          this.scene.remove(f.obj);
          this.fallers.splice(i, 1);
        }
        continue;
      }
      // a tree topples: slow start, faster fall, a small bounce, then sinks away
      const fall = Math.min(1, t / 1.1);
      let ang = (Math.PI / 2) * fall * fall;
      if (t > 1.1 && t < 1.35) ang -= Math.sin(((t - 1.1) / 0.25) * Math.PI) * 0.08;
      tilt.setFromAxisAngle(f.axis, ang);
      f.obj.quaternion.copy(tilt).multiply(f.base);
      if (t >= 1.1 && !f.obj.userData.thud) {
        f.obj.userData.thud = true;
        const tip = this.tmpV2.set(0, 2.2 * f.s.y, 0).applyQuaternion(f.obj.quaternion).add(f.obj.position);
        const [crown, chips] = FALL_BITS[f.kind] ?? [0x6d8b3a, 0xa1887f];
        this.burst(tip.x, tip.y + 0.2, tip.z, crown, 10);
        this.burst(f.obj.position.x, f.obj.position.y + 0.3, f.obj.position.z, chips, 6);
        if (!playClip('tree_fall', this.volAtW(f.obj.position.x, f.obj.position.z))) sfx('chop', 0.9);
      }
      if (t > 1.6) f.obj.position.y -= 0.02;
      if (t > 2.4) {
        this.scene.remove(f.obj);
        this.fallers.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------- crates
  private upsertCrate(id: number) {
    const c = state.crates.get(id);
    const cur = this.crates.get(id);
    if (!c) {
      if (cur) {
        this.scene.remove(cur.obj);
        this.labels.remove(cur.label);
      }
      this.crates.delete(id);
      return;
    }
    const key = 'crate_' + c.type + (c.ready ? '' : '_open');
    if (cur && cur.key === key) return;
    if (cur) this.scene.remove(cur.obj);
    const x = px2w(c.x);
    const z = px2w(c.y);
    const gy = groundAt(state.map, c.x, c.y);
    const yawC = hash2(id, 2, 2) * 0.6 - 0.3;
    const glbKey = c.type === 'treasure' && hasAsset('treasure') ? 'treasure' : hasAsset('lootcrate') ? 'lootcrate' : '';
    const obj = (c.ready && glbKey ? this.placeModel(glbKey, x, gy, z, yawC, glbKey === 'lootcrate' ? CRATE_TINT[c.type] : undefined) : null) ?? this.placeModel(key, x, gy, z, yawC)!;
    let label = cur?.label;
    if (c.dynamic && !label) {
      const names: Record<string, string> = { airdrop: '📦 공중 보급', heli: '🚁 헬기 보급', treasure: '💎 보물', wreck: '🚢 난파선 상자' };
      label = this.labels.add('crate-label', names[c.type] ?? '');
      label.outdoor = true;
      label.pos.set(x, obj.position.y + 1.2, z);
    }
    this.crates.set(id, { obj, key, label });
  }

  // ---------------------------------------------------------------- shipwrecks
  /** Show the wreck on the beach (a new one replaces the last, which sinks). */
  private setWreck(wr: WreckState | null) {
    const now = performance.now();
    for (const o of this.wrecks) if (!o.sinkAt && o.id !== wr?.id) o.sinkAt = now;
    if (!wr || this.wrecks.some((o) => o.id === wr.id)) return;
    const g = makeWreck();
    // the hull lies in the shallows just off the sand, its keel on the bottom
    const bed = Math.max(-0.6, groundAt(state.map, wr.x, wr.y));
    g.position.set(px2w(wr.x), bed + 1.0, px2w(wr.y));
    g.rotation.y = -wr.rot;
    // what was thrown up the beach lies on the ground (or floats) wherever it ended up
    g.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (const m of g.userData.strewn as THREE.Object3D[]) {
      m.getWorldPosition(v);
      m.position.y = Math.max(WATER_Y, groundAt(state.map, v.x * TILE, v.z * TILE)) + (m.userData.lift as number) - g.position.y;
    }
    this.scene.add(g);
    this.wrecks.push({ id: wr.id, g, sinkAt: 0 });
  }

  /** Fish swim about in their tanks, and sprinklers turn and spray, when they are on show near the camera; plants outside grow. */
  private updateAnims(dt: number) {
    if ((this.growT += dt) > 1) {
      this.growT = 0;
      for (const id of this.structs.keys()) {
        const s = state.structs.get(id);
        if (s?.plots) this.upsertStruct(s);
      }
    }
    for (const v of this.anims) {
      if (!v.obj.visible) continue;
      const p = v.obj.position;
      if (Math.abs(p.x - this.myX) > 28 || Math.abs(p.z - this.myZ) > 28) continue;
      v.anim!.update(dt);
    }
  }

  private growT = 0;

  /** A sunk wreck slides under the water over four seconds, then is gone. */
  private sinkWrecks(dt: number, now: number) {
    for (const o of [...this.wrecks]) {
      if (!o.sinkAt) continue;
      o.g.position.y -= dt * 0.9;
      o.g.rotation.x -= dt * 0.04;
      if (now - o.sinkAt > 4000) {
        this.scene.remove(o.g);
        o.g.traverse((c) => (c as THREE.Mesh).geometry?.dispose());
        this.wrecks.splice(this.wrecks.indexOf(o), 1);
      }
    }
  }

  // ---------------------------------------------------------------- structures
  private removeStruct(id: number) {
    const v = this.structs.get(id);
    if (!v) return;
    this.scene.remove(v.obj);
    if (v.roof) this.scene.remove(v.roof);
    this.labels.remove(v.label);
    if (v.anim) {
      v.anim.dispose();
      this.anims.delete(v);
    }
    v.dispose?.();
    this.structs.delete(id);
    this.grass.cover(id, null);
    // its HP bar and the bullet holes on it go with it (they hung in the air after a
    // shot fence was picked up, like an invisible thing left behind)
    const bar = this.hpBars.get('struct' + id);
    if (bar) {
      this.labels.remove(bar.label);
      this.hpBars.delete('struct' + id);
    }
    this.holes = this.holes.filter((hl) => {
      if (hl.sid !== id) return true;
      this.scene.remove(hl.obj);
      hl.obj.material.dispose();
      return false;
    });
  }

  private upsertStruct(s: Struct) {
    const key = structKey(s);
    const cur = this.structs.get(s.id);
    if (cur && cur.key === key) return;
    this.removeStruct(s.id);
    const v = this.buildStruct(s, false);
    v.key = key;
    this.structs.set(s.id, v);
    if (v.anim) this.anims.add(v);
    this.grass.cover(s.id, groundUnder(s));
  }

  private buildStruct(s: Struct, ghost: boolean): StructView {
    const m = state.map;
    const x = px2w(s.x);
    const z = px2w(s.y);
    const host = s.room ? state.structs.get(roomHome(s.room)) : undefined;
    // stacked furniture sits on top of the piece below
    const gy = (host ? standHeight(m, host.x, host.y) + 0.03 : groundAt(m, s.x, s.y)) + (s.lift ?? 0);
    const g = new THREE.Group();
    g.position.set(x, gy, z);
    const view: StructView = { obj: g, key: '' };
    const add = (key: string, yaw = 0, color?: string, dx = 0, dz = 0, scale = 1) => {
      const model = getModel(key);
      if (!model) return null;
      const mat = color ? (model.material as THREE.MeshLambertMaterial).clone() : model.material;
      if (color) (mat as THREE.MeshLambertMaterial).color.set(color);
      const mesh = new THREE.Mesh(model.geometry, mat);
      mesh.rotation.y = yaw;
      mesh.position.set(dx, 0, dz);
      mesh.scale.setScalar(scale);
      mesh.castShadow = !ghost;
      mesh.receiveShadow = true;
      if (model.glass) {
        const panes = new THREE.Mesh(model.glass.geometry, model.glass.material);
        panes.renderOrder = 3; // after what is seen through it
        mesh.add(panes);
      }
      g.add(mesh);
      return mesh;
    };
    const rot = ((s.rot ?? 0) % 4 + 4) % 4;
    const yaw = rot % 2 ? Math.PI / 2 : 0;
    const k = s.kind;
    const FENCES = ['fence', 'fence_mint', 'fence_blush', 'gate', 'lock_door', 'stone_wall', 'shooting_plate'];
    let houseTop = 3.2;
    if (s.house) {
      if (s.house.stage === 'house') {
        // the house model with its siding in the house's paint (its own blue until one is chosen), and its upgrades on show
        const hd = s.house;
        const mh = makeModelHouse({ floors: hd.floors, color: hd.colorSet ? hd.color : '', transmitter: hd.transmitter, solar: hd.solar, windmill: hd.windmill, generator: hd.generator, running: hd.generator && hd.fuelUntil > state.serverTime }, !ghost);
        if (mh) {
          g.add(mh.group);
          if (mh.anim) view.anim = mh.anim;
          houseTop = mh.height;
          if (ghost) mh.dispose();
          else view.dispose = mh.dispose;
        } else {
          const h = makeHouse(hd.color, hd.darkFloor, hd.floors === 2);
          g.add(h.body);
          view.roof = h.roof;
          h.roof.position.copy(g.position);
          h.roof.rotation.y = -rot * (Math.PI / 2);
          this.scene.add(h.roof);
        }
        view.light = { x, y: gy + 1.2, z, r: 6, when: 'night' };
      } else {
        add('tent'); // (on its own spot: it blocks where it stands)
      }
      if (!ghost) {
        view.label = this.labels.add('name owner', `${escapeHtml(s.ownerName)}의 ${s.house.stage === 'house' ? '집' : '텐트'}`);
        view.label.pos.set(x, gy + (s.house.stage === 'house' ? houseTop + 0.4 : 2), z);
      }
    } else if (FENCES.includes(k)) {
      g.add(makeBarrier(k, yaw, s.color, !!s.open));
    } else if (k === 'boat') {
      const [bdx, bdy] = doorDir(rot);
      const boatFace = s.face ?? Math.atan2(bdy, bdx);
      const b = getModel('boat');
      if (b) {
        b.geometry.computeBoundingBox();
        const bb = b.geometry.boundingBox!;
        const hull = new THREE.Mesh(b.geometry, b.material);
        hull.rotation.y = (bb.max.x - bb.min.x > bb.max.z - bb.min.z ? Math.PI / 2 : 0) + Math.PI + Math.atan2(Math.cos(boatFace), Math.sin(boatFace));
        hull.castShadow = !ghost;
        g.add(hull);
      }
      g.position.y = WATER_Y + 0.07;
    } else if (k === 'bench') {
      add('bench', yaw);
    } else if (k === 'table') {
      add('picnic');
    } else if (k === 'fireplace') {
      // the brick fireplace (3D from its picture when made), with its glow
      if (hasAsset('fireplace')) add('fireplace');
      else g.add(makeStandee(k, 1.4));
      view.light = { x, y: gy + 0.6, z, r: 7, when: 'always' };
    } else if (k === 'sprinkler' && hasAsset('sprinkler')) {
      // its head turns and it sprays only while the house's power runs it
      const sp = new Sprinkler(getModel('sprinkler')!, !!s.powered && !ghost, !ghost);
      g.add(sp.obj);
      if (sp.running) view.anim = sp;
    } else if (hasAsset(k) && FURNITURE_3D.has(k)) {
      add(k);
    } else if (k === 'planter' || k === 'slab_planter' || k === 'crop') {
      const y = yardPlants(s, state.serverTime, ghost);
      g.add(y.group);
      view.anim = y.anim;
    } else if (k === 'garden_firepit') {
      // round stone-walled pit with greenery, a small fire inside (as on its icon)
      g.add(makeFirepit());
      this.addFire(0, 0.24, 0, 0.8, g);
      view.light = { x, y: gy + 0.6, z, r: 7, when: 'always' };
    } else if (['matches', 'bonfire'].includes(k)) {
      this.addFire(0, 0, 0, k === 'bonfire' ? 1.3 : 1, g);
      view.light = { x, y: gy + 0.6, z, r: 7, when: 'always' };
    } else if (k === 'mini_turret' || k === 'auto_defender' || k === 'marksman') {
      // the auto turret is the plain white one, the mini turret brown-red, the marksman purple
      add('turret', 0, (s.turret?.disabledUntil ?? 0) > state.serverTime ? '#777777' : k === 'mini_turret' ? '#d06050' : k === 'marksman' ? '#9a6bc0' : undefined);
    } else if (k === 'vending') {
      // a player's machine shows what its owner put in it
      const goods = [...new Set((s.vend?.sells ?? []).map((l) => l.stack.id))].filter((id) => ITEMS[id] && !VEND_HIDE.has(ITEMS[id].cat));
      g.add(makeVending({ kind: 'display', color: s.color ?? '#16a085', goods, key: `mine:${s.color ?? ''}:${goods.join(',')}` }));
      if (!ghost) {
        view.label = this.labels.add('name npc', `${escapeHtml(s.ownerName)}의 자판기`);
        view.label.pos.set(x, gy + 2.3, z);
      }
    } else if (k === 'shop_counter') {
      // the awning takes the colour of its owner's house
      let color = '#c0392b';
      for (const o of state.structs.values()) if (o.house && o.owner === s.owner && o.house.color) color = o.house.color;
      g.add(makeShopCounter(color));
      if (!ghost) {
        view.label = this.labels.add('name npc', `${escapeHtml(s.ownerName)}의 상점`);
        view.label.pos.set(x, gy + 2.75, z);
      }
    } else if (k === 'sign') {
      add('sign');
      if (s.text && !ghost) {
        view.label = this.labels.add('sign-text', escapeHtml(s.text));
        view.label.pos.set(x, gy + 1.55, z);
      }
    } else if (k === 'workbench' || k === 'adv_workbench') {
      add(k);
    } else if (k === 'container') {
      add('chest');
    } else if (k === 'cabinet') {
      add('cabinet');
    } else if (k === 'frost_lamp') {
      // a frost crystal in an iron cage: it glows blue at night, no power needed
      add('frost_lamp');
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshBasicMaterial({ color: '#c9f0ff' }));
      gem.position.y = 1.24;
      gem.scale.y = 1.5;
      g.add(gem);
      view.light = { x, y: gy + 1.25, z, r: 6, when: 'night', color: 0x9fdcff };
    } else if (k === 'mushroom_lamp') {
      // poison mushrooms that give a soft purple light
      add('mushroom_lamp');
      const capMat = new THREE.MeshBasicMaterial({ color: '#b071e0' });
      const spotMat = new THREE.MeshBasicMaterial({ color: '#f6eaff' });
      for (const [cx, cz, ch, cr] of MUSHROOM_CAPS) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(cr, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
        cap.position.set(cx, ch - 0.02, cz);
        cap.scale.y = 0.7;
        g.add(cap);
        for (let q = 0; q < 3; q++) {
          const a = q * 2.1 + cx * 9;
          const dot = new THREE.Mesh(new THREE.SphereGeometry(cr * 0.16, 5, 4), spotMat);
          dot.position.set(cx + Math.cos(a) * cr * 0.5, ch - 0.02 + cr * 0.55, cz + Math.sin(a) * cr * 0.5);
          g.add(dot);
        }
      }
      view.light = { x, y: gy + 0.5, z, r: 4, when: 'night', color: 0xc58cff };
    } else if (k === 'fish_tank' || k === 'fish_mount') {
      // a caught fish on show, with its catcher's record on a little plate above:
      // mounted as its picture, or alive in the tank, swimming about in 3D
      const show = makeFishShow(k, s.show && k === 'fish_mount' ? itemTexture(s.show.fish) : null);
      g.add(show);
      const atlasAt = s.show ? (ATLAS.ids as Record<string, number>)[s.show.fish] : undefined;
      if (k === 'fish_tank' && s.show && atlasAt !== undefined) {
        const tank = new TankFish(s.show.fish, s.id);
        show.add(tank.obj);
        withAtlas((img) => tank.build(img, atlasAt, ATLAS.cols, ATLAS.cell));
        view.anim = tank;
      }
      if (s.show && !ghost) {
        const sz = s.show.cm && s.show.g ? ' · ' + fmtSize({ cm: s.show.cm, g: s.show.g }) : '';
        view.label = this.labels.add('sign-text', escapeHtml((ITEMS[s.show.fish]?.name ?? s.show.fish) + sz));
        view.label.pos.set(x, gy + (k === 'fish_tank' ? 1.35 : 1.45), z);
      }
    } else if (k === 'old_table') {
      add('old_table');
    } else if (k === 'obsidian_brazier') {
      // a black stone bowl on three legs with a fire in it, warm like a bonfire
      add('obsidian_brazier');
      // the fire sits on the embers: deeper bowl in the sculpted model than in the built-in stand-in
      if (hasAsset('obsidian_brazier')) this.addFire(0, 0.76, 0, 0.6, g);
      else this.addFire(0, 0.62, 0, 0.7, g);
      view.light = { x, y: gy + 1.1, z, r: 8, when: 'always' };
    } else if (k === 'lamp_post' || k === 'village_lamp') {
      add('lamp', 0, undefined, 0, 0, k === 'village_lamp' ? 1.2 : 1);
      if (s.powered) view.light = { x, y: gy + 2.1, z, r: k === 'village_lamp' ? 8 : 6, when: 'night' };
    } else if (FLAT_SIZE[k]) {
      // rugs lie unrolled with their pattern; tiles are stone pavers
      const rug = k.startsWith('rug');
      const [sx, sz] = FLAT_SIZE[k];
      const p = new THREE.Mesh(new THREE.BoxGeometry(sx, rug ? 0.03 : 0.06, sz), [
        new THREE.MeshLambertMaterial({ color: rug ? (k === 'rug_grey' ? '#6e6a66' : '#2c4f86') : '#8d8a84' }),
        new THREE.MeshLambertMaterial({ color: rug ? (k === 'rug_grey' ? '#6e6a66' : '#2c4f86') : '#8d8a84' }),
        new THREE.MeshLambertMaterial({ map: floorTexture(k) }),
        new THREE.MeshLambertMaterial({ color: '#555555' }),
        new THREE.MeshLambertMaterial({ color: rug ? (k === 'rug_grey' ? '#6e6a66' : '#2c4f86') : '#8d8a84' }),
        new THREE.MeshLambertMaterial({ color: rug ? (k === 'rug_grey' ? '#6e6a66' : '#2c4f86') : '#8d8a84' }),
      ]);
      p.position.y = rug ? 0.02 : 0.035;
      p.receiveShadow = true;
      g.add(p);
    } else {
      // everything else stands in the world as its own painted picture, facing the way it was turned
      const big = k === 'greenhouse' || k === 'sauna' ? 2.1 : k === 'sofa' || k === 'fountain' || k === 'scarecrow' ? 1.35 : 1.05;
      g.add(makeStandee(k, big));
      if ((k === 'sprinkler' || k === 'elec_well' || k === 'fountain') && s.powered) view.light = { x, y: gy + 0.8, z, r: 3, when: 'night' };
    }
    if (s.color) paintPiece(g, k, s.color);
    // turn by the chosen quarter (fences and walls already face their way)
    if (!FENCES.includes(k) && k !== 'boat' && k !== 'bench') g.rotation.y = -rot * (Math.PI / 2); // tents and houses: the entrance turns
    g.traverse((o) => {
      if (o.userData.board) (view.boards ??= []).push(o);
    });
    if (!ghost && (s.house || k === 'sauna' || k === 'greenhouse')) {
      const f = footprint(s);
      const house = s.house?.stage === 'house';
      const eaves = house ? 0.32 : s.house ? 0 : 0.12;
      const top = house ? gy + houseTop : new THREE.Box3().setFromObject(g).max.y;
      view.block = { x0: px2w(f.x0) - eaves, z0: px2w(f.y0) - eaves, x1: px2w(f.x1) + eaves, z1: px2w(f.y1) + eaves, top };
    }
    if (!ghost) this.scene.add(g);
    return view;
  }

  // ---------------------------------------------------------------- characters
  private makeCharacter(key: string, size: number): EntView {
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.75, size * 0.75), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);
    let body: THREE.Object3D;
    const mats: THREE.Material[] = [];
    // players: the rigged Higgsfield model, clothes recoloured per skin
    const modelKey = MODEL_ALIAS[key] ?? key;
    const kind = RIG_KIND[modelKey] ?? (modelKey.startsWith('player_') || modelKey.startsWith('npc_') || HUMANOIDS.has(modelKey) ? 'biped' : null);
    let rig: Rig | null = null;
    if (kind && hasAsset(modelKey)) rig = makeRig(modelKey, size * (KIND_SCALE[kind] ?? 1), 0, true, kind, RIG_PAINT[key] ?? '');
    else if (key.startsWith('player_')) rig = makeRig('player_orange', size, SKIN_HUE[key] ?? 0);
    else if (isLookCode(key)) rig = makeChibiRig(key, size);
    const made = MADE_ANIMALS[key];
    const glb = !!rig || hasAsset(key) || !!made;
    if (rig) {
      body = rig.root;
      mats.push(...rig.mats);
      shadow.visible = false;
    } else if (glb) {
      const model = getModel(key)!;
      const mat = (model.material as THREE.MeshLambertMaterial).clone();
      mats.push(mat);
      const mesh = new THREE.Mesh(model.geometry, mat);
      mesh.castShadow = true;
      mesh.scale.setScalar((size * (made ?? 1)) / model.height);
      body = mesh;
      shadow.visible = false;
    } else {
      const geo = new THREE.PlaneGeometry(size, size);
      geo.translate(0, size / 2, 0);
      const mat = new THREE.MeshBasicMaterial({ map: charTexture(key), alphaTest: 0.5, side: THREE.DoubleSide });
      mats.push(mat);
      this.billboardMats.add(mat);
      const mesh = new THREE.Mesh(geo, mat);
      this.billboards.add(mesh);
      body = mesh;
    }
    const pivot = new THREE.Group();
    pivot.add(body);
    root.add(pivot);
    return {
      root, body: pivot, rig, mats, glb, shadow, under: null, held: null, heldId: '', label: null, bubble: null, bar: null, size,
      walkT: Math.random() * 10, hurtUntil: 0, yaw: 0, sayUntil: 0, bubbleKind: '',
    };
  }

  // ---------------------------------------------------------------- rooms inside tents and houses
  /** my character jumped far this frame (respawn, ferry, teleport) */
  private jumped = false;
  private interior: { id: number; key: string; group: THREE.Group; hidden: THREE.Object3D[]; floor: number; bg: THREE.Color | null; fog: [number, number]; walkin: WalkinRoom | null } | null = null;

  /** Ground height for things at sim position (px,py): the room floor while inside. */
  private floorAt(px: number, py: number): number {
    return this.interior ? this.interior.floor : groundAt(state.map, px, py);
  }

  /** In a room: the top of the stairs and their landing at (px, py) (downstairs in a two-floor house) or of a sauna's benches, else the floor. */
  private roomTop(px: number, py: number): number {
    const it = this.interior!;
    return it.floor + (it.id > 0 ? stairsHeight(state.structs.get(it.id), px, py) : 0);
  }

  private syncInterior() {
    // the room: a tent's, house's, greenhouse's or sauna's (its id), or a house's upstairs (minus its id)
    const room = state.me?.inside ?? 0;
    const h = room ? state.structs.get(roomHome(room)) : undefined;
    const hd = h?.house;
    const key = h ? `${room}:${h.color ?? ''}:${hd?.stage}:${hd?.color}:${hd?.floors}:${hd?.darkFloor ? 1 : 0}` : '';
    if ((this.interior?.key ?? '') === key) return;
    this.leaveInterior();
    if (h) this.enterInterior(h, room, key);
  }

  private leaveInterior() {
    const it = this.interior;
    if (!it) return;
    this.scene.remove(it.group);
    it.walkin?.dispose();
    for (const o of it.hidden) o.visible = true;
    this.scene.background = it.bg;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = it.fog[0];
    fog.far = it.fog[1];
    this.interior = null;
    this.labels.indoor = false;
    for (const v of this.ents.values()) v.ry = undefined; // re-seat on the outside ground
  }

  private enterInterior(h: Struct, room: number, key: string) {
    const floor = standHeight(state.map, h.x, h.y) + 0.03;
    const walkin = isWalkIn(h) ? makeWalkin(h, floor, yardOf(h)) : null;
    const group = walkin?.group ?? this.buildRoom(h, floor, room < 0);
    // hide the outside world: terrain, water, sky, trees, other buildings...
    const keep = new Set<THREE.Object3D>([this.hemi, this.sun, this.sun.target, group]);
    for (const v of this.ents.values()) keep.add(v.root);
    for (const v of this.structs.values()) keep.add(v.obj);
    const hidden: THREE.Object3D[] = [];
    for (const c of this.scene.children) {
      if (keep.has(c) || (c as THREE.Light).isLight || !c.visible) continue;
      c.visible = false;
      hidden.push(c);
    }
    this.scene.add(group);
    const fog = this.scene.fog as THREE.Fog;
    this.interior = { id: room, key, group, hidden, floor, bg: (this.scene.background as THREE.Color | null) ?? null, fog: [fog.near, fog.far], walkin };
    this.labels.indoor = true;
    this.scene.background = walkin?.background ?? new THREE.Color('#1a140f');
    [fog.near, fog.far] = walkin?.haze ?? [200, 400];
    for (const v of this.ents.values()) v.ry = undefined;
  }

  /**
   * Floor, walls, door and a warm lamp for a tent or house room. A two-floor
   * house has stairs up along the left wall downstairs; upstairs has no door,
   * and the stairwell there looks down the stairs, railed in.
   */
  private buildRoom(h: Struct, floorY: number, upstairs = false): THREE.Group {
    const R = roomRect(h);
    const house = h.house?.stage === 'house';
    const st = stairsRect(h);
    const g = new THREE.Group();
    const cx = px2w(R.x + R.w / 2);
    const cz = px2w(R.y + R.h / 2);
    const W = R.w / TILE;
    const D = R.h / TILE;
    const T = ROOM_WALL / TILE;
    const H = house ? 2.7 : 2.1;
    // floor: planks
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const gc = c.getContext('2d')!;
    const base = house ? (h.house?.darkFloor ? '#6b4a33' : '#b98757') : '#a4774c';
    for (let i = 0; i < 8; i++) {
      gc.fillStyle = i % 2 ? base : shade(base, -0.08);
      gc.fillRect(0, i * 32, 256, 32);
      gc.fillStyle = 'rgba(0,0,0,0.18)';
      gc.fillRect(0, i * 32, 256, 2);
      gc.fillRect(((i * 97) % 200) + 20, i * 32, 2, 32);
    }
    const ftex = new THREE.CanvasTexture(c);
    ftex.colorSpace = THREE.SRGBColorSpace;
    ftex.wrapS = ftex.wrapT = THREE.RepeatWrapping;
    const floorMat = toon({ map: ftex }, 0.1);
    // a piece of floor over [x0, x1] x [y0, y1] (px), its planks in line with the rest
    const piece = (x0: number, y0: number, x1: number, y1: number) => {
      const w = (x1 - x0) / TILE;
      const d = (y1 - y0) / TILE;
      const geo = new THREE.PlaneGeometry(w, d);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 / TILE + uv.getX(i) * w) / 4, (-y1 / TILE + uv.getY(i) * d) / 4);
      const m = new THREE.Mesh(geo, floorMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(px2w((x0 + x1) / 2), floorY, px2w((y0 + y1) / 2));
      m.receiveShadow = true;
      g.add(m);
    };
    if (upstairs && st) {
      // the floor round the stairwell, and the landing at its top
      piece(st.x1, R.y, R.x + R.w, R.y + R.h);
      piece(R.x, st.y1, st.x1, R.y + R.h);
      piece(R.x, R.y, st.x1, st.land);
    } else piece(R.x, R.y, R.x + R.w, R.y + R.h);
    // rug in the middle of a tent, mat at the door
    if (!house) {
      const rug = new THREE.Mesh(new THREE.CircleGeometry(1.4, 28), toon({ color: '#b5473a' }, 0.1));
      rug.rotation.x = -Math.PI / 2;
      rug.position.set(cx, floorY + 0.01, cz - 0.2);
      rug.scale.set(1.3, 0.85, 1);
      g.add(rug);
    }
    if (!upstairs) {
      const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), toon({ color: '#d9c49a' }, 0.1));
      mat.rotation.x = -Math.PI / 2;
      mat.position.set(px2w(R.doorX), floorY + 0.012, px2w(R.doorY) + 0.15);
      g.add(mat);
    }
    // walls: solid. A wall between the camera and the player drops to a low rim below
    // instead; dithering them near the lens only opened a big black hole onto the void
    // round the room (beside a side wall or the stairs)
    const wallCol = house ? h.house?.color ?? '#c0392b' : '#e8892f';
    const wallMat = toon({ color: house ? shade(wallCol, 0.35) : wallCol }, 0.25, 0);
    const trimMat = toon({ color: house ? '#7a5234' : '#b4561d' }, 0.2, 0);
    // walls on the camera's side drop to a low rim (cutaway) so the room stays in view.
    // Downstairs in a two-floor house they go on up past the top of the stairs, so
    // climbing them never shows the dark outside over the wall tops
    const wallH = st && !upstairs ? H + STAIRS_RISE : H;
    const walls: RoomWall[] = [];
    const wall = (w: number, d: number, x: number, z: number, axis: 'x' | 'z', out: number) => {
      const wg = new THREE.Group();
      wg.position.set(x, floorY, z);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
      m.position.y = wallH / 2;
      m.receiveShadow = true;
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.22, d + 0.02), trimMat);
      band.position.y = house ? 0.11 : H * 0.62;
      wg.add(m, band);
      g.add(wg);
      walls.push({ g: wg, axis, at: axis === 'x' ? x : z, out, rim: (0.14 * H) / wallH });
      return wg;
    };
    const doorW = 1.5;
    const back = wall(W, T, cx, cz - D / 2 + T / 2, 'z', -1);
    wall(T, D, cx - W / 2 + T / 2, cz, 'x', -1);
    wall(T, D, cx + W / 2 - T / 2, cz, 'x', 1);
    if (upstairs) wall(W, T, cx, cz + D / 2 - T / 2, 'z', 1);
    else {
      const side = (W - doorW) / 2;
      wall(side, T, cx - W / 2 + side / 2, cz + D / 2 - T / 2, 'z', 1);
      wall(side, T, cx + W / 2 - side / 2, cz + D / 2 - T / 2, 'z', 1);
      // dark doorway
      const gap = new THREE.Mesh(new THREE.PlaneGeometry(doorW, 0.06), new THREE.MeshBasicMaterial({ color: '#0d0a08' }));
      gap.rotation.x = -Math.PI / 2;
      gap.position.set(cx, floorY + 0.015, cz + D / 2 - T / 2);
      g.add(gap);
      // the wall over the door (a house's walls are taller than the door)
      const doorH = 2.1;
      if (wallH > doorH + 0.05) {
        const lg = new THREE.Group();
        lg.position.set(cx, floorY, cz + D / 2 - T / 2);
        const m = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.02, wallH - doorH, T), wallMat);
        m.position.y = (doorH + wallH) / 2;
        m.receiveShadow = true;
        lg.add(m);
        g.add(lg);
        walls.push({ g: lg, axis: 'z', at: cz + D / 2 - T / 2, out: 1, rim: (0.14 * H) / wallH, lintel: true });
      }
    }
    g.userData.walls = walls;
    // the power box hangs on the back wall of a house's ground floor
    const pb = upstairs ? null : powerBox(h);
    if (pb) {
      const box = makePowerBox();
      box.obj.position.set(px2w(pb.x) - cx, 1.5, T / 2);
      back.add(box.obj);
      walls[0].hung = box.obj;
      g.userData.power = box;
    }
    if (st) this.buildStairs(g, st, R, floorY, H, upstairs, back, T);
    // warm light from above (no bulb to see)
    const lamp = new THREE.PointLight(0xffc98a, 2.2, Math.max(W, D) * 1.2, 1.2);
    lamp.position.set(cx, floorY + H - 0.3, cz);
    g.add(lamp);
    return g;
  }

  /**
   * The stairs of a two-floor house: downstairs they rise along the left wall
   * from the front to a landing at the back wall, railed on their open side;
   * upstairs the landing is floor and the stairwell shows the steps going down,
   * railed round except at the landing, with two windows on the back wall.
   */
  private buildStairs(g: THREE.Group, st: NonNullable<ReturnType<typeof stairsRect>>, R: ReturnType<typeof roomRect>, floorY: number, H: number, upstairs: boolean, back: THREE.Group, T: number) {
    const wood = toon({ color: '#9a6a43' }, 0.2, 0, true);
    const treadMat = toon({ color: '#c08f5f' }, 0.15, 0, true);
    const railMat = toon({ color: '#6e4a2e' }, 0.2, 0, true);
    const N = 10;
    const sw = (st.x1 - st.x0) / TILE;
    const run = (st.y1 - st.land) / TILE; // the steps, foot to landing
    const rise = STAIRS_RISE / N;
    const dep = run / N;
    const xs = px2w((st.x0 + st.x1) / 2);
    const z0 = px2w(st.y1); // the foot, at the front
    const zl = px2w(st.land);
    const landD = (st.land - st.y0) / TILE;
    const steps = (base: number) => {
      const bodies: THREE.BufferGeometry[] = [];
      const treads: THREE.BufferGeometry[] = [];
      for (let i = 0; i < N; i++) {
        const top = (i + 1) * rise;
        const zc = z0 - (i + 0.5) * dep;
        bodies.push(new THREE.BoxGeometry(sw, top, dep).translate(xs, base + top / 2, zc));
        treads.push(new THREE.BoxGeometry(sw + 0.04, 0.05, dep + 0.03).translate(xs, base + top + 0.01, zc + 0.015));
      }
      const body = new THREE.Mesh(mergeGeometries(bodies)!, wood);
      const tread = new THREE.Mesh(mergeGeometries(treads)!, treadMat);
      body.castShadow = true;
      body.receiveShadow = tread.receiveShadow = true;
      g.add(body, tread);
    };
    const parts: THREE.BufferGeometry[] = [];
    if (!upstairs) {
      steps(floorY);
      // the landing at the top, against the back wall
      const landing = new THREE.Mesh(new THREE.BoxGeometry(sw, STAIRS_RISE, landD), wood);
      landing.position.set(xs, floorY + STAIRS_RISE / 2, zl - landD / 2);
      landing.castShadow = landing.receiveShadow = true;
      const top = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.04, 0.05, landD), treadMat);
      top.position.set(xs, floorY + STAIRS_RISE + 0.01, zl - landD / 2);
      g.add(landing, top);
      // a handrail sloping up with the steps on posts, on the open (right) side, then level along the landing
      const xr = px2w(st.x1) - 0.05;
      for (const i of [0, 3, 6, 9]) parts.push(new THREE.BoxGeometry(0.06, 0.85, 0.06).translate(xr, floorY + (i + 1) * rise + 0.425, z0 - (i + 0.5) * dep));
      const dz = (N - 1) * dep;
      const dh = (N - 1) * rise;
      parts.push(new THREE.BoxGeometry(0.08, 0.06, Math.hypot(dz, dh)).rotateX(Math.atan2(dh, dz)).translate(xr, floorY + ((N + 1) * rise) / 2 + 0.85, z0 - (N * dep) / 2));
      parts.push(new THREE.BoxGeometry(0.06, 0.85, 0.06).translate(xr, floorY + STAIRS_RISE + 0.425, zl - landD + 0.1));
      parts.push(new THREE.BoxGeometry(0.08, 0.06, landD).translate(xr, floorY + STAIRS_RISE + 0.85, zl - landD / 2));
    } else {
      // looking down the stairwell: the steps one floor below, in a dark shaft
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(sw, STAIRS_RISE, run), toon({ color: '#2a1d14', side: THREE.BackSide }, 0.1));
      shaft.position.set(xs, floorY - STAIRS_RISE / 2, (z0 + zl) / 2);
      g.add(shaft);
      steps(floorY - STAIRS_RISE);
      // a railing round the opening, open at the landing (the way down)
      const rh = 0.9;
      const xa = px2w(st.x0);
      const xb = px2w(st.x1);
      const za = px2w(st.land + 12);
      const zb = z0;
      const post = (x: number, z: number) => parts.push(new THREE.BoxGeometry(0.07, rh, 0.07).translate(x, floorY + rh / 2, z));
      const bar = (x0: number, z0b: number, x1: number, z1: number) => {
        const along = Math.hypot(x1 - x0, z1 - z0b);
        for (const y of [rh, rh * 0.5]) parts.push(new THREE.BoxGeometry(x0 === x1 ? 0.07 : along + 0.07, 0.06, x0 === x1 ? along + 0.07 : 0.07).translate((x0 + x1) / 2, floorY + y, (z0b + z1) / 2));
      };
      bar(xa, zb, xb, zb);
      bar(xb, za, xb, zb);
      for (let x = xa + 0.05; x < xb - 0.1; x += 0.4) post(x, zb);
      for (let z = za; z < zb; z += 0.4) post(xb, z);
      post(xb, zb);
      // two windows on the back wall (they drop with it when it is cut away)
      const glass = new THREE.MeshBasicMaterial({ color: '#bfe3f7' });
      const frame = toon({ color: '#f2ece2' }, 0.2);
      const right = R.x + R.w - ROOM_WALL;
      for (const f of [0.3, 0.72]) {
        const wx = px2w(st.x1 + (right - st.x1) * f) - back.position.x;
        const fr = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.05), frame);
        fr.position.set(wx, 1.6, T / 2 + 0.01);
        const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7), glass);
        gl.position.set(wx, 1.6, T / 2 + 0.04);
        back.add(fr, gl);
      }
    }
    if (parts.length) {
      const rail = new THREE.Mesh(mergeGeometries(parts)!, railMat);
      rail.castShadow = true;
      g.add(rail);
    }
  }

  /** Rowing boat facing +z (the character's forward) with two animated oars. */
  private makeRowboat(): THREE.Group {
    const g = new THREE.Group();
    const model = getModel('boat')!;
    model.geometry.computeBoundingBox();
    const bb = model.geometry.boundingBox!;
    const lenX = bb.max.x - bb.min.x;
    const lenZ = bb.max.z - bb.min.z;
    const hull = new THREE.Mesh(model.geometry, model.material);
    hull.rotation.y = (lenX > lenZ ? Math.PI / 2 : 0) + Math.PI; // pointed bow ahead of the rower
    hull.position.y = -0.05;
    hull.castShadow = true;
    g.add(hull);
    const halfW = Math.max(0.25, Math.min(lenX, lenZ) / 2) * 0.92;
    const top = bb.max.y * 0.55;
    const wood = new THREE.MeshLambertMaterial({ color: '#a0703f' });
    const oars: THREE.Object3D[] = [];
    for (const side of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * halfW, top, 0.05);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), wood);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.x = side * 0.35;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.12), wood);
      blade.position.x = side * 0.85;
      pivot.add(shaft, blade);
      pivot.userData.side = side;
      g.add(pivot);
      oars.push(pivot);
    }
    g.userData.oars = oars;
    return g;
  }

  private makeEnt(e: EntSnap): EntView {
    if (e.k === 'p') {
      const v = this.makeCharacter(e.s ?? DEFAULT_LOOK_CODE, 1.25);
      v.label = this.labels.add('name', '');
      v.held = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
      v.held.scale.set(0.5, 0.5, 1);
      v.held.visible = false;
      v.root.add(v.held);
      return v;
    }
    if (e.k === 'c') {
      const def = CREATURES[e.s!];
      const size = (def?.size ?? 48) / 42;
      const v = this.makeCharacter(def?.sprite ?? e.s!, size);
      return v;
    }
    // drops and projectiles
    const root = new THREE.Group();
    let body: THREE.Object3D;
    if (e.k === 'b') {
      if (e.s === 'bullet' || e.s === 'arrow') {
        // bullets are drawn as client tracers from the muzzle (see shot fx); arrows fly as they are
        body = e.s === 'arrow' ? makeArrow() : new THREE.Group();
      } else {
        // a thrown grenade, dynamite or C-4: its own 3D model, a little larger so it reads in flight
        const model = makeHeld(e.s!);
        if (model) {
          model.scale.multiplyScalar(1.7);
          const spin = new THREE.Group();
          spin.add(model);
          body = spin;
        } else {
          body = new THREE.Sprite(new THREE.SpriteMaterial({ map: itemTexture(e.s!) }));
          body.scale.set(0.6, 0.6, 1);
        }
      }
    } else {
      // a dropped bag or money shows its painted picture like any item
      const pic = e.s === 'bag' ? 'ui_bag' : e.s === 'mk' ? 'ui_coin' : e.s!;
      body = new THREE.Sprite(new THREE.SpriteMaterial({ map: itemTexture(pic, 'rgba(255,255,255,0.55)') }));
      body.scale.set(0.62, 0.62, 1);
      body.position.y = 0.45;
    }
    root.add(body);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    shadow.visible = e.k === 'd';
    root.add(shadow);
    const v: EntView = {
      root, body, mats: [], glb: false, shadow, under: null, held: null, heldId: '', label: null, bubble: null, bar: null, size: 0.6,
      walkT: Math.random() * 10, hurtUntil: 0, yaw: 0, sayUntil: 0, bubbleKind: '',
    };
    if (e.k === 'd' && (e.s === 'bag' || (e.n ?? 0) > 1)) {
      v.label = this.labels.add('drop', e.s === 'bag' ? (e.nm ? escapeHtml(e.nm) + '의 가방' : '가방') : String(e.n));
    }
    return v;
  }

  /** A rare emote: the face it puts on, and hearts or steam rising off the head. */
  private emoteFace(v: EntView, e: EntSnap, x: number, y: number, z: number, now: number) {
    const parts = (e.e ?? '').startsWith('emote:') ? (e.e as string).split(':') : null;
    const def = parts ? EMOTE_BY_ID[parts[1]] : undefined;
    const t = (now - (v.emoteT0 ?? now)) / 1000;
    const chibi = v.rig?.chibi;
    if (def?.face && v.rig && (chibi || (e.s ?? '').startsWith('player_'))) {
      const ease = (k: number) => {
        const c = Math.max(0, Math.min(1, k));
        return c * c * (3 - 2 * c);
      };
      const k = ease(t / 0.25) * ease((def.dur - t) / 0.3);
      // the parts-made player changes its painted face; the old characters get one laid over theirs
      if (chibi) chibi.face(k > 0.3 ? def.face : null, t);
      else {
        v.face ??= makeFace(v.rig);
        drawFace(v.face, def.face, t, k);
      }
      // hearts float up from a smitten head; steam puffs off an angry one
      if ((def.face === 'hearts' || (def.face === 'rage' && t > 0.7)) && t < def.dur - 0.4 && now >= (v.fxNext ?? 0)) {
        v.fxNext = now + (def.face === 'hearts' ? 320 : 230);
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: def.face === 'hearts' ? fxTexture('heart') : fxTexture('puff'), transparent: true, depthWrite: false }));
        const side = def.face === 'rage' ? ((v.fx?.length ?? 0) % 2 ? 1 : -1) : Math.random() * 2 - 1;
        s.position.set(x + side * 0.28, y + v.size * Math.max(0.92, (v.worn?.top ?? 0) + 0.02), z);
        s.scale.setScalar(def.face === 'hearts' ? 0.26 : 0.3);
        this.scene.add(s);
        (v.fx ??= []).push({ s, t0: now, vx: side * 0.25, vz: (Math.random() - 0.5) * 0.2, life: def.face === 'hearts' ? 1300 : 900 });
      }
    } else {
      chibi?.face(null, 0);
      if (v.face?.group.visible) drawFace(v.face, 'hearts', 0, 0);
    }
    // anger: a red mark pops beside the hat
    const angry = def?.face === 'rage' && t > 0.25 && t < def.dur - 0.25;
    if (angry && !v.angerMark) {
      v.angerMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTexture('anger'), transparent: true, depthWrite: false }));
      this.scene.add(v.angerMark);
    }
    if (v.angerMark) {
      v.angerMark.visible = angry;
      if (angry) {
        const pop = 1 + 0.18 * Math.abs(Math.sin(t * 7));
        // beside the head, or over a tall hat
        v.angerMark.position.set(x + 0.32 * Math.cos(this.camYaw), y + v.size * Math.max(0.98, (v.worn?.top ?? 0) + 0.06), z - 0.32 * Math.sin(this.camYaw));
        v.angerMark.scale.setScalar(0.22 * pop);
      }
    }
    if (v.fx?.length) {
      const dt = 1 / 60;
      v.fx = v.fx.filter((p) => {
        const a = (now - p.t0) / p.life;
        if (a >= 1) {
          this.scene.remove(p.s);
          p.s.material.dispose();
          return false;
        }
        p.s.position.x += p.vx * dt;
        p.s.position.z += p.vz * dt;
        p.s.position.y += 0.9 * dt;
        p.s.material.opacity = Math.min(1, (1 - a) * 2.2);
        p.s.scale.multiplyScalar(1 + 0.25 * dt);
        return true;
      });
    }
  }

  private disposeEnt(v: EntView) {
    v.powerLoop?.stop();
    v.powerLoop = null;
    if (v.face) disposeFace(v.face);
    if (v.angerMark) this.scene.remove(v.angerMark);
    for (const p of v.fx ?? []) this.scene.remove(p.s);
    for (const m of v.mats) this.billboardMats.delete(m as THREE.MeshBasicMaterial);
    v.root.traverse((o) => this.billboards.delete(o as THREE.Mesh));
    this.scene.remove(v.root);
    this.labels.remove(v.label);
    this.labels.remove(v.bubble);
    this.labels.remove(v.bar);
  }

  /** How far to draw a body of radius r at (x, z) away from the walls beside it (cliffs, cave walls). */
  private offWall(x: number, z: number, y: number, r: number): [number, number] {
    const m = state.map;
    const fx = x - Math.floor(x);
    const fz = z - Math.floor(z);
    const wall = (dx: number, dz: number) => groundAt(m, (x + dx) * TILE, (z + dz) * TILE) > y + 0.9;
    const near = (f: number, at: (d: number) => boolean) => (f < r && at(-f - 0.02) ? r - f : 1 - f < r && at(1.02 - f) ? 1 - f - r : 0);
    return [near(fx, (d) => wall(d, 0)), near(fz, (d) => wall(0, d))];
  }

  private updateEnts(dt: number, now: number) {
    const seen = new Set<number>();
    const interpDelay = Math.min(140, state.snapInterval * 1.3);
    const m = state.map;
    for (const [id, es] of state.ents) {
      seen.add(id);
      let v = this.ents.get(id);
      if (!v) {
        v = this.makeEnt(es.snap);
        this.ents.set(id, v);
        this.scene.add(v.root);
        es.rx = es.snap.x;
        es.ry = es.snap.y;
      }
      const e = es.snap;
      // ---- interpolation (in sim pixels)
      if (e.k === 'b') {
        const age = (now - es.t) / 1000;
        es.rx = e.x + (e.vx ?? 0) * age;
        es.ry = e.y + (e.vy ?? 0) * age;
      } else if (id === state.myId) {
        const k = 1 - Math.pow(0.0005, dt);
        es.rx += (e.x - es.rx) * Math.min(1, k * 1.2);
        es.ry += (e.y - es.ry) * Math.min(1, k * 1.2);
        if (Math.hypot(e.x - es.rx, e.y - es.ry) > 160) {
          // a jump (respawn, ferry, teleport): be there at once, camera and ground too
          es.rx = e.x;
          es.ry = e.y;
          v.ry = undefined;
          v.vy = 0;
          this.jumped = true;
        }
      } else if (es.prev) {
        const span = Math.max(1, es.t - es.pt);
        const a = Math.min(1.2, Math.max(0, (now - interpDelay - es.pt) / span));
        es.rx = es.prev.x + (e.x - es.prev.x) * a;
        es.ry = es.prev.y + (e.y - es.prev.y) * a;
        if (Math.hypot(e.x - es.prev.x, e.y - es.prev.y) > 200) {
          es.rx = e.x;
          es.ry = e.y;
        }
      } else {
        es.rx = e.x;
        es.ry = e.y;
      }
      let x = px2w(es.rx);
      let z = px2w(es.ry);
      let y = this.floorAt(es.rx, es.ry);
      const st = e.st ?? 0;
      const swim = !!(st & EntFlags.SWIM);
      const boat = !!(st & EntFlags.BOAT);
      const mount = !!(st & EntFlags.MOUNT);
      const dead = !!(st & EntFlags.DEAD);
      const onWater = !this.interior && isWaterTile(m.tiles[Math.floor(es.ry / TILE) * m.w + Math.floor(es.rx / TILE)]);
      if (onWater) y = WATER_Y;
      if (swim && !boat) y = WATER_Y - v.size * 0.45;
      if (boat) y = WATER_Y + 0.12;
      if (e.k === 'c' && onWater) y = WATER_Y - 0.08;
      if (e.k === 'b' && e.s !== 'bullet' && e.s !== 'arrow') {
        // throwables: the server flies them (arcs, bounces, rolls); follow its height smoothly
        const target = e.n !== undefined ? e.n / 100 + 0.08 : y + 0.08;
        if (v.ry === undefined || Math.abs(target - v.ry) > 3) v.ry = target;
        v.ry += (target - v.ry) * Math.min(1, dt * 18);
        y = v.ry;
        const moving = !!(e.vx || e.vy) || Math.abs(target - v.ry) > 0.02;
        if (moving) v.body.rotation.x += dt * 9 * Math.min(1, Math.hypot(e.vx ?? 0, e.vy ?? 0) / 150 + 0.3); // tumbling
        else {
          // lying still: settle flat, the fuse pulsing
          v.body.rotation.x += (Math.PI / 2 - (v.body.rotation.x % Math.PI)) * Math.min(1, dt * 10);
          v.body.scale.setScalar(1 + Math.max(0, Math.sin(now / 70)) * 0.12);
        }
      } else if (e.k === 'b') y = e.n !== undefined ? e.n / 100 : y + 0.75;
      let falling = false;
      if (e.k === 'p' || e.k === 'c') {
        // stand on low objects such as pallets, and on furniture (benches, stacks of them);
        // a player over the water who isn't swimming stands on a deck's pallets sticking out over it
        if (!onWater || (e.k === 'p' && !swim && !boat)) {
          // on a slope, high enough that no shoe sinks into the uphill side
          if (!this.interior && !swim && !mount) y += footLift(m, es.rx, es.ry, (e.f ?? 0) / 100, y, v.size);
          const base = y;
          y = Math.max(y, this.objectTop(es.rx, es.ry, y, e.k === 'p'));
          const furn = furnitureTopAt(state.structs.values(), es.rx, es.ry, this.interior?.id ?? 0, 8);
          if (furn > 0) y = Math.max(y, base + furn);
          // up the stairs of a two-floor house
          if (this.interior && this.interior.id > 0) y = Math.max(y, base + stairsHeight(state.structs.get(this.interior.id), es.rx, es.ry));
        }
        // how far it went across the ground this frame: walking along a
        // slope raises or lowers it by at most this much (ramps rise
        // LEVEL_H / 3 = 0.53 per tile), so it follows the slope exactly;
        // anything more is a step up (eased) or a drop (it falls)
        const moved = v.gx === undefined ? 0 : Math.hypot(es.rx - v.gx, es.ry - (v.gz ?? es.ry)) / TILE;
        v.gx = es.rx;
        v.gz = es.ry;
        const along = moved * 0.75 + 0.02;
        if (v.ry === undefined || Math.abs(y - v.ry) > 6) {
          v.ry = y;
          v.vy = 0;
        } else if (Math.abs(y - v.ry) <= along) {
          v.ry = y;
          v.vy = 0;
        } else if (y < v.ry && !swim && !boat) {
          v.vy = (v.vy ?? 0) - 26 * dt;
          v.ry = Math.max(y, v.ry + v.vy * dt);
          if (v.ry <= y) v.vy = 0;
          falling = v.ry > y + 0.12;
        } else {
          v.ry += (y - v.ry) * Math.min(1, dt * 18);
          v.vy = 0;
        }
        y = v.ry;
        // right at a cliff or a cave wall: drawn a touch away from it, so the head and back aren't sunk into the rock
        const [ox, oz] = this.interior || swim || boat ? [0, 0] : this.offWall(x, z, y, e.k === 'p' ? 0.45 : Math.min(0.5, v.size * 0.4));
        const ok = Math.min(1, dt * 10);
        v.offX = (v.offX ?? ox) + (ox - (v.offX ?? ox)) * ok;
        v.offZ = (v.offZ ?? oz) + (oz - (v.offZ ?? oz)) * ok;
        x += v.offX;
        z += v.offZ;
      }
      v.root.position.set(x, y, z);
      if (v.knockT0 !== undefined) {
        // struck by a creature: a lurch away from it, and upright again
        const k = (now - v.knockT0) / 340;
        const f = k >= 1 || dead ? 0 : k < 0.2 ? Math.max(0, k) / 0.2 : (1 - (k - 0.2) / 0.8) ** 2;
        v.root.rotation.set(0.32 * f * v.knockZ!, 0, -0.32 * f * v.knockX!);
        v.root.position.x += 0.12 * f * v.knockX!;
        v.root.position.z += 0.12 * f * v.knockZ!;
        if (k >= 1 || dead) v.knockT0 = undefined;
      }
      if (e.k === 'b') {
        if (e.vx || e.vy) v.body.rotation.y = -Math.atan2(e.vy ?? 0, e.vx ?? 0);
        continue;
      }
      if (e.k === 'd') {
        v.body.position.y = 0.45 + Math.sin(now / 300 + id) * 0.06;
        if (v.label) v.label.pos.set(x, y + 0.95, z);
        continue;
      }
      // ---- characters
      // a fall: down on its side at once, then it shrinks and fades away in a puff of smoke; one already
      // down when first seen isn't drawn at all (a player stands up again on respawn)
      let fell = false;
      if (!dead) {
        v.deadT0 = undefined;
        v.seenAlive = true;
      } else if (v.deadT0 === undefined) {
        v.deadT0 = v.seenAlive ? now : -Infinity;
        fell = !!v.seenAlive;
      }
      const gone = dead ? Math.min(1, Math.max(0, (now - v.deadT0! - VANISH_AT) / VANISH_MS)) : 0;
      v.root.visible = gone < 1;
      v.inkOff = gone > 0;
      const shrink = 1 - 0.9 * gone * gone;
      v.body.scale.setScalar(shrink);
      v.shadow.scale.setScalar(shrink);
      const moving = !!es.prev && Math.hypot(e.x - es.prev.x, e.y - es.prev.y) > 0.5;
      this.entSounds(v, e, st, boat, now);
      let face = (e.f ?? 0) / 100;
      if (id === state.myId && this.throwAim) {
        const td = this.throwDir();
        face = Math.atan2(td.y, td.x);
      }
      const targetYaw = Math.atan2(Math.cos(face), Math.sin(face));
      if (v.glb) {
        let d = targetYaw - v.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        v.yaw += d * Math.min(1, dt * 12);
        v.body.rotation.y = v.yaw;
      } else {
        // billboards turn to the camera; mirror by facing relative to the view
        const side = Math.cos(face) * Math.cos(this.camYaw) - Math.sin(face) * Math.sin(this.camYaw);
        let left = side < -0.15;
        if (e.k === 'c') {
          const def = CREATURES[e.s!];
          const goingLeft = side < 0;
          left = def?.facesLeft ? !goingLeft : goingLeft;
        }
        (v.body.children[0] ?? v.body).scale.x = left ? -1 : 1;
      }
      if (v.rig) {
        const sp = v.lastX === undefined ? 0 : Math.hypot(x - v.lastX, z - (v.lastZ ?? z)) / Math.max(dt, 1e-3);
        v.lastX = x;
        v.lastZ = z;
        v.speed = (v.speed ?? 0) + (Math.min(sp, 12) - (v.speed ?? 0)) * Math.min(1, dt * 10);
        // the jump mark stays in the snapshots 0.5 or 0.6 s; a hop is 0.55 s, so don't start another
        // off the same mark (the sim allows the next jump 0.6 s after the last)
        if (st & EntFlags.JUMP && v.jumpT === undefined && now - (v.jumpAt ?? -1e9) > 700) {
          v.jumpT = 0;
          v.jumpAt = now;
          if (e.k === 'p') playClip('jump', this.volAt(e.x, e.y, 600));
        }
        let hop = 0;
        if (v.jumpT !== undefined) {
          v.jumpT += dt;
          const T = 0.55;
          if (v.jumpT >= T) {
            v.jumpT = undefined;
            if (e.k === 'p' && !swim && !boat) playClip('land', this.volAt(e.x, e.y, 600));
          } else hop = 3.4 * (v.jumpT / T) * (1 - v.jumpT / T);
        }
        const seat = this.updateMount(v, mount ? e.mt ?? '' : '', x, y, z, dt, now);
        if (seat) {
          x += seat.dx;
          y += seat.dy;
          z += seat.dz;
        }
        const ahead = seat?.ahead ?? 0;
        v.body.position.set(Math.sin(v.yaw) * ahead, hop + (seat?.up ?? 0), Math.cos(v.yaw) * ahead);
        v.body.rotation.z = dead ? 1.45 : 0;
        v.body.rotation.x = 0;
        const beast = e.k === 'c' ? CREATURES[e.s!] : undefined;
        const hid = e.k === 'p' ? e.e ?? '' : beast?.gun ?? '';
        const front = FRONT_TOOLS.has(hid);
        // a power tool runs while the button is held: mine straight from the button,
        // others from their snapshots (with a short hold to bridge between them)
        if (front && st & EntFlags.ATTACK) v.powerUntil = now + 150;
        v.powerOn = front && (id === state.myId ? controls.firing() && !state.me?.fishing : now < (v.powerUntil ?? 0));
        // 0 carried in one hand .. 1 held to work with both
        v.powerK = (v.powerK ?? 0) + ((v.powerOn ? 1 : 0) - (v.powerK ?? 0)) * Math.min(1, dt * 14);
        this.powerSound(v, !!v.powerOn && !boat && !dead, hid, e.x, e.y);
        const gunKind = front ? 0 : hasGunModel(hid) ? (hid === 'pistol' || hid === 'auto_pistol' ? 1 : 2) : 0;
        if (gunKind && !front && st & EntFlags.ATTACK) v.aimUntil = now + 1400;
        const strikeK = v.strikeT0 !== undefined && STRIKE_TOOLS.has(hid) ? (now - v.strikeT0) / (v.strikeDur ?? 700) : -1;
        const striking = strikeK >= 0 && strikeK <= 1;
        v.strikeK = striking ? strikeK : undefined;
        // throwing: drawn back while I aim, then the throw itself
        let throwK: number | undefined;
        if (id === state.myId && this.throwAim) throwK = Math.min(1, (now - this.throwAim.t0) / 220);
        else if (id !== state.myId && st & EntFlags.THROW_AIM) {
          v.aimSeen0 ??= now;
          throwK = Math.min(1, (now - v.aimSeen0) / 220);
        }
        if (!(st & EntFlags.THROW_AIM)) v.aimSeen0 = undefined;
        else if (v.tossT0 !== undefined && now - v.tossT0 < 480) throwK = 1 + (now - v.tossT0) / 480;
        // what they wear (the first time too: the things from the wardrobe belong to the look)
        if (e.k === 'p' && v.worn?.key !== (e.w ?? '')) v.worn = wear(v.rig, e.w ?? '', v.worn);
        // an emote: 'emote:<id>:<seq>' in place of the held item
        const em = (e.e ?? '').startsWith('emote:') ? (e.e as string).split(':') : null;
        if (em && v.emoteKey !== em[1] + ':' + em[2]) {
          v.emoteKey = em[1] + ':' + em[2];
          v.emoteT0 = now;
        } else if (!em) v.emoteKey = undefined;
        // fishing from a boat: the oars are let go and the rod held out over the water
        const boatFish = boat && (!!(st & EntFlags.FISHING) || (id === state.myId && !!state.me?.fishing));
        animateRig(v.rig, {
          emote: em ? em[1] : undefined,
          emoteT: em ? (now - (v.emoteT0 ?? now)) / 1000 : undefined,
          speed: boat || mount ? 0 : v.speed,
          walk: (e.k === 'c' ? (beast?.speed ?? 120) * 0.45 : WALK_SPEED) / TILE,
          run: (e.k === 'c' ? (beast?.speed ?? 120) : RUN_SPEED) / TILE,
          sprint: (e.k === 'c' ? (beast?.speed ?? 120) * 1.4 : MOUNT_SPEED) / TILE,
          atk: beast?.attack && this.attackOf(v, beast.attack, now),
          air: hop > 0.03 || falling, attack: !!(st & EntFlags.ATTACK) && !beast && !gunKind && !front && !striking && throwK === undefined, swim: swim && !boat, sit: boat, dead, t: now / 1000,
          ride: seat ? v.mount!.half : undefined, pitch: seat?.pitch, holds: !!hid && !em && !gunKind && !front,
          strike: striking && !SLASH_TOOLS.has(hid) ? strikeK : undefined,
          slash: striking && SLASH_TOOLS.has(hid) ? strikeK : undefined,
          throwK: throwK,
          recoil: v.shotT0 !== undefined ? Math.max(0, 1 - (now - v.shotT0) / (110 + 60 * (v.kickAmp ?? 1))) * (v.kickAmp ?? 1) : 0,
          strikeLow: hid === 'pickaxe' || hid === 'obsidian_pickaxe' || hid === 'e_pickaxe',
          gun: boat ? 0 : gunKind, aim: gunKind > 0 && now < (v.aimUntil ?? 0),
          power: front && !boat ? { use: !!v.powerOn, k: v.powerK ?? 0, jack: hid === 'e_pickaxe' } : undefined,
          row: boat && !boatFish ? v.rowT ?? 0 : undefined, rowing: boat && !boatFish && v.speed > 0.3,
          rodOut: boatFish,
        }, dt);
        if (beast?.gun) this.enemyGun(v, beast.gun, dead, now);
        const onFoot = !boat && !mount && !dead && hop <= 0.03 && !falling;
        if (id === state.myId) this.stepSounds(v, e, swim && !boat && !dead, onFoot);
        else if (e.k === 'p') {
          // other players (in my room or out with me): half as loud as mine beside me, nothing 12 tiles away
          const d = Math.hypot(px2w(e.x) - this.myX, px2w(e.y) - this.myZ);
          this.stepSounds(v, e, swim && !boat && !dead, onFoot, d < 12 ? 0.5 * (1 - d / 12) : 0);
        }
      } else {
        if (moving && !dead) v.walkT += dt * (st & EntFlags.RUN ? 15 : 10);
        const bob = moving && !dead ? Math.abs(Math.sin(v.walkT)) * 0.09 : Math.sin(now / 600 + id) * 0.012;
        const inner = v.body.children[0] ?? v.body;
        inner.position.y = bob;
        v.body.rotation.z = dead ? 1.45 : moving ? Math.sin(v.walkT) * 0.07 : 0;
        v.body.rotation.x = st & EntFlags.ATTACK ? 0.18 : moving && st & EntFlags.RUN ? 0.1 : 0;
      }
      v.shadow.visible = !swim && !v.glb;
      if (fell) {
        // the smoke billows out all over the body lying there
        v.root.updateMatrixWorld(true);
        const pts = this.bodyPoints(v.body, Math.round(8 + 4 * v.size));
        if (pts.length) this.smokePuff(pts, v.size);
      }
      if (swim && !boat && !dead && v.rig && !this.interior) this.swimFx(v, x, z, face, dt);
      // hurt flash
      if (st & EntFlags.HURT) {
        if (id === state.myId && now > v.hurtUntil + 250) buzz(35);
        v.hurtUntil = now + 120;
      }
      const hurt = now < v.hurtUntil;
      for (const mt of v.mats) {
        const mm = mt as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
        if ('emissive' in mm) (mm as THREE.MeshLambertMaterial).emissive.setRGB(hurt ? 0.7 : 0, 0, 0);
        else mm.color.setRGB(this.lightK, (hurt ? 0.45 : 1) * this.lightK, (hurt ? 0.45 : 1) * this.lightK);
        mm.opacity = (dead ? 0.6 : 1) * (1 - gone);
        mm.transparent = dead || e.s === 'ghost' || e.s === 'ghost_big';
        if (e.s === 'ghost' || e.s === 'ghost_big') mm.opacity = 0.75 * (1 - gone);
      }
      if (e.k === 'p') this.updatePlayer(v, e, x, y, z, boat, swim, dead, now, dt);
      else if (v.bar === null && (e.h ?? 100) < 100 && !dead) {
        v.bar = this.labels.add('hpbar', '<i></i>');
      }
      if (v.bar) {
        const h = e.h ?? 100;
        v.bar.visible = h < 100 && !dead;
        (v.bar.el.firstChild as HTMLElement).style.width = h + '%';
        v.bar.el.classList.toggle('low', h < 30);
        this.overHead(v.bar, x, y + v.size + 0.3 + (v.mount?.rise ?? 0), z);
      }
      // gone in the smoke: its name and bubbles go with it
      if (v.label) v.label.visible = gone < 1;
      if (v.bubble) v.bubble.visible = gone < 1;
    }
    for (const [id, v] of this.ents) {
      if (!seen.has(id)) {
        this.disposeEnt(v);
        this.ents.delete(id);
      }
    }
  }

  /**
   * How far (tiles, `reach` at most) the way is free from (x, z) in the direction `yaw`, for something as high as
   * an animal's chest standing at height y: up to a cliff, a wall, a building, a tree or a placed thing.
   */
  private clearTo(x: number, z: number, y: number, yaw: number, reach: number): number {
    const m = state.map;
    const over = y + 0.55;
    const cx = Math.floor(x / NODE_CHUNK);
    const cz = Math.floor(z / NODE_CHUNK);
    const nodes: NodeSpawn[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const id of nodesInChunk(cx + dx, cz + dz)) {
      const n = m.nodes[id - 1];
      const k = NODE_KINDS[n.kind];
      if (!k.radius || (k.height ?? 3) < 0.55 || state.nodesDown.has(id) || nodeGap(n, x * TILE, z * TILE) > reach * TILE) continue;
      nodes.push(n);
    }
    const things = [...state.structs.values()].filter((s) => !s.room && !s.open && Math.abs(s.x - x * TILE) < 120 && Math.abs(s.y - z * TILE) < 120 && structTop(s) > 0.55);
    for (let d = 0.2; d < reach; d += 0.05) {
      const ax = (x + Math.sin(yaw) * d) * TILE;
      const az = (z + Math.cos(yaw) * d) * TILE;
      if (m.tiles[Math.floor(az / TILE) * m.w + Math.floor(ax / TILE)] === T.WALL || groundAt(m, ax, az) > over) return d;
      if (nodes.some((n) => nodeGap(n, ax, az) < 0) || things.some((s) => onStruct(s, ax, az)) || hitsWreck(state.wreck, ax, az, 0)) return d;
    }
    return reach;
  }

  /**
   * The animal someone rides: made as they get on or change over to another, moving under them as fast as they go.
   * It stands on a slope with all its feet on it, and steps back from a wall it is ridden up to instead of sticking
   * its head into it. (x, y, z) is its rider's place; returns how far off it they are drawn, and how the saddle
   * carries their body just now (null on foot).
   */
  private updateMount(v: EntView, id: string, x: number, y: number, z: number, dt: number, now: number) {
    if (id !== (v.mountId ?? '')) {
      if (v.mount) v.root.remove(v.mount.root);
      v.mount = id ? makeMount(id) : null;
      v.mountId = id;
      v.mountBack = v.mountTilt = v.mountLift = 0;
      if (v.mount) v.root.add(v.mount.root);
    }
    const m = v.mount;
    if (!m) return null;
    const own = (CREATURES[id]?.speed ?? 170) / TILE;
    animateRig(m.rig, { speed: v.speed ?? 0, walk: own * 0.45, run: own, sprint: own * 1.4, bow: m.bow, t: now / 1000 }, dt);
    // nose and rump clear of what is ahead and behind
    const sin = Math.sin(v.yaw);
    const cos = Math.cos(v.yaw);
    const back = m.nose - this.clearTo(x, z, y, v.yaw, m.nose) - (m.rump - this.clearTo(x, z, y, v.yaw + Math.PI, m.rump));
    const step = back - (v.mountBack ?? 0);
    v.mountBack = (v.mountBack ?? 0) + Math.sign(step) * Math.min(Math.abs(step), (Math.abs(back) > Math.abs(v.mountBack ?? 0) ? 10 : 4) * dt);
    const dx = -sin * v.mountBack;
    const dz = -cos * v.mountBack;
    // fore and hind feet on a slope
    const map = state.map;
    const at = (d: number) => groundAt(map, (x + dx + sin * d) * TILE, (z + dz + cos * d) * TILE);
    const ground = groundAt(map, x * TILE, z * TILE);
    let tilt = 0;
    let lift = 0;
    if (Math.abs(y - ground) < 0.05) {
      const run = m.fore - m.hind;
      const hind = at(m.hind);
      const rise = at(m.fore) - hind;
      if (Math.abs(rise) < run * 0.62) {
        tilt = Math.atan2(rise, run);
        lift = hind - (m.hind / run) * rise - ground;
      }
    }
    const k = Math.min(1, dt * 14);
    v.mountTilt = (v.mountTilt ?? 0) + (tilt - (v.mountTilt ?? 0)) * k;
    v.mountLift = (v.mountLift ?? 0) + (lift - (v.mountLift ?? 0)) * k;
    m.root.rotation.set(-v.mountTilt, v.yaw, 0);
    v.root.position.x += dx;
    v.root.position.y += v.mountLift;
    v.root.position.z += dz;
    return { dx, dy: v.mountLift, dz, ...seatNow(m, v.mountTilt) };
  }

  private updatePlayer(v: EntView, e: EntSnap, x: number, y: number, z: number, boat: boolean, swim: boolean, dead: boolean, now: number, dt: number) {
    const st = e.st ?? 0;
    // in the saddle: this much higher than on foot
    const rise = v.mount?.rise ?? 0;
    if (boat !== !!v.under) {
      if (v.under) v.root.remove(v.under);
      v.under = boat ? this.makeRowboat() : null;
      if (v.under) v.root.add(v.under);
    }
    if (v.under) {
      v.under.rotation.y = v.body.rotation.y;
      // stroke: oars sweep back through the water while moving
      const rowing = (v.speed ?? 0) > 0.3;
      v.rowT = (v.rowT ?? 0) + (rowing ? Math.min(0.1, (now - (v.rowLast ?? now)) / 1000) * 5.2 : 0);
      v.rowLast = now;
      // a splash and pull each time the oars dip
      const stroke = Math.floor((v.rowT - Math.PI) / (Math.PI * 2));
      if (rowing && v.oarK !== undefined && stroke !== v.oarK) playClip('oar', this.volAt(e.x, e.y, 600));
      v.oarK = stroke;
      const ph = v.rowT;
      for (const oar of v.under.userData.oars as THREE.Object3D[]) {
        const side = oar.userData.side as number;
        const k = rowing ? 1 : 0.1;
        oar.rotation.y = side * (Math.sin(ph) * 0.55 * k);
        oar.rotation.z = side * (0.32 + Math.cos(ph) * 0.18 * k);
      }
    }
    // held item
    const eq = e.e ?? '';
    const isEmote = eq.startsWith('emote:');
    const heldId = isEmote ? '' : eq;
    if (v.held && heldId !== v.heldId) {
      v.heldId = heldId;
      if (v.gun) {
        v.body.remove(v.gun);
        v.gun = null;
      }
      if (v.rig && hasHeldModel(heldId)) {
        v.gun = makeHeld(heldId);
        if (v.gun) v.body.add(v.gun);
      }
      if (heldId && ITEMS[heldId]) {
        (v.held.material as THREE.SpriteMaterial).map = itemTexture(heldId);
        (v.held.material as THREE.SpriteMaterial).needsUpdate = true;
      }
    }
    if (v.held) {
      const face = (e.f ?? 0) / 100;
      // in a boat both hands are on the oars, except while fishing from it
      const fishing = !!(st & EntFlags.FISHING) || (e.id === state.myId && !!state.me?.fishing);
      const handsFree = !boat || fishing;
      v.held.visible = !!heldId && !dead && !swim && handsFree && !v.gun;
      if (v.gun && v.rig) {
        // grip in the right hand, barrel along the facing; tilted down when carried
        v.gun.visible = !dead && !swim && handsFree;
        v.root.updateMatrixWorld(true);
        const hand = v.rig.b[7].localToWorld(this.tmpV.copy(v.rig.hand));
        v.body.worldToLocal(hand);
        v.gun.position.copy(hand);
        if (v.gun.userData.front) {
          // power tools: carried in the right hand at the side; while running, held
          // out in front with both hands (chainsaw at the right hip, bar down a
          // little; the hammer drill at the belly, thrusting forward)
          const using = !!v.powerOn;
          const wk = v.powerK ?? 0;
          const saw = heldId === 'chainsaw';
          const sh = v.rig.b[7].getWorldPosition(this.tmpV2);
          v.body.worldToLocal(sh);
          const reach = v.rig.hand.length() * 0.97;
          // the work stance
          const dy = saw ? -0.62 : -0.42;
          const dl = Math.hypot(dy, 1);
          const wx = sh.x * (saw ? 0.78 : 0.6);
          const wy = sh.y + (dy / dl) * reach;
          const wz = sh.z + (reach / dl) * (saw ? 1 : 1.05);
          const wPitch = Math.PI / 2 + (saw ? 0.32 : 0.06);
          // carried: the rear grip in the fist, the tool pointing ahead and down
          const cPitch = Math.PI / 2 + (saw ? 0.1 : 0.22) + v.rig.b[7].rotation.x * 0.4;
          const k = Math.min(1, (now - (v.gunT ?? now)) / 80);
          v.gunT = now;
          v.gun.position.set(hand.x + (wx - hand.x) * wk, hand.y + (wy - hand.y) * wk, hand.z + (wz - hand.z) * wk);
          const tx = cPitch + (wPitch - cPitch) * wk;
          // the chainsaw is turned over so its top handle is on top
          v.gun.rotation.set(v.gun.rotation.x + (tx - v.gun.rotation.x) * k, saw ? Math.PI : 0, 0);
          if (using) {
            const buzz = saw ? 0.012 : 0;
            const thrust = !saw ? Math.abs(Math.sin(now / 38)) * 0.06 : 0;
            v.gun.position.x += (Math.random() - 0.5) * buzz * 2;
            v.gun.position.y += (Math.random() - 0.5) * buzz * 2 - thrust * 0.3;
            v.gun.position.z += thrust;
          }
          // never into the ground: if the tool's lowest point dips below the feet
          // (these are short arms and long tools), lift it clear
          v.gun.updateMatrixWorld(true);
          const low = this.tmpBox.setFromObject(v.gun).min.y;
          const floor = v.root.getWorldPosition(this.tmpV3).y + 0.05;
          if (low < floor) {
            v.gun.position.y += (floor - low) / v.body.getWorldScale(this.tmpV3).y;
            v.gun.updateMatrixWorld(true);
          }
          // hands go where the handles are (and so follow the tool as it shakes and lifts);
          // carried, only the right hand holds it and the left arm swings free
          const grips = POWER_GRIPS[heldId];
          if (grips) {
            reachFor(v.rig, 7, v.gun.localToWorld(this.tmpV.copy(grips.r)));
            if (wk > 0.5) reachFor(v.rig, 6, v.gun.localToWorld(this.tmpV.copy(grips.l)));
          }
        } else if (v.gun.userData.tool && boat && fishing && v.gun.userData.tip) {
          // fishing from a boat: the rod held out over the water ahead, tipped up above
          // the rim (clear of the hull and the oars), the left hand a little up the butt
          v.gun.rotation.set(0.95, 0, 0);
          v.gun.updateMatrixWorld(true);
          reachFor(v.rig, 6, v.gun.localToWorld(this.tmpV.set(0, 0.26, 0)));
        } else if (v.gun.userData.tool) {
          // tools ride the forearm: the handle runs on from the fist, so swings chop
          const bq = v.rig.b[7].getWorldQuaternion(this.tmpQ);
          const pq = v.body.getWorldQuaternion(this.tmpQ2).invert();
          v.gun.quaternion.copy(pq.multiply(bq)).multiply(toolGrip(v.strikeK, gripQ, false));
          // (in the saddle the forearm is raised: the tool tips forward over it, clear of the face)
          if (v.mount) v.gun.rotateX(0.6);
          if (SLASH_TOOLS.has(heldId) && v.strikeK !== undefined) {
            // a flat sweep from right to left in front of the chest, the hand on the handle
            const wgt = slashHold(v.rig, v.strikeK, heldId === 'machete' ? -1 : 1, v.body, this.tmpV2, this.tmpQ2);
            if (wgt > 0) {
              v.gun.position.lerp(this.tmpV2, wgt);
              v.gun.quaternion.slerp(this.tmpQ2, wgt);
              v.gun.updateMatrixWorld(true);
              reachFor(v.rig, 7, v.gun.getWorldPosition(this.tmpV));
            }
          }
        } else this.poseGun(v, v.gun, v.rig, now);
      }
      v.held.position.set(Math.cos(face) * 0.42, 0.62 + rise, Math.sin(face) * 0.3 + 0.1);
      (v.held.material as THREE.SpriteMaterial).rotation = st & EntFlags.ATTACK ? -0.7 : 0;
    }
    // name
    if (v.label) {
      const fame = e.n ?? 0;
      const name = (fame ? '★'.repeat(Math.min(5, fame)) + ' ' : '') + escapeHtml(e.nm ?? '') + (e.tm ? ` <small>[${escapeHtml(e.tm)}]</small>` : '');
      this.labels.setHtml(v.label, name);
      v.label.el.classList.toggle('me', e.id === state.myId);
      v.label.el.classList.toggle('aggro', !!(st & EntFlags.AGGRO));
      this.overHead(v.label, x, y + v.size + 0.22 + rise, z);
    }
    // bubble: typing, emote, bite
    let bubble = '';
    if (st & EntFlags.TYPING) bubble = artHtml('ui_chat');
    else if (st & EntFlags.BITE && e.id === state.myId) bubble = artHtml('ui_warning');
    if (now < v.sayUntil) bubble = '';
    if (bubble !== v.bubbleKind && now >= v.sayUntil) {
      v.bubbleKind = bubble;
      this.labels.remove(v.bubble);
      v.bubble = bubble ? this.labels.add('bubble emoji', bubble) : null;
    }
    if (v.bubble) this.overHead(v.bubble, x, y + v.size + 0.75 + rise, z);
    this.emoteFace(v, e, x, y + rise, z, now);
    if (now >= v.sayUntil && v.bubbleKind === '__say') {
      this.labels.remove(v.bubble);
      v.bubble = null;
      v.bubbleKind = '';
    }
    if (e.id !== state.myId) {
      const h = e.h ?? 100;
      if (!v.bar && h < 100 && !dead) v.bar = this.labels.add('hpbar', '<i></i>');
    }
  }

  /** Where a gun's grip is to shoot, in the body's space: a long gun in the shoulder pocket below the chin (not at the
   *  face), as far out as its butt needs to stay inside the chest; a pistol out in front at chest height. */
  private aimedGrip(v: EntView, gun: THREE.Object3D, rig: Rig, out: THREE.Vector3): THREE.Vector3 {
    // the measures fit a player: as much larger as this one is
    const k = v.size / 1.25;
    v.body.worldToLocal(rig.b[7].getWorldPosition(out));
    if (gun.userData.long) return out.set(out.x * 0.42, out.y - 0.1 * k, out.z + Math.max(0.23, gun.userData.butt - 0.025) * k);
    return out.set(out.x * 0.15, out.y - 0.05 * k, out.z + 0.3 * k);
  }

  /** Where a shot fired along `ang` leaves the shooter's gun (its muzzle, or the port its shells fly from); null without a gun. */
  private onGun(v: EntView | undefined, ang: number, note: 'muzzle' | 'port'): THREE.Vector3 | null {
    if (!v?.rig || !v.gun?.userData.muzzle) return null;
    v.root.updateMatrixWorld(true);
    const p = this.aimedGrip(v, v.gun, v.rig, new THREE.Vector3()).addScaledVector(v.gun.userData[note], v.size / 1.25);
    const o = v.root.position;
    return p.set(o.x + p.x * Math.sin(ang) + p.z * Math.cos(ang), o.y + v.body.position.y + p.y, o.z - p.x * Math.cos(ang) + p.z * Math.sin(ang));
  }

  /** A gun in someone's hands: carried (a long gun across the belly in both hands, a pistol up at the right side),
   *  or brought up to shoot with both hands on it. `rise`: how far a burst can lift the muzzle (radians). */
  private poseGun(v: EntView, gun: THREE.Object3D, rig: Rig, now: number, rise = Infinity) {
    const aim = now < (v.aimUntil ?? 0);
    const long = !!gun.userData.long;
    // aiming: long guns come up to the shoulder (butt against it, cheek on the stock),
    // pistols are pushed out in front at eye level with both hands
    v.aimBlend = (v.aimBlend ?? 0) + ((aim ? 1 : 0) - (v.aimBlend ?? 0)) * Math.min(1, (now - (v.aimT ?? now)) / (aim ? 70 : 130));
    v.aimT = now;
    if (!gun.visible) return; // the hands are busy with something else (swimming, rowing)
    const up = v.aimBlend;
    const k = v.size / 1.25;
    // carried: it swings a little with the steps
    const c = long ? CARRY.long : CARRY.pistol;
    const go = Math.min(1.5, (v.speed ?? 0) / 3) * (1 - up);
    const step = Math.sin(rig.phase) * go;
    v.body.worldToLocal(rig.b[7].getWorldPosition(gun.position));
    // (one with its grip far forward lies further to the left, so its butt doesn't stick out)
    gun.position.x += (c.x + (long ? Math.max(0, gun.userData.butt - 0.3) * 0.6 : 0) + step * 0.012) * k;
    gun.position.y += c.y * k;
    gun.position.z += c.z * k;
    gun.quaternion.setFromEuler(this.tmpE.set(c.pitch + Math.abs(step) * 0.05, c.yaw + step * 0.09, c.roll, 'YXZ'));
    if (up > 0.01) {
      gun.position.lerp(this.aimedGrip(v, gun, rig, this.tmpV2), up);
      gun.quaternion.slerp(this.tmpQ.identity(), up);
    }
    // recoil: the gun jumps back and the muzzle flips up, then returns
    const kick = aim && v.shotT0 !== undefined ? Math.max(0, 1 - (now - v.shotT0) / (110 + 60 * (v.kickAmp ?? 1))) * (v.kickAmp ?? 1) : 0;
    gun.position.z -= kick * (long ? 0.02 : 0.04);
    gun.rotateX(-Math.min(rise, kick * 0.24));
    // the hands on the gun: grip and fore-end (pistols: both on the grip to shoot, else the right one); arms this short stretch a little for it
    gun.updateMatrixWorld(true);
    reachFor(rig, 7, gun.localToWorld(this.tmpV.set(0, 0, 0)), 1.4);
    if (long || up > 0.6) reachFor(rig, 6, gun.localToWorld(this.tmpV.copy(gun.userData.fore).multiplyScalar(long ? 0.85 + 0.15 * up : 1)), 1.5 - 0.1 * up);
  }

  /** An enemy's gun, in its hands as a player holds one. */
  private enemyGun(v: EntView, id: string, dead: boolean, now: number) {
    if (!v.gun) {
      v.gun = makeHeld(id);
      if (!v.gun) return;
      v.gun.scale.multiplyScalar(v.size / 1.25);
      v.body.add(v.gun);
    }
    v.gun.visible = !dead;
    if (dead) return;
    v.root.updateMatrixWorld(true);
    const hand = v.rig!.b[7].localToWorld(this.tmpV.copy(v.rig!.hand));
    v.gun.position.copy(v.body.worldToLocal(hand));
    // they fire long bursts: the gun stays on its target
    this.poseGun(v, v.gun, v.rig!, now, 0.1);
  }

  /** A creature's attack under way, for its pose: how far into it, and how far off its target is now. */
  private attackOf(v: EntView, move: AttackMove, now: number): Attack | undefined {
    if (v.atkT0 === undefined || !v.rig) return undefined;
    const t = (now - v.atkT0) / 1000;
    if (t >= move.dur) {
      v.atkT0 = undefined;
      return undefined;
    }
    const at = this.ents.get(v.atkOn ?? 0)?.root.position;
    // from its nose to the front of whom it goes for
    if (at) v.atkGap = Math.min(0.95, Math.max(0, Math.hypot(at.x - v.root.position.x, at.z - v.root.position.z) - (v.rig.nose ?? 0.5) * v.rig.height - 0.26));
    return { move, t, side: v.atkSide ?? 1, gap: v.atkGap ?? 0.3 };
  }

  /** A creature's blow has landed: its claws, teeth or horns show for a moment, and whom it struck lurches back. */
  private struck(by: number, id: number) {
    const a = this.ents.get(by);
    const t = this.ents.get(id);
    const def = CREATURES[state.ents.get(by)?.snap.s ?? ''];
    if (!a?.rig || !t || !def?.attack) return;
    const p = t.root.position;
    const dx = p.x - a.root.position.x;
    const dz = p.z - a.root.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const now = performance.now();
    t.knockT0 = now;
    t.knockX = dx / d;
    t.knockZ = dz / d;
    const { style } = def.attack;
    const kind: BlowMark = style === 'bite' ? 'jaw' : style === 'antler' || style === 'tusk' ? 'bump' : 'claw';
    const size = 0.42 + 0.3 * a.rig.height;
    // several at once: one mark is enough
    if (this.marks.some((m) => m.on === t.root && now - m.t0 < 120)) return;
    for (const turn of kind === 'jaw' ? [0, Math.PI] : [kind === 'claw' ? (a.atkSide ?? 1) * 0.3 : Math.random() * 0.6]) {
      // seen over whom it struck, from whatever side one looks
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTexture(kind), color: def.behavior === 'ghost' ? 0xa6fff0 : 0xffffff, transparent: true, depthTest: false, depthWrite: false, rotation: turn }));
      s.renderOrder = 20;
      this.scene.add(s);
      this.marks.push({ s, t0: now, size, jaw: kind === 'jaw', on: t.root, at: new THREE.Vector3((-dx / d) * 0.08, t.size * 0.58, (-dz / d) * 0.08) });
    }
  }

  /** A name or a bubble over a head; seen from high above it moves on past the head, so it doesn't lie on top of it. */
  private overHead(l: Label, x: number, y: number, z: number) {
    const on = 0.6 * Math.min(1, this.lift.up / 0.9);
    l.pos.set(x - Math.sin(this.camYaw) * on, y, z - Math.cos(this.camYaw) * on);
  }

  private speech(ev: Extract<GameEvent, { k: 'chat' }>) {
    if (!ev.id || ev.ch === 'system') return;
    const v = this.ents.get(ev.id);
    if (!v) return;
    this.labels.remove(v.bubble);
    const text = ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text;
    v.bubble = this.labels.add('bubble say', escapeHtml(text));
    v.bubbleKind = '__say';
    v.sayUntil = performance.now() + 4500;
    const p = v.root.position;
    this.overHead(v.bubble, p.x, p.y + v.size + 0.75, p.z);
  }

  /** Surfaces of the models one climbs (rocks): for each model, the height
   * of its top over a grid across its footprint (model space), found once by
   * casting rays down onto it. */
  private climbTops = new Map<string, { x0: number; z0: number; step: number; n: number; y: Float32Array } | null>();
  private climbTop(key: string) {
    if (this.climbTops.has(key)) return this.climbTops.get(key)!;
    const inst = this.inst.get(key);
    let hf: { x0: number; z0: number; step: number; n: number; y: Float32Array } | null = null;
    if (inst) {
      const geo = inst.mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const b = geo.boundingBox!;
      const n = 24;
      const step = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / (n - 1);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const ray = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      const y = new Float32Array(n * n).fill(-Infinity);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          ray.set(new THREE.Vector3(b.min.x + i * step, b.max.y + 1, b.min.z + j * step), down);
          const hit = ray.intersectObject(mesh, false)[0];
          if (hit) y[j * n + i] = hit.point.y;
        }
      }
      (mesh.material as THREE.Material).dispose();
      hf = { x0: b.min.x, z0: b.min.z, step, n, y };
    }
    // keep trying until the model has loaded
    if (hf) this.climbTops.set(key, hf);
    return hf;
  }

  /** Height of the climbable rock `id` under a world point, or -Infinity off it. */
  private rockTopAt(id: number, wx: number, wz: number): number {
    const slot = this.nodeSlots.get(id);
    if (!slot) return -Infinity;
    const hf = this.climbTop(slot.key);
    if (!hf) return -Infinity;
    const inv = this.climbM.copy(slot.m).invert();
    const p = this.climbV.set(wx, 0, wz).applyMatrix4(inv);
    const fx = (p.x - hf.x0) / hf.step;
    const fz = (p.z - hf.z0) / hf.step;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= hf.n - 1 || j >= hf.n - 1) return -Infinity;
    const at = (a: number, b: number) => hf.y[b * hf.n + a];
    const c = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
    // the edge of the rock: only where all four corners are on it
    if (c.some((v) => v === -Infinity)) return -Infinity;
    const u = fx - i;
    const v = fz - j;
    const ly = (c[0] * (1 - u) + c[1] * u) * (1 - v) + (c[2] * (1 - u) + c[3] * u) * v;
    return this.climbV.set(p.x, ly, p.z).applyMatrix4(slot.m).y;
  }
  private climbM = new THREE.Matrix4();
  private climbV = new THREE.Vector3();

  /**
   * Footsteps (mine, or another player's at `gain`), in time with the walk on screen.
   * The legs swing as one stride and the body comes down onto the feet each time they
   * pass under it (the rig's walk phase crossing 0 and pi): that's when a step sounds,
   * by what's underfoot. None in the air. Swimming, a splash each time an arm comes
   * over into the water (the stroke phase crossing 0 and pi).
   */
  private stepSounds(v: EntView, e: EntSnap, swim: boolean, onFoot: boolean, gain = 1) {
    const r = v.rig;
    if (!r) return;
    const pace = Math.min(1, (v.speed ?? 0) / 4);
    const vol = pace * gain;
    if (swim) {
      const k = Math.floor((r.swimPh ?? 0) / Math.PI);
      if (v.strokeK !== undefined && k !== v.strokeK && (r.crawlW ?? 0) > 0.5 && gain > 0) footstep('swim', Math.max(0.5, pace) * gain);
      v.strokeK = k;
      v.stepK = undefined;
      return;
    }
    v.strokeK = undefined;
    const k = Math.floor(r.phase / Math.PI);
    if (v.stepK !== undefined && k !== v.stepK && onFoot && (v.speed ?? 0) > 0.8 && gain > 0) {
      footstep(this.interior ? this.interior.walkin?.underfoot(e.x, e.y) ?? 'wood' : this.onWoodProp(e.x, e.y) ? 'wood' : this.underfoot(e.x, e.y), vol);
    }
    v.stepK = k;
  }

  /** The ground's footstep, but leaves where they lie fallen round an autumn tree. */
  private underfoot(px: number, py: number): string {
    const g = groundKind(px, py);
    return g === 'grass' && this.onLeaves(px, py) ? 'leaves' : g;
  }

  /** Under an autumn tree (to about its canopy's edge), where its fallen leaves lie. */
  private onLeaves(px: number, py: number): boolean {
    const cx = Math.floor(px / TILE / NODE_CHUNK);
    const cz = Math.floor(py / TILE / NODE_CHUNK);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const id of nodesInChunk(cx + dx, cz + dz)) {
          const n = state.map.nodes[id - 1];
          if ((n.kind === 'autumntree' || n.kind === 'old_tree') && Math.hypot(n.x - px, n.y - py) < LEAF_REACH) return true;
        }
      }
    }
    return false;
  }

  /**
   * Standing on a low wooden prop: a deck's pallets (to the same edge the game
   * lets one stand on them) or a stump. Its footsteps are wood, whatever the ground under it.
   */
  private onWoodProp(px: number, py: number): boolean {
    const cx = Math.floor(px / TILE / NODE_CHUNK);
    const cz = Math.floor(py / TILE / NODE_CHUNK);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const id of nodesInChunk(cx + dx, cz + dz)) {
          const n = state.map.nodes[id - 1];
          if (!WOOD_PROPS.has(n.kind)) continue;
          const k = NODE_KINDS[n.kind];
          if (k.half ? onSquareTop(n, px, py, DECK_EDGE) : nodeGap(n, px, py) < 0) return true;
        }
      }
    }
    return false;
  }

  /** Top of a low walkable object (pallet) under a point, or `ground`;
   * players also stand on the rocks they climbed. */
  private objectTop(px: number, py: number, ground: number, player = false): number {
    const cx = Math.floor(px / TILE / NODE_CHUNK);
    const cz = Math.floor(py / TILE / NODE_CHUNK);
    let top = ground;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const id of nodesInChunk(cx + dx, cz + dz)) {
          const n = state.map.nodes[id - 1];
          const k = NODE_KINDS[n.kind];
          if (k.climb) {
            if (!player || state.nodesDown.has(id) || Math.hypot(n.x - px, n.y - py) > TILE * 1.5) continue;
            // the feet: the middle and four points round it, so no shoe sinks in
            const wx = px2w(px);
            const wz = px2w(py);
            const f = 0.13;
            top = Math.max(top, this.rockTopAt(id, wx, wz), this.rockTopAt(id, wx + f, wz), this.rockTopAt(id, wx - f, wz), this.rockTopAt(id, wx, wz + f), this.rockTopAt(id, wx, wz - f));
            continue;
          }
          if (!k.radius || (k.height ?? 3) > MAX_STEP) continue;
          if (k.half) {
            // a square deck (pallet): its whole top, plus a shoe's reach past the edge so no foot sinks into it
            // (as far as the game lets one stand on it before falling in)
            if (onSquareTop(n, px, py, player ? DECK_EDGE : 0)) top = Math.max(top, groundAt(state.map, n.x, n.y) + (k.height ?? 0));
            continue;
          }
          // (a log bench: along its whole length)
          if (nodeGap(n, px, py) < 0) top = Math.max(top, groundAt(state.map, n.x, n.y) + (k.height ?? 0));
        }
      }
    }
    return top;
  }

  private animateIdleRigs(dt: number, now: number) {
    for (const v of this.idleRigs) {
      const p = v.root.position;
      const near = Math.abs(p.x - this.myX) < 4 && Math.abs(p.z - this.myZ) < 4;
      const sp = v.lastX === undefined ? 0 : Math.hypot(p.x - v.lastX, p.z - (v.lastZ ?? p.z)) / Math.max(dt, 1e-3);
      v.speed = (v.speed ?? 0) + (Math.min(sp, 8) - (v.speed ?? 0)) * Math.min(1, dt * 8);
      if (v.speed > 0.3 && v.lastX !== undefined) v.yaw = Math.atan2(p.x - v.lastX, p.z - (v.lastZ ?? p.z));
      else if (near) v.yaw += angleDiff(Math.atan2(this.myX - p.x, this.myZ - p.z), v.yaw) * Math.min(1, dt * 4);
      v.lastX = p.x;
      v.lastZ = p.z;
      v.body.rotation.y = v.yaw;
      animateRig(v.rig!, { speed: v.speed, walk: 1.5, run: 3.5, sprint: 6, t: now / 1000 + p.x }, dt);
    }
  }

  private updateTraveler() {
    const t = state.traveler;
    if (!t) {
      if (this.travelerView) {
        this.idleRigs = this.idleRigs.filter((r) => r !== this.travelerView);
        this.scene.remove(this.travelerView.root);
        this.labels.remove(this.travelerView.label);
        this.travelerView = null;
      }
      return;
    }
    if (!this.travelerView) {
      this.travelerView = this.makeCharacter('traveler', 1.3);
      this.travelerView.label = this.labels.add('name npc', '떠돌이 상인');
      this.travelerView.label.outdoor = true;
      this.scene.add(this.travelerView.root);
      if (this.travelerView.rig) this.idleRigs.push(this.travelerView);
    }
    const x = px2w(t.x);
    const z = px2w(t.y);
    const y = groundAt(state.map, t.x, t.y);
    this.travelerView.root.position.set(x, y, z);
    this.travelerView.label!.pos.set(x, y + 1.75, z);
    this.travelerView.root.visible = !this.interior;
  }

  // ---------------------------------------------------------------- effects
  /** Shared flat materials for chips and shells (one per colour), so busy fights don't churn materials. */
  private partMats = new Map<number, THREE.MeshBasicMaterial>();
  private partMat(color: number): THREE.MeshBasicMaterial {
    let m = this.partMats.get(color);
    if (!m) {
      this.partMats.set(color, (m = new THREE.MeshBasicMaterial({ color })));
      m.userData.shared = true;
    }
    return m;
  }
  /** A ring spreading out on the water and fading. */
  private ringGeo = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
  private ripple(x: number, z: number, size: number, life: number) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xeef9ff, transparent: true, opacity: 0.7, depthWrite: false }));
    m.position.set(x, WATER_Y + 0.03, z);
    m.scale.setScalar(size * 0.4);
    (m.userData as { grow: number }).grow = size;
    this.scene.add(m);
    this.particles.push({ m, v: new THREE.Vector3(), life: 0, max: life });
  }
  /** Rings round a swimmer (often on the move, slowly treading water) and a splash as each hand goes in. */
  private swimFx(v: EntView, x: number, z: number, face: number, dt: number) {
    const r = v.rig!;
    const crawl = (r.crawlW ?? 0) > 0.5;
    v.swimT = (v.swimT ?? 0) - dt;
    if (v.swimT <= 0) {
      v.swimT = crawl ? 0.3 : 1.2;
      this.ripple(x - Math.cos(face) * (crawl ? 0.25 : 0), z - Math.sin(face) * (crawl ? 0.25 : 0), crawl ? 0.75 : 0.95, crawl ? 0.75 : 1.4);
    }
    const ph = (r.swimPh ?? 0) % Math.PI;
    if (crawl && v.swimLast !== undefined && ph < v.swimLast) {
      // a hand going in ahead, to one side or the other
      const side = ((r.swimPh ?? 0) % (Math.PI * 2)) < Math.PI ? 1 : -1;
      const hx = x + Math.cos(face) * 0.55 - Math.sin(face) * 0.18 * side;
      const hz = z + Math.sin(face) * 0.55 + Math.cos(face) * 0.18 * side;
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(this.partGeo, this.partMat(0xe3f4ff));
        m.position.set(hx, WATER_Y + 0.05, hz);
        const a = Math.random() * Math.PI * 2;
        const sp = 0.4 + Math.random() * 0.8;
        this.scene.add(m);
        this.particles.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, 1.6 + Math.random() * 1.4, Math.sin(a) * sp), life: 0, max: 0.35 + Math.random() * 0.2 });
      }
    }
    v.swimLast = ph;
  }
  private burst(x: number, y: number, z: number, color: number, n: number) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, this.partMat(color));
      m.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 2.5;
      this.scene.add(m);
      this.particles.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp), life: 0, max: 0.4 + Math.random() * 0.4 });
    }
  }
  /** `n` points on a body as it is posed now (world space), spread over all of it: taken evenly through its
   *  meshes' vertex lists, which go part by part. A flat picture gets points inside its bounds. */
  private bodyPoints(body: THREE.Object3D, n: number): THREE.Vector3[] {
    const meshes: THREE.Mesh[] = [];
    let total = 0;
    body.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      // not an ink outline (an inside-out copy of a mesh)
      if (!m.isMesh || (m.material as THREE.Material).side === THREE.BackSide) return;
      meshes.push(m);
      total += m.geometry.attributes.position.count;
    });
    const pts: THREE.Vector3[] = [];
    if (total < 50) {
      const box = new THREE.Box3().setFromObject(body);
      if (box.isEmpty()) return pts;
      for (let i = 0; i < n; i++) {
        pts.push(new THREE.Vector3(
          THREE.MathUtils.lerp(box.min.x, box.max.x, 0.15 + Math.random() * 0.7),
          THREE.MathUtils.lerp(box.min.y, box.max.y, 0.15 + Math.random() * 0.7),
          THREE.MathUtils.lerp(box.min.z, box.max.z, 0.15 + Math.random() * 0.7),
        ));
      }
      return pts;
    }
    for (let k = 0; k < n; k++) {
      let i = Math.floor(((k + Math.random()) / n) * total);
      let m = meshes[meshes.length - 1];
      for (const mm of meshes) {
        const c = mm.geometry.attributes.position.count;
        if (i < c) {
          m = mm;
          break;
        }
        i -= c;
      }
      pts.push(m.getVertexPosition(Math.min(i, m.geometry.attributes.position.count - 1), new THREE.Vector3()).applyMatrix4(m.matrixWorld));
    }
    return pts;
  }

  /** A puff of smoke over a body lying on the ground (`pts`, points all over it): round grey-white puffs
   *  pushed out, slowing, rising, swelling and thinning away in about a second (the body vanishes in it).
   *  `size` is the body's height standing. */
  private smokeTex: THREE.Texture | null = null;
  private smokes: { s: THREE.Sprite; vx: number; vy: number; vz: number; rise: number; t: number; life: number; s0: number; s1: number; o: number; spin: number }[] = [];
  private smokePuff(pts: THREE.Vector3[], size: number) {
    if (!this.smokeTex) {
      // one round puff with a soft rim, a little brighter towards its top left
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(50, 46, 4, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.5, 'rgba(246,246,246,1)');
      grad.addColorStop(0.72, 'rgba(230,230,230,0.95)');
      grad.addColorStop(0.86, 'rgba(216,216,216,0.5)');
      grad.addColorStop(1, 'rgba(205,205,205,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      this.smokeTex = new THREE.CanvasTexture(c);
      this.smokeTex.colorSpace = THREE.SRGBColorSpace;
    }
    const cam = this.camera.position;
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    for (let i = 0; i < pts.length; i++) {
      // a third stay over the body (so it stays thick while the body vanishes), the rest billow out from
      // its middle
      const core = i % 3 === 0;
      const p = pts[i];
      const out = Math.atan2(p.z - c.z, p.x - c.x) + (Math.random() - 0.5) * 0.8;
      const k = (0.84 + Math.random() * 0.16) * this.lightK; // greyer at night and in caves
      const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color: new THREE.Color(k, k, k), transparent: true, depthWrite: false, opacity: 0 });
      mat.rotation = Math.random() * Math.PI * 2;
      const s = new THREE.Sprite(mat);
      // drawn nearer the camera, along the line to it, so it stays in the same place on screen but the ground
      // under it no longer cuts off its lower half; smaller and slower by as much, so it looks just as it
      // would where it is
      s.position.copy(p);
      const toCam = cam.clone().sub(s.position);
      const dist = toCam.length();
      const near = Math.min(1.5 * size, dist * 0.4);
      s.position.addScaledVector(toCam, near / dist);
      const kk = (dist - near) / dist;
      const s0 = (core ? 0.5 + Math.random() * 0.2 : 0.35 + Math.random() * 0.25) * size * kk;
      s.scale.setScalar(s0);
      this.scene.add(s);
      const sp = (core ? 0.1 + Math.random() * 0.2 : 0.7 + Math.random() * 0.8) * size * kk;
      this.smokes.push({
        s, vx: Math.cos(out) * sp, vy: (0.05 + Math.random() * 0.25) * kk, vz: Math.sin(out) * sp, rise: 0.6 * kk, t: 0,
        life: core ? 1 + Math.random() * 0.3 : 0.8 + Math.random() * 0.45,
        s0, s1: s0 * (1.8 + Math.random() * 0.6), o: 0.8 + Math.random() * 0.15, spin: (Math.random() - 0.5) * 1.4,
      });
    }
  }

  // ---------------------------------------------------------------- HP bars of things being hit (shown 10 s)
  private hpBars = new Map<string, { label: Label; until: number }>();
  private showHp(on: 'node' | 'struct', id: number, hp: number, max: number, x: number, y: number, z: number) {
    const pct = Math.max(0, Math.min(100, (hp / Math.max(1, max)) * 100));
    const key = on + id;
    let b = this.hpBars.get(key);
    if (!b) {
      b = { label: this.labels.add('hpbar obj', '<i></i><b></b>'), until: 0 };
      this.hpBars.set(key, b);
    }
    let top = 1.5;
    if (on === 'node') {
      const n = state.map.nodes[id - 1];
      const k = n ? NODE_KINDS[n.kind] : undefined;
      top = k?.tool === 'axe' ? 2.6 : 1.4;
    } else {
      const s = state.structs.get(id);
      top = s?.house ? (s.house.stage === 'house' ? 3.9 : 2.3) : 1.6;
    }
    b.label.pos.set(x, (this.interior ? this.interior.floor : y) + top, z);
    const bar = b.label.el.firstChild as HTMLElement;
    bar.style.width = pct + '%';
    (b.label.el.lastChild as HTMLElement).textContent = `${Math.max(0, Math.round(hp))} / ${max}`;
    b.label.el.classList.toggle('low', pct < 34);
    b.label.visible = true;
    b.until = performance.now() + 10000;
    if (pct <= 0) b.until = performance.now() + 1200;
  }
  private updateHpBars(now: number) {
    for (const [k, b] of this.hpBars) {
      if (now < b.until) continue;
      this.labels.remove(b.label);
      this.hpBars.delete(k);
    }
  }

  // ---------------------------------------------------------------- bullets in flight and the holes they leave
  private vbullets: { obj: THREE.Object3D; trail: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; back: number; sp: number; d: number; max: number; fade: number; w: number; len: number }[] = [];
  private trailGeo = new THREE.BoxGeometry(1, 0.035, 0.035);
  private holes: { obj: THREE.Sprite; t: number; sid?: number }[] = [];
  private holeTex: THREE.Texture | null = null;

  /** A visible bullet from the muzzle along the shot, until it reaches its impact or range. The sim shoots from (px, py)
   *  at height h; the muzzle is a little beside and below that line, and the bullet comes onto it as it flies. */
  private fireTracer(px: number, py: number, ang: number, h: number, sp: number, range: number, g: GunFx, muzzle: THREE.Vector3 | null) {
    const along = (d: number) => new THREE.Vector3(px2w(px + Math.cos(ang) * d), h, px2w(py + Math.sin(ang) * d));
    const from = muzzle ?? along(22);
    const dir = along(22 + range).sub(from);
    const max = dir.length() * TILE;
    dir.normalize();
    const obj = makeBulletStreak(g.color);
    obj.quaternion.setFromUnitVectors(this.tmpV.set(1, 0, 0), dir);
    this.scene.add(obj);
    // a fading smoke-light trail from the muzzle to the bullet
    const trail = new THREE.Mesh(this.trailGeo, new THREE.MeshBasicMaterial({ color: g.color, transparent: true, opacity: 0.45 * g.core, blending: THREE.AdditiveBlending, depthWrite: false }));
    trail.quaternion.copy(obj.quaternion);
    this.scene.add(trail);
    // how far behind the muzzle something can still be hit: right in front of the shooter
    const back = Math.hypot(from.x * TILE - px, from.z * TILE - py) - 2;
    // the visible flight is slowed a little so the eye can follow it
    const vb = { obj, trail, from, dir, back, sp: Math.min(sp, g.speed), d: 0, max, fade: -1, w: g.core, len: g.len };
    this.vbullets.push(vb);
    this.placeTracer(vb);
  }
  private placeTracer(b: (typeof this.vbullets)[number]) {
    const d = px2w(b.d);
    b.obj.position.copy(b.from).addScaledVector(b.dir, d);
    b.trail.scale.set(Math.max(0.01, d), b.w, b.w);
    b.trail.position.copy(b.from).addScaledVector(b.dir, d / 2);
    // the streak is never longer than the way already travelled
    b.obj.scale.set(Math.min(b.len, (b.d + 4) / 54), b.w, b.w);
  }
  /** An impact at (x,y) ends the flight of tracers passing through it. */
  private stopTracers(x: number, y: number) {
    for (const b of this.vbullets) {
      const ox = x - b.from.x * TILE;
      const oy = y - b.from.z * TILE;
      const t = ox * b.dir.x + oy * b.dir.z;
      if (t < -b.back) continue;
      if (Math.abs(ox * b.dir.z - oy * b.dir.x) < 34) b.max = Math.min(b.max, Math.max(0, t));
    }
  }
  private updateTracers(dt: number) {
    for (let i = this.vbullets.length - 1; i >= 0; i--) {
      const b = this.vbullets[i];
      if (b.fade < 0) {
        b.d = Math.min(b.max, b.d + b.sp * dt);
        this.placeTracer(b);
        if (b.d >= b.max) {
          this.scene.remove(b.obj);
          b.fade = 0.3;
        }
      } else {
        // the trail lingers a moment after the bullet is gone
        b.fade -= dt;
        (b.trail.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.fade / 0.3) * 0.55;
        if (b.fade <= 0) {
          this.scene.remove(b.trail);
          (b.trail.material as THREE.Material).dispose();
          this.vbullets.splice(i, 1);
        }
      }
    }
    for (let i = this.holes.length - 1; i >= 0; i--) {
      const hl = this.holes[i];
      hl.t -= dt;
      (hl.obj.material as THREE.SpriteMaterial).opacity = Math.min(1, hl.t / 2);
      if (hl.t <= 0) {
        this.scene.remove(hl.obj);
        this.holes.splice(i, 1);
      }
    }
  }
  /** A small dark bullet hole where a shot struck a wall, the ground, a tree or a rock (fades after 20 s). */
  private bulletHole(x: number, y: number, z: number, sid?: number) {
    if (!this.holeTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      gr.addColorStop(0, 'rgba(12,10,8,1)');
      gr.addColorStop(0.32, 'rgba(30,24,20,0.95)');
      gr.addColorStop(0.45, 'rgba(120,110,100,0.7)');
      gr.addColorStop(0.62, 'rgba(60,52,46,0.35)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      // a few cracks
      g.strokeStyle = 'rgba(25,20,16,0.7)';
      g.lineWidth = 1.5;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.4;
        g.beginPath();
        g.moveTo(32 + Math.cos(a) * 9, 32 + Math.sin(a) * 9);
        g.lineTo(32 + Math.cos(a) * (16 + (k % 3) * 4), 32 + Math.sin(a) * (16 + (k % 3) * 4));
        g.stroke();
      }
      this.holeTex = new THREE.CanvasTexture(c);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.holeTex, transparent: true, depthWrite: false }));
    sp.position.set(x, y, z);
    // the outline that stops a bullet is a plain box: on a tent's round side the mark goes in to the cloth
    const thing = sid === undefined ? undefined : this.structs.get(sid)?.obj;
    if (thing) {
      const to = new THREE.Vector3(thing.position.x - x, 0, thing.position.z - z);
      const far = to.length();
      if (far > 0.05) {
        to.divideScalar(far);
        const ray = new THREE.Raycaster(sp.position.clone().addScaledVector(to, -0.2), to, 0, Math.min(far, 0.6) + 0.2);
        const hit = ray.intersectObject(thing, true).find((h) => ((h.object as THREE.Mesh).material as THREE.Material)?.side !== THREE.BackSide);
        if (hit) sp.position.copy(hit.point).addScaledVector(to, -0.02);
      }
    }
    sp.scale.setScalar(0.22);
    this.scene.add(sp);
    this.holes.push({ obj: sp, t: 20, sid });
    while (this.holes.length > 80) this.scene.remove(this.holes.shift()!.obj);
  }

  private flashTex: THREE.Texture | null = null;
  /** A spent case flipping out to the shooter's right. */
  private ejectShell(x: number, y: number, z: number, ang: number, color: number) {
    const m = new THREE.Mesh(this.partGeo, this.partMat(color));
    m.position.set(x, y, z);
    m.scale.set(0.5, 0.9, 0.5);
    this.scene.add(m);
    // right of the facing (sim angle ang, world x = cos, z = sin)
    const rx = -Math.sin(ang);
    const rz = Math.cos(ang);
    this.particles.push({ m, v: new THREE.Vector3(rx * (1.6 + Math.random()), 2.6 + Math.random(), rz * (1.6 + Math.random())), life: 0, max: 0.55 });
  }

  private muzzleFlash(x: number, y: number, z: number, size = 1) {
    if (!this.flashTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,230,1)');
      gr.addColorStop(0.35, 'rgba(255,200,80,0.9)');
      gr.addColorStop(1, 'rgba(255,120,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      this.flashTex = new THREE.CanvasTexture(c);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(x, y, z);
    sp.scale.setScalar(0.55 * size);
    this.scene.add(sp);
    this.particles.push({ m: sp as unknown as THREE.Mesh, v: new THREE.Vector3(0, 0, 0), life: 0, max: 0.07 });
  }

  private tracer(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number) {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x1, y1, z1), new THREE.Vector3(x2, y2, z2)]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true }));
    this.scene.add(l);
    this.tracers.push({ l, life: 0.15 });
  }

  // ---------------------------------------------------------------- sounds

  /** How loud a sound at (x, y) in sim px is for me: full up close, silent at `range`. */
  private volAt(x: number, y: number, range = 900): number {
    const me = state.myEnt();
    const d = me ? Math.hypot(x - me.rx, y - me.ry) : 0;
    return Math.max(0, Math.min(1, 1 - d / range));
  }

  /** The same for a point in world units. */
  private volAtW(x: number, z: number, range = 900): number {
    return Math.max(0, Math.min(1, 1 - (Math.hypot(x - this.myX, z - this.myZ) * TILE) / range));
  }

  /** What a character's changes sound like: into the water, into or out of a boat, onto a mount; animals call. */
  private entSounds(v: EntView, e: EntSnap, st: number, boat: boolean, now: number) {
    const was = v.sndSt;
    v.sndSt = st;
    if (e.k === 'c') return this.creatureCall(v, e, st, was ?? st, now);
    if (e.k !== 'p' || was === undefined) return;
    const on = (f: number) => !!(st & f) && !(was & f);
    if (!on(EntFlags.SWIM) && !on(EntFlags.BOAT) && !(was & EntFlags.BOAT && !boat) && !on(EntFlags.MOUNT)) return;
    const vol = this.volAt(e.x, e.y, 700);
    if (on(EntFlags.SWIM) && !boat) playClip('water_in', vol);
    if (on(EntFlags.BOAT) || (was & EntFlags.BOAT && !boat)) playClip('boat_board', vol);
    if (on(EntFlags.MOUNT)) playClip('mount', vol);
  }

  /** Animals and ghosts call now and then (more often when angry) and cry out when hit. */
  private creatureCall(v: EntView, e: EntSnap, st: number, was: number, now: number) {
    const clip = CALLS[e.s ?? ''];
    if (!clip || st & EntFlags.DEAD) return;
    const hurt = !!(st & EntFlags.HURT) && !(was & EntFlags.HURT) && now - (v.callLast ?? 0) > 1200;
    v.callAt ??= now + 2000 + Math.random() * 10000;
    if (!hurt && now < v.callAt) return;
    v.callLast = now;
    v.callAt = now + (st & EntFlags.AGGRO ? 3500 + Math.random() * 3500 : 9000 + Math.random() * 14000);
    const vol = this.volAt(e.x, e.y, 650);
    if (vol > 0.02) playClip(clip, vol, { rate: (CALL_RATE[e.s!] ?? 1) * (0.95 + Math.random() * 0.1) });
  }

  /** A running chainsaw (or electric pickaxe) hums for as long as it runs. */
  private powerSound(v: EntView, on: boolean, held: string, x: number, y: number) {
    if (on && !v.powerLoop) v.powerLoop = startLoop('chainsaw', 'sfx', held === 'e_pickaxe' ? 0.75 : 1);
    else if (!on && v.powerLoop) {
      v.powerLoop.stop();
      v.powerLoop = null;
    }
    v.powerLoop?.vol(this.volAt(x, y, 700), 0.05);
  }

  /** Is a power tool running right by (x, y) in sim px? */
  private powerNear(x: number, y: number): boolean {
    for (const [id, v] of this.ents) {
      if (!v.powerLoop) continue;
      const s = state.ents.get(id);
      if (s && Math.hypot(s.rx - x, s.ry - y) < 110) return true;
    }
    return false;
  }

  /** Something new was built or set down: a crop goes in with a soft dig, the rest with a thunk. */
  private placedSound(s: Struct) {
    if (s.kind === 'boat') return; // a boat left at the shore has its own sound
    const vol = this.volAt(s.x, s.y, 700);
    if (s.kind === 'crop') playClip('plant', vol);
    else playClip('place', vol);
  }

  /** A fuelled portable generator nearby putters away. */
  private updateGenSound(now: number) {
    if (now < this.genCheckAt) return;
    this.genCheckAt = now + 400;
    const me = state.myEnt();
    let near = 0;
    if (me && !this.interior) {
      for (const s of state.structs.values()) {
        if (s.kind !== 'portable_gen' || (s.fuelUntil ?? 0) <= state.serverTime) continue;
        near = Math.max(near, 1 - Math.hypot(s.x - me.rx, s.y - me.ry) / 450);
      }
    }
    if (near > 0) {
      this.genLoop ??= startLoop('gen_loop', 'sfx');
      this.genLoop?.vol(near, 0.4);
    } else if (this.genLoop) {
      this.genLoop.stop();
      this.genLoop = null;
    }
  }

  private fx(ev: Extract<GameEvent, { k: 'fx' }>) {
    const m = state.map;
    const x = px2w(ev.x);
    const z = px2w(ev.y);
    const y = this.floorAt(ev.x, ev.y);
    const meE = state.myEnt();
    const dist = meE ? Math.hypot(ev.x - meE.rx, ev.y - meE.ry) : 0;
    const vol = Math.max(0, Math.min(1, 1 - dist / 900));
    // a tent room and the yard outside share their ground: what happens in the other one is only heard, muffled
    if (ev.room !== undefined && ev.room !== (state.me?.inside ?? 0)) {
      if (ev.fx === 'boom') sfx('boom', vol * 0.35);
      return;
    }
    if (ev.h !== undefined && ev.id && ev.on) this.showHp(ev.on, ev.id, ev.h, ev.mx ?? 100, x, y, z);
    switch (ev.fx) {
      case 'shot':
      case 'bow': {
        const ang = (ev.v ?? 0) / 100;
        const shooter = ev.id ? this.ents.get(ev.id) : undefined;
        if (shooter) {
          shooter.shotT0 = performance.now();
          shooter.aimUntil = performance.now() + 1400;
          // the shot is fired from the shoulder, however fast the gun came up
          shooter.aimBlend = 1;
        }
        const muzzle = this.onGun(shooter, ang, 'muzzle');
        // the shooter's feet: the sim sends the bullet's height (up on a bench, up the stairs)
        const feet = ev.h !== undefined ? ev.h / 100 - 0.75 : y;
        if (ev.fx === 'bow') {
          // a crossbow: just a soft white puff of the string, no sparks
          const at = muzzle ?? new THREE.Vector3(x + Math.cos(ang) * 0.45, feet + 0.8, z + Math.sin(ang) * 0.45);
          this.burst(at.x, at.y, at.z, 0xf2efe8, 2);
          sfx('bow', vol);
          break;
        }
        // each gun has its own flash, tracer, sound, kick and shells
        const g = GUN_FX[ev.it ?? ''] ?? GUN_FX.assault;
        if (shooter) shooter.kickAmp = g.kick;
        const at = muzzle ?? new THREE.Vector3(x + Math.cos(ang) * 0.75, feet + 0.78, z + Math.sin(ang) * 0.75);
        this.burst(at.x, at.y, at.z, 0xfff0a0, Math.round(2 * g.flash + 1));
        this.muzzleFlash(at.x + Math.cos(ang) * 0.06, at.y, at.z + Math.sin(ang) * 0.06, g.flash);
        for (const a of ev.a ?? [ev.v ?? 0]) this.fireTracer(ev.x, ev.y, a / 100, feet + 0.75, ev.sp ?? 900, ev.rg ?? 420, g, muzzle);
        if (g.shell) {
          const port = this.onGun(shooter, ang, 'port') ?? new THREE.Vector3(x + Math.cos(ang) * 0.3, feet + 0.8, z + Math.sin(ang) * 0.3);
          this.ejectShell(port.x, port.y, port.z, ang, g.shell);
        }
        if (ev.id === state.myId) this.shake = Math.max(this.shake, g.shake);
        sfx(g.sound, vol);
        break;
      }
      case 'tshot':
        this.tracer(x, y + 2, z, px2w(ev.x2 ?? ev.x), groundAt(m, ev.x2 ?? ev.x, ev.y2 ?? ev.y) + 0.8, px2w(ev.y2 ?? ev.y), 0xff5252);
        sfx('shot', vol * 0.7);
        break;
      case 'hit':
        this.stopTracers(ev.x, ev.y);
        this.labels.float(new THREE.Vector3(x, y + 1.5, z), String(ev.v ?? ''), 'dmg');
        this.burst(x, y + 0.7, z, 0xff6b6b, 4);
        sfx('hit', vol);
        if (ev.id === state.myId) this.shake = 0.25;
        if (ev.by && ev.id) this.struck(ev.by, ev.id);
        break;
      case 'catk': {
        // a creature draws back to strike: its voice first (not every time), the swish just before the blow
        const v = ev.id ? this.ents.get(ev.id) : undefined;
        const kind = state.ents.get(ev.id ?? -1)?.snap.s ?? '';
        const move = CREATURES[kind]?.attack;
        if (!v || !move) break;
        const t0 = performance.now();
        v.atkT0 = t0;
        v.atkOn = ev.to;
        v.atkSide = ev.v;
        if (CALLS[kind] && t0 - (v.callLast ?? -Infinity) > 1700) {
          v.callLast = t0;
          v.callAt = t0 + 5000 + Math.random() * 5000;
          playClip(CALLS[kind], this.volAt(ev.x, ev.y, 650), { rate: (CALL_RATE[kind] ?? 1) * (1 + Math.random() * 0.1) });
        }
        setTimeout(() => {
          if (v.atkT0 === t0 && v.deadT0 === undefined) sfx('swing', vol * 0.7);
        }, Math.max(0, move.hit - 0.08) * 1000);
        break;
      }
      case 'chop':
      case 'mine': {
        // the blow lands part-way through the swing: wait for the tool to come down
        const delay = this.strikeDelay(ev.x, ev.y);
        const nodeId = ev.id;
        const fx = ev.fx;
        const go = () => {
          this.burst(x, y + 0.8, z, fx === 'chop' ? 0xa1887f : 0x9e9e9e, 8);
          if (nodeId) this.hitNode(nodeId);
          // a running chainsaw is heard already: no axe blow on top of it
          if (!this.powerNear(ev.x, ev.y)) sfx(fx, vol);
        };
        if (delay > 0) setTimeout(go, delay);
        else go();
        break;
      }
      case 'door':
        if (!playClip('door', vol)) sfx('pick', vol);
        break;
      case 'toss': {
        const v = ev.id ? this.ents.get(ev.id) : undefined;
        // my own throw already started when I let go
        if (v && !(v.tossT0 !== undefined && performance.now() - v.tossT0 < 600)) v.tossT0 = performance.now();
        if (!playClip('throw', vol)) sfx('swing', vol);
        break;
      }
      case 'swing':
      case 'saw': {
        const v = ev.id ? this.ents.get(ev.id) : undefined;
        const held = v ? state.ents.get(ev.id!)?.snap.e ?? '' : '';
        if (v && ev.fx === 'swing' && STRIKE_TOOLS.has(held)) {
          const rate = ITEMS[held]?.weapon?.rate ?? 1.5;
          v.strikeT0 = performance.now();
          v.strikeDur = Math.min(800, 920 / rate);
          setTimeout(() => sfx('swing', vol), v.strikeDur * STRIKE_HIT * 0.8);
        } else if (!(FRONT_TOOLS.has(held) || ev.fx === 'saw') || !hasClip('chainsaw')) sfx(ev.fx, vol);
        // (a power tool's engine runs as a loop while it's used: see powerSound)
        break;
      }
      case 'boom': {
        const r = (ev.v ?? 50) / TILE;
        const s = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffa726, transparent: true, opacity: 0.8 }));
        s.position.set(x, y + 0.3, z);
        s.scale.setScalar(r * 0.4);
        this.scene.add(s);
        this.particles.push({ m: s, v: new THREE.Vector3(0, 0, 0), life: 0, max: 0.45 });
        (s.userData as { grow: number }).grow = r;
        this.burst(x, y + 0.5, z, 0x5d4037, 16);
        this.shake = Math.max(this.shake, 0.6 * vol);
        sfx('boom', vol);
        break;
      }
      case 'death':
      case 'cdeath': {
        // a body falls and vanishes in a puff of smoke (drawn in updateEnts); a ghost fades away
        const def = ev.fx === 'cdeath' ? CREATURES[state.ents.get(ev.id ?? -1)?.snap.s ?? ''] : undefined;
        const b = def?.behavior;
        playClip(b === 'ghost' ? 'ghost_vanish' : !def || b === 'soldier' || b === 'boss' ? 'fall_person' : 'fall_animal', vol);
        break;
      }
      case 'cast':
        sfx('cast', vol);
        break;
      case 'snap':
        sfx('snap', vol);
        if (ev.id === state.myId) buzz(120);
        break;
      case 'bite':
        sfx('bite', 1);
        buzz(60);
        break;
      case 'splash':
        this.burst(x, WATER_Y + 0.1, z, 0x9fd3ff, 10);
        sfx('splash', vol);
        break;
      case 'coin':
        sfx('coin', 1);
        if (ev.v) this.labels.float(new THREE.Vector3(x, y + 1.8, z), `+${ev.v}mk`, 'coin');
        break;
      case 'cooked':
      case 'craft':
      case 'quest':
      case 'comp':
        this.burst(x, y + 1.2, z, ev.fx === 'comp' ? 0x80deea : 0xffe082, 8);
        sfx('ding', 1);
        break;
      case 'eat':
        sfx('eat', vol);
        break;
      case 'pick':
        this.burst(x, y + 0.4, z, 0x81c784, 5);
        sfx('pick', vol);
        break;
      case 'spark':
        if (ev.hole) {
          const hy = (ev.v ?? 75) / 100;
          this.stopTracers(ev.x, ev.y);
          if (ev.hole === 1) this.bulletHole(x, hy, z, ev.sid);
          this.burst(x, hy, z, 0xd7ccc8, 4);
          playClip('ricochet', vol * 0.8);
        } else this.burst(x, y + 0.6, z, 0xfff176, 3);
        break;
      case 'shit':
        this.burst(x, y + 0.6, z, 0xfff176, 3);
        playClip('struct_hit', vol);
        break;
      case 'break':
        this.burst(x, y + 0.5, z, 0x8d6e63, 12);
        if (!playClip('struct_break', vol)) sfx('chop', vol);
        break;
      case 'airdrop':
      case 'heli':
        this.burst(x, y + 1, z, ev.fx === 'heli' ? 0x424242 : 0x90caf9, 20);
        // heard from further off than most things
        playClip(ev.fx, Math.max(0, 1 - dist / 2400));
        break;
      case 'travel':
      case 'fly':
      case 'respawn':
        if (ev.id === undefined || ev.id === state.myId) {
          this.flash();
          playClip(ev.fx, 1);
        } else playClip(ev.fx, vol);
        break;
      case 'pour': {
        // bottles filled: at the well's spout, or at the water by my feet
        const well = ev.id ? state.structs.get(ev.id) : undefined;
        for (let i = 0; i < 3; i++) setTimeout(() => this.burst(x, y + (well ? 0.75 : 0.35), z + (well ? 0.3 : 0), 0x9fd3ff, 5), i * 160);
        if (playClip('water_in', vol * 0.8, { rate: 1.5 })) playClip('fish_plop', vol * 0.7, { rate: 1.25, delay: 0.28 });
        else sfx('splash', vol * 0.7);
        break;
      }
      // things the sim only sounds: digging, cooking, planting, gear, dropping, a generator, a fish getting away
      case 'dig':
      case 'sizzle':
      case 'plant':
      case 'equip':
      case 'drop':
        playClip(ev.fx, vol);
        break;
      case 'gen_start':
        playClip(ev.fx, vol);
        // the engine catches after the pull cord, not under it
        if (!this.genLoop) this.genCheckAt = performance.now() + 900;
        break;
      case 'escape':
        playClip('fish_escape', 1);
        break;
    }
  }

  private flash() {
    const el = document.createElement('div');
    el.className = 'fade-flash';
    this.host.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }

  // ---------------------------------------------------------------- lighting
  private waterK = 0;
  private waterAt = 0;
  private fireK = 0;
  private fireAt = 0;

  /** 0..1: how near a fire burns — a campfire of the map, a bonfire, match fire or garden fire pit
   *  outdoors, or the fireplace in my room; full within a tile and a half, nothing past ten. */
  private fireNear(): number {
    const now = performance.now();
    if (now - this.fireAt < 300) return this.fireK;
    this.fireAt = now;
    const room = state.me?.inside ?? 0;
    const px = this.myX * TILE;
    const py = this.myZ * TILE;
    let best = Infinity;
    if (!room && !this.inCave) for (const c of state.map.campfires) best = Math.min(best, Math.hypot(c.x - px, c.y - py));
    for (const s of state.structs.values()) {
      if (FIRES.has(s.kind) && (s.room ?? 0) === room) best = Math.min(best, Math.hypot(s.x - px, s.y - py));
    }
    const home = room ? state.structs.get(roomHome(room)) : undefined;
    if (home?.kind === 'sauna') {
      const st = stoveSpot(home);
      best = Math.min(best, Math.hypot(st.x - px, st.y - py));
    }
    const d = best / TILE;
    this.fireK = d >= 10 ? 0 : Math.min(1, (10 - d) / 8.5) ** 2;
    return this.fireK;
  }
  /** How close water is to me (0..1), checked a few times a second. */
  private waterNear(): number {
    const now = performance.now();
    if (now - this.waterAt < 400) return this.waterK;
    this.waterAt = now;
    const m = state.map;
    const cx = Math.floor(this.myX);
    const cz = Math.floor(this.myZ);
    let best = 99;
    for (let dz = -10; dz <= 10; dz += 2) for (let dx = -10; dx <= 10; dx += 2) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= m.w || z >= m.h) continue;
      if (isWaterTile(m.tiles[z * m.w + x])) best = Math.min(best, Math.hypot(dx, dz));
    }
    this.waterK = best > 12 ? 0 : 1 - best / 12;
    return this.waterK;
  }

  /** when the power box's lamp was last set */
  private powerAt = 0;
  /** how light the sky is: 0 at night, 1 in full daylight */
  private dayK = 1;
  private updateLighting(now: number) {
    const me = state.me;
    const t = state.dayTime();
    // full daylight 06:00-19:00, dusk to 20:30, dawn from 04:50; nights stay
    // readable (moonlight) instead of going dark
    let day = 1;
    if (t < 0.2 || t > 0.86) day = 0;
    else if (t < 0.25) day = (t - 0.2) / 0.05;
    else if (t > 0.79) day = (0.86 - t) / 0.07;
    this.dayK = day;
    // (the map editor looking into the cave sees it as the cave, lit up and without its roof)
    const cave = this.editMode ? this.editCave : me?.climate === Biome.CAVE;
    const dim = cave && !this.editMode;
    if (cave !== this.inCave && !this.interior) {
      // underground: no sky or clouds, a dark rock gloom closing in
      this.inCave = cave;
      this.sky.visible = !cave;
      this.clouds.visible = !cave;
      const fog = this.scene.fog as THREE.Fog;
      fog.near = cave ? 7 : FOG_NEAR;
      fog.far = cave ? 30 : FOG_FAR;
      this.scene.background = cave ? new THREE.Color(0x120f0c) : null;
    }
    // weather: rain (snow on the cold island) and fog darken the day and close in
    const wdt = Math.min(0.1, this.weatherT ? (now - this.weatherT) / 1000 : 0);
    this.weatherT = now;
    const outside = !cave && !this.interior;
    const fall: Fall = !outside || state.weather !== 'rain' ? 'none' : me?.climate === Biome.COLD ? 'snow' : 'rain';
    this.weatherFx.setScale(this.renderer.domElement.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.weatherFx.update(wdt, this.camTarget, fall, now / 1000);
    this.fogK += ((outside && state.weather === 'fog' ? 1 : 0) - this.fogK) * Math.min(1, wdt * 0.5);
    const wet = outside ? this.weatherFx.rainK + (fall === 'snow' ? 0.4 : 0) * (state.weather === 'rain' ? 1 : 0) : 0;
    const gloom = 1 - 0.38 * Math.min(1, wet) - 0.22 * this.fogK;
    // the soundscape follows where I am
    this.updateGenSound(performance.now());
    updateSoundscape({
      day, cave, indoors: !!this.interior, cold: me?.climate === Biome.COLD, water: this.waterNear(),
      rain: state.weather === 'rain' && !cave ? Math.max(this.weatherFx.rainK, fall === 'snow' ? 1 : 0) : 0, snow: fall === 'snow',
      fire: this.fireNear(), swamp: me?.climate === Biome.SWAMP,
    });
    if (outside) {
      const fog = this.scene.fog as THREE.Fog;
      fog.near = FOG_NEAR * (1 - 0.35 * Math.min(1, wet) - 0.72 * this.fogK);
      fog.far = FOG_FAR * (1 - 0.22 * Math.min(1, wet) - 0.42 * this.fogK);
      if (this.editMode) {
        fog.near = Math.max(fog.near, this.camDist * 1.4);
        fog.far = Math.max(fog.far, this.camDist * 2.8 + 16);
      }
    }
    if (cave && this.editMode) {
      const fog = this.scene.fog as THREE.Fog;
      fog.near = Math.max(7, this.camDist * 1.4);
      fog.far = Math.max(30, this.camDist * 2.8 + 16);
    }
    const k = (dim ? 0.45 : cave ? 0.8 : 1) * gloom;
    this.sun.intensity = (0.7 + 1.5 * day) * k;
    this.sun.color.setRGB(0.72 + 0.28 * day, 0.8 + 0.15 * day, 1 - 0.14 * day);
    this.hemi.intensity = (0.85 + 0.45 * day) * (dim ? 0.45 : cave ? 0.85 : 1) * (1 - (1 - gloom) * 0.45);
    this.hemi.color.setRGB(0.7 + 0.17 * day, 0.76 + 0.16 * day, 0.95 + 0.05 * day);
    this.terrain.setLight((0.68 + 0.32 * day) * (dim ? 0.6 : cave ? 0.9 : 1), now / 1000);
    // unlit billboards follow the scene brightness
    const bk = (0.72 + 0.28 * day) * (dim ? 0.7 : 1);
    if (Math.abs(bk - this.lightK) > 0.004) {
      this.lightK = bk;
      for (const m of this.billboardMats) m.color.setScalar(bk);
    }
    // sky and fog dim with the day; caves are dark
    const sk = (0.42 + 0.58 * day) * (cave ? 0.45 : 1) * (1 - (1 - gloom) * 0.8);
    (this.sky.material as THREE.ShaderMaterial).uniforms.k.value = sk;
    if (cave) (this.scene.fog as THREE.Fog).color.setHex(0x120f0c);
    else {
      // grey, misty air in rain and fog
      const fc = (this.scene.fog as THREE.Fog).color.copy(HORIZON).multiplyScalar(sk);
      fc.lerp(this.tmpGrey.setRGB(0.62, 0.66, 0.7).multiplyScalar(0.55 + 0.45 * day), Math.min(0.85, Math.min(1, wet) * 0.45 + this.fogK * 0.8));
    }
    this.grass.uniforms.uFogColor.value.copy((this.scene.fog as THREE.Fog).color);
    this.grass.uniforms.uLight.value = (0.7 + 0.3 * day) * (cave ? 0.6 : 1);
    for (const c of this.clouds.children) ((c as THREE.Sprite).material as THREE.SpriteMaterial).color.setScalar(0.3 + 0.7 * day);
    // sun follows the camera target so shadows stay sharp near the player
    const tx = this.camTarget.x;
    const tz = this.camTarget.z;
    this.sun.position.set(tx - 14, 30, tz + 12);
    this.sun.target.position.set(tx, 0, tz);
    // point lights: nearest fires / lamps (always lit in a cave)
    const night = cave ? 1 : 1 - day;
    const cands: { s: LightSrc; d: number }[] = [];
    const push = (s: LightSrc) => {
      if (s.when === 'night' && night < 0.2) return;
      const d = Math.hypot(s.x - tx, s.z - tz);
      if (d < 22) cands.push({ s, d });
    };
    // a room stands where its house is but is far bigger than the house outside, so the
    // fires and lamps out in the yard would shine on its walls: in a room only its own count
    const inRoom = state.me?.inside ?? 0;
    if (!inRoom) {
      for (const s of this.staticLights) push(s);
      for (const s of this.nodeLights.values()) push(s);
    }
    for (const [id, v] of this.structs) {
      if (!v.light || (state.structs.get(id)?.room ?? 0) !== inRoom) continue;
      push({ ...v.light, color: v.light.color ?? (v.light.when === 'night' ? 0xfff0c0 : 0xffa040) });
    }
    cands.sort((a, b) => a.d - b.d);
    this.pointLights.forEach((l, i) => {
      const c = cands[i];
      if (!c) {
        l.intensity = 0;
        return;
      }
      l.position.set(c.s.x, c.s.y, c.s.z);
      l.color.setHex(c.s.color);
      l.distance = c.s.r;
      l.intensity = (c.s.when === 'always' ? 1.2 + night * 3 : night * 3.2) * (0.92 + Math.sin(now / 90 + i) * 0.08);
    });
    if (cave) {
      // a lantern glow around the player in caves
      const l = this.pointLights[this.pointLights.length - 1];
      l.position.set(this.myX, groundAt(state.map, this.myX * TILE, this.myZ * TILE) + 1.5, this.myZ);
      l.color.setHex(0xffd8a0);
      l.distance = 8;
      l.intensity = 2.4;
    }
  }

  // ---------------------------------------------------------------- frame
  private frame() {
    if (!state.ready) return;
    const now = performance.now();
    // battery saver: draw at most 30 times a second
    if (settings.battery && now - this.lastFrame < 31) return;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    // every part runs on its own: one failing thing never stops the rest of the
    // game (controls, camera, picture)
    this.guard('interior', () => this.syncInterior());
    this.guard('hpbars', () => this.updateHpBars(now));
    this.guard('tracers', () => this.updateTracers(dt));
    this.guard('ents', () => this.updateEnts(dt, now));
    this.guard('anims', () => this.updateAnims(dt));
    const me = state.myEnt();
    if (this.editMode) {
      this.myX = this.editFocus.x;
      this.myZ = this.editFocus.y;
    } else if (me) {
      this.myX = px2w(me.rx);
      this.myZ = px2w(me.ry);
    }
    const myView = this.editMode ? undefined : this.ents.get(state.myId);
    const gy = myView?.ry ?? groundAt(state.map, this.myX * TILE, this.myZ * TILE);
    if (this.jumped) {
      this.jumped = false;
      this.camTarget.set(this.myX, Math.max(WATER_Y - 0.3, gy) + 0.95, this.myZ);
      this.camSnap = true;
      if (!this.interior) this.guard('terrain', () => this.terrain.update(this.myX, this.myZ, 34, 40));
    }
    this.guard('camera', () => this.updateCamera(dt, Math.max(WATER_Y - 0.3, gy)));
    this.guard('world', () => {
    if (this.interior) {
      const cam = this.camera.position;
      for (const wl of this.interior.group.userData.walls as RoomWall[]) {
        const c = wl.axis === 'x' ? cam.x : cam.z;
        // down as soon as the lens reaches the wall's inner face (no peeking through it)
        const low = (c - wl.at) * wl.out > -0.3;
        const k = low ? wl.rim : 1;
        wl.g.scale.y += (k - wl.g.scale.y) * Math.min(1, dt * 10);
        // the piece over the door goes as the wall starts down (no bar left floating in the doorway)
        if (wl.lintel) wl.g.visible = wl.g.scale.y > 0.9;
        // and what hangs on a wall goes before the lens is among it
        if (wl.hung) wl.hung.visible = wl.g.scale.y > 0.9 && (c - wl.at) * wl.out < -1.5;
      }
      const wk = this.interior.walkin;
      const home = state.structs.get(this.interior.id);
      const box = this.interior.group.userData.power as ReturnType<typeof makePowerBox> | undefined;
      if (box && home?.house && now - this.powerAt > 500) {
        this.powerAt = now;
        const p = powerPlan(home, state.structs.values(), state.serverTime, !isNightTime(state.dayTime()));
        box.show(!p.supply ? 'none' : p.demand > p.supply ? 'short' : 'ok');
      }
      if (wk && home) {
        // through a greenhouse's glass one sees out to the same hazy distance as outside
        if (wk.haze) wk.background.copy((this.scene.fog as THREE.Fog).color);
        wk.update(home, state.serverTime, dt, this.dayK);
      }
    }
    if (!this.interior) {
      this.terrain.update(this.camTarget.x, this.camTarget.z, this.viewR(34), this.editMode ? 10 : 4);
      this.grass.update(this.myX, this.myZ, now / 1000);
    }
    if (!this.interior) this.updateNodes();
    this.updateTraveler();
    this.updateOthersFishing(now);
    this.updateNodeFx(now);
    this.sinkWrecks(dt, now);
    this.animateIdleRigs(dt, now);
    // roofs fade when the local player is inside
    for (const r of this.roofs) {
      const inside = this.myX > r.x0 && this.myX < r.x1 && this.myZ > r.z0 && this.myZ < r.z1;
      r.obj.visible = !inside && !this.interior;
    }
    // picture boards turn toward the camera, but stay within 60 degrees of their placed heading
    for (const v of this.structs.values()) {
      if (!v.boards || !v.obj.visible) continue;
      const base = v.obj.rotation.y;
      const want = Math.atan2(this.camera.position.x - v.obj.position.x, this.camera.position.z - v.obj.position.z);
      let d = want - base;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      // from behind, lean toward the nearer side of the back
      if (Math.abs(d) > Math.PI / 2) d = d > 0 ? d - Math.PI : d + Math.PI;
      const lim = 1.05;
      for (const b of v.boards) b.rotation.y = Math.max(-lim, Math.min(lim, d));
    }
    // things inside a room exist only for those in it; outside things vanish inside
    const inRoom = state.me?.inside ?? 0;
    for (const [id, v] of this.structs) {
      const s = state.structs.get(id);
      const show = (s?.room ?? 0) === inRoom;
      v.obj.visible = show;
      if (v.label) v.label.visible = show;
      if (v.roof) v.roof.visible = show && !inRoom;
    }
    for (let i = 0; i < this.ferries.length; i++) {
      const f = this.ferries[i];
      f.position.y = WATER_Y - 0.3 + Math.sin(now / 900 + i) * 0.05;
      f.rotation.z = Math.sin(now / 1300 + i) * 0.02;
    }
    // flames
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.scale.set(1 + Math.sin(now / 70 + i) * 0.08, 1 + Math.sin(now / 55 + i * 2) * 0.18, 1 + Math.cos(now / 80 + i) * 0.08);
    }
    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const grow = (p.m.userData as { grow?: number }).grow;
      if (grow) {
        p.m.scale.setScalar(grow * (0.4 + (p.life / p.max) * 0.8));
        (p.m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - p.life / p.max);
      } else {
        p.v.y -= 12 * dt;
        p.m.position.addScaledVector(p.v, dt);
        p.m.scale.setScalar(1 - p.life / p.max);
      }
      if (p.life >= p.max) {
        this.scene.remove(p.m);
        const pm = p.m.material as THREE.Material;
        if (!pm.userData.shared) pm.dispose();
        this.particles.splice(i, 1);
      }
    }
    // smoke: pushed out, slowing, rising, swelling and thinning away
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const p = this.smokes[i];
      p.t += dt;
      const a = p.t / p.life;
      if (a >= 1) {
        this.scene.remove(p.s);
        p.s.material.dispose();
        this.smokes.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-4 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy += p.rise * dt;
      p.s.position.set(p.s.position.x + p.vx * dt, p.s.position.y + p.vy * dt, p.s.position.z + p.vz * dt);
      p.s.scale.setScalar(p.s0 + (p.s1 - p.s0) * (1 - (1 - a) * (1 - a)));
      p.s.material.opacity = p.o * Math.min(1, a / 0.06) * Math.pow(1 - a, 1.3);
      p.s.material.rotation += p.spin * dt;
    }
    // the marks of blows: they spring out (jaws snap shut) and fade
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const { s, t0, size, jaw, on, at } = this.marks[i];
      const a = (now - t0) / 300;
      if (a >= 1) {
        this.scene.remove(s);
        s.material.dispose();
        this.marks.splice(i, 1);
        continue;
      }
      s.position.copy(on.position).add(at);
      const out = Math.min(1, Math.max(0, a) / 0.28);
      if (jaw) s.center.y = 0.5 - 0.42 * (1 - out * out);
      s.scale.setScalar(size * (jaw ? 1 : 0.7 + 0.3 * out));
      s.material.opacity = Math.min(1, (1 - a) / 0.45);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      (t.l.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.15);
      if (t.life <= 0) {
        this.scene.remove(t.l);
        t.l.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
    // fishing line
    const f = state.me?.fishing;
    const spot = f ? state.map.fishSpots.find((s) => s.id === f.spot) : undefined;
    if (f && spot && me) {
      const wob = f.phase === 'reel' ? Math.sin(now / 50) * 0.1 : f.phase === 'bite' ? Math.sin(now / 30) * 0.06 : Math.sin(now / 500) * 0.03;
      const bx = px2w(spot.x) + wob;
      const bz = px2w(spot.y);
      // from the tip of the rod in the hand (fallback: in front of the angler)
      const rod = myView?.gun;
      const tip = rod?.userData.tip as THREE.Object3D | undefined;
      for (const d of (rod?.userData.dangle ?? []) as THREE.Object3D[]) d.visible = false;
      if (tip && rod!.visible) {
        rod!.updateMatrixWorld(true);
        tip.getWorldPosition(this.tmpV);
      } else {
        const face = Math.atan2(spot.y - me.ry, spot.x - me.rx);
        this.tmpV.set(this.myX + Math.cos(face) * 0.6, gy + 1.5, this.myZ + Math.sin(face) * 0.6);
      }
      stretchLine(this.fishLine, this.tmpV, this.tmpV2.set(bx, WATER_Y + 0.05, bz));
      this.fishLine.visible = true;
      // the bobber lands a moment after the cast
      if (!this.fishOn) playClip('fish_plop', 1, { delay: 0.35 });
      this.fishOn = true;
      this.bobber.visible = true;
      const dunk = f.phase === 'bite' ? -0.08 + Math.abs(Math.sin(now / 90)) * -0.06 : 0.04;
      this.bobber.position.set(bx, WATER_Y + dunk, bz);
      if (!this.biteMark) this.biteMark = this.labels.add('bite-mark', '!');
      if (!this.reelGauge) this.reelGauge = this.labels.add('reel-gauge', '<span><i></i></span><b><u></u></b>');
      this.biteMark.visible = f.phase === 'bite';
      this.biteMark.pos.set(bx, WATER_Y + 1.5, bz);
      this.reelGauge.visible = f.phase === 'reel';
      this.reelGauge.pos.set(bx, WATER_Y + 1.3, bz);
      (this.reelGauge.el.querySelector('i') as HTMLElement).style.width = Math.min(100, f.progress) + '%';
      // a fighting fish: the line's tension under the progress bar
      const tb = this.reelGauge.el.querySelector('b') as HTMLElement;
      tb.style.display = f.fight ? '' : 'none';
      if (f.fight) {
        const pulling = (f.surge ?? 0) > state.serverTime;
        (tb.firstChild as HTMLElement).style.left = Math.min(100, f.tension ?? 0) + '%';
        this.reelGauge.el.classList.toggle('pull', pulling);
        this.reelGauge.el.classList.toggle('tight', (f.tension ?? 0) > 85);
        if (pulling && !this.wasPulling) {
          buzz([30, 40, 30]);
          playClip('fish_drag', 1);
        }
        this.wasPulling = pulling;
        // the line creaks when it's close to snapping
        const tight = (f.tension ?? 0) > 85;
        if (tight && !this.wasTight) playClip('fish_tension', 1);
        this.wasTight = tight;
      }
    } else {
      this.fishOn = false;
      this.wasTight = false;
      for (const d of (myView?.gun?.userData.dangle ?? []) as THREE.Object3D[]) d.visible = true;
      this.fishLine.visible = false;
      this.bobber.visible = false;
      if (this.biteMark) this.biteMark.visible = false;
      if (this.reelGauge) this.reelGauge.visible = false;
    }
    // snow
    const cold = state.me?.climate === Biome.COLD;
    this.snow.visible = cold && !this.interior;
    if (cold) {
      const p = this.snow.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - dt * (1.2 + (i % 5) * 0.2);
        if (y < 0) y += 14;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(now / 900 + i) * dt * 0.3);
      }
      p.needsUpdate = true;
      this.snow.position.set(this.camTarget.x, this.camTarget.y, this.camTarget.z);
    }
    // npc names only nearby
    if (now - this.lastSlow > 200) {
      this.lastSlow = now;
      for (const l of this.npcLabels) l.name.visible = Math.abs(l.x - this.myX) < 3.2 && Math.abs(l.z - this.myZ) < 4;
    }
    });
    this.guard('lighting', () => this.updateLighting(now));
    this.guard('fish spots', () => this.cullFishSpots());
    this.guard('fish aim', () => this.pulseFishAim(now));
    this.guard('ghost', () => this.updateGhost());
    this.guard('throw', () => this.updateThrowAim());
    this.guard('input', () => this.sendInput());
    this.renderSafe();
    this.guard('labels', () => this.labels.update(this.camera, this.viewW, this.viewH));
  }

  // ---------------------------------------------------------------- other players fishing
  /** Line and bobber for every other player who is fishing (their snapshot says so; the spot is the one they face). */
  private otherFishing = new Map<number, { line: THREE.Mesh; bob: THREE.Mesh }>();
  private updateOthersFishing(now: number) {
    const seen = new Set<number>();
    for (const [id, v] of this.ents) {
      const e = state.ents.get(id)?.snap;
      if (!e || e.k !== 'p' || id === state.myId || !((e.st ?? 0) & EntFlags.FISHING) || !v.root.visible) continue;
      const ent = state.ents.get(id)!;
      // the spot they cast at: casting turns them to face it (no rod reaches further than ROD_REACH)
      const face = (e.f ?? 0) / 100;
      const spot = spotToward(state.map.fishSpots, ent.rx, ent.ry, Math.cos(face), Math.sin(face), ROD_REACH);
      if (!spot) continue;
      seen.add(id);
      let f = this.otherFishing.get(id);
      if (!f) {
        f = { line: new THREE.Mesh(FISH_LINE_GEO, this.fishLine.material), bob: new THREE.Mesh(this.bobber.geometry, this.bobber.material) };
        f.line.frustumCulled = false;
        this.scene.add(f.line, f.bob);
        this.otherFishing.set(id, f);
      }
      const bite = !!((e.st ?? 0) & EntFlags.BITE);
      const bx = px2w(spot.x) + (bite ? Math.sin(now / 30) * 0.06 : Math.sin(now / 500 + id) * 0.03);
      const bz = px2w(spot.y);
      const tip = v.gun?.userData.tip as THREE.Object3D | undefined;
      if (tip && v.gun!.visible) {
        v.gun!.updateMatrixWorld(true);
        tip.getWorldPosition(this.tmpV);
      } else {
        const face = Math.atan2(spot.y - ent.ry, spot.x - ent.rx);
        this.tmpV.set(v.root.position.x + Math.cos(face) * 0.6, v.root.position.y + 1.5, v.root.position.z + Math.sin(face) * 0.6);
      }
      stretchLine(f.line, this.tmpV, this.tmpV2.set(bx, WATER_Y + 0.05, bz));
      f.bob.position.set(bx, WATER_Y + (bite ? -0.08 + Math.abs(Math.sin(now / 90)) * -0.06 : 0.04), bz);
      for (const d of (v.gun?.userData.dangle ?? []) as THREE.Object3D[]) d.visible = false;
    }
    for (const [id, f] of this.otherFishing) {
      if (seen.has(id)) continue;
      this.scene.remove(f.line, f.bob);
      this.otherFishing.delete(id);
      for (const d of (this.ents.get(id)?.gun?.userData.dangle ?? []) as THREE.Object3D[]) d.visible = true;
    }
  }

  // ---------------------------------------------------------------- error isolation
  /** Errors seen so far (name: message), for debugging on a phone: window.__nordvik.world().errors */
  errors: string[] = [];
  private errSeen = new Set<string>();
  private noteError(where: string, e: unknown) {
    const msg = `${where}: ${(e as Error)?.message ?? e}`;
    if (this.errSeen.has(msg)) return;
    this.errSeen.add(msg);
    if (this.errors.length < 50) this.errors.push(msg);
    console.error('[nordvik] ' + msg, e);
  }
  private guard(where: string, f: () => void) {
    try {
      f();
    } catch (e) {
      this.noteError(where, e);
    }
  }
  /**
   * Draw the scene. If one object can't be drawn (bad material or geometry),
   * that object is hidden and reported; the game keeps running.
   */
  private renderSafe() {
    lastDrawn = null;
    this.guard('warmUp', () => this.warmUp());
    try {
      this.renderer.render(this.scene, this.camera);
    } catch (e) {
      const bad = lastDrawn as THREE.Object3D | null;
      this.noteError('render ' + (bad ? describeObj(bad) : '?'), e);
      if (bad) bad.visible = false;
    }
    for (const m of this.warmForced) m.frustumCulled = true;
    this.warmForced.length = 0;
  }

  // ---------------------------------------------------------------- GPU warm-up
  // Things out of view haven't had their textures and geometry sent to the GPU
  // (or their shaders built) yet, so swinging the camera round onto them made a
  // single frame do all of it: a freeze of up to a second on a phone. Instead a
  // few are sent each frame in the background, whichever way the camera faces.
  private warmQueue: THREE.Mesh[] = [];
  private warmScanAt = 0;
  private warmForced: THREE.Mesh[] = [];
  private warmUp() {
    const now = performance.now();
    if (!this.warmQueue.length) {
      if (now < this.warmScanAt) return;
      this.warmScanAt = now + 500;
      this.scene.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.frustumCulled && (!warmGeo.has(m.geometry) || this.coldTexture(m.material))) this.warmQueue.push(m);
      });
    }
    let tex = 2; // texture uploads are the slow part: a couple a frame
    let geo = 12;
    while (this.warmQueue.length && geo > 0) {
      const m = this.warmQueue[this.warmQueue.length - 1];
      if (!m.parent) {
        this.warmQueue.pop();
        continue;
      }
      let t = this.coldTexture(m.material);
      while (t && tex > 0) {
        this.renderer.initTexture(t);
        tex--;
        t = this.coldTexture(m.material);
      }
      if (t) break; // out of texture budget: carry on next frame
      this.warmQueue.pop();
      if (!warmGeo.has(m.geometry)) {
        // drawn once this frame even though it is off screen: geometry goes up, shader gets built
        m.frustumCulled = false;
        this.warmForced.push(m);
        warmGeo.add(m.geometry);
        geo--;
      }
    }
  }
  /** A texture on this material that hasn't been sent to the GPU yet. */
  private coldTexture(mat: THREE.Material | THREE.Material[]): THREE.Texture | null {
    const props = this.renderer.properties;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      const rec = m as unknown as Record<string, unknown>;
      for (const k of TEX_SLOTS) {
        const t = rec[k] as THREE.Texture | null | undefined;
        if (!t || !t.isTexture || t.version === 0) continue;
        const img = t.image as { width?: number; complete?: boolean } | undefined;
        if (!img || img.complete === false || !img.width) continue; // not loaded yet
        if ((props.get(t) as { __version?: number }).__version !== t.version) return t;
      }
    }
    return null;
  }

  /** the way the stick points on the ground (0: let go) */
  private walk = { x: 0, y: 0 };
  private sendInput() {
    const now = performance.now();
    const c = controls.read();
    const typing = !!document.querySelector('.chat-input-wrap.open');
    // joystick / WASD are relative to where the camera looks
    const cs = Math.cos(this.camYaw);
    const sn = Math.sin(this.camYaw);
    const mx = cs * c.mx + sn * c.my;
    const my = -sn * c.mx + cs * c.my;
    this.walk = { x: mx, y: my };
    let ax = -sn;
    let ay = -cs;
    // guns, bows and throwables go exactly where the camera looks; melee and tools get a little help
    const wpn = ITEMS[state.me?.equip.hand?.id ?? '']?.weapon;
    const ranged = !!wpn && (wpn.kind === 'gun' || wpn.kind === 'bow');
    if (!ranged) {
      // swings, chops and throws go where the character faces
      const f = (state.myEnt()?.snap.f ?? 0) / 100;
      const mv = Math.hypot(mx, my);
      ax = mv > 0.1 ? mx / mv : Math.cos(f);
      ay = mv > 0.1 ? my / mv : Math.sin(f);
    }
    if (c.fire && !ranged) {
      const t = this.aimAssist(ax, ay);
      if (t) {
        ax = t.x;
        ay = t.y;
      }
    }
    const key = [mx.toFixed(2), my.toFixed(2), c.run, ax.toFixed(2), ay.toFixed(2), c.fire].join('|');
    if (key !== this.lastInputKey || now - this.lastInputSent > 250) {
      if (now - this.lastInputSent < 45 && key !== this.lastInputKey && !c.fire) return;
      this.lastInputKey = key;
      this.lastInputSent = now;
      this.conn.send({ t: 'in', mx: typing ? 0 : mx, my: typing ? 0 : my, run: c.run, ax, ay, fire: typing || state.me?.fishing ? false : c.fire });
    }
  }

  /** Nearest creature, player, tree or rock roughly in front of the camera. */
  private aimAssist(fx: number, fy: number): { x: number; y: number } | null {
    const me = state.myEnt();
    if (!me) return null;
    let best: { x: number; y: number; score: number } | null = null;
    const consider = (tx: number, ty: number, maxD: number) => {
      const dx = tx - me.rx;
      const dy = ty - me.ry;
      const d = Math.hypot(dx, dy);
      if (d < 1 || d > maxD) return;
      const cosA = (dx * fx + dy * fy) / d;
      if (cosA < 0.35) return;
      const score = d * (2 - cosA);
      if (!best || score < best.score) best = { x: dx / d, y: dy / d, score };
    };
    for (const [id, v] of state.ents) {
      if (id === state.myId || (v.snap.k !== 'c' && v.snap.k !== 'p') || (v.snap.st ?? 0) & EntFlags.DEAD) continue;
      consider(v.rx, v.ry, 130);
    }
    const mxC = Math.floor(me.rx / TILE / NODE_CHUNK);
    const mzC = Math.floor(me.ry / TILE / NODE_CHUNK);
    for (let cz = mzC - 1; cz <= mzC + 1; cz++) {
      for (let cx = mxC - 1; cx <= mxC + 1; cx++) {
        for (const id of nodesInChunk(cx, cz)) {
          const n = state.map.nodes[id - 1];
          const k = NODE_KINDS[n.kind];
          if (!k.tool || k.tool === 'hand' || state.nodesDown.has(id)) continue;
          consider(n.x, n.y, 72);
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- map editor
  /** Looking round the island in the map editor: no character to follow, the camera looks at a spot one moves by hand. */
  editMode = false;
  editFocus = new THREE.Vector2();
  /** the editor is looking into the cave below the island (not at the island) */
  editCave = false;
  private editLayer: THREE.Group | null = null;
  private editMeshes = new Map<string, THREE.Mesh>();

  /** How far round the camera spot things are drawn: further when looking down from high in the editor. */
  private viewR(base: number): number {
    return this.editMode ? Math.max(base, this.camDist * 1.25) : base;
  }

  /** Into the editor (looking down at x,z) or back to playing. */
  setEditMode(on: boolean, x?: number, z?: number) {
    this.editMode = on;
    if (x !== undefined && z !== undefined) this.editFocus.set(x, z);
    this.editCave = on && this.editFocus.y >= SURFACE_H;
    if (this.caveRoof) this.caveRoof.visible = !on;
    this.terrain.setEditing(on);
    for (const d of this.caveDoors) d.g.visible = true;
    if (!this.editLayer) {
      this.editLayer = new THREE.Group();
      this.scene.add(this.editLayer);
    }
    this.editLayer.visible = on;
    // the blades hide the ground's colour and edges that the editor works on
    if (this.grass) this.grass.group.visible = this.grassOn && !on;
    if (on) {
      this.camPitch = 1.05;
      this.camDistTarget = 22;
    } else {
      this.camPitch = 0.38;
      this.camDistTarget = 4.6 / this.zoomMul;
      this.jumped = true;
    }
    this.camDistTarget = Math.max(this.distMin, Math.min(this.distMax, this.camDistTarget));
    this.camPitch = Math.max(this.pitchMin, Math.min(this.pitchMax, this.camPitch));
  }

  /** The point of the ground (or the water) under a point of the screen, in tiles. */
  editPick(clientX: number, clientY: number): { x: number; z: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    const m = state.map;
    const surf = (x: number, z: number) => Math.max(WATER_Y, groundAt(m, x * TILE, z * TILE));
    const below = (t: number) => o.y + d.y * t <= surf(o.x + d.x * t, o.z + d.z * t);
    // walk along the ray until it goes under the ground, then narrow it down
    const step = 0.2;
    let prev = 0;
    for (let t = step; t < 600; t += step) {
      if (!below(t)) {
        prev = t;
        continue;
      }
      let lo = prev;
      let hi = t;
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        if (below(mid)) hi = mid;
        else lo = mid;
      }
      const x = o.x + d.x * hi;
      const z = o.z + d.z * hi;
      const [z0, z1] = this.editRows();
      if (x < 0 || z < z0 || x >= m.w || z >= z1) return null;
      return { x, z };
    }
    return null;
  }

  /** Move the camera spot so the ground follows a finger dragged by (dx, dy) screen pixels. */
  editPan(dx: number, dy: number) {
    const h = this.renderer.domElement.clientHeight || 1;
    const s = (2 * this.camDist * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    const sp = Math.max(0.4, Math.sin(this.camPitch));
    const cy = Math.cos(this.camYaw);
    const sy = Math.sin(this.camYaw);
    // the screen's right on the ground is (cos, -sin) of the yaw, its up (-sin, -cos)
    const fx = this.editFocus.x - cy * dx * s - (sy * dy * s) / sp;
    const fz = this.editFocus.y + sy * dx * s - (cy * dy * s) / sp;
    const [z0, z1] = this.editRows();
    this.editFocus.set(Math.max(0, Math.min(state.map.w, fx)), Math.max(z0, Math.min(z1, fz)));
  }

  /** The rows the editor looks at: the island's, or the cave's below it. */
  editRows(): [number, number] {
    const m = state.map;
    return this.editCave ? [CAVE_TOP, m.h] : [0, Math.min(m.h, SURFACE_H)];
  }

  /** Look at tile x,z: on the island or (below it) in the cave. */
  editGo(x: number, z: number) {
    this.editFocus.set(x, z);
    this.editCave = z >= SURFACE_H;
  }

  /** Closer (f > 1) or further away. */
  editZoom(f: number) {
    this.camDistTarget = Math.max(this.distMin, Math.min(this.distMax, this.camDistTarget / f));
  }

  editTurn(da: number) {
    this.camYaw += da;
  }

  editTilt(dp: number) {
    this.camPitch = Math.max(this.pitchMin, Math.min(this.pitchMax, this.camPitch + dp));
  }

  get editDist(): number {
    return this.camDistTarget;
  }

  /** Draw again what changed on tiles x0..x1, y0..y1: the ground, its grass and
   * the props on it. `done` (a stroke has ended) also redoes the water's shore
   * shading and the posts under the piers. */
  editRefresh(x0: number, y0: number, x1: number, y1: number, done = false) {
    this.terrain.refresh(x0, y0, x1, y1);
    peekForget();
    this.grass.refresh(x0, y0, x1, y1);
    this.editProps(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    if (done) {
      this.terrain.refreshShore(x0, y0, x1, y1);
      this.addPierPosts();
    }
  }

  /** Show again the props on tiles x0..x1, y0..y1 (added, moved, turned, taken away, or the ground under them changed). */
  editProps(x0: number, y0: number, x1: number, y1: number) {
    chunkIndex = null;
    // everything shown there goes first, then what is there now comes back (a
    // prop moved from one chunk to another must not be hidden by the old one)
    const keys: [string, number, number][] = [];
    for (let cz = Math.floor(y0 / NODE_CHUNK); cz <= Math.floor(y1 / NODE_CHUNK); cz++) {
      for (let cx = Math.floor(x0 / NODE_CHUNK); cx <= Math.floor(x1 / NODE_CHUNK); cx++) {
        const k = cx + ',' + cz;
        const ids = this.nodeChunks.get(k);
        if (!ids) continue;
        for (const id of ids) this.hideNode(id);
        keys.push([k, cx, cz]);
      }
    }
    for (const [k, cx, cz] of keys) {
      const now = nodesInChunk(cx, cz);
      for (const id of now) this.showNode(id);
      this.nodeChunks.set(k, now);
    }
  }

  /**
   * Coloured tiles over the ground in the editor, one set per name (the
   * brush, the problems): [tile index, colour] pairs. An empty list clears it.
   */
  editTiles(name: string, tiles: number[], colors: number[] | number, opacity = 0.4, order = 5) {
    const layer = this.editLayer;
    if (!layer) return;
    let mesh = this.editMeshes.get(name);
    if (mesh) {
      layer.remove(mesh);
      mesh.geometry.dispose();
    }
    if (!tiles.length) {
      this.editMeshes.delete(name);
      return;
    }
    const m = state.map;
    const pos = new Float32Array(tiles.length * 18);
    const col = new Float32Array(tiles.length * 18);
    const c = new THREE.Color();
    tiles.forEach((i, k) => {
      const tx = i % m.w;
      const ty = (i - tx) / m.w;
      const water = isWaterTile(m.tiles[i]);
      const [nw, ne, se, sw] = water ? [WATER_Y, WATER_Y, WATER_Y, WATER_Y] : tileCorners(m, tx, ty);
      const lift = 0.05;
      const v = [tx, nw, ty, tx, sw, ty + 1, tx + 1, se, ty + 1, tx, nw, ty, tx + 1, se, ty + 1, tx + 1, ne, ty];
      for (let j = 0; j < 18; j += 3) {
        pos[k * 18 + j] = v[j];
        pos[k * 18 + j + 1] = Math.max(WATER_Y, v[j + 1]) + lift;
        pos[k * 18 + j + 2] = v[j + 2];
      }
      c.setHex(typeof colors === 'number' ? colors : colors[k] ?? 0xffffff);
      for (let j = 0; j < 18; j += 3) {
        col[k * 18 + j] = c.r;
        col[k * 18 + j + 1] = c.g;
        col[k * 18 + j + 2] = c.b;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    layer.add(mesh);
    this.editMeshes.set(name, mesh);
  }

  /** Which way prop `id` faces now (to turn it from there in the editor). */
  editYaw(id: number): number {
    const n = state.map.nodes[id - 1];
    const vis = n ? nodeVisual(n.kind, false, id) : null;
    const inst = vis ? this.instancer(vis.key) : null;
    return vis && inst ? this.nodeYaw(id, vis, inst.mesh.geometry) : n?.rot ?? 0;
  }

  /** The fishing spots changed in the editor: room for them all. */
  editFishSpots() {
    const n = state.map.fishSpots.length;
    if (!this.fishFx || this.fishFx.capacity >= n) return;
    this.fishGroup.remove(this.fishFx.group);
    this.fishFx = new FishSpots(n + 64, WATER_Y);
    this.fishGroup.add(this.fishFx.group);
  }

  /** A ring round the prop picked in the editor (map px), or none. */
  editRing(px: number | null, py = 0, r = 0.6) {
    const layer = this.editLayer;
    if (!layer) return;
    let ring = this.editMeshes.get('ring');
    if (px === null) {
      if (ring) ring.visible = false;
      return;
    }
    if (!ring) {
      ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 6;
      layer.add(ring);
      this.editMeshes.set('ring', ring);
    }
    const x = px2w(px);
    const z = px2w(py);
    ring.visible = true;
    ring.scale.setScalar(r);
    ring.position.set(x, Math.max(WATER_Y, groundAt(state.map, px, py)) + 0.08, z);
  }

  // ---------------------------------------------------------------- photo mode
  photo = false;
  private get distMin() {
    return this.editMode ? 6 : this.photo ? 1.1 : 2.2;
  }
  private get distMax() {
    return this.editMode ? 70 : this.photo ? 18 : 10;
  }
  private get pitchMin() {
    return this.editMode ? 0.55 : this.photo ? -0.3 : -0.15;
  }
  private get pitchMax() {
    return this.editMode ? 1.45 : this.photo ? 1.5 : 1.2;
  }
  setPhotoMode(on: boolean) {
    this.photo = on;
    this.camDistTarget = Math.max(this.distMin, Math.min(this.distMax, this.camDistTarget));
    this.camPitch = Math.max(this.pitchMin, Math.min(this.pitchMax, this.camPitch));
  }
  capture(): Promise<Blob | null> {
    // draw now and read the picture in the same task, while the buffer still holds it
    this.renderSafe();
    return new Promise((res) => {
      try {
        this.renderer.domElement.toBlob((b) => res(b), 'image/png');
      } catch {
        res(null);
      }
    });
  }

  // ---------------------------------------------------------------- placement ghost
  placeProblem: string | null = null;
  startPlacing(slot: number, kind: string, seed?: string) {
    this.placing = { slot, kind, rot: 0, seed };
    this.fences.stop();
    this.showClaimRings(kind);
  }
  stopPlacing() {
    this.placing = null;
    this.fences.stop();
    this.showClaimRings('');
    if (this.ghost) this.scene.remove(this.ghost);
    this.ghost = null;
    this.ghostKind = '';
  }
  /** Where the next fence piece waits (see fenceline.ts), and the one just sent until it stands. */
  private fences = new FenceLine();
  private fenceSent: { kind: string; piece: Piece; until: number } | null = null;
  get chainActive() {
    return !!this.placing && this.fences.active;
  }
  /** Called right after a fence piece is sent to be placed. */
  notePlaced(x: number, y: number, rot: number) {
    if (!this.placing || !CHAIN_KINDS.has(this.placing.kind)) return;
    const piece = { x, y, rot };
    this.fenceSent = { kind: this.placing.kind, piece, until: performance.now() + 1500 };
    this.fences.placed(piece, this.fenceView());
  }
  /** Run the next piece the other way (from the other end of the line, or the other way round a corner). */
  flipChain() {
    if (this.placing) this.fences.flip(this.fenceView());
  }
  /** Places just sown that no plant stands on yet. */
  private sown: { x: number; y: number; until: number }[] = [];
  noteSown(x: number, y: number) {
    this.sown.push({ x, y, until: performance.now() + 900 });
  }
  /** Where the next seed goes: ahead of the player, in line with the plants there. */
  private sowAt(): { x: number; y: number; problem: string | null } {
    const c = this.placeCtx();
    if (!c) return { x: 0, y: 0, problem: null };
    this.sown = this.sown.filter((q) => q.until > performance.now());
    return sowSpot(c, { x: -Math.sin(this.camYaw), y: -Math.cos(this.camYaw) }, this.sown);
  }
  /** The point on the ground things are placed at: ahead of the player in the direction the camera looks, so it is in view. */
  private placeAim(d: number) {
    const me = state.myEnt();
    return { x: (me?.rx ?? 0) - Math.sin(this.camYaw) * d, y: (me?.ry ?? 0) - Math.cos(this.camYaw) * d };
  }
  /** What the waiting fence piece goes by: the look, the pieces around, the grid outside or in this room. */
  private fenceView(): FenceView {
    const me = state.myEnt();
    const at = { x: me?.rx ?? 0, y: me?.ry ?? 0 };
    const room = state.me?.inside ?? 0;
    const home = room ? state.structs.get(Math.abs(room)) : undefined;
    const walls: Piece[] = [];
    for (const s of state.structs.values()) {
      if (WALLS.has(s.kind) && (s.room ?? 0) === room && Math.abs(s.x - at.x) < 640 && Math.abs(s.y - at.y) < 640) walls.push({ x: s.x, y: s.y, rot: s.rot ?? 0 });
    }
    const sent = this.fenceSent;
    if (sent) {
      if (walls.some((w) => w.rot % 2 === sent.piece.rot % 2 && Math.hypot(w.x - sent.piece.x, w.y - sent.piece.y) < 1)) this.fenceSent = null;
      else if (performance.now() < sent.until) walls.push(sent.piece);
      else {
        // it didn't go down (blocked, out of reach): the line ends there
        this.fenceSent = null;
        this.fences.stop();
      }
    }
    const kind = this.placing?.kind ?? 'fence';
    const R = home?.house ? roomRect(home) : null;
    // in a room the wall pieces line up with the room's own walls (counted from
    // the nearer one), so a row of them stands flush against a wall
    const line = (v: number, lo: number, hi: number, half: boolean) => {
      const a = lo + ROOM_WALL;
      const b = hi - ROOM_WALL;
      const off = half ? 16 : 0;
      const m = v - a < b - v ? a + off + Math.round((v - a - off) / 32) * 32 : b - off - Math.round((b - off - v) / 32) * 32;
      const e = half ? 16 : 6;
      return Math.max(a + e, Math.min(b - e, m));
    };
    const ctx = this.placeCtx();
    return {
      aim: this.placeAim(56), look: { x: -Math.sin(this.camYaw), y: -Math.cos(this.camYaw) }, walk: this.walk, me: at, rot: this.placing?.rot ?? 0, walls,
      slot: R ? (x, y, rot) => ({ x: line(x, R.x, R.x + R.w, !(rot % 2)), y: line(y, R.y, R.y + R.h, !!(rot % 2)) }) : gridSlot,
      inside: (p) => !R || (p.x > R.x + ROOM_WALL && p.x < R.x + R.w - ROOM_WALL && p.y > R.y + ROOM_WALL && p.y < R.y + R.h - ROOM_WALL),
      fits: (p, rot) => !!ctx && !placeProblem(ctx, kind, p.x, p.y, rot),
    };
  }
  /** What the placement rules need to know, seen from this player. */
  private placeCtx(): PlaceCtx | null {
    const me = state.me;
    const my = state.myEnt();
    if (!me || !my) return null;
    return {
      map: state.map, structs: [...state.structs.values()], pid: me.pid, team: me.team ?? '', inside: me.inside ?? 0, px: my.rx, py: my.ry,
      townAt: (x, y) => state.map.towns.some((t) => Math.hypot(t.x - x, t.y - y) < t.r), nodeAlive: (id) => !state.nodesDown.has(id), getStruct: (id) => state.structs.get(id),
    };
  }
  private ghostPos(): { x: number; y: number; problem?: string | null } {
    const kind = this.placing?.kind ?? '';
    if (WALLS.has(kind)) return this.fences.at(this.fenceView());
    if (kind === 'crop') return this.sowAt();
    const { x: bx, y: by } = this.placeAim(kind === 'tent' ? 96 : kind === 'boat' ? 72 : 56);
    const room = state.me?.inside ?? 0;
    const home = room ? state.structs.get(Math.abs(room)) : undefined;
    let x = Math.round(bx);
    let y = Math.round(by);
    if (this.placing?.kind === 'boat') {
      // it floats clear of the shore or the pier it is put down beside
      const near = hullNodes(state.map, (id) => !state.nodesDown.has(id), x, y);
      const to = hullClear((ax, ay) => hullGap(state.map, near, ax, ay), x, y);
      x = Math.round(to.x);
      y = Math.round(to.y);
    }
    // in a room: never past a wall, and close to one it goes flush against it
    if (home?.house && this.placing) {
      const R = roomRect(home);
      const f = footprint({ kind: this.placing.kind, x: 0, y: 0, rot: this.placing.rot });
      const lo = { x: R.x + ROOM_WALL - f.x0, y: R.y + ROOM_WALL - f.y0 };
      const hi = { x: R.x + R.w - ROOM_WALL - f.x1, y: R.y + R.h - ROOM_WALL - f.y1 };
      const SNAP = 14;
      if (lo.x <= hi.x) x = x < lo.x + SNAP ? lo.x : x > hi.x - SNAP ? hi.x : x;
      if (lo.y <= hi.y) y = y < lo.y + SNAP ? lo.y : y > hi.y - SNAP ? hi.y : y;
    }
    return { x, y };
  }
  ghostTarget() {
    return this.ghostPos();
  }
  /**
   * Ground rings while placing: green around my own tents and houses for
   * things that must stand in my claim, red around other homes for a new tent
   * (it has to keep this far away).
   */
  private claimRings: THREE.Object3D[] = [];
  private showClaimRings(kind: string) {
    for (const r of this.claimRings) {
      this.scene.remove(r);
      ((r as THREE.Mesh).geometry as THREE.BufferGeometry).dispose();
    }
    this.claimRings = [];
    const me = state.me;
    const my = state.myEnt();
    if (!kind || !me || !my || me.inside || kind === 'boat' || kind === 'crop') return;
    const tent = kind === 'tent';
    if (!tent && ANYWHERE.has(kind)) return;
    for (const s of state.structs.values()) {
      if (!s.house || s.room) continue;
      if (Math.hypot(s.x - my.rx, s.y - my.ry) > 1600) continue;
      const mine = s.owner === me.pid || (!!s.team && s.team === me.team && s.house.shareTeam);
      if (tent || !mine) continue;
      this.claimRings.push(this.groundRing(s.x, s.y, CLAIM_RADIUS, 0x5be37a));
    }
    if (tent) for (const s of state.structs.values()) {
      // a tent can't go near anyone's home, mine included
      if (!s.house || s.room || Math.hypot(s.x - my.rx, s.y - my.ry) > 1600) continue;
      this.claimRings.push(this.groundRing(s.x, s.y, CLAIM_RADIUS * 2, 0xff5a4a));
    }
    for (const r of this.claimRings) this.scene.add(r);
  }
  /** A band lying on the terrain around (x,y) (sim px) with radius r (px). */
  private groundRing(x: number, y: number, r: number, color: number): THREE.Mesh {
    const N = 120;
    const w = 0.16;
    const pos: number[] = [];
    const idx: number[] = [];
    const R = r / TILE;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      for (const k of [R - w / 2, R + w / 2]) {
        const wx = px2w(x) + Math.cos(a) * k;
        const wz = px2w(y) + Math.sin(a) * k;
        pos.push(wx, Math.max(WATER_Y, groundAt(state.map, wx * TILE, wz * TILE)) + 0.08, wz);
      }
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 19;
    return m;
  }

  private updateGhost() {
    if (!this.placing) return;
    const key = this.placing.kind + ':' + this.placing.rot + ':' + (this.placing.seed ?? '');
    if (key !== this.ghostKind) {
      if (this.ghost) this.scene.remove(this.ghost);
      const fake: Struct = { id: -1, kind: this.placing.kind, x: 0, y: 0, rot: this.placing.rot, owner: '', ownerName: '', team: '', hp: 1, maxHp: 1 };
      if (this.placing.kind === 'tent') fake.house = { stage: 'tent', placedAt: 0, woodIn: 0, wood: 0, color: '', pin: '', shareTeam: false, power: 'none', transmitter: false, solar: false, windmill: false, generator: false, fuelUntil: 0, darkFloor: false, floors: 1 };
      if (this.placing.seed) fake.plots = [{ seed: this.placing.seed, plantedAt: state.serverTime, grow: 1e9 }];
      const v = this.buildStruct(fake, true);
      // plain see-through copies: never dithered away like things between the camera and the player
      v.obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.material) return;
        const src = m.material as THREE.MeshLambertMaterial;
        if ((m as unknown as THREE.Sprite).isSprite) {
          const sm = (src as unknown as THREE.SpriteMaterial).clone();
          sm.transparent = true;
          sm.opacity = 0.75;
          m.material = sm;
          return;
        }
        // multi-material meshes (rugs, tiles: one material per box face) keep one copy per face
        const see = (x: THREE.MeshLambertMaterial) => {
          const map = x.map instanceof THREE.Texture ? x.map : null;
          return new THREE.MeshLambertMaterial({ map, color: x.color ? x.color.clone() : new THREE.Color('#ffffff'), vertexColors: !!x.vertexColors, transparent: true, opacity: 0.7, depthWrite: x.depthWrite });
        };
        m.material = Array.isArray(m.material) ? (m.material as THREE.MeshLambertMaterial[]).map(see) : see(src);
        m.renderOrder = 20; // after the (blended) terrain and water
      });
      // footprint ring on the ground: green where it fits, red where it can't go
      const fp = footprint(fake);
      const rw = px2w(fp.x1 - fp.x0) / 2 + 0.12;
      const rh = px2w(fp.y1 - fp.y0) / 2 + 0.12;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0x5be37a, transparent: true, opacity: 0.85, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.scale.set(rw, rh, 1);
      ring.position.y = 0.04;
      ring.name = 'ring';
      const fill = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), new THREE.MeshBasicMaterial({ color: 0x5be37a, transparent: true, opacity: 0.18, depthWrite: false }));
      fill.rotation.x = -Math.PI / 2;
      fill.scale.set(rw, rh, 1);
      fill.position.y = 0.035;
      fill.name = 'ring';
      if (fake.rot && !WALLS.has(fake.kind)) {
        // the struct group is turned; keep the footprint ring axis-aligned
        ring.rotation.z = fill.rotation.z = -(fake.rot % 4) * (Math.PI / 2);
      }
      ring.renderOrder = fill.renderOrder = 21;
      v.obj.add(ring, fill);
      if (fake.kind === 'tent' || fake.kind === 'boat') {
        // which way the entrance (tent) or the bow (boat) faces
        const tri = new THREE.Shape();
        tri.moveTo(0, 0.5);
        tri.lineTo(-0.38, -0.2);
        tri.lineTo(-0.12, -0.12);
        tri.lineTo(-0.12, -0.5);
        tri.lineTo(0.12, -0.5);
        tri.lineTo(0.12, -0.12);
        tri.lineTo(0.38, -0.2);
        tri.closePath();
        const arrow = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
        arrow.rotation.x = -Math.PI / 2; // shape +y -> world -z
        arrow.renderOrder = 22;
        const holder = new THREE.Group();
        holder.add(arrow);
        holder.position.y = 0.06;
        // the tent group already turns with rot; the boat turns its hull only
        const [dx, dy] = fake.kind === 'boat' ? doorDir(fake.rot) : [0, 1];
        const dist = fake.kind === 'tent' ? 1.35 : 1.25;
        holder.position.x = dx * dist;
        holder.position.z = dy * dist;
        holder.rotation.y = Math.atan2(-dx, -dy);
        v.obj.add(holder);
      }
      this.ghost = v.obj;
      this.scene.add(this.ghost);
      this.ghostKind = key;
    }
    const p = this.ghostPos();
    const ctx = this.placeCtx();
    const problem = p.problem !== undefined ? p.problem : ctx ? placeProblem(ctx, this.placing.kind, p.x, p.y, this.placing.rot) : null;
    this.placeProblem = problem;
    const bad = !!problem;
    // stacking: the preview sits centred on top of the piece below
    let gx = p.x;
    let gz = p.y;
    let lift = 0;
    if (!problem && ctx && this.placing.kind !== 'crop') {
      const base = stackOnto(ctx, this.placing.kind, p.x, p.y);
      if (base && typeof base !== 'string') {
        gx = base.x;
        gz = base.y;
        lift = structTop(base);
      }
    }
    const water = this.placing.kind === 'boat' ? WATER_Y + 0.07 : this.floorAt(gx, gz) + 0.02 + lift;
    this.ghost!.position.set(px2w(gx), water, px2w(gz));
    // red where it can't go, green where it can
    this.ghost!.traverse((o) => {
      const m = o as THREE.Mesh | THREE.Sprite;
      const mat = m.material as THREE.MeshLambertMaterial | THREE.SpriteMaterial | undefined;
      if (!mat) return;
      if (o.name === 'ring') (mat as unknown as THREE.MeshBasicMaterial).color.set(bad ? 0xff4d4d : 0x5be37a);
      else if ('emissive' in mat) (mat as THREE.MeshLambertMaterial).emissive.setRGB(bad ? 0.75 : 0, bad ? 0 : 0.06, 0);
      else if (mat.color) mat.color.setRGB(1, bad ? 0.35 : 1, bad ? 0.35 : 1);
    });
    const why = document.getElementById('place-why');
    if (why) why.textContent = problem ?? '';
    document.getElementById('place-ok')?.classList.toggle('disabled', bad);
  }

  dispose() {
    this.genLoop?.stop();
    for (const v of this.ents.values()) v.powerLoop?.stop();
    this.dropGear();
    this.renderer.setAnimationLoop(null);
    this.unsub.forEach((f) => f());
    window.removeEventListener('resize', this.onResize);
  }
}

// ---------------------------------------------------------------- builders
/** Garden fire pit: two courses of grey stones in a ring, a capstone rim, glowing coals, leaves and white flowers at its foot. */
function makeFirepit(): THREE.Group {
  const g = new THREE.Group();
  const greys = ['#8f8b84', '#a29e97', '#7d7a74', '#99958d'].map((c) => toon({ color: c }, 0.2));
  const R = 0.56;
  const N = 15;
  for (let c = 0; c < 3; c++) {
    const top = c === 2;
    for (let i = 0; i < N; i++) {
      const a = ((i + (c % 2) * 0.5) / N) * Math.PI * 2;
      const w = top ? 0.27 : 0.23 + hash2(i, c, 5) * 0.04;
      const hgt = top ? 0.08 : 0.17;
      const stone = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, top ? 0.22 : 0.18), greys[(i * 3 + c) % greys.length]);
      stone.position.set(Math.cos(a) * (top ? R - 0.01 : R), (top ? 0.34 + hgt / 2 : 0.085 + c * 0.17), Math.sin(a) * (top ? R - 0.01 : R));
      stone.rotation.y = -a + Math.PI / 2;
      stone.castShadow = true;
      stone.receiveShadow = true;
      g.add(stone);
    }
  }
  // bed of coals inside
  const bed = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.08, R - 0.08, 0.05, 20), toon({ color: '#3b2a22' }, 0.1));
  bed.position.y = 0.24;
  g.add(bed);
  const ember = new THREE.MeshBasicMaterial({ color: '#ff7a2a' });
  for (let i = 0; i < 9; i++) {
    const a = hash2(i, 2, 7) * Math.PI * 2;
    const r = 0.08 + hash2(i, 3, 7) * 0.24;
    const e = new THREE.Mesh(new THREE.DodecahedronGeometry(0.035 + hash2(i, 4, 7) * 0.02), ember);
    e.position.set(Math.cos(a) * r, 0.27, Math.sin(a) * r);
    g.add(e);
  }
  // leaves and little white flowers growing at its foot
  const leaf = toon({ color: '#5e9e3a' }, 0.25);
  const leaf2 = toon({ color: '#79b84a' }, 0.25);
  const petal = toon({ color: '#ffffff' }, 0.1);
  const heart = new THREE.MeshBasicMaterial({ color: '#f5c542' });
  for (const [a0, n] of [[0.35, 4], [1.6, 3], [2.9, 4], [4.4, 3]] as [number, number][]) {
    for (let j = 0; j < n; j++) {
      const a = a0 + (j - n / 2) * 0.16;
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11 + hash2(j, a0 * 10, 3) * 0.05, 0), j % 2 ? leaf : leaf2);
      b.position.set(Math.cos(a) * (R + 0.09), 0.08 + (j % 2) * 0.08, Math.sin(a) * (R + 0.09));
      b.scale.y = 0.8;
      g.add(b);
    }
    const fa = a0 + 0.08;
    const fl = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 4), petal);
      p.position.set(Math.cos((k / 5) * Math.PI * 2) * 0.03, 0, Math.sin((k / 5) * Math.PI * 2) * 0.03);
      p.scale.y = 0.5;
      fl.add(p);
    }
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), heart);
    c.position.y = 0.01;
    fl.add(c);
    fl.position.set(Math.cos(fa) * (R + 0.15), 0.22, Math.sin(fa) * (R + 0.15));
    fl.scale.setScalar(1.4);
    fl.rotation.x = -0.5;
    g.add(fl);
  }
  return g;
}

/** A house shop's counter: a plank counter with goods on it, two posts and a striped awning. */
export function makeShopCounter(color: string): THREE.Group {
  const g = new THREE.Group();
  const wood = toon({ color: '#b07a43' }, 0.2);
  const dark = toon({ color: '#7a5130' }, 0.2);
  const cloth = toon({ color }, 0.15);
  const white = toon({ color: '#f4efe4' }, 0.15);
  const box = (w: number, hgt: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  // the counter: its body, a top that juts out, planks and a cloth band across the front (+z)
  box(1.8, 0.8, 0.6, dark, 0, 0.4, 0);
  box(1.94, 0.08, 0.74, wood, 0, 0.84, 0.02);
  for (let i = -3; i <= 3; i++) box(0.035, 0.52, 0.012, wood, i * 0.26, 0.3, 0.305);
  box(1.8, 0.16, 0.02, cloth, 0, 0.66, 0.31);
  // two posts at the back and the striped awning leaning out over the front
  for (const sx of [-0.85, 0.85]) box(0.08, 2.1, 0.08, dark, sx, 1.05, -0.24);
  const aw = new THREE.Group();
  aw.position.set(0, 2.06, -0.28);
  aw.rotation.x = 0.36;
  g.add(aw);
  for (let i = 0; i < 8; i++) box(0.25, 0.04, 1.0, i % 2 ? white : cloth, -0.875 + i * 0.25, 0, 0.5, aw);
  box(2.0, 0.16, 0.03, cloth, 0, -0.07, 1.0, aw);
  // goods: a crate of apples, two jars, a parcel
  box(0.36, 0.18, 0.26, wood, -0.55, 0.97, 0.05);
  const red = toon({ color: '#d4412f' }, 0.2);
  for (let i = 0; i < 5; i++) {
    const a = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), red);
    a.position.set(-0.68 + (i % 3) * 0.12, 1.08, i < 3 ? 0 : 0.1);
    g.add(a);
  }
  for (const [jx, c] of [[0.05, '#e5b13a'], [0.22, '#6fae5a']] as [number, string][]) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 12), toon({ color: c }, 0.2));
    jar.position.set(jx, 0.98, 0.08);
    jar.castShadow = true;
    g.add(jar);
    box(0.17, 0.035, 0.17, wood, jx, 1.095, 0.08);
  }
  box(0.3, 0.16, 0.22, toon({ color: '#c9a76b' }, 0.2), 0.6, 0.96, 0.02);
  return g;
}

// ---------------------------------------------------------------- vending machines
/**
 * How a vending machine looks (its front faces +z): a glass-front showcase of what it deals in,
 * or a kiosk with a touch screen. Nothing like snacks behind the glass, and no round machines.
 */
export interface VendLook {
  kind: 'display' | 'kiosk';
  color: string;
  /** item ids shown behind the glass or on the screen ('?' draws a question mark) */
  goods: string[];
  wide?: boolean;
  dark?: boolean;
  /** what its pictures are cached under */
  key: string;
}

/** Which shop gets which machine; the screens of shops that sell nothing show what they are about. */
const VEND_SHOPS: Record<string, { kind: VendLook['kind']; show?: string[]; wide?: boolean; dark?: boolean }> = {
  kitchen: { kind: 'display' },
  equipment: { kind: 'display', wide: true },
  farm_a: { kind: 'display' },
  farm_b: { kind: 'display' },
  outpost: { kind: 'display' },
  volcano_shop: { kind: 'display' },
  general: { kind: 'kiosk', show: ['ui_coin', 'wood', 'cave_crab', 'black_lotus', 'stone'] },
  feathers: { kind: 'kiosk' },
  minerals: { kind: 'kiosk' },
  mystery: { kind: 'kiosk', show: ['?'] },
  secret: { kind: 'kiosk', dark: true, show: ['ui_lock', 'pistol', 'ammo_box', 'grenade', 'battery'] },
  lri: { kind: 'kiosk', show: ['ui_house', 'container', 'ui_lock', 'ui_coin', 'ui_house'] },
  vendo: { kind: 'kiosk', show: ['ui_coin', 'cash', 'gold_ingot', 'ui_coin', 'cash'] },
  pix: { kind: 'kiosk' },
};
/** never behind the glass: food would look like a real machine's snacks */
const VEND_HIDE = new Set(['cooked', 'ingredient', 'fish', 'meat']);

/** A map shop's machine: showcases show what they sell (then buy), kiosks what they buy (then sell). */
export function shopVendLook(shop: string): VendLook {
  const d = SHOPS[shop];
  const o = VEND_SHOPS[shop] ?? { kind: 'display' };
  const sells = (d?.sells ?? []).map((l) => l.id);
  const buys = (d?.buys ?? []).map((l) => l.id);
  const trades = (d?.trades ?? []).flatMap((t) => [...t.give, ...t.get].map((l) => l.id));
  const all = o.kind === 'display' ? [...sells, ...buys, ...trades] : [...trades, ...buys, ...sells];
  const goods = o.show ?? [...new Set(all)].filter((id) => ITEMS[id] && !VEND_HIDE.has(ITEMS[id].cat));
  return { kind: o.kind, color: d?.color ?? '#16a085', goods, wide: o.wide, dark: o.dark, key: 'shop:' + shop };
}

const vendMats = new Map<string, THREE.Material>();
function vendMat(key: string, make: () => THREE.Material): THREE.Material {
  let m = vendMats.get(key);
  if (!m) vendMats.set(key, (m = make()));
  return m;
}
const vendTex = new Map<string, THREE.Texture>();

/** Draws an item's icon (painted, or its emoji) into a canvas. */
function drawVendIcon(g: CanvasRenderingContext2D, id: string, x: number, y: number, s: number, ink = '#ffffff') {
  if (id === '?') {
    g.fillStyle = ink;
    g.font = `bold ${Math.round(s * 0.9)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', x + s / 2, y + s * 0.55);
    return;
  }
  const k = (ATLAS.ids as Record<string, number>)[id];
  if (k !== undefined) {
    if (!atlasImg?.complete || !atlasImg.naturalWidth) return;
    const cell = ATLAS.cell;
    g.drawImage(atlasImg, (k % ATLAS.cols) * cell, Math.floor(k / ATLAS.cols) * cell, cell, cell, x, y, s, s);
    return;
  }
  const def = ITEMS[id];
  if (!def) return;
  if (def.emojiColor) {
    g.drawImage(emojiCanvas(def.icon, def.emojiColor), x, y, s, s);
    return;
  }
  g.font = `${Math.round(s * 0.8)}px ${EMOJI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(def.icon, x + s / 2, y + s * 0.55);
}

/** A picture on the machine, drawn now and again once the icon atlas is in. */
function vendPicture(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  let t = vendTex.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    paint(g);
    tex.needsUpdate = true;
  };
  loadAtlas();
  draw();
  if (!atlasImg!.complete || !atlasImg!.naturalWidth) atlasWaiting.push(draw);
  vendTex.set(key, (t = tex));
  return t;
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

/** Behind the glass: lit shelves with the machine's goods standing on them, price tags under each. */
function showcasePicture(look: VendLook, cols: number, w: number, h: number): THREE.Texture {
  return vendPicture(`vend:glass:${look.key}:${cols}`, w, h, (g) => {
    const back = g.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, '#46525f');
    back.addColorStop(1, '#232a33');
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    // the lamp along the top
    const lamp = g.createLinearGradient(0, 0, 0, 46);
    lamp.addColorStop(0, 'rgba(255,255,240,0.55)');
    lamp.addColorStop(1, 'rgba(255,255,240,0)');
    g.fillStyle = lamp;
    g.fillRect(0, 0, w, 46);
    const rows = 4;
    const pad = 10;
    const rowH = (h - pad * 2) / rows;
    const colW = (w - pad * 2) / cols;
    const s = Math.min(rowH - 34, colW - 10);
    for (let r = 0; r < rows; r++) {
      const y0 = pad + (r + 1) * rowH - 16;
      for (let c = 0; c < cols && look.goods.length; c++) {
        const id = look.goods[(r * cols + c) % look.goods.length];
        const cx = pad + (c + 0.5) * colW;
        // a soft shadow on the shelf, then the thing itself
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.beginPath();
        g.ellipse(cx, y0 - 1, s * 0.36, 4, 0, 0, Math.PI * 2);
        g.fill();
        drawVendIcon(g, id, cx - s / 2, y0 - s - 1, s);
        // the price tag on the shelf's edge
        g.fillStyle = '#fffdf6';
        g.fillRect(cx - 15, y0 + 5, 30, 10);
        g.fillStyle = look.color;
        g.fillRect(cx - 10, y0 + 8, 20, 4);
      }
      // the shelf
      g.fillStyle = '#aab4be';
      g.fillRect(pad - 4, y0, w - pad * 2 + 8, 5);
      g.fillStyle = '#e3e9ee';
      g.fillRect(pad - 4, y0, w - pad * 2 + 8, 2);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(pad - 4, y0 + 16, w - pad * 2 + 8, 3);
    }
    // glare on the glass
    g.fillStyle = 'rgba(255,255,255,0.13)';
    g.beginPath();
    g.moveTo(w * 0.18, 0);
    g.lineTo(w * 0.5, 0);
    g.lineTo(w * 0.12, h);
    g.lineTo(-w * 0.2, h);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath();
    g.moveTo(w * 0.62, 0);
    g.lineTo(w * 0.72, 0);
    g.lineTo(w * 0.34, h);
    g.lineTo(w * 0.24, h);
    g.fill();
    // darker in the corners: the case has depth
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 12;
    g.strokeRect(0, 0, w, h);
  });
}

/** The lit sign across the top of a showcase machine. */
function signPicture(look: VendLook, w: number, h: number): THREE.Texture {
  return vendPicture(`vend:sign:${look.key}:${w}`, w, h, (g) => {
    const tint = '#' + new THREE.Color(look.color).lerp(new THREE.Color('#ffffff'), 0.82).getHexString();
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(1, tint);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = look.color;
    g.fillRect(0, h - 12, w, 12);
    // the shop's mark in the middle, its goods either side
    const s = h - 26;
    g.fillStyle = look.color;
    roundRect(g, w / 2 - s * 0.75, 5, s * 1.5, s + 4, 10);
    g.fill();
    drawVendIcon(g, look.goods[0] ?? 'ui_coin', w / 2 - s / 2 + 1, 7, s);
    for (let k = 1; k <= 2; k++) {
      const id = look.goods[k % Math.max(1, look.goods.length)];
      if (!id) continue;
      drawVendIcon(g, id, w / 2 - s * 0.75 - k * (s + 10), 9, s - 4, look.color);
      drawVendIcon(g, id, w / 2 + s * 0.75 + 10 + (k - 1) * (s + 10), 9, s - 4, look.color);
    }
  });
}

/** A kiosk's touch screen: a bar with the shop's mark, then four big buttons with its goods. */
function screenPicture(look: VendLook, w: number, h: number): THREE.Texture {
  return vendPicture(`vend:screen:${look.key}`, w, h, (g) => {
    const base = new THREE.Color(look.color);
    const top = '#' + (look.dark ? new THREE.Color('#1e2b3b') : base.clone().lerp(new THREE.Color('#ffffff'), 0.8)).getHexString();
    const bottom = '#' + (look.dark ? new THREE.Color('#0d141d') : base.clone().lerp(new THREE.Color('#ffffff'), 0.93)).getHexString();
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, top);
    bg.addColorStop(1, bottom);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const bar = look.dark ? '#2f8fbf' : look.color;
    g.fillStyle = bar;
    g.fillRect(0, 0, w, 50);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(32, 25, 20, 0, Math.PI * 2);
    g.fill();
    const goods = look.goods.length ? look.goods : ['ui_coin'];
    drawVendIcon(g, goods[0], 16, 9, 32, bar);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    roundRect(g, 62, 14, w * 0.46, 9, 4.5);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    roundRect(g, 62, 30, w * 0.3, 7, 3.5);
    g.fill();
    // the four buttons
    const gap = 10;
    const bw = (w - gap * 3) / 2;
    const bh = (h - 50 - gap * 3) / 2;
    for (let k = 0; k < 4; k++) {
      const x = gap + (k % 2) * (bw + gap);
      const y = 50 + gap + Math.floor(k / 2) * (bh + gap);
      g.fillStyle = 'rgba(0,0,0,0.16)';
      roundRect(g, x + 1, y + 3, bw, bh, 10);
      g.fill();
      g.fillStyle = look.dark ? '#26384c' : '#ffffff';
      roundRect(g, x, y, bw, bh, 10);
      g.fill();
      const s = Math.min(bh - 24, bw - 20);
      drawVendIcon(g, goods[(k + 1) % goods.length], x + bw / 2 - s / 2, y + 4, s, bar);
      g.fillStyle = bar;
      roundRect(g, x + bw / 2 - 18, y + bh - 15, 36, 9, 4.5);
      g.fill();
    }
  });
}

/** Builds a vending machine standing on y = 0, its front facing +z. */
export function makeVending(look: VendLook): THREE.Group {
  const g = new THREE.Group();
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    geo.translate(x, y, z);
    let list = parts.get(mat);
    if (!list) parts.set(mat, (list = []));
    list.push(geo.index ? geo.toNonIndexed() : geo);
  };
  const rbox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const tone = (hex: string, k: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color(k > 0 ? '#ffffff' : '#000000'), Math.abs(k)).getHexString();
  const shell = vendMat('shell:' + look.color, () => toon({ color: tone(look.color, 0.1) }, 0.22));
  const deep = vendMat('deep:' + look.color, () => toon({ color: tone(look.color, -0.22) }, 0.2));
  const ink = vendMat('ink', () => toon({ color: '#2a2e35' }, 0.15));
  const black = vendMat('black', () => toon({ color: '#16181c' }, 0.1));
  const steel = vendMat('steel', () => toon({ color: '#c3cad1' }, 0.4));
  const plate = vendMat('plate', () => toon({ color: '#eef1f3' }, 0.2));
  const smoke = vendMat('smoke', () => toon({ color: '#59616b' }, 0.3));
  const lcd = vendMat('lcd', () => new THREE.MeshBasicMaterial({ color: '#7fe9cf' }));
  const led = vendMat('led', () => new THREE.MeshBasicMaterial({ color: '#41f08b' }));
  const pad = vendMat('pad', () => new THREE.MeshBasicMaterial({ color: '#a6ecff' }));
  const pic = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(x, y, z);
    g.add(m);
  };
  if (look.kind === 'display') {
    const W = look.wide ? 1.42 : 1.0;
    const H = 1.9;
    const D = 0.72;
    const f = D / 2;
    put(black, box(W - 0.1, 0.08, D - 0.1), 0, 0.04, 0);
    put(shell, rbox(W, H - 0.14, D, 0.06), 0, 0.08 + (H - 0.14) / 2, 0);
    put(deep, rbox(W + 0.04, 0.08, D + 0.04, 0.03), 0, H - 0.04, 0);
    // the lit sign up top
    put(plate, rbox(W - 0.08, 0.22, 0.05, 0.02), 0, 1.72, f + 0.01);
    pic(signPicture(look, look.wide ? 512 : 368, 80), W - 0.12, 0.18, 0, 1.72, f + 0.037);
    // the glass case, framed, with the goods inside
    const gx0 = -W / 2 + 0.07;
    const gw = W - 0.38;
    const gh = 0.95;
    const gy = 1.07;
    const gcx = gx0 + gw / 2;
    const cols = look.wide ? 5 : 3;
    const ph = 416;
    pic(showcasePicture(look, cols, Math.round((ph * gw) / gh), ph), gw, gh, gcx, gy, f + 0.004);
    const t = 0.035;
    put(ink, box(gw + t * 2, t, 0.05), gcx, gy + gh / 2 + t / 2, f + 0.02);
    put(ink, box(gw + t * 2, t, 0.05), gcx, gy - gh / 2 - t / 2, f + 0.02);
    put(ink, box(t, gh, 0.05), gx0 - t / 2, gy, f + 0.02);
    put(ink, box(t, gh, 0.05), gx0 + gw + t / 2, gy, f + 0.02);
    // the column of controls beside it
    const px = W / 2 - 0.165;
    put(plate, rbox(0.22, gh + 0.07, 0.03, 0.012), px, gy, f + 0.012);
    put(ink, box(0.17, 0.11, 0.012), px, 1.44, f + 0.03);
    put(lcd, box(0.15, 0.08, 0.004), px, 1.44, f + 0.038);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) put(r === 3 && c === 2 ? deep : ink, box(0.036, 0.026, 0.014), px - 0.05 + c * 0.05, 1.34 - r * 0.042, f + 0.03);
    put(steel, box(0.05, 0.085, 0.014), px - 0.04, 1.09, f + 0.03);
    put(black, box(0.01, 0.055, 0.016), px - 0.04, 1.09, f + 0.032);
    put(black, box(0.07, 0.03, 0.014), px + 0.045, 1.09, f + 0.03);
    put(black, box(0.13, 0.11, 0.04), px, 0.92, f + 0.035);
    put(led, box(0.016, 0.016, 0.004), px + 0.045, 0.95, f + 0.056);
    put(black, box(0.08, 0.07, 0.014), px, 0.73, f + 0.03);
    // where the goods drop out
    put(black, box(gw, 0.27, 0.012), gcx, 0.36, f + 0.006);
    put(smoke, box(gw - 0.06, 0.17, 0.02), gcx, 0.37, f + 0.015);
    put(steel, box(Math.min(0.3, gw * 0.5), 0.026, 0.03), gcx, 0.47, f + 0.032);
    // a white stripe down each side
    for (const sx of [-1, 1]) put(plate, box(0.012, 1.25, 0.09), sx * (W / 2 + 0.003), 1.05, f - 0.12);
  } else {
    const W = 0.9;
    const H = 1.78;
    const D = 0.6;
    const f = D / 2;
    const body = look.dark ? vendMat('kiosk:dark', () => toon({ color: '#2f3640' }, 0.25)) : vendMat('kiosk', () => toon({ color: '#f4ecdc' }, 0.22));
    put(deep, rbox(W + 0.03, 0.13, D + 0.03, 0.04), 0, 0.065, 0);
    put(body, rbox(W, H - 0.13, D, 0.1), 0, 0.13 + (H - 0.13) / 2, 0);
    put(shell, rbox(W + 0.04, 0.13, D + 0.04, 0.05), 0, H - 0.02, 0);
    // the hood over the screen, the screen in its bezel
    put(shell, rbox(W - 0.06, 0.045, 0.14, 0.015), 0, 1.67, f + 0.06);
    put(ink, rbox(0.76, 0.66, 0.04, 0.03), 0, 1.29, f + 0.006);
    pic(screenPicture(look, 272, 240), 0.69, 0.6, 0, 1.29, f + 0.028);
    // a ledge with a card reader, the slots below it
    put(shell, box(0.76, 0.05, 0.11), 0, 0.9, f + 0.04);
    put(ink, box(0.15, 0.05, 0.09), 0.23, 0.95, f + 0.045);
    put(pad, box(0.09, 0.004, 0.055), 0.23, 0.977, f + 0.045);
    put(black, box(0.17, 0.016, 0.012), -0.19, 0.83, f + 0.004);
    put(steel, box(0.06, 0.08, 0.012), -0.19, 0.73, f + 0.004);
    put(black, box(0.01, 0.05, 0.014), -0.19, 0.73, f + 0.006);
    put(led, box(0.018, 0.018, 0.004), 0.13, 0.83, f + 0.004);
    // the tray where things come out, framed in the shop's colour
    put(shell, rbox(0.64, 0.3, 0.03, 0.02), 0, 0.42, f + 0.004);
    put(black, box(0.56, 0.22, 0.012), 0, 0.42, f + 0.017);
    put(look.dark ? smoke : plate, box(0.5, 0.13, 0.02), 0, 0.43, f + 0.025);
    // colour down the sides
    for (const sx of [-1, 1]) put(shell, box(0.012, 1.12, 0.2), sx * (W / 2 + 0.002), 1.0, 0.05);
  }
  for (const [mat, list] of parts) {
    const m = new THREE.Mesh(mergeGeometries(list, false)!, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** The players' request board: a small roofed notice board with paper notes pinned on, front facing +z. */
export function makeRequestBoard(auction = false): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: '#7a4f2c' });
  const dark = new THREE.MeshLambertMaterial({ color: '#4e321c' });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.z = rz;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // two posts and the panel between them
  for (const sx of [-0.78, 0.78]) add(new THREE.BoxGeometry(0.13, 2.05, 0.13), dark, sx, 1.025, 0);
  add(new THREE.BoxGeometry(1.5, 1.05, 0.08), wood, 0, 1.3, 0);
  // a frame round the panel
  add(new THREE.BoxGeometry(1.56, 0.07, 0.12), dark, 0, 1.84, 0);
  add(new THREE.BoxGeometry(1.56, 0.07, 0.12), dark, 0, 0.76, 0);
  // a little gable roof
  // the auction board: a blue roof, price cards and a gold coin on top
  const roofMat = new THREE.MeshLambertMaterial({ color: auction ? '#2f5d8a' : '#9b3b2a' });
  add(new THREE.BoxGeometry(1.02, 0.06, 0.5), roofMat, -0.43, 2.13, 0, 0.42);
  add(new THREE.BoxGeometry(1.02, 0.06, 0.5), roofMat, 0.43, 2.13, 0, -0.42);
  // paper notes with a red pin each
  const papers = ['#fff8e6', '#fde9a8', '#ffffff', '#e8f3ff', '#fff2d6'];
  const pin = new THREE.MeshLambertMaterial({ color: '#d33b2c' });
  const notes: [number, number, number, number, number][] = [
    [-0.45, 1.52, 0.36, 0.3, 0.08], [0.02, 1.55, 0.32, 0.34, -0.06], [0.47, 1.5, 0.34, 0.3, 0.1],
    [-0.4, 1.05, 0.38, 0.32, -0.07], [0.15, 1.06, 0.3, 0.3, 0.05],
  ];
  const band = new THREE.MeshLambertMaterial({ color: '#e2b23a' });
  notes.forEach(([nx, ny, w, h, rz], k) => {
    add(new THREE.BoxGeometry(w, h, 0.012), new THREE.MeshLambertMaterial({ color: auction ? '#fffaf0' : papers[k % papers.length] }), nx, ny, 0.047, rz);
    if (auction) add(new THREE.BoxGeometry(w, h * 0.22, 0.014), band, nx, ny - h * 0.3, 0.05, rz);
    add(new THREE.SphereGeometry(0.03, 6, 4), pin, nx, ny + h / 2 - 0.05, 0.06);
  });
  if (auction) {
    const coin = add(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20), band, 0, 1.98, 0.05);
    coin.rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.07, 16), new THREE.MeshLambertMaterial({ color: '#c8901e' }), 0, 1.98, 0.06).rotation.x = Math.PI / 2;
  }
  return g;
}

/**
 * A wrecked wooden ship lying on a beach, built in code: a broken planked hull
 * on its side (keel along x, the sea toward -z), a snapped mast with a torn
 * sail, deck planks with gaps, and planks and a barrel strewn on the sand.
 */
export function makeWreck(): THREE.Group {
  const g = new THREE.Group();
  const L = 8.6;
  const B = 2.7;
  const D = 1.45;
  const NL = 26;
  const NS = 14;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const plank = new THREE.Color('#8a6038');
  const dark = new THREE.Color('#5f3f27');
  const moss = new THREE.Color('#4e5a34');
  const shape = (t: number) => {
    const u = Math.min(1, Math.abs(t - 0.45) / (t > 0.45 ? 0.55 : 0.45));
    const half = (B / 2) * Math.pow(Math.max(0.03, 1 - Math.pow(u, t > 0.45 ? 1.7 : 3.2)), 0.55);
    const depth = D * (0.7 + 0.3 * (1 - u));
    const sheer = 0.2 + 0.55 * Math.pow(t, 4) + 0.25 * Math.pow(1 - t, 4);
    return { half, depth, sheer };
  };
  for (let i = 0; i <= NL; i++) {
    const t = i / NL;
    const { half, depth, sheer } = shape(t);
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * Math.PI;
      const y = sheer - Math.pow(Math.sin(a), 0.7) * depth;
      pos.push((t - 0.5) * L, y, -Math.cos(a) * half);
      // planks in bands; weed on the bottom
      const band = Math.floor((y + depth + 2) / 0.24) % 2;
      const c = (y < sheer - depth * 0.8 ? moss : band ? plank : dark).clone().multiplyScalar(0.9 + 0.2 * hash2(i, j, 5));
      col.push(c.r, c.g, c.b);
    }
  }
  // a hole stove in on the side toward the land (+z)
  const hole = (i: number, j: number) => i >= 10 && i <= 14 && j >= 9 && j <= 12 && !(i === 10 && j === 9) && !(i === 14 && j === 12);
  for (let i = 0; i < NL; i++) {
    for (let j = 0; j < NS; j++) {
      if (hole(i, j)) continue;
      const a = i * (NS + 1) + j;
      const b = a + NS + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const hull = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  hull.castShadow = true;
  hull.receiveShadow = true;
  const ship = new THREE.Group();
  ship.add(hull);
  const wood = new THREE.MeshLambertMaterial({ color: '#7a5434' });
  const add = (geom: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, to = ship) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    to.add(m);
    return m;
  };
  // deck planks across the hull, some missing
  for (let k = 0; k < 16; k++) {
    if (k % 5 === 2 || k === 9) continue;
    const t = 0.16 + k * 0.045;
    const { half, sheer } = shape(t);
    add(new THREE.BoxGeometry(0.3, 0.07, half * 1.9), wood, (t - 0.5) * L, sheer - 0.05, 0, 0, 0, (hash2(k, 1, 7) - 0.5) * 0.08);
  }
  // the gunwale rails
  for (const side of [-1, 1]) {
    for (let k = 0; k < 8; k++) {
      const t0 = 0.1 + k * 0.1;
      const t1 = t0 + 0.1;
      const p0 = shape(t0);
      const p1 = shape(t1);
      const x0 = (t0 - 0.5) * L;
      const x1 = (t1 - 0.5) * L;
      const z0 = side * p0.half;
      const z1 = side * p1.half;
      const len = Math.hypot(x1 - x0, z1 - z0, p1.sheer - p0.sheer);
      const m = add(new THREE.BoxGeometry(len, 0.12, 0.12), new THREE.MeshLambertMaterial({ color: '#57391f' }), (x0 + x1) / 2, (p0.sheer + p1.sheer) / 2 + 0.04, (z0 + z1) / 2);
      m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      m.rotation.z = Math.atan2(p1.sheer - p0.sheer, Math.hypot(x1 - x0, z1 - z0));
    }
  }
  // the mast, snapped, leaning; its top half and a torn sail hang off it
  const mastMat = new THREE.MeshLambertMaterial({ color: '#5e4128' });
  add(new THREE.CylinderGeometry(0.11, 0.15, 3.1, 8), mastMat, 0.5, 1.6, 0, 0.12, 0, -0.38);
  const sailGeo = new THREE.PlaneGeometry(1.7, 1.5, 8, 6);
  const sp = sailGeo.attributes.position as THREE.BufferAttribute;
  for (let k = 0; k < sp.count; k++) {
    const x = sp.getX(k);
    const y = sp.getY(k);
    sp.setZ(k, Math.sin(x * 2.2 + y * 1.3) * 0.12 + (y < -0.4 ? (hash2(k, 3, 1) - 0.5) * 0.25 : 0));
    // a ragged lower edge
    if (y < -0.6) sp.setY(k, y + hash2(k, 9, 2) * 0.45);
  }
  sailGeo.computeVertexNormals();
  add(sailGeo, new THREE.MeshLambertMaterial({ color: '#e4d8bc', side: THREE.DoubleSide }), 1.15, 2.05, 0.12, 0.1, 0.25, -0.38);
  // ribs showing through the hole
  for (const x of [-0.75, -0.35, 0.05]) add(new THREE.BoxGeometry(0.1, 1.0, 0.1), new THREE.MeshLambertMaterial({ color: '#3d2716' }), x, -0.35, B * 0.38, 0, 0, 0.05);
  // weed and barnacles along the bottom
  const weed = new THREE.MeshLambertMaterial({ color: '#4d6b3a' });
  for (let k = 0; k < 7; k++) add(new THREE.SphereGeometry(0.12 + hash2(k, 2, 4) * 0.1, 6, 4), weed, -2.8 + k * 0.9, -D * 0.92, (hash2(k, 5, 6) - 0.5) * 0.6);
  // the ship lies on its side, toward the sea
  ship.rotation.x = -0.42;
  ship.rotation.z = 0.06;
  g.add(ship);
  // strewn at the water's edge (the land is toward +z), between the crates (x 0, ±2);
  // lift: height above the ground, set where the wreck is placed
  const ground = new THREE.Group();
  g.add(ground);
  const strewn: THREE.Object3D[] = [];
  const lie = (m: THREE.Mesh, lift: number) => { m.userData.lift = lift; strewn.push(m); };
  lie(add(new THREE.CylinderGeometry(0.1, 0.12, 2.3, 8), mastMat, -3.3, 0, 1.5, 0, 0.35, Math.PI / 2 - 0.05, ground), 0.1);
  for (const [k, x] of [-1.0, 1.0, 3.2, -4.4].entries()) {
    lie(add(new THREE.BoxGeometry(1.1, 0.06, 0.24), wood, x, 0, 1.3 + hash2(k, 7, 3) * 0.8, 0, (hash2(k, 8, 1) - 0.5) * 1.6, 0, ground), 0.04);
  }
  lie(add(new THREE.CylinderGeometry(0.28, 0.28, 0.7, 10), new THREE.MeshLambertMaterial({ color: '#6b4426' }), 1.1, 0, 2.0, Math.PI / 2, 0.7, 0, ground), 0.27);
  g.userData.strewn = strewn;
  return g;
}

/** A placed thing shown as its painted picture: a cut-out board on a small base, front facing +z. */
function makeStandee(id: string, size: number): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({ map: itemTexture(id), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }));
  board.position.y = size * 0.47;
  board.castShadow = true;
  board.userData.board = true;
  g.add(board);
  const back = new THREE.Mesh(new THREE.BoxGeometry(size * 0.5, 0.05, 0.22), new THREE.MeshLambertMaterial({ color: '#8a7a66' }));
  back.position.set(0, 0.025, -0.05);
  back.receiveShadow = true;
  g.add(back);
  const sh = new THREE.Mesh(new THREE.CircleGeometry(size * 0.34, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.02;
  sh.scale.y = 0.55;
  g.add(sh);
  return g;
}

/** Patterns for rugs (unrolled) and garden pavers. */
const floorTex = new Map<string, THREE.Texture>();
function floorTexture(kind: string): THREE.Texture {
  let t = floorTex.get(kind);
  if (t) return t;
  const c = document.createElement('canvas');
  const W = kind.startsWith('rug') ? 256 : 128;
  const H = kind.startsWith('rug') ? 184 : 128;
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  if (kind === 'rug_grey') {
    // grey Persian: border bands, a red-blue medallion and corner ornaments
    g.fillStyle = '#8f8b86'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#5c2b2b'; g.lineWidth = 10; g.strokeRect(10, 10, W - 20, H - 20);
    g.strokeStyle = '#2f3e63'; g.lineWidth = 4; g.strokeRect(22, 22, W - 44, H - 44);
    g.fillStyle = '#b6aea4';
    for (let x = 30; x < W - 30; x += 16) { g.beginPath(); g.arc(x, 16, 3, 0, 7); g.arc(x, H - 16, 3, 0, 7); g.fill(); }
    g.save(); g.translate(W / 2, H / 2);
    for (const [r, col] of [[54, '#7a2e2e'], [40, '#2f3e63'], [26, '#c7a97a'], [12, '#7a2e2e']] as [number, string][]) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 1.5, 0); g.lineTo(0, r); g.lineTo(-r * 1.5, 0); g.closePath(); g.fill();
    }
    g.restore();
    g.fillStyle = '#7a2e2e';
    for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }
    g.fillStyle = '#e8e2d6';
    for (let y = 4; y < H; y += 8) { g.fillRect(0, y, 4, 3); g.fillRect(W - 4, y, 4, 3); } // fringe
  } else if (kind === 'rug_blue') {
    // blue cabin rug: deep blue with white and pale stripes and a diamond band
    g.fillStyle = '#2f5f9e'; g.fillRect(0, 0, W, H);
    for (const y of [20, H - 28]) { g.fillStyle = '#e9eef5'; g.fillRect(0, y, W, 8); }
    for (const y of [36, H - 44]) { g.fillStyle = '#8fb3df'; g.fillRect(0, y, W, 5); }
    g.fillStyle = '#e9eef5';
    for (let x = 16; x < W; x += 30) { g.beginPath(); g.moveTo(x, H / 2 - 14); g.lineTo(x + 12, H / 2); g.lineTo(x, H / 2 + 14); g.lineTo(x - 12, H / 2); g.closePath(); g.fill(); }
    g.fillStyle = '#1f416f'; g.fillRect(0, 0, W, 5); g.fillRect(0, H - 5, W, 5);
  } else {
    // stone pavers
    g.fillStyle = '#6f6c66'; g.fillRect(0, 0, W, H);
    const cells = kind === 'garden_tile2' ? 4 : 2;
    const s = W / cells;
    for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
      const shade = 150 + ((i * 7 + j * 13) % 5) * 9;
      g.fillStyle = `rgb(${shade},${shade - 4},${shade - 12})`;
      g.beginPath();
      g.roundRect?.(i * s + 3, j * s + 3, s - 6, s - 6, 8);
      if (!g.roundRect) g.rect(i * s + 3, j * s + 3, s - 6, s - 6);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(i * s + 8, j * s + 7, s - 22, 4);
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  floorTex.set(kind, t);
  return t;
}

// Remember the object being drawn, so a draw that throws can be pinned on it.
// (Objects with their own onBeforeRender keep theirs and aren't tracked.)
let lastDrawn: THREE.Object3D | null = null;
/** Geometries the GPU already has (drawn at least once). */
const warmGeo = new WeakSet<THREE.BufferGeometry>();
const TEX_SLOTS = ['map', 'gradientMap', 'alphaMap', 'emissiveMap', 'normalMap', 'aoMap', 'lightMap', 'bumpMap', 'specularMap'];
THREE.Object3D.prototype.onBeforeRender = function (this: THREE.Object3D, _r: unknown, _s: unknown, _c: unknown, geometry: THREE.BufferGeometry) {
  lastDrawn = this;
  if (geometry) warmGeo.add(geometry);
};
function describeObj(o: THREE.Object3D): string {
  const path: string[] = [];
  for (let p: THREE.Object3D | null = o; p && path.length < 4; p = p.parent) path.push(p.name || p.type);
  return path.join('<');
}

/** Held tools swung overhead in a clear strike (chopping, mining, slashing). */
/** Fishing line: a unit-long thin tube along +y, stretched between two points by stretchLine. */
const FISH_LINE_GEO = new THREE.CylinderGeometry(0.008, 0.008, 1, 5, 1, true).translate(0, 0.5, 0);
const _lineDir = new THREE.Vector3();
const _lineUp = new THREE.Vector3(0, 1, 0);
function stretchLine(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  _lineDir.subVectors(b, a);
  const L = _lineDir.length();
  m.position.copy(a);
  if (L > 1e-4) m.quaternion.setFromUnitVectors(_lineUp, _lineDir.multiplyScalar(1 / L));
  m.scale.set(1, Math.max(L, 1e-4), 1);
}

const STRIKE_TOOLS = new Set(['hatchet', 'pickaxe', 'obsidian_pickaxe', 'machete']);
/** Of those, the ones swung sideways (a slash) rather than brought down overhead. */
const SLASH_TOOLS = new Set(['hatchet', 'machete']);
/** Where the hands hold each power tool (tool space): right = rear grip, left = front/side handle. */
const POWER_GRIPS: Record<string, { r: THREE.Vector3; l: THREE.Vector3 }> = {
  e_pickaxe: { r: new THREE.Vector3(0, -0.015, 0), l: new THREE.Vector3(0.09, 0.24, 0) },
  chainsaw: { r: new THREE.Vector3(0, -0.015, 0), l: new THREE.Vector3(0, 0.23, 0.11) },
};
/** Power tools held out in front with both hands (no overhead swing). */
const FRONT_TOOLS = new Set(['chainsaw', 'e_pickaxe']);
/** How a gun is carried while not shooting: its grip from the right shoulder, and how it is turned (yaw to the left, pitch down, its top leaning out). */
const CARRY = {
  long: { x: -0.01, y: -0.19, z: 0.2, yaw: 1.35, pitch: 0.3, roll: 0.3 },
  pistol: { x: -0.15, y: -0.07, z: 0.1, yaw: -0.3, pitch: -0.55, roll: 0 },
};
/** A fallen body lies there this long (ms), then shrinks and fades away over VANISH_MS in its smoke. */
const VANISH_AT = 150;
const VANISH_MS = 350;

/** Each animal's call (some share one, pitched up or down), and the ghosts' wail. */
const CALLS: Record<string, string> = {
  bear: 'an_bear', boar: 'an_boar', wolf: 'an_wolf', fox: 'an_fox', lynx: 'an_lynx', wolverine: 'an_lynx',
  reindeer: 'an_deer', snow_reindeer: 'an_deer', moose: 'an_deer', goat: 'an_goat', hare: 'an_hare', duck: 'an_duck', seal: 'an_seal',
  capercaillie: 'an_grouse', hazel_hen: 'an_grouse', ptarmigan: 'an_grouse', chicken: 'an_grouse', peacock: 'an_peacock', seagull: 'an_peacock', ghost: 'ghost_wail', ghost_big: 'ghost_wail',
};
const CALL_RATE: Record<string, number> = { moose: 0.82, snow_reindeer: 0.92, wolverine: 0.85, hazel_hen: 1.15, ptarmigan: 1.08, chicken: 1.25, capercaillie: 0.9, seagull: 1.35, ghost_big: 0.8 };

/** How each gun shows a shot: flash size, tracer thickness/length/colour/speed, sound, camera shake, kick and shell colour. */
interface GunFx { flash: number; core: number; len: number; color: number; speed: number; sound: string; shake: number; kick: number; shell: number }
const BRASS = 0xd9a441;
const GUN_FX: Record<string, GunFx> = {
  pistol: { flash: 0.7, core: 0.75, len: 0.7, color: 0xffe9a0, speed: 720, sound: 'pistol', shake: 0, kick: 0.8, shell: BRASS },
  auto_pistol: { flash: 0.65, core: 0.7, len: 0.65, color: 0xffd9f0, speed: 720, sound: 'pistol', shake: 0, kick: 0.6, shell: BRASS },
  smg: { flash: 0.7, core: 0.7, len: 0.7, color: 0xffe9a0, speed: 760, sound: 'smg', shake: 0, kick: 0.5, shell: BRASS },
  assault: { flash: 0.95, core: 1, len: 1, color: 0xffd27a, speed: 780, sound: 'rifle', shake: 0.04, kick: 0.9, shell: BRASS },
  semi_rifle: { flash: 1, core: 1.1, len: 1.2, color: 0xffd27a, speed: 820, sound: 'rifle', shake: 0.06, kick: 1.2, shell: BRASS },
  modern_rifle: { flash: 0.9, core: 1.05, len: 1.2, color: 0xe2c8ff, speed: 820, sound: 'rifle', shake: 0.05, kick: 1, shell: BRASS },
  burst_rifle: { flash: 0.85, core: 1, len: 1.1, color: 0xe2c8ff, speed: 800, sound: 'rifle', shake: 0.04, kick: 0.8, shell: BRASS },
  shotgun: { flash: 1.6, core: 0.55, len: 0.45, color: 0xffb35a, speed: 700, sound: 'shotgun', shake: 0.3, kick: 1.8, shell: 0xc0392b },
  auto_shotgun: { flash: 1.4, core: 0.55, len: 0.45, color: 0xa8d0ff, speed: 700, sound: 'shotgun', shake: 0.22, kick: 1.4, shell: 0x2f6fb5 },
  machinegun: { flash: 1.2, core: 1.25, len: 1.3, color: 0xff9a3a, speed: 800, sound: 'mg', shake: 0.08, kick: 0.9, shell: BRASS },
  sniper: { flash: 1.7, core: 1.8, len: 2.6, color: 0xbfe8ff, speed: 1100, sound: 'sniper', shake: 0.4, kick: 2.2, shell: BRASS },
};

/** A bright tracer streak along +x (the bullet's head at the front). */
let streakParts: { core: THREE.BufferGeometry; glow: THREE.BufferGeometry; head: THREE.BufferGeometry; mCore: THREE.Material; mGlow: THREE.Material } | null = null;
const glowByColor = new Map<number, THREE.Material>();
function makeBulletStreak(color = 0xffb43a): THREE.Object3D {
  if (!streakParts) {
    const core = new THREE.CylinderGeometry(0.04, 0.01, 1.4, 6);
    core.rotateZ(Math.PI / 2);
    core.translate(-0.7, 0, 0);
    const glow = new THREE.CylinderGeometry(0.11, 0.02, 1.7, 8);
    glow.rotateZ(Math.PI / 2);
    glow.translate(-0.8, 0, 0);
    streakParts = {
      core, glow, head: new THREE.SphereGeometry(0.075, 10, 8),
      mCore: new THREE.MeshBasicMaterial({ color: 0xfff6c8 }),
      mGlow: new THREE.MeshBasicMaterial({ color: 0xffb43a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }
  const g = new THREE.Group();
  let glow = glowByColor.get(color);
  if (!glow) glowByColor.set(color, (glow = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })));
  g.add(new THREE.Mesh(streakParts.core, streakParts.mCore), new THREE.Mesh(streakParts.glow, glow), new THREE.Mesh(streakParts.head, streakParts.mCore));
  // a glowing dot that faces the camera, so the bullet shows even flying straight away from it
  g.add(new THREE.Sprite(bulletGlowMat()));
  (g.children[3] as THREE.Sprite).scale.setScalar(0.42);
  return g;
}

let glowMat: THREE.SpriteMaterial | null = null;
function bulletGlowMat(): THREE.SpriteMaterial {
  if (!glowMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,235,1)');
    gr.addColorStop(0.3, 'rgba(255,215,110,0.9)');
    gr.addColorStop(1, 'rgba(255,150,30,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    glowMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  return glowMat;
}

/** Wooden arrow along +x: shaft, steel head, red fletching. */
/** A crossbow bolt flying along +x: light shaft with an ink outline, steel head, red-and-white vanes, a faint white air trail. */
let arrowParts: { shaft: THREE.BufferGeometry; head: THREE.BufferGeometry; vane: THREE.BufferGeometry; trail: THREE.BufferGeometry; mats: THREE.Material[] } | null = null;
function makeArrow(): THREE.Object3D {
  if (!arrowParts) {
    const shaft = new THREE.CylinderGeometry(0.028, 0.028, 0.95, 8);
    shaft.rotateZ(Math.PI / 2);
    shaft.translate(-0.38, 0, 0);
    const head = new THREE.ConeGeometry(0.06, 0.18, 8);
    head.rotateZ(-Math.PI / 2);
    head.translate(0.16, 0, 0);
    const vane = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.68, 0, 0), new THREE.Vector3(-0.86, 0.1, 0), new THREE.Vector3(-0.9, 0, 0), new THREE.Vector3(-0.68, 0, 0), new THREE.Vector3(-0.9, 0, 0), new THREE.Vector3(-0.72, 0.0, 0)]);
    vane.computeVertexNormals();
    const trail = new THREE.CylinderGeometry(0.004, 0.03, 1.2, 6, 1, true);
    trail.rotateZ(Math.PI / 2);
    trail.translate(-1.45, 0, 0);
    arrowParts = {
      shaft, head, vane, trail,
      mats: [
        toon({ color: '#e8cf9a' }, 0.25),
        toon({ color: '#d8dde3' }, 0.7),
        new THREE.MeshBasicMaterial({ color: '#e04a3c', side: THREE.DoubleSide }),
        new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false }),
      ],
    };
  }
  const P = arrowParts;
  const g = new THREE.Group();
  g.add(new THREE.Mesh(P.shaft, P.mats[0]), outline(P.shaft, { most: 0.02 }), new THREE.Mesh(P.head, P.mats[1]), outline(P.head, { most: 0.02 }));
  for (let i = 0; i < 3; i++) {
    const v = new THREE.Mesh(P.vane, P.mats[i === 0 ? 3 : 2]);
    v.rotation.x = (i / 3) * Math.PI * 2;
    g.add(v);
  }
  g.add(new THREE.Mesh(P.trail, P.mats[4]));
  g.scale.setScalar(1.25);
  return g;
}

/** Fences, gates, doors, stone walls and target plates: one tile wide, facing x (yaw turns them). */
export { makeStandee, floorTexture };
export function makeBarrier(kind: string, yaw: number, color?: string, open = false): THREE.Group {
  const g = new THREE.Group();
  // a gate's or door's leaf hangs on a hinge at its left post and swings open
  const leaf = new THREE.Group();
  const HINGE = -0.44;
  leaf.position.x = HINGE;
  leaf.rotation.y = open ? -1.45 : 0;
  let into: THREE.Object3D = g;
  const box = (w: number, h: number, d: number, x: number, y: number, mat: THREE.Material, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(into === leaf ? x - HINGE : x, y, 0);
    m.rotation.z = rz;
    m.castShadow = true;
    m.receiveShadow = true;
    into.add(m);
    return m;
  };
  const woodCol = color ?? (kind === 'fence_mint' ? '#8fd3c1' : kind === 'fence_blush' ? '#e8a0b4' : '#b07a45');
  const wood = toon({ color: woodCol }, 0.25);
  const dark = toon({ color: kind === 'fence' || kind === 'gate' || kind === 'lock_door' ? '#7d5330' : '#ffffff' }, 0.25);
  if (kind === 'fence' || kind === 'fence_mint' || kind === 'fence_blush') {
    // picket fence: two posts, two rails, five pointed pickets
    for (const dx of [-0.48, 0.48]) box(0.1, 1.0, 0.1, dx, 0.5, dark);
    box(1.0, 0.08, 0.05, 0, 0.3, wood);
    box(1.0, 0.08, 0.05, 0, 0.72, wood);
    for (let i = 0; i < 5; i++) {
      const x = -0.36 + i * 0.18;
      box(0.12, 0.82, 0.04, x, 0.45, wood);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.14, 4), wood);
      tip.position.set(x, 0.93, 0);
      tip.rotation.y = Math.PI / 4;
      g.add(tip);
    }
  } else if (kind === 'gate') {
    for (const dx of [-0.48, 0.48]) box(0.12, 1.1, 0.12, dx, 0.55, dark);
    g.add(leaf);
    into = leaf;
    box(0.84, 0.08, 0.05, 0, 0.25, wood);
    box(0.84, 0.08, 0.05, 0, 0.8, wood);
    for (let i = 0; i < 4; i++) box(0.16, 0.72, 0.04, -0.3 + i * 0.2, 0.52, wood);
    box(1.0, 0.07, 0.05, 0, 0.52, dark, 0.55);
  } else if (kind === 'lock_door') {
    for (const dx of [-0.5, 0.5]) box(0.12, 1.9, 0.14, dx, 0.95, dark);
    box(1.12, 0.12, 0.14, 0, 1.9, dark);
    g.add(leaf);
    into = leaf;
    for (let i = 0; i < 4; i++) box(0.22, 1.78, 0.08, -0.33 + i * 0.22, 0.89, wood);
    box(0.88, 0.1, 0.1, 0, 0.45, dark);
    box(0.88, 0.1, 0.1, 0, 1.35, dark);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.06), toon({ color: '#e0b83a' }, 0.6));
    lock.position.set(0.3 - HINGE, 0.95, 0.09);
    leaf.add(lock);
    into = g;
  } else if (kind === 'stone_wall') {
    const m = new THREE.Mesh(stoneWallGeometry(), toon({ color: color ?? '#a5a5a0', vertexColors: true }, 0.2));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  } else {
    // shooting plate: a round steel target held up by a post, the same from both sides
    const post = toon({ color: '#5b6066' }, 0.3);
    box(0.08, 0.68, 0.08, 0, 0.34, post);
    box(0.17, 0.1, 0.13, 0, 0.68, post);
    const disc = new THREE.Mesh(targetGeometry(), toon({ vertexColors: true, shadowSide: THREE.FrontSide }, 0.35));
    disc.position.y = 1.0;
    disc.castShadow = disc.receiveShadow = true;
    g.add(disc);
  }
  g.rotation.y = yaw;
  return g;
}

/** Every corner of a geometry in one tint (times the material's own colour). */
function tinted(g: THREE.BufferGeometry, r: number, gr = r, b = r): THREE.BufferGeometry {
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) c.set([r, gr, b], i);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function painted(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  return tinted(g, c.r, c.g, c.b);
}

let stoneWall: THREE.BufferGeometry | null = null;
/** One tile of stone wall: rounded stones laid in bond over dark mortar. The half stones at the
 * ends are cut flat at the tile's edge, so two pieces side by side read as one long wall. */
function stoneWallGeometry(): THREE.BufferGeometry {
  if (stoneWall) return stoneWall;
  const GAP = 0.02, H = 0.31, D = 0.34;
  const mortar = (w: number, y0: number, y1: number) => tinted(new THREE.BoxGeometry(w, y1 - y0, D - 0.07).toNonIndexed(), 0.42).translate(0, (y0 + y1) / 2, 0);
  // the lines between the rows run on into the next piece; the rounded ends of the stones would leave holes there
  const parts = [
    mortar(0.96, 0, H * 4 - 0.05), mortar(1.004, 0, 0.062), mortar(1.004, H - 0.062, H + 0.02),
    mortar(1.004, H * 2 - 0.02, H * 2 + 0.062), mortar(1.004, H * 3 - 0.062, H * 3 + 0.02),
  ];
  // per row, stones as [middle, width, tint]; the two halves share a tint, being one stone where pieces meet
  const rows = [
    [[-0.255, 0.49, 0.95], [0.255, 0.49, 1.05]],
    [[-0.5, 0.48, 0.87], [0, 0.48, 1.02], [0.5, 0.48, 0.87]],
    [[-0.255, 0.49, 1.06], [0.255, 0.49, 0.9]],
    [[-0.5, 0.48, 0.98], [0, 0.48, 0.88], [0.5, 0.48, 0.98]],
  ];
  rows.forEach((row, r) => {
    for (const [x, w, k] of row) {
      const st = tinted(new RoundedBoxGeometry(w, H - GAP, D, 1, 0.05), k, k * 0.995, k * (r % 2 ? 0.96 : 0.99));
      const p = st.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setX(i, THREE.MathUtils.clamp(p.getX(i) + x, -0.5, 0.5));
      parts.push(st.translate(0, r * H + H / 2, 0));
    }
  });
  for (const g of parts) g.deleteAttribute('uv');
  return (stoneWall = mergeGeometries(parts, false)!);
}

let target: THREE.BufferGeometry | null = null;
/** The shooting plate's disc, both faces painted in rings that lie side by side (never one over another). */
function targetGeometry(): THREE.BufferGeometry {
  if (target) return target;
  const T = 0.03;
  const parts = [painted(new THREE.CylinderGeometry(0.36, 0.36, T * 2, 40, 1, true).rotateX(Math.PI / 2), '#aab0b6')];
  for (const back of [0, 1]) {
    for (const [r0, r1, col] of [[0.25, 0.36, '#d5dade'], [0.14, 0.25, '#e74c3c'], [0.06, 0.14, '#ffffff'], [0, 0.06, '#e74c3c']] as [number, number, string][]) {
      const ring = r0 ? new THREE.RingGeometry(r0, r1, 40) : new THREE.CircleGeometry(r1, 40);
      parts.push(painted(ring.translate(0, 0, T).rotateY(back * Math.PI), col));
    }
  }
  return (target = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }), false)!);
}

/** Pieces that line up into a chain when placed one after another. */
const CHAIN_KINDS = new Set(['fence', 'fence_mint', 'fence_blush', 'stone_wall']);

function makeHouse(color: string, dark: boolean, twoFloors: boolean): { body: THREE.Group; roof: THREE.Group } {
  // footprint 4 x 3 tiles (5 x 3 with two floors), door gap at the south wall (matches the simulation)
  const body = new THREE.Group();
  const wallMat = new THREE.MeshLambertMaterial({ color: '#efe4d2' });
  const trim = new THREE.MeshLambertMaterial({ color: '#8a6446' });
  const W = twoFloors ? 5 : 4;
  const D = 3;
  const H = twoFloors ? 2.6 : 1.8;
  const th = 0.3;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.06, D), new THREE.MeshLambertMaterial({ color: dark ? '#3a3a44' : '#b98b5e' }));
  floor.position.y = 0.03;
  floor.receiveShadow = true;
  body.add(floor);
  const wall = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
    m.position.set(x, H / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    body.add(m);
  };
  wall(W, th, 0, -D / 2 + th / 2);
  wall(th, D, -W / 2 + th / 2, 0);
  wall(th, D, W / 2 - th / 2, 0);
  const doorW = 1.25;
  wall((W - doorW) / 2, th, -(W + doorW) / 4, D / 2 - th / 2);
  wall((W - doorW) / 2, th, (W + doorW) / 4, D / 2 - th / 2);
  const door = new THREE.Mesh(new THREE.BoxGeometry(doorW, H * 0.8, 0.08), trim);
  door.position.set(0, H * 0.4, D / 2 - 0.05);
  door.castShadow = true;
  body.add(door);
  for (const dx of [-0.32 * W, 0.32 * W]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.05), new THREE.MeshLambertMaterial({ color: '#a9dcf5', emissive: '#203040', emissiveIntensity: 0.4 }));
    win.position.set(dx, H * 0.55, D / 2 + 0.01);
    body.add(win);
  }
  // roof: two sloped slabs (hidden while the player is inside)
  const roof = new THREE.Group();
  const roofMat = new THREE.MeshLambertMaterial({ color });
  const slope = Math.atan2(1.2, D / 2);
  const slabLen = Math.hypot(1.2, D / 2) + 0.35;
  for (const s of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 0.16, slabLen), roofMat);
    slab.position.set(0, H + 0.6, (s * D) / 4);
    slab.rotation.x = s * slope;
    slab.castShadow = true;
    roof.add(slab);
  }
  const gable = new THREE.Shape();
  gable.moveTo(-D / 2, 0);
  gable.lineTo(D / 2, 0);
  gable.lineTo(0, 1.2);
  gable.closePath();
  const gg = new THREE.ExtrudeGeometry(gable, { depth: W - 0.1, bevelEnabled: false });
  gg.rotateY(Math.PI / 2);
  gg.translate(-(W - 0.1) / 2, H, 0);
  const gm = new THREE.Mesh(gg, wallMat);
  gm.castShadow = true;
  roof.add(gm);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 0.45), trim);
  chimney.position.set(0.28 * W, H + 1.1, -0.6);
  roof.add(chimney);
  return { body, roof };
}

// ---------------------------------------------------------------- misc

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

let chunkIndex: Map<string, number[]> | null = null;
function nodesInChunk(cx: number, cz: number): number[] {
  if (!chunkIndex) {
    chunkIndex = new Map();
    for (const n of state.map.nodes) {
      const k = Math.floor(n.x / TILE / NODE_CHUNK) + ',' + Math.floor(n.y / TILE / NODE_CHUNK);
      if (!chunkIndex.has(k)) chunkIndex.set(k, []);
      chunkIndex.get(k)!.push(n.id);
    }
  }
  return chunkIndex.get(cx + ',' + cz) ?? [];
}

function plantKey(seed: string): string {
  return ITEMS[seed]?.cat === 'berry' ? 'bush_' + seed : 'plant_' + seed;
}

/** Things that lie flat on the ground, and how big they are (tiles, unturned). */
const FLAT_SIZE: Record<string, [number, number]> = { rug_grey: [2.1, 1.5], rug_blue: [2.1, 1.5], garden_tile: [1, 1], garden_tile2: [2, 2] };

const floors = new WeakMap<THREE.BufferGeometry, Ground>();
/** Where a building stands on the ground: its corners up to a hand's height, not its roof's edge. */
function floorOf(geometry: THREE.BufferGeometry): Ground {
  let f = floors.get(geometry);
  if (!f) {
    f = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0.25) continue;
      f.x0 = Math.min(f.x0, p.getX(i));
      f.x1 = Math.max(f.x1, p.getX(i));
      f.z0 = Math.min(f.z0, p.getZ(i));
      f.z1 = Math.max(f.z1, p.getZ(i));
    }
    floors.set(geometry, f);
  }
  return f;
}

/** The ground a placed thing covers with its own floor, where no grass may grow through (null: it covers none). */
function groundUnder(s: Struct): Ground | null {
  if (s.room || s.lift) return null;
  const flat = FLAT_SIZE[s.kind] ?? BED_SIZE[s.kind];
  const model = s.kind === 'sauna' || s.kind === 'greenhouse' ? getModel(s.kind) : null;
  if (!flat && !model) return null;
  const f = flat ? { x0: -flat[0] / 2, z0: -flat[1] / 2, x1: flat[0] / 2, z1: flat[1] / 2 } : floorOf(model!.geometry);
  // turned by quarter turns, like the thing itself
  const r = (((s.rot ?? 0) % 4) + 4) % 4;
  const turn = (x: number, z: number) => [[x, z], [-z, x], [-x, -z], [z, -x]][r];
  const a = turn(f.x0, f.z0), b = turn(f.x1, f.z1);
  const x = px2w(s.x), z = px2w(s.y);
  return { x0: x + Math.min(a[0], b[0]), z0: z + Math.min(a[1], b[1]), x1: x + Math.max(a[0], b[0]), z1: z + Math.max(a[1], b[1]) };
}

function structKey(s: Struct): string {
  // (a greenhouse's plants stand in its room: the house outside stays as it is)
  const plots = s.kind === 'greenhouse' ? '' : plotsKey(s, state.serverTime);
  const h = s.house;
  const goods = s.vend ? [...new Set(s.vend.sells.map((l) => l.stack.id))].join(',') : '';
  const show = s.show ? `${s.show.fish}:${s.show.cm ?? ''}:${s.show.g ?? ''}` : '';
  return [s.kind, s.rot, s.lift ?? 0, s.color, s.text, s.powered, s.open, s.turret && s.turret.disabledUntil > state.serverTime, h?.stage, h?.color, h?.darkFloor, h?.floors, h?.windmill, h?.solar, h?.transmitter, h?.generator, !!h?.generator && (h?.fuelUntil ?? 0) > state.serverTime, plots, s.ownerName, goods, show].join('|');
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The furthest any rod casts (px), with the server's leeway. */
const ROD_REACH = Math.max(...Object.values(ITEMS).map((d) => d.rod?.range ?? 0)) + 20;

/** Fires that burn (and crackle): placed ones; the map's campfires burn too. */
const FIRES = new Set(['bonfire', 'matches', 'garden_firepit', 'fireplace', 'obsidian_brazier']);
/** How far round an autumn tree its fallen leaves lie (px): about its canopy. */
const LEAF_REACH = TILE * 1.8;

/** Low props one stands on that are wood: their footsteps knock like planks. */
const WOOD_PROPS = new Set(['deco_pallet', 'deco_stump', 'deco_logbench']);

/** Trees tall enough to be seen over a greenhouse's beds. */
const YARD_TREES = new Set(['pine', 'cypress', 'oak', 'snowpine', 'autumntree', 'appletree', 'deadtree']);

/** What one sees through a greenhouse's glass: the ground it stands on, and the kinds of trees that grow round about. */
function yardOf(h: Struct): Yard {
  const m = state.map;
  const tx = Math.floor(h.x / TILE);
  const ty = Math.floor(h.y / TILE);
  const near = new Map<string, number>();
  const cx = Math.floor(tx / NODE_CHUNK);
  const cz = Math.floor(ty / NODE_CHUNK);
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      for (const id of nodesInChunk(cx + dx, cz + dz)) {
        const k = m.nodes[id - 1].kind;
        if (YARD_TREES.has(k)) near.set(k, (near.get(k) ?? 0) + 1);
      }
    }
  }
  const trees = [...near].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
  return { ground: topColor(m, ty * m.w + tx), trees: trees.length ? trees : ['pine'] };
}

/** What's underfoot at a point (sim pixels), for footsteps. */
function groundKind(px: number, py: number): string {
  const m = state.map;
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  const t = m.tiles[ty * m.w + tx];
  if (t === T.SAND) return 'sand';
  if (t === T.SNOW || t === T.ICE) return 'snow';
  if (t === T.PLANK || t === T.FLOOR) return 'wood';
  if (t === T.GRASS || t === T.FOREST || t === T.AUTUMN || t === T.SWAMP) return 'grass';
  if (t === T.ROAD || t === T.ASH) return 'dirt';
  if (isWaterTile(t)) return 'water';
  return 'stone';
}

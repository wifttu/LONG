// World renderer. Reads ClientState and draws it; sends input via the
// connection. All game rules live in the shared simulation.

import Phaser from 'phaser';
import { TILE, PLAYER_RADIUS } from '../../shared/constants';
import { CREATURES } from '../../shared/data/creatures';
import { ITEMS } from '../../shared/data/items';
import { SHOPS } from '../../shared/data/shops';
import { QUESTS } from '../../shared/data/progress';
import { EntFlags, type EntSnap, type GameEvent, type Struct } from '../../shared/sim/types';
import { Biome, NODE_KINDS, T, isWaterTile } from '../../shared/world/mapgen';
import { structShape } from '../../shared/sim/world';
import type { Connection } from '../net';
import { state } from '../state';
import { EMOJI_FONT, buildTextures, vendingTexture } from '../textures';
import { controls } from '../controls';
import { sfx } from '../sound';

const CHUNK = 8 * TILE; // node streaming chunk (px)
const TEXT_FONT = '"Jua","Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif';

const CHAR_SPRITES = [
  'player_orange', 'player_green', 'player_blue', 'player_purple', 'player_red', 'player_yellow', 'player_grey', 'player_pink',
  'soldier', 'soldier_boss', 'commander', 'casino_guard', 'bunker_guard', 'hermit', 'ghost', 'ghost_big', 'traveler',
  'hazel_hen', 'peacock', 'capercaillie', 'ptarmigan', 'reindeer', 'wolverine', 'wolf', 'bear', 'fox', 'duck', 'goat', 'mount_elk', 'boar', 'moose',
  'lynx', 'hare', 'seal',
  'npc_sergeant', 'npc_chef', 'npc_builder', 'npc_clerk', 'npc_farmer', 'npc_botanist', 'npc_mystery', 'npc_gunsmith', 'npc_miner',
  'npc_captain', 'npc_hatter', 'npc_pilot', 'npc_hunter', 'npc_keeper', 'npc_office', 'npc_pix', 'npc_vendo', 'npc_fisher',
  'npc_scientist', 'npc_dock', 'npc_gardener', 'npc_courier',
];

interface EntGfx {
  root: Phaser.GameObjects.Container;
  shadow: Phaser.GameObjects.Ellipse;
  body: Phaser.GameObjects.Image;
  under: Phaser.GameObjects.Image | null;
  label: Phaser.GameObjects.Text | null;
  bar: Phaser.GameObjects.Graphics | null;
  held: Phaser.GameObjects.Image | null;
  bubble: Phaser.GameObjects.Text | null;
  ring: Phaser.GameObjects.Ellipse | null;
  heldId: string;
  kind: string;
  size: number;
  lastHurt: number;
  walkT: number;
  bubbleText: string;
  say: Phaser.GameObjects.Text | null;
  sayUntil: number;
}

interface StructGfx {
  objs: Phaser.GameObjects.GameObject[];
  roof?: Phaser.GameObjects.Image;
  key: string;
  light?: { x: number; y: number; r: number; when: 'night' | 'always' };
}

export class GameScene extends Phaser.Scene {
  conn!: Connection;
  layer!: Phaser.Tilemaps.TilemapLayer;
  chunks = new Map<string, Phaser.GameObjects.Image[]>();
  nodeImg = new Map<number, Phaser.GameObjects.Image>();
  structs = new Map<number, StructGfx>();
  crates = new Map<number, Phaser.GameObjects.Image>();
  crateLocks = new Map<number, Phaser.GameObjects.Text>();
  ents = new Map<number, EntGfx>();
  fishRings = new Map<number, Phaser.GameObjects.Image>();
  npcLabels: { shop: string; marker: Phaser.GameObjects.Text }[] = [];
  proxLabels: Phaser.GameObjects.Text[] = [];
  lastLabelCheck = 0;
  travelerGfx: Phaser.GameObjects.Container | null = null;
  darkness!: Phaser.GameObjects.RenderTexture;
  glowImg!: Phaser.GameObjects.Image;
  staticLights: { x: number; y: number; r: number }[] = [];
  snow!: Phaser.GameObjects.Particles.ParticleEmitter;
  fishLine!: Phaser.GameObjects.Graphics;
  ghost: Phaser.GameObjects.Image | null = null;
  markerGfx = new Map<string, Phaser.GameObjects.Text>();
  camX = 0;
  camY = 0;
  lastInputSent = 0;
  lastPlantCheck = 0;
  lastInputKey = '';
  myX = 0;
  myY = 0;
  dpr = 1;
  baseZoom = 1;
  zoomMul = 1;
  private unsub: (() => void)[] = [];

  constructor() {
    super('game');
  }

  init(data: { conn: Connection }) {
    this.conn = data.conn;
  }

  preload() {
    for (const k of CHAR_SPRITES) this.load.image('char_' + k, `assets/chars/${k}.webp`);
    this.load.on('loaderror', () => {
      /* missing sprite: fall back to an emoji at draw time */
    });
  }

  create() {
    buildTextures(this);
    this.buildTilemap();
    this.buildStatic();
    for (const s of state.structs.values()) this.upsertStruct(s);
    for (const c of state.crates.values()) this.upsertCrate(c.id);
    this.fishLine = this.add.graphics().setDepth(900000);
    this.glowImg = this.make.image({ key: 'glow', add: false });
    this.darkness = this.add.renderTexture(0, 0, this.scale.width, this.scale.height).setScrollFactor(0).setDepth(1e7).setOrigin(0, 0);
    this.snow = this.add.particles(0, 0, 'snowflake', {
      x: { min: 0, max: this.scale.width }, y: -10, lifespan: 5000, speedY: { min: 40, max: 90 }, speedX: { min: -20, max: 20 },
      scale: { min: 0.6, max: 1.4 }, alpha: { start: 0.9, end: 0.2 }, quantity: 1, frequency: 60, emitting: false,
    }).setScrollFactor(0).setDepth(1e7 + 1);

    this.unsub.push(state.on('struct', (s) => this.upsertStruct(s as Struct)));
    this.unsub.push(state.on('unstruct', (id) => this.removeStruct(id as number)));
    this.unsub.push(state.on('node', (id) => this.refreshNode(id as number)));
    this.unsub.push(state.on('crate', (id) => this.upsertCrate(id as number)));
    this.unsub.push(state.on('fishspot', (id) => this.refreshFishSpot(id as number)));
    this.unsub.push(state.on('fx', (ev) => this.fx(ev as Extract<GameEvent, { k: 'fx' }>)));
    this.unsub.push(state.on('me', () => this.refreshNpcMarkers()));
    this.unsub.push(state.on('markers', () => this.refreshMarkers()));
    this.unsub.push(state.on('chat', (ev) => this.speech(ev as Extract<GameEvent, { k: 'chat' }>)));
    this.events.on('shutdown', () => this.unsub.forEach((f) => f()));

    this.scale.on('resize', () => this.onResize());
    this.onResize();
    const me = state.myEnt();
    if (me) {
      this.myX = this.camX = me.snap.x;
      this.myY = this.camY = me.snap.y;
    }
    this.cameras.main.setBackgroundColor('#1f5683');
    this.refreshMarkers();
    this.game.events.emit('scene-ready');
  }

  onResize() {
    const w = this.scale.width;
    const h = this.scale.height;
    this.dpr = Number((this.game.registry.get('dpr') as number) ?? 1);
    // show roughly 13-20 tiles across the short side
    const cssShort = Math.min(w, h) / this.dpr;
    this.baseZoom = Phaser.Math.Clamp(cssShort / 480, 0.62, 1.5) * this.dpr;
    this.cameras.main.setZoom(this.baseZoom * this.zoomMul);
    this.darkness?.setSize(w, h);
    this.darkness?.resize?.(w, h);
  }

  setZoomMul(m: number) {
    this.zoomMul = Phaser.Math.Clamp(m, 0.6, 1.6);
    this.cameras.main.setZoom(this.baseZoom * this.zoomMul);
  }

  // ---------------------------------------------------------------- map
  buildTilemap() {
    const m = state.map;
    const data: number[][] = [];
    const tileAt = (x: number, y: number) => (x < 0 || y < 0 || x >= m.w || y >= m.h ? T.DEEP : m.tiles[y * m.w + x]);
    for (let y = 0; y < m.h; y++) {
      const row: number[] = new Array(m.w);
      for (let x = 0; x < m.w; x++) {
        const t = tileAt(x, y);
        let v: number;
        if (t === T.WATER || t === T.SWAMP_WATER) {
          const land = (tt: number) => !isWaterTile(tt) && tt !== T.PLANK;
          v = (land(tileAt(x, y - 1)) ? 1 : 0) | (land(tileAt(x + 1, y)) ? 2 : 0) | (land(tileAt(x, y + 1)) ? 4 : 0) | (land(tileAt(x - 1, y)) ? 8 : 0);
        } else if (t === T.DEEP) {
          const nd = (tt: number) => tt !== T.DEEP;
          v = (nd(tileAt(x, y - 1)) ? 1 : 0) | (nd(tileAt(x + 1, y)) ? 2 : 0) | (nd(tileAt(x, y + 1)) ? 4 : 0) | (nd(tileAt(x - 1, y)) ? 8 : 0);
        } else {
          v = (x * 7 + y * 13 + ((x * y) % 5)) % 16;
        }
        row[x] = t * 16 + v;
      }
      data.push(row);
    }
    const map = this.make.tilemap({ data, tileWidth: TILE, tileHeight: TILE });
    const ts = map.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0)!;
    this.layer = map.createLayer(0, ts, 0, 0)!;
    this.layer.setDepth(-1000);
    this.layer.setCullPadding(2, 2);
  }

  buildStatic() {
    const m = state.map;
    // NPCs and vending machines
    for (const n of m.npcs) {
      const def = SHOPS[n.shop];
      if (!def) continue;
      if (n.kind === 'vending') {
        const key = vendingTexture(this, def.color);
        this.add.image(n.x, n.y, key).setOrigin(0.5, 0.92).setDepth(n.y);
        this.proxLabels.push(this.label(n.x, n.y - 50, def.name, 11, '#fff3c4').setVisible(false));
        const mk = this.add.text(n.x, n.y - 66, '', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#ffd54f', stroke: '#3e2723', strokeThickness: 4 }).setOrigin(0.5).setDepth(1e6);
        this.npcLabels.push({ shop: n.shop, marker: mk });
      } else {
        const key = 'char_' + (def.sprite ?? 'npc_clerk');
        const img = this.charImage(key, n.x, n.y, 58);
        img.setDepth(n.y);
        this.add.ellipse(n.x, n.y + 2, 30, 10, 0x000000, 0.22).setDepth(n.y - 1);
        this.tweens.add({ targets: img, scaleY: img.scaleY * 1.03, duration: 900 + (n.x % 300), yoyo: true, repeat: -1, ease: 'Sine.inOut' });
        this.proxLabels.push(this.label(n.x, n.y - 66, def.name, 12, '#ffffff').setVisible(false));
        const mk = this.add.text(n.x, n.y - 84, '', { fontFamily: TEXT_FONT, fontSize: '22px', color: '#ffd54f', stroke: '#3e2723', strokeThickness: 4 }).setOrigin(0.5).setDepth(1e6);
        this.npcLabels.push({ shop: n.shop, marker: mk });
      }
    }
    for (const c of m.campfires) {
      this.add.image(c.x, c.y, 'campfire').setOrigin(0.5, 0.8).setDepth(c.y);
      const f = this.add.image(c.x, c.y - 10, 'flame').setOrigin(0.5, 0.9).setDepth(c.y + 1).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: f, scaleY: 1.25, scaleX: 0.85, duration: 180, yoyo: true, repeat: -1 });
      this.staticLights.push({ x: c.x, y: c.y - 10, r: 2.0 });
    }
    for (const s of m.signs) {
      this.add.image(s.x, s.y, 'sign').setOrigin(0.5, 0.9).setDepth(s.y);
      this.proxLabels.push(this.label(s.x, s.y - 44, String(state.cfg.ServerMOTD ?? ''), 10, '#fff8e1', 160).setVisible(false));
    }
    for (const t of m.towns) {
      for (const tu of t.turrets) this.add.image(tu.x, tu.y, 'town_turret').setOrigin(0.5, 0.92).setDepth(tu.y);
      this.label(t.x, t.y - t.r * 0.62, t.name, 16, '#ffffff');
    }
    for (const g of m.gates) {
      this.add.image(g.x, g.y, 'gatebar').setDisplaySize(Math.max(g.w, 32), Math.max(g.h, 24)).setDepth(g.y);
      this.label(g.x, g.y - 30, '🔒 ' + g.label, 10, '#ffe082', 180);
    }
    for (const r of m.researchTables) {
      this.add.image(r.x, r.y, 'research_table').setOrigin(0.5, 0.8).setDepth(r.y);
      this.label(r.x, r.y - 30, '연구 탁자', 10, '#e3f2fd');
    }
    for (const a of m.airstrips) this.label(a.x, a.y - 24, '✈️ 활주로', 12, '#ffffff');
    for (const f of m.fishSpots) {
      const img = this.add.image(f.x, f.y, 'fishring').setDepth(-500).setAlpha(0.85);
      this.tweens.add({ targets: img, angle: 360, duration: 6000, repeat: -1 });
      this.fishRings.set(f.id, img);
      this.refreshFishSpot(f.id);
    }
    this.refreshNpcMarkers();
  }

  label(x: number, y: number, text: string, size: number, color: string, wrap = 0): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: TEXT_FONT, fontSize: size + 'px', color, stroke: '#1b1b1b', strokeThickness: 3, align: 'center', wordWrap: wrap ? { width: wrap } : undefined })
      .setOrigin(0.5, 1)
      .setDepth(1e6);
  }

  charImage(key: string, x: number, y: number, height: number): Phaser.GameObjects.Image {
    const k = this.textures.exists(key) ? key : 'icon_energy_bar';
    const img = this.add.image(x, y, k).setOrigin(0.5, 0.96);
    const src = this.textures.get(k).getSourceImage() as HTMLImageElement;
    const sc = height / (src.height || 256);
    img.setScale(sc);
    return img;
  }

  refreshNpcMarkers() {
    const me = state.me;
    if (!me) return;
    for (const { shop, marker } of this.npcLabels) {
      const def = SHOPS[shop];
      let txt = '';
      for (const qid of def.quests ?? []) {
        if (!QUESTS[qid] || me.questsDone.includes(qid)) continue;
        const active = me.quests.find((q) => q.id === qid);
        if (!active) txt = txt || '!';
        else txt = '?';
      }
      marker.setText(txt);
    }
  }

  refreshFishSpot(id: number) {
    const img = this.fishRings.get(id);
    if (!img) return;
    const left = state.fishLeft.get(id) ?? 6;
    img.setVisible(left > 0);
  }

  // ---------------------------------------------------------------- nodes
  updateChunks() {
    const view = this.cameras.main.worldView;
    const pad = CHUNK;
    const x0 = Math.floor((view.x - pad) / CHUNK);
    const x1 = Math.floor((view.right + pad) / CHUNK);
    const y0 = Math.floor((view.y - pad) / CHUNK);
    const y1 = Math.floor((view.bottom + pad) / CHUNK);
    const want = new Set<string>();
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) want.add(cx + ',' + cy);
    for (const [k, imgs] of this.chunks) {
      if (!want.has(k)) {
        for (const i of imgs) {
          this.nodeImg.delete(i.getData('id'));
          i.destroy();
        }
        this.chunks.delete(k);
      }
    }
    for (const k of want) {
      if (this.chunks.has(k)) continue;
      const [cx, cy] = k.split(',').map(Number);
      const imgs: Phaser.GameObjects.Image[] = [];
      for (const n of nodesInChunk(cx, cy)) {
        const img = this.add.image(n.x, n.y, 'node_' + n.kind).setDepth(n.y);
        img.setData('id', n.id).setData('kind', n.kind);
        const kind = NODE_KINDS[n.kind];
        if (kind.tool === 'axe') img.setOrigin(0.5, 0.92);
        else img.setOrigin(0.5, 0.85);
        imgs.push(img);
        this.nodeImg.set(n.id, img);
        this.applyNodeState(img, n.id, n.kind);
      }
      this.chunks.set(k, imgs);
    }
  }

  applyNodeState(img: Phaser.GameObjects.Image, id: number, kindId: string) {
    const down = state.nodesDown.has(id);
    const kind = NODE_KINDS[kindId];
    if (kind.tool === 'axe') img.setTexture(down ? 'stump' : 'node_' + kindId);
    else if (kind.tool === 'pickaxe') img.setVisible(!down);
    else if (kindId.startsWith('bush_')) img.setTexture(down ? 'bush_empty' : 'node_' + kindId);
    else img.setTexture(down ? 'sprout' : 'node_' + kindId).setAlpha(down ? 0.7 : 1);
  }

  refreshNode(id: number) {
    const img = this.nodeImg.get(id);
    if (img) this.applyNodeState(img, id, img.getData('kind'));
  }

  // ---------------------------------------------------------------- structures
  removeStruct(id: number) {
    const g = this.structs.get(id);
    if (!g) return;
    for (const o of g.objs) o.destroy();
    g.roof?.destroy();
    this.structs.delete(id);
  }

  upsertStruct(s: Struct) {
    const key = structKey(s);
    const cur = this.structs.get(s.id);
    if (cur && cur.key === key) return;
    this.removeStruct(s.id);
    const objs: Phaser.GameObjects.GameObject[] = [];
    const g: StructGfx = { objs, key };
    const kind = s.kind;
    if (s.house) {
      if (s.house.stage === 'house') {
        objs.push(this.add.image(s.x, s.y, s.house.darkFloor ? 'house_floor_dark' : 'house_floor').setDepth(-400));
        const roofKey = 'roof_' + s.house.color;
        g.roof = this.add.image(s.x, s.y + 64 + 10, this.textures.exists(roofKey) ? roofKey : 'roof_#e9c46a').setOrigin(0.5, 1).setDepth(s.y + 64);
        if (s.house.floors === 2) g.roof.setScale(1, 1.12);
        if (s.house.broken) g.roof.setTint(0x888888);
        const lbl = this.label(s.x, s.y - 80, `${s.ownerName}의 집${s.house.broken ? ' (문 부서짐)' : ''}`, 11, '#ffffff');
        objs.push(lbl);
        if (s.house.windmill) {
          const mill = this.add.text(s.x + 70, s.y - 70, '🌀', { fontFamily: EMOJI_FONT, fontSize: '30px' }).setOrigin(0.5).setDepth(s.y + 70);
          this.tweens.add({ targets: mill, angle: 360, duration: 3000, repeat: -1 });
          objs.push(mill);
        }
        if (s.house.solar) objs.push(this.add.text(s.x - 60, s.y - 60, '🔆', { fontFamily: EMOJI_FONT, fontSize: '22px' }).setOrigin(0.5).setDepth(s.y + 70));
        g.light = { x: s.x, y: s.y, r: 2.4, when: 'night' };
      } else {
        objs.push(this.add.image(s.x, s.y + 20, 'tent').setOrigin(0.5, 0.9).setDepth(s.y + 20));
        objs.push(this.label(s.x, s.y - 30, `${s.ownerName}의 텐트`, 11, '#ffffff'));
      }
    } else if (['fence', 'fence_mint', 'fence_blush', 'stone_wall', 'gate', 'lock_door', 'shooting_plate'].includes(kind)) {
      objs.push(this.add.image(s.x, s.y, kind + (s.rot ? '_v' : '_h')).setOrigin(0.5, s.rot ? 0.6 : 0.75).setDepth(s.y).setTint(s.color ? Phaser.Display.Color.HexStringToColor(s.color).color : 0xffffff));
    } else if (kind === 'planter' || kind === 'slab_planter') {
      objs.push(this.add.image(s.x, s.y, kind).setDepth(s.y - 20));
      const n = s.plots?.length ?? 0;
      s.plots?.forEach((pl, i) => {
        if (!pl) return;
        const px = kind === 'planter' ? s.x + ((i % 2) - 0.5) * 28 : s.x;
        const py = kind === 'planter' ? s.y + (Math.floor(i / 2) - 0.5) * 28 : s.y + (i - (n - 1) / 2) * 28;
        objs.push(this.add.image(px, py + 8, ripe(pl) ? 'node_' + plantNode(pl.seed) : 'sprout').setOrigin(0.5, 0.85).setDepth(py + 8));
      });
    } else if (kind === 'crop') {
      const pl = s.plots?.[0];
      if (pl) objs.push(this.add.image(s.x, s.y, ripe(pl) ? 'node_' + plantNode(pl.seed) : 'sprout').setOrigin(0.5, 0.85).setDepth(s.y));
    } else if (['matches', 'bonfire', 'fireplace', 'garden_firepit'].includes(kind)) {
      objs.push(this.add.image(s.x, s.y, kind === 'bonfire' || kind === 'garden_firepit' ? 'bonfire' : 'campfire').setOrigin(0.5, 0.8).setDepth(s.y));
      const f = this.add.image(s.x, s.y - 10, 'flame').setOrigin(0.5, 0.9).setDepth(s.y + 1).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: f, scaleY: 1.25, scaleX: 0.85, duration: 170, yoyo: true, repeat: -1 });
      objs.push(f);
      g.light = { x: s.x, y: s.y - 10, r: 2, when: 'always' };
    } else if (kind === 'mini_turret' || kind === 'auto_defender' || kind === 'marksman') {
      const img = this.add.image(s.x, s.y, kind).setOrigin(0.5, 0.9).setDepth(s.y);
      if ((s.turret?.disabledUntil ?? 0) > state.serverTime) img.setTint(0x777777);
      objs.push(img);
    } else if (kind === 'vending') {
      objs.push(this.add.image(s.x, s.y, vendingTexture(this, '#16a085')).setOrigin(0.5, 0.92).setDepth(s.y));
      objs.push(this.label(s.x, s.y - 50, `${s.ownerName}의 자판기`, 10, '#c8fff0'));
    } else if (kind === 'sign') {
      objs.push(this.add.image(s.x, s.y, 'sign').setOrigin(0.5, 0.9).setDepth(s.y));
      if (s.text) objs.push(this.label(s.x, s.y - 42, s.text, 10, '#fff8e1', 150));
    } else if (kind === 'workbench' || kind === 'adv_workbench' || kind === 'container' || kind === 'cabinet') {
      objs.push(this.add.image(s.x, s.y, kind).setOrigin(0.5, 0.85).setDepth(s.y));
    } else if (kind === 'rug_grey' || kind === 'rug_blue' || kind === 'garden_tile' || kind === 'garden_tile2') {
      const col = kind === 'rug_grey' ? 0x9e9e9e : kind === 'rug_blue' ? 0x3f6fb5 : 0xd7ccc8;
      const sz = kind === 'garden_tile2' ? 64 : kind.startsWith('rug') ? 72 : 32;
      objs.push(this.add.rectangle(s.x, s.y, sz, kind.startsWith('rug') ? 48 : sz, col, 0.9).setDepth(-350).setStrokeStyle(2, 0x000000, 0.15));
    } else {
      const key = 'furn_' + kind;
      const img = this.add.image(s.x, s.y, this.textures.exists(key) ? key : 'icon_' + kind).setOrigin(0.5, 0.9).setDepth(s.y);
      if (kind === 'greenhouse' || kind === 'sauna') img.setScale(1.6);
      if (s.color) img.setTint(Phaser.Display.Color.HexStringToColor(s.color).color);
      objs.push(img);
      if ((kind === 'lamp_post' || kind === 'village_lamp') && s.powered) g.light = { x: s.x, y: s.y - 30, r: kind === 'village_lamp' ? 3 : 2.2, when: 'night' };
    }
    this.structs.set(s.id, g);
  }

  // ---------------------------------------------------------------- crates
  upsertCrate(id: number) {
    const c = state.crates.get(id);
    const img = this.crates.get(id);
    if (!c) {
      img?.destroy();
      this.crates.delete(id);
      this.crateLocks.get(id)?.destroy();
      this.crateLocks.delete(id);
      return;
    }
    const key = 'crate_' + c.type + (c.ready ? '' : '_open');
    if (img) img.setTexture(key);
    else this.crates.set(id, this.add.image(c.x, c.y, key).setOrigin(0.5, 0.85).setDepth(c.y));
    if (c.dynamic && !this.crateLocks.has(id)) {
      const names: Record<string, string> = { airdrop: '📦 공중 보급', heli: '🚁 헬기 보급', treasure: '💎 보물' };
      this.crateLocks.set(id, this.label(c.x, c.y - 36, names[c.type] ?? '', 12, '#ffe082'));
    }
  }

  refreshMarkers() {
    for (const [id, t] of this.markerGfx) {
      if (!state.markers.has(id)) {
        t.destroy();
        this.markerGfx.delete(id);
      }
    }
  }

  // ---------------------------------------------------------------- entities
  makeEnt(e: EntSnap): EntGfx {
    const root = this.add.container(e.x, e.y);
    let key = 'char_' + (e.s ?? 'player_orange');
    let size = 56;
    if (e.k === 'c') {
      const def = CREATURES[e.s!];
      key = 'char_' + (def?.sprite ?? e.s);
      size = def?.size ?? 48;
    } else if (e.k === 'd') {
      key = e.s === 'bag' ? 'icon_bag' : e.s === 'mk' ? 'icon_mk' : 'icon_' + e.s;
      size = 26;
    } else if (e.k === 'b') {
      key = e.s === 'bullet' ? 'bullet' : e.s === 'arrow' ? 'arrow' : 'icon_' + e.s;
      size = e.s === 'bullet' || e.s === 'arrow' ? 0 : 22;
    }
    const shadow = this.add.ellipse(0, 0, size * 0.55, size * 0.18, 0x000000, e.k === 'b' ? 0 : 0.25);
    const body = this.add.image(0, 0, this.textures.exists(key) ? key : 'icon_energy_bar');
    if (e.k === 'p' || e.k === 'c' || e.k === 'n') {
      body.setOrigin(0.5, 0.96);
      const src = body.texture.getSourceImage() as HTMLImageElement;
      body.setScale(size / (src.height || 256));
    } else if (e.k === 'd') {
      body.setOrigin(0.5, 0.8).setDisplaySize(size, size);
    } else {
      body.setOrigin(0.5, 0.5);
      if (size) body.setDisplaySize(size, size);
    }
    root.add([shadow, body]);
    const g: EntGfx = {
      root, shadow, body, under: null, label: null, bar: null, held: null, bubble: null, ring: null, heldId: '', kind: e.k, size, lastHurt: 0, walkT: Math.random() * 10, bubbleText: '', say: null, sayUntil: 0,
    };
    if (e.k === 'p') {
      g.label = this.add.text(0, -size - 6, '', { fontFamily: TEXT_FONT, fontSize: '12px', color: '#ffffff', stroke: '#111', strokeThickness: 3 }).setOrigin(0.5, 1);
      g.bar = this.add.graphics();
      g.held = this.add.image(13, -18, 'icon_rod').setScale(0.5).setVisible(false);
      root.add([g.held, g.label, g.bar]);
    } else if (e.k === 'c') {
      g.bar = this.add.graphics();
      root.add(g.bar);
    } else if (e.k === 'd') {
      this.tweens.add({ targets: body, y: -4, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      if ((e.n ?? 0) > 1 || e.s === 'bag') {
        g.label = this.add.text(0, 6, e.s === 'bag' ? (e.nm ? e.nm + '의 가방' : '가방') : String(e.n), { fontFamily: TEXT_FONT, fontSize: '10px', color: '#fff', stroke: '#111', strokeThickness: 3 }).setOrigin(0.5, 0);
        root.add(g.label);
      }
    }
    return g;
  }

  updateEnts(dt: number) {
    const now = performance.now();
    const seen = new Set<number>();
    const interpDelay = Math.min(140, state.snapInterval * 1.3);
    for (const [id, v] of state.ents) {
      seen.add(id);
      let g = this.ents.get(id);
      if (!g) {
        g = this.makeEnt(v.snap);
        this.ents.set(id, g);
        v.rx = v.snap.x;
        v.ry = v.snap.y;
      }
      const e = v.snap;
      // interpolation
      let tx = e.x;
      let ty = e.y;
      if (e.k === 'b') {
        const age = (now - v.t) / 1000;
        tx = e.x + (e.vx ?? 0) * age;
        ty = e.y + (e.vy ?? 0) * age;
        v.rx = tx;
        v.ry = ty;
      } else if (id === state.myId) {
        // own player: short smoothing for responsiveness
        const k = 1 - Math.pow(0.0005, dt);
        v.rx += (tx - v.rx) * Math.min(1, k * 1.2);
        v.ry += (ty - v.ry) * Math.min(1, k * 1.2);
        if (Math.hypot(tx - v.rx, ty - v.ry) > 160) {
          v.rx = tx;
          v.ry = ty;
        }
      } else if (v.prev) {
        const span = Math.max(1, v.t - v.pt);
        const a = Phaser.Math.Clamp((now - interpDelay - v.pt) / span, 0, 1.2);
        tx = v.prev.x + (e.x - v.prev.x) * a;
        ty = v.prev.y + (e.y - v.prev.y) * a;
        if (Math.hypot(e.x - v.prev.x, e.y - v.prev.y) > 200) {
          tx = e.x;
          ty = e.y;
        }
        v.rx = tx;
        v.ry = ty;
      } else {
        v.rx = tx;
        v.ry = ty;
      }
      const moving = !!v.prev && Math.hypot(e.x - v.prev.x, e.y - v.prev.y) > 0.5;
      g.root.setPosition(v.rx, v.ry);
      g.root.setDepth(v.ry + (e.k === 'b' ? 50 : 0));
      if (e.k === 'b') {
        g.body.setRotation(Math.atan2(e.vy ?? 0, e.vx ?? 0));
        if (e.s !== 'bullet' && e.s !== 'arrow') g.body.rotation += dt * 10;
        continue;
      }
      if (e.k === 'd') continue;
      const st = e.st ?? 0;
      const dead = !!(st & EntFlags.DEAD);
      const face = (e.f ?? 0) / 100;
      // flip towards movement / facing
      let flip = Math.cos(face) < -0.15;
      if (e.k === 'c') {
        const def = CREATURES[e.s!];
        const left = Math.cos(face) < 0;
        flip = def?.facesLeft ? !left : left;
      }
      g.body.setFlipX(flip);
      // walking bob
      if (moving && !dead) g.walkT += dt * (st & EntFlags.RUN ? 16 : 11);
      const bob = moving && !dead ? Math.abs(Math.sin(g.walkT)) * 3 : 0;
      g.body.y = -bob;
      g.body.rotation = dead ? (flip ? -1.4 : 1.4) : moving ? Math.sin(g.walkT) * 0.06 : 0;
      g.body.setAlpha(dead ? 0.55 : e.s === 'ghost' || e.s === 'ghost_big' ? 0.8 : 1);
      // hurt flash
      if (st & EntFlags.HURT) {
        g.lastHurt = now;
        g.body.setTintFill(0xff5252);
      } else if (now - g.lastHurt > 90) g.body.clearTint();
      // swimming / boat / mount
      const swim = !!(st & EntFlags.SWIM);
      const boat = !!(st & EntFlags.BOAT);
      const mount = !!(st & EntFlags.MOUNT);
      if (e.k === 'p') this.updatePlayerExtras(g, e, swim, boat, mount, dead);
      if (g.say && now > g.sayUntil) {
        g.say.destroy();
        g.say = null;
      }
      if (g.say) g.bubble?.setVisible(false);
      if (g.bar) {
        g.bar.clear();
        const h = e.h ?? 100;
        const showBar = e.k === 'c' ? h < 100 && !dead : id !== state.myId && h < 100 && !dead;
        if (showBar) {
          const w = 30;
          const y = e.k === 'c' ? -g.size - 6 : -g.size - 22;
          g.bar.fillStyle(0x000000, 0.6).fillRect(-w / 2 - 1, y - 1, w + 2, 6);
          g.bar.fillStyle(h > 50 ? 0x66bb6a : h > 25 ? 0xffca28 : 0xef5350).fillRect(-w / 2, y, (w * h) / 100, 4);
        }
      }
    }
    for (const [id, g] of this.ents) {
      if (!seen.has(id)) {
        g.root.destroy();
        this.ents.delete(id);
      }
    }
  }

  updatePlayerExtras(g: EntGfx, e: EntSnap, swim: boolean, boat: boolean, mount: boolean, dead: boolean) {
    const st = e.st ?? 0;
    // vehicle underneath
    const underKey = boat ? 'boat' : mount ? 'char_mount_elk' : '';
    if (underKey && (!g.under || g.under.texture.key !== underKey)) {
      g.under?.destroy();
      g.under = this.add.image(0, 0, underKey).setOrigin(0.5, 0.8);
      if (mount) {
        const src = g.under.texture.getSourceImage() as HTMLImageElement;
        g.under.setScale(54 / (src.height || 256));
      }
      g.root.addAt(g.under, 1);
    } else if (!underKey && g.under) {
      g.under.destroy();
      g.under = null;
    }
    g.body.y += mount ? -22 : boat ? -6 : 0;
    // swimming: show the upper half with a ripple ring
    const src = g.body.texture.getSourceImage() as HTMLImageElement;
    if (swim && !boat) {
      g.body.setCrop(0, 0, src.width, src.height * 0.55);
      g.body.y += g.size * 0.42;
      if (!g.ring) {
        g.ring = this.add.ellipse(0, 0, 34, 12, 0xffffff, 0).setStrokeStyle(2, 0xffffff, 0.7);
        g.root.add(g.ring);
      }
      g.shadow.setVisible(false);
    } else {
      g.body.isCropped && g.body.setCrop();
      g.ring?.destroy();
      g.ring = null;
      g.shadow.setVisible(true);
    }
    // name, fame stars, aggro
    const fame = e.n ?? 0;
    const name = (fame ? '★'.repeat(Math.min(5, fame)) + ' ' : '') + (e.nm ?? '') + (e.tm ? ` [${e.tm}]` : '');
    if (g.label && g.label.text !== name) g.label.setText(name);
    g.label?.setColor(st & EntFlags.AGGRO ? '#ff5252' : e.id === state.myId ? '#fff59d' : '#ffffff');
    g.label?.setY(-g.size - 6 + (mount ? -22 : 0) + (swim && !boat ? g.size * 0.42 : 0));
    // held item or emote / typing bubble
    const eq = e.e ?? '';
    const isEmote = eq.startsWith('emote:');
    const heldId = isEmote ? '' : eq;
    if (g.held) {
      if (heldId !== g.heldId) {
        g.heldId = heldId;
        if (heldId && this.textures.exists('icon_' + heldId)) g.held.setTexture('icon_' + heldId).setVisible(true);
        else g.held.setVisible(false);
      }
      const face = (e.f ?? 0) / 100;
      g.held.setPosition(Math.cos(face) * 14, -20 + Math.sin(face) * 6 + (mount ? -22 : 0));
      g.held.setFlipX(Math.cos(face) < 0);
      g.held.setVisible(!!heldId && !dead && !(swim && !boat));
      if (st & EntFlags.ATTACK) g.held.setRotation(Math.cos(face) < 0 ? -0.6 : 0.6);
      else g.held.setRotation(0);
    }
    let bubble = '';
    if (st & EntFlags.TYPING) bubble = '💬…';
    else if (isEmote) bubble = EMOTES[eq.slice(6)] ?? eq.slice(6);
    else if (st & EntFlags.BITE && e.id === state.myId) bubble = '❗';
    if (bubble !== g.bubbleText) {
      g.bubbleText = bubble;
      g.bubble?.destroy();
      g.bubble = null;
      if (bubble) {
        g.bubble = this.add.text(0, -g.size - 26, bubble, { fontFamily: EMOJI_FONT + ',' + TEXT_FONT, fontSize: '20px', backgroundColor: '#ffffffdd', color: '#222', padding: { x: 5, y: 2 } }).setOrigin(0.5, 1);
        g.root.add(g.bubble);
      }
    }
  }

  /** Speech bubble above the speaker (local chat shows on heads like the original). */
  speech(ev: Extract<GameEvent, { k: 'chat' }>) {
    if (!ev.id || ev.ch === 'system') return;
    const g = this.ents.get(ev.id);
    if (!g) return;
    g.say?.destroy();
    const text = ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text;
    g.say = this.add
      .text(0, -g.size - 30, text, { fontFamily: TEXT_FONT + ',' + EMOJI_FONT, fontSize: '13px', color: '#222', backgroundColor: '#ffffffee', padding: { x: 7, y: 4 }, wordWrap: { width: 170 }, align: 'center' })
      .setOrigin(0.5, 1);
    g.root.add(g.say);
    g.sayUntil = performance.now() + 4500;
  }

  // ---------------------------------------------------------------- effects
  fx(ev: Extract<GameEvent, { k: 'fx' }>) {
    const me = state.myEnt();
    const near = me ? Math.hypot(ev.x - me.rx, ev.y - me.ry) : 0;
    const vol = Phaser.Math.Clamp(1 - near / 900, 0, 1);
    switch (ev.fx) {
      case 'shot':
      case 'bow': {
        const ang = (ev.v ?? 0) / 100;
        const flash = this.add.image(ev.x + Math.cos(ang) * 18, ev.y - 18 + Math.sin(ang) * 18, 'glow_small').setScale(0.35).setDepth(ev.y + 60).setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({ targets: flash, alpha: 0, scale: 0.1, duration: 90, onComplete: () => flash.destroy() });
        sfx(ev.fx === 'bow' ? 'bow' : 'shot', vol);
        break;
      }
      case 'tshot': {
        const gfx = this.add.graphics().setDepth(1e6);
        gfx.lineStyle(2, 0xff5252, 0.9).lineBetween(ev.x, ev.y - 30, ev.x2 ?? ev.x, (ev.y2 ?? ev.y) - 20);
        this.tweens.add({ targets: gfx, alpha: 0, duration: 140, onComplete: () => gfx.destroy() });
        sfx('shot', vol * 0.7);
        break;
      }
      case 'hit': {
        const t = this.add.text(ev.x + Phaser.Math.Between(-8, 8), ev.y - 50, String(ev.v ?? ''), { fontFamily: TEXT_FONT, fontSize: '15px', color: '#ff5252', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5).setDepth(1e6);
        this.tweens.add({ targets: t, y: t.y - 26, alpha: 0, duration: 650, onComplete: () => t.destroy() });
        sfx('hit', vol);
        if (ev.id === state.myId) this.cameras.main.shake(90, 0.004);
        break;
      }
      case 'chop':
      case 'mine': {
        const img = ev.id ? this.nodeImg.get(ev.id) : undefined;
        if (img) this.tweens.add({ targets: img, x: img.x + 3, duration: 40, yoyo: true, repeat: 2 });
        this.burst(ev.x, ev.y - 20, ev.fx === 'chop' ? 0xa1887f : 0x9e9e9e, 6);
        sfx(ev.fx, vol);
        break;
      }
      case 'swing':
      case 'saw':
        sfx(ev.fx, vol);
        break;
      case 'boom': {
        const r = ev.v ?? 50;
        const c = this.add.circle(ev.x, ev.y, r, 0xffa726, 0.75).setDepth(1e6).setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({ targets: c, scale: 1.4, alpha: 0, duration: 420, onComplete: () => c.destroy() });
        this.burst(ev.x, ev.y, 0x5d4037, 14);
        if (vol > 0.2) this.cameras.main.shake(260, 0.012 * vol);
        sfx('boom', vol);
        break;
      }
      case 'death':
      case 'cdeath':
        this.burst(ev.x, ev.y - 20, 0xeeeeee, 10);
        break;
      case 'cast':
        sfx('cast', vol);
        break;
      case 'bite':
        sfx('bite', 1);
        if (navigator.vibrate) navigator.vibrate(60);
        break;
      case 'splash':
        this.burst(ev.x, ev.y, 0x90caf9, 10);
        sfx('splash', vol);
        break;
      case 'coin':
        sfx('coin', 1);
        if (ev.v) this.floatText(ev.x, ev.y - 60, `+${ev.v}mk`, '#ffd54f');
        break;
      case 'cooked':
      case 'craft':
      case 'quest':
      case 'comp':
        this.burst(ev.x, ev.y - 30, ev.fx === 'comp' ? 0x80deea : 0xffe082, 8);
        sfx('ding', 1);
        break;
      case 'eat':
        sfx('eat', vol);
        break;
      case 'pick':
        this.burst(ev.x, ev.y - 10, 0x81c784, 5);
        sfx('pick', vol);
        break;
      case 'airdrop': {
        const crate = this.add.image(ev.x, ev.y - 400, 'crate_airdrop').setDepth(1e6);
        this.tweens.add({ targets: crate, y: ev.y, duration: 1600, ease: 'Quad.in', onComplete: () => crate.destroy() });
        break;
      }
      case 'heli':
        this.burst(ev.x, ev.y, 0x424242, 20);
        break;
      case 'spark':
      case 'shit':
        this.burst(ev.x, ev.y - 10, 0xfff176, 3);
        break;
      case 'break':
        this.burst(ev.x, ev.y - 10, 0x8d6e63, 12);
        sfx('chop', vol);
        break;
      case 'travel':
      case 'respawn':
        if (ev.id === undefined || ev.id === state.myId) this.cameras.main.fadeIn(500, 0, 0, 0);
        break;
    }
  }

  burst(x: number, y: number, color: number, n: number) {
    for (let i = 0; i < n; i++) {
      const d = this.add.image(x, y, 'dot').setTint(color).setDepth(1e6).setScale(Phaser.Math.FloatBetween(0.5, 1.1));
      const a = Math.random() * Math.PI * 2;
      const r = Phaser.Math.Between(10, 34);
      this.tweens.add({ targets: d, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r - 10, alpha: 0, duration: Phaser.Math.Between(300, 600), onComplete: () => d.destroy() });
    }
  }

  floatText(x: number, y: number, text: string, color: string) {
    const t = this.add.text(x, y, text, { fontFamily: TEXT_FONT, fontSize: '15px', color, stroke: '#000', strokeThickness: 3 }).setOrigin(0.5).setDepth(1e6);
    this.tweens.add({ targets: t, y: y - 30, alpha: 0, duration: 900, onComplete: () => t.destroy() });
  }

  // ---------------------------------------------------------------- lighting
  updateLighting() {
    const me = state.me;
    const t = state.dayTime();
    let dark = 0;
    if (t < 0.22 || t > 0.8) dark = 0.64;
    else if (t < 0.3) dark = 0.64 * (1 - (t - 0.22) / 0.08);
    else if (t > 0.72) dark = 0.64 * ((t - 0.72) / 0.08);
    const inCave = me?.climate === Biome.CAVE;
    if (inCave) dark = Math.max(dark, 0.82);
    const rt = this.darkness;
    if (dark <= 0.01) {
      rt.setVisible(false);
      return;
    }
    rt.setVisible(true);
    rt.clear();
    rt.fill(0x0b1236, dark);
    const cam = this.cameras.main;
    const view = cam.worldView;
    const zoom = cam.zoom;
    const erase = (x: number, y: number, r: number) => {
      if (x < view.x - 300 || x > view.right + 300 || y < view.y - 300 || y > view.bottom + 300) return;
      this.glowImg.setScale(r * zoom);
      rt.erase(this.glowImg, (x - view.x) * zoom, (y - view.y) * zoom);
    };
    const myE = state.myEnt();
    if (myE) erase(myE.rx, myE.ry - 20, inCave ? 1.6 : 1.1);
    for (const l of this.staticLights) erase(l.x, l.y, l.r);
    const night = t < 0.25 || t > 0.75;
    for (const g of this.structs.values()) if (g.light && (g.light.when === 'always' || night)) erase(g.light.x, g.light.y, g.light.r);
    for (const v of state.ents.values()) if (v.snap.k === 'p' && v.snap.id !== state.myId) erase(v.rx, v.ry - 20, 0.6);
  }

  // ---------------------------------------------------------------- frame
  update(_time: number, deltaMs: number) {
    if (!state.ready) return;
    const dt = Math.min(0.1, deltaMs / 1000);
    this.updateEnts(dt);
    const me = state.myEnt();
    if (me) {
      this.myX = me.rx;
      this.myY = me.ry;
    }
    // camera
    const k = 1 - Math.pow(0.002, dt);
    this.camX += (this.myX - this.camX) * k;
    this.camY += (this.myY - 20 - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
    this.updateChunks();
    if (performance.now() - this.lastPlantCheck > 1000) {
      this.lastPlantCheck = performance.now();
      for (const s of state.structs.values()) if (s.plots) this.upsertStruct(s);
    }
    // roofs fade when the local player is inside
    for (const [id, g] of this.structs) {
      if (!g.roof) continue;
      const s = state.structs.get(id);
      if (!s) continue;
      const sh = structShape(s);
      const inside = sh && Math.abs(this.myX - s.x) < (sh.w ?? 0) / 2 && Math.abs(this.myY - s.y) < (sh.h ?? 0) / 2 + 4;
      g.roof.setAlpha(inside ? 0.12 : 1);
    }
    // name labels of shops/NPCs only near the player (they overlap otherwise)
    if (performance.now() - this.lastLabelCheck > 200) {
      this.lastLabelCheck = performance.now();
      for (const l of this.proxLabels) l.setVisible(Math.abs(l.x - this.myX) < 110 && Math.abs(l.y - this.myY) < 150);
    }
    // traveler
    this.updateTraveler();
    // fishing line
    this.fishLine.clear();
    const f = state.me?.fishing;
    if (f && me) {
      const spot = state.map.fishSpots.find((s) => s.id === f.spot);
      if (spot) {
        const wob = f.phase === 'reel' ? Math.sin(performance.now() / 50) * 4 : 0;
        this.fishLine.lineStyle(1.5, 0xffffff, 0.85).beginPath();
        this.fishLine.moveTo(me.rx + 14, me.ry - 34);
        this.fishLine.lineTo(spot.x + wob, spot.y);
        this.fishLine.strokePath();
        this.fishLine.fillStyle(f.phase === 'bite' ? 0xff5252 : 0xffffff, 1).fillCircle(spot.x + wob, spot.y, f.phase === 'bite' ? 5 : 3);
      }
    }
    this.updateLighting();
    const cold = state.me?.climate === Biome.COLD;
    if (cold !== this.snow.emitting) {
      if (cold) this.snow.start();
      else this.snow.stop();
    }
    this.sendInput();
    this.updateGhost();
  }

  updateTraveler() {
    const t = state.traveler;
    if (!t) {
      this.travelerGfx?.destroy();
      this.travelerGfx = null;
      return;
    }
    if (!this.travelerGfx) {
      const c = this.add.container(t.x, t.y);
      const img = this.add.image(0, 0, 'char_traveler').setOrigin(0.5, 0.96);
      const src = img.texture.getSourceImage() as HTMLImageElement;
      img.setScale(58 / (src.height || 256));
      const lbl = this.add.text(0, -66, '떠돌이 상인', { fontFamily: TEXT_FONT, fontSize: '12px', color: '#ffe0b2', stroke: '#111', strokeThickness: 3 }).setOrigin(0.5, 1);
      c.add([this.add.ellipse(0, 2, 30, 10, 0, 0.25), img, lbl]);
      c.setDepth(t.y);
      this.travelerGfx = c;
    }
    this.travelerGfx.setPosition(t.x, t.y);
  }

  sendInput() {
    const now = performance.now();
    const c = controls.read();
    const typing = !!document.querySelector('.chat-input-wrap.open');
    const key = [c.mx.toFixed(2), c.my.toFixed(2), c.run, c.ax.toFixed(2), c.ay.toFixed(2), c.fire].join('|');
    if (key !== this.lastInputKey || now - this.lastInputSent > 250) {
      if (now - this.lastInputSent < 45 && key !== this.lastInputKey && !c.fire) return;
      this.lastInputKey = key;
      this.lastInputSent = now;
      this.conn.send({ t: 'in', mx: typing ? 0 : c.mx, my: typing ? 0 : c.my, run: c.run, ax: c.ax, ay: c.ay, fire: typing ? false : c.fire });
    }
  }

  // ---------------------------------------------------------------- placement ghost
  placing: { slot: number; kind: string; rot: number } | null = null;

  startPlacing(slot: number, kind: string) {
    this.placing = { slot, kind, rot: 0 };
  }
  stopPlacing() {
    this.placing = null;
    this.ghost?.destroy();
    this.ghost = null;
  }
  ghostPos(): { x: number; y: number } {
    const me = state.myEnt();
    const face = ((me?.snap.f ?? 0) / 100) || Math.PI / 2;
    const d = this.placing?.kind === 'tent' ? 70 : 48;
    return { x: Math.round(this.myX + Math.cos(face) * d), y: Math.round(this.myY + Math.sin(face) * d) };
  }
  updateGhost() {
    if (!this.placing) return;
    const { kind, rot } = this.placing;
    const fenceLike = ['fence', 'fence_mint', 'fence_blush', 'stone_wall', 'gate', 'lock_door', 'shooting_plate'].includes(kind);
    const key = kind === 'tent' ? 'tent' : fenceLike ? kind + (rot ? '_v' : '_h') : this.textures.exists(kind) ? kind : 'furn_' + kind;
    if (!this.ghost || this.ghost.texture.key !== key) {
      this.ghost?.destroy();
      this.ghost = this.add.image(0, 0, this.textures.exists(key) ? key : 'icon_' + kind).setAlpha(0.6).setDepth(1e6).setOrigin(0.5, 0.8);
    }
    const p = this.ghostPos();
    // snap fences to the tile grid so they line up
    const gx = fenceLike ? Math.round(p.x / 32) * 32 + (rot ? 0 : 16) : p.x;
    const gy = fenceLike ? Math.round(p.y / 32) * 32 + (rot ? 16 : 0) : p.y;
    this.ghost.setPosition(gx, gy);
    const t = state.map.tiles[Math.floor(gy / TILE) * state.map.w + Math.floor(gx / TILE)];
    this.ghost.setTint(isWaterTile(t) || t === T.CLIFF || t === T.WALL ? 0xff5252 : 0xffffff);
  }
  ghostTarget(): { x: number; y: number } {
    return this.ghost ? { x: this.ghost.x, y: this.ghost.y } : this.ghostPos();
  }
}

// ---------------------------------------------------------------- helpers
const EMOTES: Record<string, string> = { wave: '👋', dance: '💃', sit: '🪑', cheer: '🎉', heart: '❤️', angry: '💢', laugh: '😂', sad: '😢' };

let chunkIndex: Map<string, { id: number; kind: string; x: number; y: number }[]> | null = null;
function nodesInChunk(cx: number, cy: number) {
  if (!chunkIndex) {
    chunkIndex = new Map();
    for (const n of state.map.nodes) {
      const k = Math.floor(n.x / CHUNK) + ',' + Math.floor(n.y / CHUNK);
      if (!chunkIndex.has(k)) chunkIndex.set(k, []);
      chunkIndex.get(k)!.push(n);
    }
  }
  return chunkIndex.get(cx + ',' + cy) ?? [];
}

export function resetChunkIndex() {
  chunkIndex = null;
}

function plantNode(seed: string): string {
  return ITEMS[seed]?.cat === 'berry' ? 'bush_' + seed : 'plant_' + seed;
}

function ripe(pl: { plantedAt: number; grow: number }): boolean {
  return state.serverTime - pl.plantedAt >= pl.grow;
}

function structKey(s: Struct): string {
  const plots = s.plots?.map((p) => (p ? p.seed + (ripe(p) ? 'R' : 'G') : '-')).join(',') ?? '';
  const h = s.house;
  return [s.kind, s.rot, s.color, s.text, s.powered, s.turret && s.turret.disabledUntil > state.serverTime, h?.stage, h?.color, h?.broken, h?.darkFloor, h?.floors, h?.windmill, h?.solar, plots, s.ownerName].join('|');
}

export { PLAYER_RADIUS };

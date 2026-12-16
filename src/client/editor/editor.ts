// The map editor's screen (phones, held sideways): the island (or the cave
// below it) seen from above, one finger for the tool and two to move, zoom and
// turn the view. Tools down the left, undo / problems / walk about / send down
// the right, beside them moving, zooming, the map to jump with and the way
// between the island and the cave; the chosen tool's options along the bottom.

import { SURFACE_H, TILE } from '../../shared/constants';
import { ITEMS } from '../../shared/data/items';
import { defaultTable, editableTile, patchSize, walkable, type EditorPick, type MapPatch } from '../../shared/world/mapedit';
import { Biome, NODE_KINDS, T, isWaterTile } from '../../shared/world/mapgen';
import type { LocalConnection } from '../net';
import { state } from '../state';
import type { World3D } from '../three/world3d';
import { art, clear, closePopup, confirmBox, h, popup, toast } from '../ui/core';
import { forgetMapImage, mapImage } from '../ui/panels';
import { canSend, patchCounts, sendEdits } from './send';
import { EditSession, clearLocalEdits, saveLocalEdits } from './session';

type Tool = 'height' | 'ramp' | 'paint' | 'prop' | 'pick' | 'fish' | 'erase';

const TOOLS: [Tool, string][] = [
  ['height', '높이'],
  ['ramp', '경사로'],
  ['paint', '칠하기'],
  ['prop', '소품'],
  ['pick', '고르기'],
  ['fish', '낚시터'],
  ['erase', '지우기'],
];

const HINTS: Record<Tool, string> = {
  height: '문지른 땅이 한 칸씩 올라가요',
  ramp: '높이가 한 칸 다른 가장자리나 그 아래를 누르면 3칸 경사로가 생겨요',
  paint: '문지른 땅을 칠해요',
  prop: '누른 곳에 놓여요 · 누른 채 끌면 자리를 맞출 수 있어요',
  pick: '소품을 눌러 고르고, 끌어서 옮겨요',
  fish: '물 위를 누르면 낚시터가 생겨요',
  erase: '문지른 곳의 소품과 낚시터가 지워져요',
};

const PAINTS: [T, string, string][] = [
  [T.GRASS, '풀', '#88be4f'],
  [T.FOREST, '숲', '#609b3d'],
  [T.AUTUMN, '단풍', '#d9994c'],
  [T.SNOW, '눈', '#eef4f8'],
  [T.SAND, '모래', '#ead6a0'],
  [T.ROCK, '바위', '#a39e91'],
  [T.ROAD, '흙길', '#c6a675'],
  [T.PLANK, '판자', '#946130'],
  [T.CONCRETE, '콘크리트', '#9ca6ac'],
  [T.ICE, '얼음', '#d2ebf7'],
  [T.SWAMP, '늪', '#6f8049'],
  [T.SWAMP_WATER, '늪물', '#536e4a'],
  [T.ASH, '화산재', '#5f5853'],
  [T.LAVA, '용암', '#ff7a1a'],
  [T.WATER, '물', '#3c93d2'],
  [T.DEEP, '깊은 물', '#1f5683'],
];

/** In the cave: the rock wall (painting it fills a way in) and the floors (painting them on rock digs it out). */
const CAVE_PAINTS: [T, string, string][] = [
  [T.CAVE, '동굴 바닥', '#4d443a'],
  [T.CLIFF, '바위벽', '#5e5851'],
  [T.ROCK, '바위', '#a39e91'],
  [T.SAND, '모래', '#ead6a0'],
  [T.ROAD, '흙길', '#c6a675'],
  [T.PLANK, '판자', '#946130'],
  [T.CONCRETE, '콘크리트', '#9ca6ac'],
  [T.WATER, '물', '#3c93d2'],
];

const PROP_GROUPS: [string, string[]][] = [
  ['나무', ['oak', 'pine', 'snowpine', 'juniper', 'appletree', 'autumntree', 'deadtree', 'old_tree']],
  ['바위·광맥', ['rock', 'ore', 'titanium', 'frost_crystal', 'sulfur', 'obsidian', 'pearl_oyster']],
  ['덤불·꽃', Object.keys(NODE_KINDS).filter((k) => k.startsWith('bush_') || k.startsWith('plant_'))],
  ['장식', ['deco_bench', 'deco_picnic', 'deco_lamp', 'deco_crate', 'deco_barrel', 'deco_pallet', 'deco_flatrock', 'deco_stump', 'deco_logbench', 'deco_fishrack', 'deco_hut', 'deco_reed', 'deco_lily']],
];

const TABLES: [string, string][] = [
  ['', '자동'],
  ['lake', '호수'],
  ['lake_heart', '호수 한가운데'],
  ['coast', '연안'],
  ['deep', '먼 바다'],
  ['cold', '찬 바다'],
  ['warm', '따뜻한 바다'],
  ['swamp', '늪'],
  ['cave', '동굴'],
];

function propName(kind: string): string {
  const k = NODE_KINDS[kind];
  if (!k) return kind;
  if (kind.startsWith('bush_') || kind.startsWith('plant_')) return ITEMS[k.item ?? '']?.name ?? k.name;
  return k.name;
}

const VIEW_KEY = 'nordvik-map-edit-view';

export interface EditorStart {
  /** the edits the map was opened with */
  base: MapPatch | null;
  /** how many of them found nothing to change */
  missed: number;
  /** official: the official edits; draft: this browser's copy; rebased: the
   * official edits with what was changed on the copy since it was sent on top */
  from: EditorPick['from'];
  /** this browser had a copy when the editor opened */
  hadCopy: boolean;
  /** what the copy kept from now on builds on (undefined: not known) */
  draftBase: MapPatch | null | undefined;
}

export function openEditor(view: World3D, conn: LocalConnection, ui: HTMLElement, start: EditorStart) {
  const map = state.map;
  const seed = map.seed;
  const session = new EditSession(map, conn.world, start.base, view);
  conn.paused = true;
  document.body.classList.add('editing');

  // where to look first: where the editor was last time, or my character
  let look: { x: number; z: number; dist: number; yaw: number } | null = null;
  try {
    look = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
  } catch {
    look = null;
  }
  const me = state.myEnt();
  view.setEditMode(true, look?.x ?? (me ? me.rx / TILE : map.w / 2), look?.z ?? (me ? me.ry / TILE : SURFACE_H / 2));
  if (look) {
    view.editZoom(view.editDist / look.dist);
    view.camYaw = look.yaw;
  }

  // ---------------------------------------------------------------- state of the screen
  let tool: Tool = 'height';
  let lift: 'up' | 'down' | 'flat' = 'up';
  let size = 3;
  let paint: T = T.GRASS;
  let group = 0;
  let kind = 'oak';
  let table = '';
  let picked: number | null = null;
  let showProblems = false;
  let problemTiles: number[] = [];
  let problemAt = 0;
  let checking = false;
  /** the ground coloured by its level (with the height and ramp tools) */
  let levelTint = false;
  let saved = session.version;
  /** what the copy kept on this phone builds on: the official edits it opened with, or what was last sent */
  let draftBase = start.draftBase;
  let counts = patchCounts(start.base ?? { v: 1, cells: [] });

  // ---------------------------------------------------------------- the screen
  const root = h('div', { class: 'ed' });
  const surface = h('div', { class: 'ed-touch' });
  const tools = h('div', { class: 'ed-tools' });
  const side = h('div', { class: 'ed-side' });
  const status = h('div', { class: 'ed-status' });
  const hint = h('div', { class: 'ed-hint' });
  const top = h('div', { class: 'ed-top' }, status, hint);
  const opts = h('div', { class: 'ed-opts' });
  const nav = h('div', { class: 'ed-nav' });
  root.append(surface, top, tools, side, nav, opts);
  const backBtn = h('button', { class: 'ed-back', onclick: () => backToEdit() }, '✎ 편집으로 돌아가기');
  backBtn.hidden = true;
  ui.append(root, backBtn);

  const toolBtns = new Map<Tool, HTMLButtonElement>();
  for (const [t, label] of TOOLS) {
    const b = h('button', { class: 'ed-b', onclick: () => setTool(t) }, label);
    toolBtns.set(t, b);
    tools.append(b);
  }
  const undoBtn = h('button', { class: 'ed-b', onclick: () => undo(false) }, '↶ 되돌리기');
  const redoBtn = h('button', { class: 'ed-b', onclick: () => undo(true) }, '↷ 다시');
  const probBtn = h('button', { class: 'ed-b', onclick: () => toggleProblems() }, '문제 보기');
  side.append(
    h('button', { class: 'ed-b ghost', onclick: () => exit() }, '나가기'),
    undoBtn,
    redoBtn,
    probBtn,
    h('button', { class: 'ed-b', onclick: () => walk() }, '걸어보기'),
    h('button', { class: 'ed-b gold', onclick: () => send() }, '보내기'),
    h('button', { class: 'ed-b ghost', onclick: () => more() }, '더보기'),
  );

  const moveBtn = h('button', { class: 'ed-n', onclick: () => setPan(!panMode) }, art('ui_hand'), h('span', null, '이동'));
  const layerBtn = h('button', { class: 'ed-n', onclick: () => switchLayer() });
  nav.append(
    moveBtn,
    h('button', { class: 'ed-n big', onclick: () => zoomBy(1.35), 'aria-label': '확대' }, '＋'),
    h('button', { class: 'ed-n big', onclick: () => zoomBy(1 / 1.35), 'aria-label': '축소' }, '−'),
    h('button', { class: 'ed-n', onclick: () => openJump() }, art('ui_map'), h('span', null, '지도')),
    layerBtn,
  );

  const chip = (label: string, on: boolean, click: () => void, extra = '') => h('button', { class: 'ed-c' + (on ? ' on' : '') + extra, onclick: click }, label);
  const sizes = () => [h('span', { class: 'ed-sep' }), ...[1, 3, 5].map((n) => chip(`${n}칸`, size === n, () => ((size = n), drawOpts())))];

  function drawOpts() {
    clear(opts);
    if (tool === 'height') {
      opts.append(chip('▲ 올리기', lift === 'up', () => ((lift = 'up'), drawOpts())), chip('▼ 내리기', lift === 'down', () => ((lift = 'down'), drawOpts())), chip('＝ 같은 높이', lift === 'flat', () => ((lift = 'flat'), drawOpts())), ...sizes(), h('span', { class: 'ed-sep' }), tintChip());
      const cave = view.editCave;
      hint.textContent =
        lift === 'up'
          ? cave ? '문지른 바닥이 한 칸씩 올라가요 (벽 높이에 닿으면 바위벽)' : HINTS.height
          : lift === 'down'
            ? cave ? '바위벽을 문지르면 바닥까지 파여서 길이 나요 · 바닥은 한 칸씩 내려가요' : '문지른 땅이 한 칸씩 내려가요 (바닷가는 물이 돼요)'
            : '처음 누른 곳의 높이로 맞춰요';
    } else if (tool === 'paint') {
      for (const [t, label, color] of paints()) {
        const c = chip(label, paint === t, () => ((paint = t), drawOpts()), ' sw');
        c.prepend(h('i', { style: `background:${color}` }));
        opts.append(c);
      }
      opts.append(...sizes());
      hint.textContent = view.editCave ? '문지른 곳을 칠해요 · 바위벽에 바닥을 칠하면 파여요' : HINTS.paint;
    } else if (tool === 'prop') {
      PROP_GROUPS.forEach(([name], k) => opts.append(chip(name, group === k, () => ((group = k), (kind = PROP_GROUPS[k][1][0]), drawOpts()), ' tab')));
      opts.append(h('span', { class: 'ed-sep' }));
      for (const k of PROP_GROUPS[group][1]) opts.append(chip(propName(k), kind === k, () => ((kind = k), drawOpts())));
      hint.textContent = HINTS.prop;
    } else if (tool === 'pick') {
      const n = picked ? map.nodes[picked - 1] : null;
      if (n) {
        opts.append(
          h('span', { class: 'ed-label' }, propName(n.kind)),
          chip('↺ 45°', false, () => turn(-1)),
          chip('↻ 45°', false, () => turn(1)),
          chip('지우기', false, () => removePicked(), ' bad'),
          chip('고르기 끝', false, () => pick(null)),
        );
      }
      hint.textContent = HINTS.pick;
    } else if (tool === 'fish') {
      for (const [id, label] of TABLES) opts.append(chip(label, table === id, () => ((table = id), drawOpts())));
      hint.textContent = HINTS.fish;
    } else if (tool === 'erase') {
      opts.append(...sizes().slice(1));
      hint.textContent = HINTS.erase;
    } else if (tool === 'ramp') {
      opts.append(tintChip());
      hint.textContent = HINTS.ramp;
    } else hint.textContent = HINTS[tool];
    opts.hidden = !opts.childElementCount;
    if (panMode) hint.textContent = '이동 모드: 한 손가락으로 끌어 화면을 옮겨요 · ✋를 다시 누르면 도구로 돌아가요';
    else hint.textContent += ' · 두 손가락: 이동·확대·회전';
  }

  const paints = () => (view.editCave ? CAVE_PAINTS : PAINTS);

  // ---------------------------------------------------------------- moving round
  let panMode = false;
  function setPan(on: boolean) {
    session.end();
    panMode = on;
    moveBtn.classList.toggle('on', on);
    drawOpts();
  }

  function zoomBy(f: number) {
    view.editZoom(f);
    saveView();
    drawLevels();
  }

  /** The view moved somewhere else (or to the other layer): what is drawn over it follows. */
  function moved() {
    saveView();
    layerBtn.replaceChildren(...(view.editCave ? [art('ui_sun'), h('span', null, '지상')] : [art('ui_cave'), h('span', null, '동굴')]));
    if (!paints().some(([t]) => t === paint)) paint = paints()[0][0];
    drawOpts();
    fishAt = { x: -1e9, z: -1e9 };
    drawFish();
    drawLevels(true);
  }

  /** Between the island and the cave below it: to the cave's mouth or to its way out. */
  function switchLayer() {
    session.end();
    const c = map.caves[0];
    if (!c) return toast('이 지도에는 동굴이 없어요', 'bad');
    const down = !view.editCave;
    const to = down ? c.inStand : c.outStand;
    view.editGo(to.x / TILE, to.y / TILE);
    moved();
    toast(down ? '동굴 안이에요. 천장을 걷어 내고 위에서 내려다봐요' : '섬으로 올라왔어요');
  }

  /** The cave's rock and floor, in tiles (with a little round them). */
  let caveBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  function caveArea() {
    if (caveBox) return caveBox;
    let x0 = map.w;
    let x1 = 0;
    let y0 = map.h;
    let y1 = 0;
    for (let y = SURFACE_H; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const t = map.tiles[y * map.w + x];
      if (t !== T.CAVE && !(t === T.WATER && map.biome[y * map.w + x] === Biome.CAVE)) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < x0) return { x0: 0, y0: SURFACE_H, x1: map.w, y1: map.h };
    caveBox = { x0: Math.max(0, x0 - 6), y0: Math.max(0, y0 - 6), x1: Math.min(map.w, x1 + 7), y1: Math.min(map.h, y1 + 7) };
    return caveBox;
  }

  /** The whole island (or cave) to tap where to look. */
  function openJump() {
    session.end();
    const cave = view.editCave;
    const b = cave ? caveArea() : { x0: 0, y0: 0, x1: map.w, y1: Math.min(map.h, SURFACE_H) };
    const W = b.x1 - b.x0;
    const H = b.y1 - b.y0;
    const sc = Math.min((window.innerWidth - 60) / W, (window.innerHeight - 74) / H);
    const cw = Math.round(W * sc);
    const ch = Math.round(H * sc);
    const cv = h('canvas', { class: 'ed-jump-map' }) as HTMLCanvasElement;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(ch * dpr);
    cv.style.width = cw + 'px';
    cv.style.height = ch + 'px';
    const close = () => wrap.remove();
    const wrap = h(
      'div',
      { class: 'ed-jump', onclick: (e: Event) => e.target === wrap && close() },
      h(
        'div',
        { class: 'ed-jump-card' },
        h('div', { class: 'ed-jump-head' }, h('b', null, cave ? '동굴 지도' : '섬 지도'), h('span', null, '갈 곳을 누르세요'), h('button', { class: 'ed-c', onclick: close }, '닫기')),
        cv,
      ),
    );
    root.append(wrap);
    // the map as it is now (with the edits)
    forgetMapImage();
    const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = cave;
    g.drawImage(mapImage(), b.x0, b.y0, W, H, 0, 0, cv.width, cv.height);
    const k = cv.width / W;
    const mark = (x: number, y: number, color: string, label: string) => {
      const X = (x - b.x0) * k;
      const Y = (y - b.y0) * k;
      g.fillStyle = color;
      g.strokeStyle = '#fff';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(X, Y, 5 * dpr, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (!label) return;
      g.font = `bold ${11 * dpr}px sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = 3 * dpr;
      g.strokeStyle = 'rgba(0,0,0,.65)';
      g.strokeText(label, X, Y - 9 * dpr);
      g.fillStyle = '#fff';
      g.fillText(label, X, Y - 9 * dpr);
    };
    for (const c of map.caves) {
      const at = cave ? c.in : c.out;
      mark(at.x / TILE, at.y / TILE, '#7a5c3e', cave ? '출구' : '동굴 입구');
    }
    // where the view is now
    const f = view.editFocus;
    const X = (f.x - b.x0) * k;
    const Y = (f.y - b.y0) * k;
    const r = Math.max(6 * dpr, view.editDist * 0.9 * k);
    g.strokeStyle = '#f39c3d';
    g.lineWidth = 3 * dpr;
    g.strokeRect(X - r * 1.6, Y - r, r * 3.2, r * 2);
    mark(f.x, f.y, '#f39c3d', '');
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const rc = cv.getBoundingClientRect();
      const x = b.x0 + ((e.clientX - rc.left) / rc.width) * W;
      const z = b.y0 + ((e.clientY - rc.top) / rc.height) * H;
      close();
      view.editGo(Math.max(0, Math.min(map.w, x)), Math.max(b.y0, Math.min(b.y1 - 0.01, z)));
      moved();
    });
  }

  function tintChip() {
    return chip('높이 색', levelTint, () => {
      levelTint = !levelTint;
      drawOpts();
      drawLevels(true);
      if (levelTint) toast('파랑 0층 · 초록 1층 · 노랑 2층 · 주황 3층 · 분홍 4층');
    });
  }

  // ---------------------------------------------------------------- levels, coloured
  const LEVEL_COLORS = [0x3b7dd8, 0x46b450, 0xe6d23c, 0xf08c28, 0xdc3c8c, 0x8a2be2, 0x222222, 0x222222];
  let levelsAt = { x: -1e9, z: -1e9, v: -1 };
  function drawLevels(force = false) {
    const on = levelTint && (tool === 'height' || tool === 'ramp') && !root.hidden;
    if (!on) {
      if (levelsAt.v !== -2) view.editTiles('levels', [], 0);
      levelsAt = { x: -1e9, z: -1e9, v: -2 };
      return;
    }
    const f = view.editFocus;
    if (!force && levelsAt.v === session.version && Math.hypot(f.x - levelsAt.x, f.y - levelsAt.z) < 5) return;
    levelsAt = { x: f.x, z: f.y, v: session.version };
    const R = Math.round(Math.max(18, Math.min(60, view.editDist * 1.3)));
    const tiles: number[] = [];
    const colors: number[] = [];
    const [z0, z1] = view.editRows();
    for (let y = Math.max(z0, Math.floor(f.y) - R); y <= Math.min(z1 - 1, Math.floor(f.y) + R); y++) {
      for (let x = Math.max(0, Math.floor(f.x) - R); x <= Math.min(map.w - 1, Math.floor(f.x) + R); x++) {
        const i = y * map.w + x;
        if (isWaterTile(map.tiles[i])) continue;
        tiles.push(i);
        colors.push(LEVEL_COLORS[map.elev[i]] ?? 0x222222);
      }
    }
    view.editTiles('levels', tiles, colors, 0.42);
  }

  function setTool(t: Tool) {
    session.end();
    tool = t;
    panMode = false;
    moveBtn.classList.remove('on');
    for (const [k, b] of toolBtns) b.classList.toggle('on', k === t);
    if (t !== 'pick') pick(null);
    drawOpts();
    drawFish();
    drawLevels(true);
  }

  function drawStatus() {
    const c = counts;
    const bits = [`고친 칸 ${c.cells.toLocaleString('ko-KR')}`, `소품 +${c.added} −${c.gone} ↔${c.moved}`, `낚시터 +${c.fishAdded} −${c.fishGone}`];
    clear(status);
    status.append(h('span', null, bits.join(' · ')), h('span', { class: 'ed-saved' + (saved === session.version ? '' : ' wait') }, saved === session.version ? '저장됨' : '저장 중…'));
    if (showProblems) {
      const n = problemTiles.length;
      status.append(n ? h('button', { class: 'ed-c bad', onclick: () => nextProblem() }, `문제 ${n}칸 ▶`) : h('span', { class: 'ed-ok' }, '문제 없음'));
    }
    undoBtn.disabled = !session.canUndo;
    redoBtn.disabled = !session.canRedo;
    probBtn.classList.toggle('on', showProblems);
  }

  // ---------------------------------------------------------------- after a change
  let saveT = 0;
  let probT = 0;
  function changed() {
    drawStatus();
    clearTimeout(saveT);
    saveT = window.setTimeout(saveNow, 1200);
    if (showProblems) {
      clearTimeout(probT);
      probT = window.setTimeout(checkProblems, 500);
    }
    drawFish();
    drawLevels();
    if (picked && map.nodes[picked - 1]?.kind === 'gone') pick(null);
    else if (picked) showRing();
  }

  function saveNow() {
    clearTimeout(saveT);
    if (saved === session.version) return;
    const p = session.patch();
    counts = patchCounts(p);
    if (!saveLocalEdits(seed, p, draftBase)) toast('이 기기에 저장하지 못했어요 (저장 공간)', 'bad');
    saved = session.version;
    drawStatus();
  }

  function saveView() {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ x: view.editFocus.x, z: view.editFocus.y, dist: view.editDist, yaw: view.camYaw }));
    } catch {
      /* storage unavailable */
    }
  }

  // ---------------------------------------------------------------- problems
  function checkProblems() {
    const p = session.problems();
    problemTiles = [...p.thin, ...p.ramps, ...p.trapped];
    const colors = [...p.thin.map(() => 0xff0a2a), ...p.ramps.map(() => 0xffe600), ...p.trapped.map(() => 0xb000ff)];
    const cap = 6000;
    view.editTiles('problems', problemTiles.slice(0, cap), colors.slice(0, cap), 0.8, 7);
    if (checking) {
      checking = false;
      drawOpts();
    }
    drawStatus();
  }

  function toggleProblems() {
    showProblems = !showProblems;
    if (showProblems) {
      checking = true;
      hint.textContent = '검사하는 중…';
      setTimeout(checkProblems, 30);
      toast('빨강: 너무 좁은 땅 · 노랑: 이어지지 않는 경사로 · 보라: 나갈 길이 없는 곳');
    } else {
      problemTiles = [];
      view.editTiles('problems', [], 0);
      drawOpts();
    }
    drawStatus();
  }

  function nextProblem() {
    const n = problemTiles.length;
    if (!n) return;
    // the next marked tile some way from where the view is, so each tap shows another place
    const f = view.editFocus;
    let k = (problemAt + 1) % n;
    for (let s = 1; s <= n; s++) {
      const j = (problemAt + s) % n;
      const i = problemTiles[j];
      if (Math.abs((i % map.w) + 0.5 - f.x) + Math.abs(Math.floor(i / map.w) + 0.5 - f.y) > 10) {
        k = j;
        break;
      }
    }
    problemAt = k;
    const i = problemTiles[k];
    view.editFocus.set((i % map.w) + 0.5, Math.floor(i / map.w) + 0.5);
    saveView();
  }

  // ---------------------------------------------------------------- fishing spots, shown from above
  let fishAt = { x: -1e9, z: -1e9 };
  function drawFish(force = false) {
    const f = view.editFocus;
    if (!force && Math.hypot(f.x - fishAt.x, f.y - fishAt.z) < 6) return;
    fishAt = { x: f.x, z: f.y };
    const R = Math.max(40, view.editDist * 1.6) * TILE;
    const tiles: number[] = [];
    for (const s of map.fishSpots) {
      if (Math.abs(s.x - f.x * TILE) > R || Math.abs(s.y - f.y * TILE) > R) continue;
      tiles.push(Math.floor(s.y / TILE) * map.w + Math.floor(s.x / TILE));
    }
    view.editTiles('fish', tiles, 0x2fd6ff, 0.6);
  }
  const fishTimer = window.setInterval(() => {
    if (root.hidden) return;
    drawFish();
    drawLevels();
  }, 400);

  // ---------------------------------------------------------------- picking a prop
  function showRing() {
    const n = picked ? map.nodes[picked - 1] : null;
    if (!n || n.kind === 'gone') return view.editRing(null);
    // (round a hut, a rack or a log: its corners)
    const k = NODE_KINDS[n.kind];
    const r = k?.box ? Math.hypot(k.box[0], k.box[1]) : k?.radius ?? 10;
    view.editRing(n.x, n.y, Math.max(0.85, r / TILE + 0.45));
  }
  function pick(id: number | null) {
    picked = id;
    showRing();
    if (tool === 'pick') drawOpts();
  }
  function turn(dir: number) {
    if (!picked) return;
    session.begin();
    session.turnProp(picked, view.editYaw(picked) + (dir * Math.PI) / 4);
    session.end();
    changed();
  }
  function removePicked() {
    if (!picked) return;
    session.begin();
    session.removeProp(picked);
    session.end();
    pick(null);
    changed();
  }

  // ---------------------------------------------------------------- the tools at work
  /** how many tiles one screen pixel spans at the camera's spot */
  const tilesPerPx = () => (2 * view.editDist * Math.tan((view.camera.fov * Math.PI) / 360)) / Math.max(1, view.renderer.domElement.clientHeight);
  let last: { x: number; z: number } | null = null;
  let flatLevel = 0;
  let drag: { id: number; dx: number; dy: number } | null = null;

  function brushAt(x: number, z: number) {
    return session.brush(Math.floor(x), Math.floor(z), tool === 'erase' ? 1 : size);
  }

  /** Apply the tool along the way from the last point to (x,z), a tile at a time. */
  function stroke(x: number, z: number) {
    const from = last ?? { x, z };
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, z - from.z) / 0.5));
    for (let k = 1; k <= steps; k++) {
      const px = from.x + ((x - from.x) * k) / steps;
      const pz = from.z + ((z - from.z) * k) / steps;
      const tiles = brushAt(px, pz);
      if (tool === 'height') {
        if (lift === 'flat') session.flatten(tiles, flatLevel);
        else session.lift(tiles, lift === 'up');
      } else if (tool === 'paint') session.paint(tiles, paint);
      else if (tool === 'erase') {
        const r = ((size - 1) / 2 + 0.6) * TILE;
        for (const n of session.propsNear(px * TILE, pz * TILE, r)) session.removeProp(n.id);
        for (const f of session.spotsNear(px * TILE, pz * TILE, r)) session.removeSpot(f);
      }
    }
    last = { x, z };
    if (tool !== 'prop' && tool !== 'pick' && tool !== 'fish' && tool !== 'ramp') {
      const r = tool === 'erase' ? (size - 1) / 2 : (size - 1) >> 1;
      view.editTiles('brush', session.brush(Math.floor(x), Math.floor(z), 2 * Math.ceil(r) + 1), 0xffffff, 0.35, 8);
    }
  }

  function toolDown(sx: number, sy: number) {
    const p = view.editPick(sx, sy);
    if (!p) return;
    last = null;
    session.begin();
    const px = p.x * TILE;
    const py = p.z * TILE;
    if (tool === 'height' || tool === 'paint' || tool === 'erase') {
      flatLevel = session.levelAt(Math.floor(p.x), Math.floor(p.z));
      stroke(p.x, p.z);
    } else if (tool === 'ramp') {
      if (!session.ramp(Math.floor(p.x), Math.floor(p.z))) toast('여기엔 경사로를 놓을 수 없어요. 높이가 한 칸 다른 가장자리를 눌러 주세요', 'bad');
    } else if (tool === 'prop') {
      const id = session.addProp(kind, px, py);
      if (!id) toast(isWaterTile(map.tiles[Math.floor(p.z) * map.w + Math.floor(p.x)]) ? '물 위에는 놓을 수 없어요' : '여기엔 놓을 수 없어요', 'bad');
      else {
        drag = { id, dx: 0, dy: 0 };
        picked = id;
        showRing();
      }
    } else if (tool === 'pick') {
      const r = Math.max(0.7, 26 * tilesPerPx()) * TILE;
      const hold = picked ? map.nodes[picked - 1] : null;
      const near = hold && hold.kind !== 'gone' && Math.hypot(hold.x - px, hold.y - py) <= r ? hold : session.propAt(px, py, r);
      pick(near?.id ?? null);
      if (near) drag = { id: near.id, dx: near.x - px, dy: near.y - py };
    } else if (tool === 'fish') {
      const r = 0.9 * TILE;
      if (session.spotsNear(px, py, r).length) toast('여기엔 이미 낚시터가 있어요 (지우기로 지울 수 있어요)');
      else if (!session.addSpot(px, py, table || defaultTable(map, px, py))) toast('낚시터는 물 위에만 놓을 수 있어요', 'bad');
    }
  }

  function toolMove(sx: number, sy: number) {
    const p = view.editPick(sx, sy);
    if (!p) return;
    if (tool === 'height' || tool === 'paint' || tool === 'erase') stroke(p.x, p.z);
    else if (drag) {
      session.moveProp(drag.id, p.x * TILE + drag.dx, p.z * TILE + drag.dy);
      showRing();
    }
  }

  function toolUp() {
    session.end();
    last = null;
    drag = null;
    view.editTiles('brush', [], 0);
    // (the prop just put down stays picked: 고르기 turns or moves it at once)
    changed();
    saveView();
  }

  // ---------------------------------------------------------------- fingers
  const pts = new Map<number, { x: number; y: number }>();
  let mode: 'idle' | 'wait' | 'tool' | 'cam' | 'pan' = 'idle';
  let first: { id: number; x: number; y: number } | null = null;
  let waitT = 0;
  let cam: { mx: number; my: number; d: number; a: number } | null = null;
  const camNow = () => {
    const [a, b] = [...pts.values()];
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const startTool = () => {
    if (mode !== 'wait' || !first) return;
    mode = 'tool';
    toolDown(first.x, first.y);
  };
  surface.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {
      /* not a pointer the browser tracks (made up by a script) */
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1 && panMode) {
      // moving the view with one finger
      mode = 'pan';
      first = { id: e.pointerId, x: e.clientX, y: e.clientY };
    } else if (pts.size === 1) {
      mode = 'wait';
      first = { id: e.pointerId, x: e.clientX, y: e.clientY };
      clearTimeout(waitT);
      // a moment's wait: a second finger coming down means moving the view, not the tool
      waitT = window.setTimeout(startTool, 110);
    } else if (pts.size === 2) {
      clearTimeout(waitT);
      if (mode === 'tool') toolUp();
      mode = 'cam';
      cam = camNow();
    }
  });
  surface.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (mode === 'wait' && first && Math.hypot(p.x - first.x, p.y - first.y) > 10) {
      clearTimeout(waitT);
      startTool();
    }
    if (mode === 'tool' && e.pointerId === first?.id) toolMove(p.x, p.y);
    else if (mode === 'pan' && first && e.pointerId === first.id) {
      view.editPan(p.x - first.x, p.y - first.y);
      first.x = p.x;
      first.y = p.y;
    } else if (mode === 'cam' && pts.size >= 2 && cam) {
      const c = camNow();
      view.editPan(c.mx - cam.mx, c.my - cam.my);
      if (cam.d > 30 && c.d > 30) view.editZoom(c.d / cam.d);
      let da = c.a - cam.a;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      view.editTurn(da);
      cam = c;
    }
  });
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    if (mode === 'wait') {
      clearTimeout(waitT);
      startTool();
    }
    if (mode === 'tool' && e.pointerId === first?.id) {
      toolUp();
      mode = 'idle';
    }
    if (pts.size === 0) {
      if (mode === 'cam' || mode === 'pan') saveView();
      mode = 'idle';
      cam = null;
    } else if (mode === 'cam' && pts.size >= 2) cam = camNow();
  };
  surface.addEventListener('pointerup', up);
  surface.addEventListener('pointercancel', up);
  surface.addEventListener('wheel', (e) => {
    e.preventDefault();
    view.editZoom(e.deltaY > 0 ? 1 / 1.12 : 1.12);
  }, { passive: false });

  // ---------------------------------------------------------------- the buttons on the right
  function undo(redo: boolean) {
    const ok = redo ? session.redo() : session.undo();
    if (!ok) return;
    changed();
  }

  function walk() {
    session.end();
    const p = conn.world.players.get(conn.playerId);
    if (!p) return;
    // the nearest ground to stand on, round the middle of the view
    const cx = Math.floor(view.editFocus.x);
    const cy = Math.floor(view.editFocus.y);
    let spot: { x: number; y: number } | null = null;
    for (let r = 0; r < 40 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) {
        for (let dx = -r; dx <= r && !spot; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (!editableTile(map, x, y)) continue;
          const i = y * map.w + x;
          if (walkable(map.tiles[i]) && !map.ramp[i]) spot = { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
        }
      }
    }
    if (!spot) return toast('가까이에 설 수 있는 땅이 없어요', 'bad');
    saveNow();
    saveView();
    p.x = spot.x;
    p.y = spot.y;
    p.vx = 0;
    p.vy = 0;
    p.fishing = null;
    p.riding = false;
    p.dirty = true;
    session.readyToWalk();
    forgetMapImage();
    conn.paused = false;
    view.setEditMode(false);
    document.body.classList.remove('editing');
    root.hidden = true;
    drawLevels();
    backBtn.hidden = false;
    toast('편집한 섬을 걸어 봐요. 위의 버튼으로 편집에 돌아가요');
  }

  function backToEdit() {
    conn.paused = true;
    const me = state.myEnt();
    view.setEditMode(true, me ? me.rx / TILE : view.editFocus.x, me ? me.ry / TILE : view.editFocus.y);
    document.body.classList.add('editing');
    root.hidden = false;
    backBtn.hidden = true;
    moved();
    showRing();
  }

  function send() {
    session.end();
    saveNow();
    const p = session.patch();
    if (!patchSize(p)) return toast('보낼 편집이 없어요');
    if (!canSend()) return toast('플레이 페이지(아티팩트)에서 열었을 때만 보낼 수 있어요. 편집본은 이 기기에 저장돼 있어요', 'bad');
    const c = patchCounts(p);
    confirmBox(`지금까지의 편집본을 Claude에게 보낼까요?\n고친 칸 ${c.cells.toLocaleString('ko-KR')} · 소품 +${c.added} −${c.gone} ↔${c.moved} · 낚시터 +${c.fishAdded} −${c.fishGone}`, () => {
      toast('보내는 중…');
      void sendEdits(seed, p).then((r) => {
        if (r.ok) {
          // the copy now builds on what was sent: once that is in the official
          // map, the editor opens the official map (with anything changed since)
          draftBase = p;
          saved = -1;
          saveNow();
          toast('보냈어요! Claude에게 "맵 편집 보냈어"라고 말해 주세요', 'good');
        } else toast(r.error, 'bad');
      });
    }, '보내기');
  }

  function exit() {
    session.end();
    saveNow();
    saveView();
    confirmBox('편집기를 닫고 처음 화면으로 갈까요? 고친 내용은 이 기기에 저장돼 있어요.', () => location.reload(), '닫기');
  }

  function more() {
    session.end();
    saveNow();
    popup(
      h(
        'div',
        { class: 'ed-more' },
        h('p', { class: 'confirm-text' }, '편집본은 이 기기에 저장되고, 다시 열면 이어서 고칠 수 있어요. 정식 맵에 넣으려면 보내기를 누른 뒤 Claude에게 알려 주세요.'),
        h(
          'div',
          { class: 'row end' },
          h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'),
          h(
            'button',
            {
              class: 'btn danger',
              onclick: () => {
                closePopup();
                confirmBox('이 기기의 편집본을 모두 지우고 정식 맵으로 되돌릴까요? 되돌릴 수 없어요.', () => {
                  clearTimeout(saveT);
                  saved = session.version;
                  clearLocalEdits();
                  sessionStorage.setItem('nordvik-open-editor', '1');
                  location.reload();
                }, '지우기');
              },
            },
            '내 편집본 지우기',
          ),
        ),
      ),
    );
  }

  // keep what is unsaved when the page goes away
  const onHide = () => {
    if (document.visibilityState === 'hidden') {
      saveNow();
      saveView();
    }
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', () => {
    saveNow();
    saveView();
    clearInterval(fishTimer);
  });

  setTool('height');
  moved();
  drawStatus();
  if (start.missed) toast(`편집 ${start.missed}개는 지금 지도와 맞지 않아 빠졌어요`, 'bad');
  toast(
    start.from === 'draft'
      ? '이 기기에 저장된 편집본을 열었어요'
      : start.from === 'rebased'
        ? '새 정식 맵에, 이 기기에서 보낸 뒤에 고친 것을 얹어 열었어요'
        : start.hadCopy
          ? '보낸 편집본이 정식 맵에 들어가 있어서 정식 맵으로 열었어요'
          : '맵 편집기: 한 손가락은 도구, 두 손가락은 이동·확대·회전',
  );
}

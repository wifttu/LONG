import '@fontsource/jua/korean-400.css';
import { ITEMS } from '../shared/data/items';
import '@fontsource/jua/latin-400.css';
import './styles.css';
import { DEFAULT_CONFIG, type ServerConfig } from '../shared/config';
import type { GameEvent } from '../shared/sim/types';
import { controls } from './controls';
import { ctx } from './ctx';
import { LocalConnection, WsConnection, clearLocalSave, loadLocalSave, playerId, type Connection, type ServerMsg } from './net';
import { unlockAudio } from './sound';
import { state } from './state';
import { confirmBox, h, iconArt, initPopups, toast } from './ui/core';
import { applyCss } from './settings';
import { loadBakedMap } from './mapload';
applyCss();
import { initHud } from './ui/hud';
import { World3D } from './three/world3d';

import { openStore } from './ui/storeui';
import { ownedItems } from './store';
import { FREE_SKINS, playerSkin } from '../shared/data/skins';
const PREF_KEY = 'nordvik-prefs';

interface Prefs {
  name: string;
  skin: string;
  server: string;
  pvp: boolean;
  hardcore: boolean;
  bots: number;
  day: number;
  fastEvents: boolean;
  tentDecay: boolean;
}

function loadPrefs(): Prefs {
  const def: Prefs = { name: '', skin: FREE_SKINS[0], server: defaultServer(), pvp: true, hardcore: false, bots: 6, day: 24, fastEvents: true, tentDecay: true };
  try {
    const p: Prefs = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
    // a character that has gone to the store falls back to the default one
    p.skin = playerSkin(p.skin);
    return p;
  } catch {
    return def;
  }
}
function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}
function defaultServer(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  // served by the game server itself: same host and port; vite dev server: port 8787
  if (location.port && location.port !== '5173') return `${proto}://${location.host}`;
  return `${proto}://${location.hostname || 'localhost'}:8787`;
}

// ---------------------------------------------------------------- menu
function showMenu() {
  const prefs = loadPrefs();
  const menu = document.getElementById('menu')!;
  menu.innerHTML = '';
  const saved = loadLocalSave();
  const nameInput = h('input', { class: 'input', maxlength: '14', placeholder: '연구원 이름', value: prefs.name }) as HTMLInputElement;
  const skinGrid = h('div', { class: 'skins' });
  const drawSkins = () => {
    skinGrid.innerHTML = '';
    for (const s of FREE_SKINS) skinGrid.append(h('button', { class: 'skin' + (prefs.skin === s ? ' on' : ''), onclick: () => { prefs.skin = s; drawSkins(); } }, h('img', { src: `assets/chars/${s}.webp`, alt: '' })));
  };
  drawSkins();
  const getName = () => nameInput.value.trim() || '연구원' + Math.floor(Math.random() * 900 + 100);

  const optRow = (label: string, el: HTMLElement) => h('label', { class: 'opt' }, h('span', null, label), el);
  const check = (key: keyof Prefs) => {
    const c = h('input', { type: 'checkbox', checked: !!prefs[key] }) as HTMLInputElement;
    c.addEventListener('change', () => ((prefs as unknown as Record<string, unknown>)[key] = c.checked));
    return c;
  };
  const num = (key: keyof Prefs, min: number, max: number) => {
    const c = h('input', { type: 'number', class: 'input tiny', min: String(min), max: String(max), value: String(prefs[key]) }) as HTMLInputElement;
    c.addEventListener('change', () => ((prefs as unknown as Record<string, unknown>)[key] = Math.max(min, Math.min(max, Number(c.value) || min))));
    return c;
  };
  const soloOpts = h(
    'div',
    { class: 'opts' },
    optRow('PVP (플레이어 공격 허용)', check('pvp')),
    optRow('하드코어 (사망 시 돈 30% 드롭)', check('hardcore')),
    optRow('텐트 소멸 (24시간 안에 집으로)', check('tentDecay')),
    optRow('이벤트 자주 (보급·헬기)', check('fastEvents')),
    optRow('봇 연구원 수', num('bots', 0, 16)),
    optRow('하루 길이(분)', num('day', 6, 120)),
  );
  const serverInput = h('input', { class: 'input', value: prefs.server, placeholder: 'ws://주소:8787' }) as HTMLInputElement;
  const pwInput = h('input', { class: 'input', type: 'password', placeholder: '서버 비밀번호 (없으면 비움)' }) as HTMLInputElement;

  const startSolo = async (fresh: boolean) => {
    prefs.name = getName();
    savePrefs(prefs);
    unlockAudio();
    let cfg: ServerConfig = {
      ...DEFAULT_CONFIG,
      PVP: prefs.pvp,
      Hardcore: prefs.hardcore,
      Bots: prefs.bots,
      DayLengthMinutes: prefs.day,
      TentDecay: prefs.tentDecay,
      ServerName: '나의 노르빅 섬',
      AirdropIntervalMinutes: prefs.fastEvents ? 12 : 30,
      HeliCrashIntervalMinutes: prefs.fastEvents ? 18 : 45,
      EventWarningMinutes: prefs.fastEvents ? 2 : 10,
    };
    let save;
    if (!fresh && saved) {
      cfg = saved.cfg;
      save = saved.save;
    } else clearLocalSave();
    // the islands come from the prebuilt map file when there is one (much quicker than making them)
    showLoading('섬 지도를 펼치는 중…');
    await loadBakedMap(cfg.Seed);
    const conn = new LocalConnection(cfg, save);
    startGame(conn);
    conn.join(prefs.name, prefs.skin, playerId(), ownedItems());
  };
  const startOnline = async () => {
    prefs.name = getName();
    prefs.server = serverInput.value.trim() || defaultServer();
    savePrefs(prefs);
    unlockAudio();
    showLoading('섬 지도를 펼치는 중…');
    await loadBakedMap(DEFAULT_CONFIG.Seed);
    const conn = new WsConnection(prefs.server, { name: prefs.name, skin: prefs.skin, pid: playerId(), password: pwInput.value, cos: ownedItems() });
    startGame(conn);
  };

  menu.append(
    h(
      'div',
      { class: 'menu-card' },
      h('div', { class: 'logo' }, h('div', { class: 'logo-sub' }, 'NORDVIK ISLAND'), h('h1', null, '노르빅 섬'), h('div', { class: 'logo-tag' }, '연구하고, 낚시하고, 집을 짓고, 살아남으세요')),
      h('div', { class: 'menu-sec' }, h('div', { class: 'sec-title' }, '내 연구원'), nameInput, skinGrid),
      h('div', { class: 'menu-sec' }, h('button', { class: 'btn big store-open', onclick: () => openStore() }, iconArt('amethyst', 'store-gem'), '상점 · 레어 모션')),
      h(
        'div',
        { class: 'menu-sec' },
        h('div', { class: 'sec-title' }, '혼자 하기 (봇과 함께)'),
        saved ? h('button', { class: 'btn big gold', onclick: () => startSolo(false) }, '▶ 이어하기') : null,
        h('button', { class: 'btn big', onclick: () => (saved ? confirmNew() : startSolo(true)) }, saved ? '새 섬에서 시작' : '▶ 새 섬에서 시작'),
        h('details', null, h('summary', null, '월드 설정'), soloOpts),
      ),
      h('div', { class: 'menu-sec' }, h('div', { class: 'sec-title' }, '멀티플레이'), serverInput, pwInput, h('button', { class: 'btn big ghost', onclick: startOnline }, '서버 접속')),
      h('div', { class: 'credit' }, '캐릭터 이미지: Higgsfield로 생성 · 게임 시스템: Longvinter에서 영감'),
    ),
  );
  // an in-game box: the browser's own confirm() is blocked inside the play-test page
  const confirmNew = () => confirmBox('저장된 섬이 지워집니다. 새로 시작할까요?', () => void startSolo(true), '새로 시작');
  initPopups(menu);
  menu.classList.add('open');
}

// ---------------------------------------------------------------- game boot
let world: World3D | null = null;

function startGame(conn: Connection) {
  ctx.conn = conn;
  const menu = document.getElementById('menu')!;
  menu.innerHTML = '<div class="loading">섬으로 가는 중…</div>';
  conn.onClose = (reason) => {
    toast(reason, 'bad');
    if (!state.ready) {
      setTimeout(() => showMenu(), 1500);
    }
  };
  conn.onMessage = (m: ServerMsg) => {
    switch (m.t) {
      case 'welcome':
        state.welcome(m as never);
        void boot();
        break;
      case 'snap':
        if (state.ready) state.snapshot(m as never);
        break;
      case 'ev':
        for (const ev of m.list as GameEvent[]) state.applyEvent(ev);
        break;
      case 'error':
        toast(String(m.text), 'bad');
        break;
    }
  };
}

async function boot() {
  const menu = document.getElementById('menu')!;
  menu.innerHTML = '<div class="loading">섬을 그리는 중…</div>';
  const host = document.getElementById('game')!;
  world?.dispose();
  host.innerHTML = '';
  world = new World3D(host, ctx.conn!);
  try {
    const loading = menu.querySelector('.loading');
    await world.init((done, total) => {
      if (loading) loading.textContent = `섬을 그리는 중… ${Math.round((done / Math.max(1, total)) * 100)}%`;
    });
  } catch (err) {
    console.error(err);
    toast('3D 화면을 시작하지 못했습니다. WebGL을 지원하는 브라우저인지 확인하세요.', 'bad');
    return;
  }
  ctx.scene = world;
  menu.classList.remove('open');
  menu.innerHTML = '';
  const ui = document.getElementById('ui')!;
  ui.innerHTML = '';
  initHud(ui);
  controls.attach(ui, host);
  window.addEventListener('orientationchange', () => setTimeout(() => world?.onResize(), 200));
  toast('화면 드래그: 시점 회전 · 두 손가락: 확대 · 빨간 버튼: 공격');
  // ping for latency display / keepalive
  setInterval(() => ctx.send({ t: 'ping', at: Date.now() }), 5000);
}

document.addEventListener('pointerdown', () => unlockAudio(), { once: true });
// landscape only: an overlay asks to rotate the phone, and the first tap tries
// to go fullscreen and lock the orientation where the browser allows it
{
  const lock = document.createElement('div');
  lock.className = 'rotate-lock';
  lock.innerHTML = '<div class="phone"></div><div>휴대폰을 가로로 돌려 주세요</div><div style="font-size:14px;opacity:.75">노르빅 섬은 가로 화면 전용입니다</div>';
  document.body.append(lock);
  const tryLock = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
    } catch {
      /* not allowed here (iframe, iOS): the overlay still asks */
    }
  };
  if (matchMedia('(pointer:coarse)').matches) document.addEventListener('pointerdown', () => void tryLock(), { once: true });
}
// debug/testing handle
// debug handle for the preview/test scripts in tools/preview
(window as unknown as { __nordvik: unknown }).__nordvik = { state, ctx, world: () => world, ITEMS };
showMenu();

function showLoading(text: string) {
  const menu = document.getElementById('menu');
  if (menu) menu.innerHTML = `<div class="loading">${text}</div>`;
}

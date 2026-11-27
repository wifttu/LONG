import '@fontsource/jua/korean-400.css';
import '@fontsource/jua/latin-400.css';
import './styles.css';
import Phaser from 'phaser';
import { DEFAULT_CONFIG, type ServerConfig } from '../shared/config';
import type { GameEvent } from '../shared/sim/types';
import { controls } from './controls';
import { ctx } from './ctx';
import { LocalConnection, WsConnection, clearLocalSave, loadLocalSave, playerId, type Connection, type ServerMsg } from './net';
import { GameScene } from './scenes/GameScene';
import { unlockAudio } from './sound';
import { state } from './state';
import { h, toast } from './ui/core';
import { initHud } from './ui/hud';

const SKINS = ['player_orange', 'player_green', 'player_blue', 'player_purple', 'player_red', 'player_yellow', 'player_grey', 'player_pink'];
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
  const def: Prefs = { name: '', skin: SKINS[0], server: defaultServer(), pvp: true, hardcore: false, bots: 6, day: 24, fastEvents: true, tentDecay: true };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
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
    for (const s of SKINS) skinGrid.append(h('button', { class: 'skin' + (prefs.skin === s ? ' on' : ''), onclick: () => { prefs.skin = s; drawSkins(); } }, h('img', { src: `assets/chars/${s}.webp`, alt: '' })));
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
    optRow('⚔️ PVP (플레이어 공격 허용)', check('pvp')),
    optRow('💀 하드코어 (사망 시 돈 30% 드롭)', check('hardcore')),
    optRow('⛺ 텐트 소멸 (24시간 안에 집으로)', check('tentDecay')),
    optRow('⚡ 이벤트 자주 (보급·헬기)', check('fastEvents')),
    optRow('🤖 봇 연구원 수', num('bots', 0, 16)),
    optRow('☀️ 하루 길이(분)', num('day', 6, 120)),
  );
  const serverInput = h('input', { class: 'input', value: prefs.server, placeholder: 'ws://주소:8787' }) as HTMLInputElement;
  const pwInput = h('input', { class: 'input', type: 'password', placeholder: '서버 비밀번호 (없으면 비움)' }) as HTMLInputElement;

  const startSolo = (fresh: boolean) => {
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
    const conn = new LocalConnection(cfg, save);
    startGame(conn);
    conn.join(prefs.name, prefs.skin, playerId());
  };
  const startOnline = () => {
    prefs.name = getName();
    prefs.server = serverInput.value.trim() || defaultServer();
    savePrefs(prefs);
    unlockAudio();
    const conn = new WsConnection(prefs.server, { name: prefs.name, skin: prefs.skin, pid: playerId(), password: pwInput.value });
    startGame(conn);
  };

  menu.append(
    h(
      'div',
      { class: 'menu-card' },
      h('div', { class: 'logo' }, h('div', { class: 'logo-sub' }, 'NORDVIK ISLAND'), h('h1', null, '노르빅 섬'), h('div', { class: 'logo-tag' }, '연구하고, 낚시하고, 집을 짓고, 살아남으세요')),
      h('div', { class: 'menu-sec' }, h('div', { class: 'sec-title' }, '내 연구원'), nameInput, skinGrid),
      h(
        'div',
        { class: 'menu-sec' },
        h('div', { class: 'sec-title' }, '혼자 하기 (봇과 함께)'),
        saved ? h('button', { class: 'btn big gold', onclick: () => startSolo(false) }, '▶ 이어하기') : null,
        h('button', { class: 'btn big', onclick: () => (saved ? confirmNew() : startSolo(true)) }, saved ? '새 섬에서 시작' : '▶ 새 섬에서 시작'),
        h('details', null, h('summary', null, '월드 설정'), soloOpts),
      ),
      h('div', { class: 'menu-sec' }, h('div', { class: 'sec-title' }, '멀티플레이'), serverInput, pwInput, h('button', { class: 'btn big ghost', onclick: startOnline }, '🌐 서버 접속')),
      h('div', { class: 'credit' }, '캐릭터 이미지: Higgsfield로 생성 · 게임 시스템: Longvinter에서 영감'),
    ),
  );
  const confirmNew = () => {
    if (window.confirm('저장된 섬이 지워집니다. 새로 시작할까요?')) startSolo(true);
  };
  menu.classList.add('open');
}

// ---------------------------------------------------------------- game boot
let game: Phaser.Game | null = null;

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
        boot();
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

function boot() {
  const menu = document.getElementById('menu')!;
  menu.classList.remove('open');
  menu.innerHTML = '';
  const ui = document.getElementById('ui')!;
  ui.innerHTML = '';
  initHud(ui);
  controls.attach(ui, document.getElementById('game')!);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const hgt = window.innerHeight;
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1f5683',
    scale: { mode: Phaser.Scale.NONE, width: Math.round(w * dpr), height: Math.round(hgt * dpr), zoom: 1 / dpr },
    render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
    input: { mouse: false, touch: false, keyboard: false },
    fps: { target: 60 },
    scene: [],
    banner: false,
  });
  game.registry.set('dpr', dpr);
  game.scene.add('game', GameScene, true, { conn: ctx.conn });
  game.events.once('scene-ready', () => {
    ctx.scene = game!.scene.getScene('game') as GameScene;
  });
  const onResize = () => {
    if (!game) return;
    const d = Math.min(2, window.devicePixelRatio || 1);
    game.registry.set('dpr', d);
    game.scale.resize(Math.round(window.innerWidth * d), Math.round(window.innerHeight * d));
    game.scale.setZoom(1 / d);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 200));
  // ping for latency display / keepalive
  setInterval(() => ctx.send({ t: 'ping', at: Date.now() }), 5000);
}

document.addEventListener('pointerdown', () => unlockAudio(), { once: true });
// debug/testing handle
(window as unknown as { __nordvik: unknown }).__nordvik = { state, ctx };
showMenu();

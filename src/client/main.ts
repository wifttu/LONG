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
import { toast } from './ui/core';
import { applyCss } from './settings';
import { loadBakedMap } from './mapload';
applyCss();
import { initHud } from './ui/hud';
import { World3D } from './three/world3d';

import { ownedItems } from './store';
import { defaultServer, loadPrefs, savePrefs } from './prefs';
import { loadingHtml, showTitle } from './ui/title';
// ---------------------------------------------------------------- title screen
function showMenu() {
  const prefs = loadPrefs();
  const saved = loadLocalSave();
  const getName = () => prefs.name.trim() || '연구원' + Math.floor(Math.random() * 900 + 100);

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
  const startOnline = async (password: string) => {
    prefs.name = getName();
    prefs.server = prefs.server.trim() || defaultServer();
    savePrefs(prefs);
    unlockAudio();
    showLoading('섬 지도를 펼치는 중…');
    await loadBakedMap(DEFAULT_CONFIG.Seed);
    const conn = new WsConnection(prefs.server, { name: prefs.name, skin: prefs.skin, pid: playerId(), password, cos: ownedItems() });
    startGame(conn);
  };

  showTitle(document.getElementById('menu')!, {
    prefs,
    hasSave: !!saved,
    save: () => savePrefs(prefs),
    startSolo: (fresh) => void startSolo(fresh),
    startOnline: (password) => void startOnline(password),
  });
}

// ---------------------------------------------------------------- game boot
let world: World3D | null = null;

function startGame(conn: Connection) {
  ctx.conn = conn;
  const menu = document.getElementById('menu')!;
  menu.innerHTML = loadingHtml('섬으로 가는 중…');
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
  menu.innerHTML = loadingHtml('섬을 그리는 중…');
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
  if (menu) menu.innerHTML = loadingHtml(text);
}

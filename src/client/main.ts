import '@fontsource/jua/korean-400.css';
import { ITEMS } from '../shared/data/items';
import '@fontsource/jua/latin-400.css';
// money in the title's lettering (digits only)
import '@fontsource/titan-one/latin-400.css';
import './styles.css';
import { DEFAULT_CONFIG, type ServerConfig } from '../shared/config';
import type { GameEvent } from '../shared/sim/types';
import { controls } from './controls';
import { ctx } from './ctx';
import { LocalConnection, WsConnection, clearLocalSave, loadLocalSave, playerId, type Connection, type ServerMsg } from './net';
import { clipNames, musicPlayer, playedLog, unlockAudio } from './sound';
import { state } from './state';
import { toast } from './ui/core';
import { applyCss } from './settings';
import { loadBakedMap } from './mapload';
import { applyPatch, pickEditorBase } from '../shared/world/mapedit';
import { generateWorld, officialEdits } from '../shared/world/mapgen';
import { clearLocalEdits, loadLocalEdits } from './editor/session';
import { openEditor, type EditorStart } from './editor/editor';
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
    startEditor: () => void startEditor(),
  });
}

// ---------------------------------------------------------------- map editor
/** set while the game runs as the map editor */
let editing: EditorStart | null = null;

/** The map editor: the islands with this browser's edits (or the official
 * ones) laid over them, in a world of their own that is never saved. */
async function startEditor() {
  const prefs = loadPrefs();
  unlockAudio();
  showLoading('섬 지도를 펼치는 중…');
  const seed = DEFAULT_CONFIG.Seed;
  // this phone's copy, unless the official map holds it already (sent and laid in)
  const local = loadLocalEdits(seed);
  const pick = pickEditorBase(officialEdits(seed), local);
  // a copy that is all in the official map is done with
  if (local && pick.from === 'official') clearLocalEdits();
  const base = pick.base;
  const map = (await loadBakedMap(seed, null)) ?? generateWorld(seed, null);
  const missed = applyPatch(map, base);
  editing = { base, missed, from: pick.from, hadCopy: !!local, draftBase: pick.draftBase };
  const cfg: ServerConfig = { ...DEFAULT_CONFIG, PVP: false, ServerName: '맵 편집기', ServerMOTD: '' };
  const conn = new LocalConnection(cfg, undefined, { noSave: true });
  startGame(conn);
  conn.join(prefs.name.trim() || '편집자', prefs.skin, playerId(), ownedItems());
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
        // each event on its own: one that fails must not lose the rest of the batch
        // (a lost 'struct' event left a placed thing invisible)
        for (const ev of m.list as GameEvent[]) {
          try {
            state.applyEvent(ev);
          } catch (err) {
            console.error('event failed:', ev.k, err);
          }
        }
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
  if (editing && ctx.conn instanceof LocalConnection) openEditor(world, ctx.conn, ui, editing);
  else toast('화면 드래그: 시점 회전 · 두 손가락: 확대 · 빨간 버튼: 공격');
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
(window as unknown as { __nordvik: unknown }).__nordvik = { state, ctx, world: () => world, ITEMS, sounds: { played: playedLog, names: clipNames, music: () => musicPlayer()?.el ?? null } };
// "내 편집본 지우기" in the editor reloads straight back into it
let reopen = false;
try {
  reopen = sessionStorage.getItem('nordvik-open-editor') === '1';
  sessionStorage.removeItem('nordvik-open-editor');
} catch {
  /* storage unavailable */
}
if (reopen) void startEditor();
else showMenu();

function showLoading(text: string) {
  const menu = document.getElementById('menu');
  if (menu) menu.innerHTML = loadingHtml(text);
}

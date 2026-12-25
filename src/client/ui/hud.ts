// Always-on HUD: energy, money, clock, minimap, action buttons, chat,
// fishing and placement overlays, death screen. Also routes server UI events.

import { FISH_SPOT_MAX, SURFACE_H, TILE } from '../../shared/constants';
import { ownedItems } from '../store';
import { EMOTES } from '../../shared/data/emotes';
import { ANIMALS, CREATURES, type Behavior } from '../../shared/data/creatures';
import { MOUNT_KILLS, josa, mountName } from '../../shared/data/mounts';
import { FISH, ITEMS } from '../../shared/data/items';
import { ACHIEVEMENTS } from '../../shared/data/progress';
import { SHOPS } from '../../shared/data/shops';
import { EntFlags, type GameEvent, type Plot, type Struct } from '../../shared/sim/types';
import { growth, ripe } from '../../shared/sim/farm';
import { fishBites, fishSky, isNightTime, spotToward } from '../../shared/sim/fishing';
import { fmtSize } from '../../shared/sim/fishsize';
import { doorOutside, hasRoom, powerBox, roomHome, roomRect, structShape, COOK_STATIONS } from '../../shared/sim/world';
import { count } from '../../shared/sim/inventory';
import { benchHeight, plotBox, plotSpot } from '../../shared/sim/walkin';
import { Biome, FISH_TABLES, NODE_KINDS, isSolidTile, isWaterTile } from '../../shared/world/mapgen';
import { controls } from '../controls';
import { ctx } from '../ctx';
import { markTipSeen, tipSeen } from '../prefs';
import { sfx } from '../sound';
import { state } from '../state';
import { achToast, amount, art, closePopup, closeSheet, currentSheet, drawArt, h, icon, iconArt, initPopups, initSheets, initToasts, coin, itemName, mk, openSheet, popup, rarityLabel, sheetOpen, toast } from './core';
import { beastPic } from './upg';
import { soundBoard } from './soundboard';
import { houseSetupDialog, mapImage, openCook, openInventory, openMap, pinDialog, recipeBook, refreshOpenPanels, openPeople, showContainer, showPeople, showShop, showStruct, showTrade, showVend, structChanged, structGone } from './panels';
import { openBeds } from './beds';
import { BOLT_SVG, openPower } from './power';
import { drawQuestPin, questTargets } from './questnav';
import { isSowing, makeSowBar, stopSowing, updateSowBar } from './sow';

const act = (a: string, extra: Record<string, unknown> = {}) => ctx.act(a, extra);

interface Interactable {
  label: string;
  /** picture from the icon atlas: an item id or a screen icon ('ui_door'...); 'bolt' is the power's lightning, 'bolt-off' none of it */
  icon: string;
  d: number;
  run: () => void;
  /** long-press on the action button (e.g. the owner's panel for a gate) */
  more?: () => void;
  /** small line under the label (e.g. "길게 누르면 옮기기·회수") */
  hint?: string;
  pri: number;
  /** where it is (sim px): things in front of the character win over things beside or behind it */
  x?: number;
  y?: number;
}

let els: Record<string, HTMLElement> = {};
let current: Interactable | null = null;
let chatOpen = false;
/** chat lines over the world, switched on and off with the button under them (remembered) */
const CHAT_KEY = 'nordvik-chat-shown';
let chatShown = (() => {
  try {
    return localStorage.getItem(CHAT_KEY) !== '0';
  } catch {
    return true;
  }
})();
let chatCh: 'local' | 'global' | 'team' = 'local';
let placing = false;

/**
 * Phones drop the click of a tap made while another finger is down (e.g. on
 * the joystick). Touch taps on buttons are turned into clicks on pointerup,
 * and the browser's own late click is swallowed, so every button works with
 * several fingers on the screen at once.
 */
function multiTouchButtons() {
  const downs = new Map<number, HTMLElement>();
  let fired: { at: number; x: number; y: number } | null = null;
  const btn = (t: EventTarget | null) => (t instanceof Element ? (t.closest('button') as HTMLElement | null) : null);
  document.addEventListener('pointerdown', (e) => {
    fired = null; // a new touch: any later native click belongs to it
    if (e.pointerType !== 'touch') return;
    const b = btn(e.target);
    if (b) downs.set(e.pointerId, b);
  }, true);
  document.addEventListener('pointercancel', (e) => downs.delete(e.pointerId), true);
  document.addEventListener('pointerup', (e) => {
    const b = downs.get(e.pointerId);
    downs.delete(e.pointerId);
    if (!b || e.pointerType !== 'touch' || !b.isConnected) return;
    // (a button held until a window opened under the finger: letting go must
    // not press what is there now, so the browser's click is swallowed then too)
    fired = { at: performance.now(), x: e.clientX, y: e.clientY };
    if (btn(document.elementFromPoint(e.clientX, e.clientY)) === b) b.click();
  }, true);
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !fired) return;
    // the browser's own click for a tap we already handled: the screen may
    // have been redrawn under the finger (new button or a popup), so match
    // by time and place rather than by element
    if (performance.now() - fired.at < 2500 && Math.hypot(e.clientX - fired.x, e.clientY - fired.y) < 40) {
      e.stopPropagation();
      e.preventDefault();
      fired = null;
    }
  }, true);
}

export function initHud(root: HTMLElement) {
  multiTouchButtons();
  initToasts(root);
  const bolts = h('div', { class: 'bolts', title: '에너지' }, ...Array.from({ length: 10 }, () => {
    const b = h('span', { class: 'bolt' });
    b.innerHTML = BOLT_SVG + '<i>' + BOLT_SVG + '</i>';
    return b;
  }));
  const eqSlot = h('button', { class: 'eq-slot', onclick: () => (sheetOpen('inv') ? closeSheet() : openInventory('bag')), title: '손에 든 물건' }, h('span', { class: 'eq-name' }, '맨손'), h('span', { class: 'eq-icon' }, art('ui_hand')), h('span', { class: 'eq-count' }, ''));
  const br = h('div', { class: 'hud-br' }, bolts, eqSlot);
  const top = h(
    'div',
    { class: 'hud-top' },
    h('div', { class: 'hud-left' }, h('div', { class: 'hud-row' }, h('span', { class: 'chip gold', id: 'hud-mk' }, coin(), h('span', { class: 'v cash', 'data-v': '0' }, '0')), h('span', { class: 'chip', id: 'hud-ammo' }, ''), h('span', { class: 'chip', id: 'hud-buffs' }, '')), h('div', { class: 'hud-row' }, h('span', { class: 'chip', id: 'hud-region' }, h('span', { class: 'i' }), h('span', { class: 'v' })), h('span', { class: 'chip', id: 'hud-coords' }, art('satcom'), h('span', { class: 'v' })))),
    h('div', { class: 'hud-right' }, h('canvas', { id: 'minimap', width: 128, height: 128 }), h('div', { class: 'chip clock', id: 'hud-clock' }, h('span', { class: 'i' }), h('span', { class: 'v' }))),
  );
  const chatLog = h('div', { class: 'chat-log', id: 'chat-log' });
  const chatToggle = h('button', { class: 'chat-toggle', onclick: () => setChatShown(!chatShown) }, h('span', { class: 'ct-ic' }, art('ui_chat')), h('span', { class: 'v' }), h('i', { class: 'dot' }));
  const chatDock = h('div', { class: 'chat-dock' }, chatLog, chatToggle);
  const chatInput = h('input', { class: 'chat-input', maxlength: '140', placeholder: '메시지 입력 (/help)', enterkeyhint: 'send' }) as HTMLInputElement;
  const chChip = h('button', { class: 'chip ch', onclick: () => { chatCh = chatCh === 'local' ? 'global' : chatCh === 'global' ? 'team' : 'local'; chChip.textContent = CH_LABEL[chatCh]; } }, CH_LABEL.local);
  // the chat box: the input row, and the recent conversation under it (scrolls back)
  const chatHist = h('div', { class: 'chat-hist' });
  const chatWrap = h('div', { class: 'chat-input-wrap' },
    h('div', { class: 'chat-row' }, chChip, chatInput, h('button', { class: 'btn small', onclick: () => sendChat() }, '보내기'), h('button', { class: 'btn small ghost', onclick: () => toggleChat(false) }, '✕')),
    chatHist);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat();
    if (e.key === 'Escape') toggleChat(false);
    e.stopPropagation();
  });
  const sendChat = () => {
    const t = chatInput.value.trim();
    if (t) ctx.send({ t: 'chat', text: t, ch: chatCh });
    chatInput.value = '';
    toggleChat(false);
  };
  // tap runs the action; holding it opens the thing's panel where it has one
  let holdTimer = 0;
  let held = false;
  const actionBtn = h('button', {
    class: 'act-btn', id: 'act-btn',
    onclick: () => { if (held) { held = false; return; } current?.run(); },
    onpointerdown: () => {
      held = false;
      clearTimeout(holdTimer);
      const more = current?.more;
      if (more) holdTimer = window.setTimeout(() => { held = true; more(); }, 550);
    },
    onpointerup: () => clearTimeout(holdTimer),
    onpointercancel: () => clearTimeout(holdTimer),
    onpointerleave: () => clearTimeout(holdTimer),
  }, h('span', { class: 'act-icon' }, art('ui_hand')), h('span', { class: 'act-label' }, ''));
  const side = h(
    'div',
    { class: 'side-btns' },
    h('button', { class: 'round', id: 'bag-btn', onclick: () => (sheetOpen('inv') ? closeSheet() : openInventory('bag')), title: '가방' }, art('ui_bag')),
    h('button', { class: 'round', onclick: () => openMap(), title: '지도' }, art('ui_map')),
    h('button', { class: 'round grp', onclick: () => toggleChat(true), title: '채팅' }, art('ui_chat')),
    h('button', { class: 'round', id: 'btn-emote', onclick: () => emoteMenu(), title: '감정 표현' }, art('ui_emote')),
    h('button', { class: 'round grp', id: 'btn-mount', onclick: () => act('mount'), title: '탈것' }, art('ui_mount')),
    h('button', { class: 'round', id: 'btn-people', onclick: () => (sheetOpen('people') ? closeSheet() : openPeople()), title: '사람들 (팀·거래)' }, art('ui_wave')),
    h('button', { class: 'round grp', id: 'btn-photo', onclick: () => photoMode(true), title: '사진 모드' }, cameraIcon()),
    h('button', { class: 'round', id: 'btn-full', onclick: () => toggleFullscreen(), title: '전체 화면' }, art('ui_fullscreen')),
    h('button', { class: 'round grp cheat-btn', onclick: () => cheatMenu(), title: '치트 (테스트용)' }, art('ui_tools')),
  );
  const quick = h('div', { class: 'quickbar', id: 'quickbar' });
  // third-person: hold to attack / use the held tool, and a jump button
  const attackBtn = h('button', { class: 'tps-attack', title: '공격 (누르고 있기)' }, art('ui_hand'));
  attackBtn.addEventListener('pointerdown', (e) => {
    if (state.me?.fishing) {
      reel();
      e.preventDefault();
      return;
    }
    // a rod in hand: the button casts when there is a fishing spot in reach
    const fish = fishTarget();
    if (fish) {
      if ('spot' in fish) act('fishCast', { spot: fish.spot });
      else toast(fish.why, 'bad');
      e.preventDefault();
      return;
    }
    // throwables: hold to aim (the arc and blast circle show), let go to throw
    if (ITEMS[state.me?.equip.hand?.id ?? '']?.weapon?.kind === 'throw') {
      ctx.scene?.setThrowAim(true);
      ctx.scene?.setThrowFrac(1);
      throwY0 = e.clientY;
      throwHint.classList.add('on');
      throwCancel.classList.add('on');
      throwCancel.classList.remove('hot');
      // tell the others I'm drawing back (and keep telling while aiming)
      const send = () => { const d = ctx.scene?.throwDir(); if (d) act('throwAim', { on: true, ax: d.x, ay: d.y }); };
      send();
      clearInterval(throwPing);
      throwPing = window.setInterval(send, 500);
      attackBtn.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    controls.setFireHold(true);
    attackBtn.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  // while drawing back: slide the finger down to throw shorter, back up for the full reach
  let throwY0 = 0;
  let throwPing = 0;
  const throwHint = h('div', { class: 'throw-hint' }, '↓ 끌어서 가깝게');
  // let go over this to put it away without throwing
  const throwCancel = h('div', { class: 'throw-cancel' }, '✕ 취소');
  const overCancel = (e: PointerEvent) => {
    const r = throwCancel.getBoundingClientRect();
    return e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12;
  };
  // sliding the finger sideways on the attack button turns the camera, so a
  // player with one thumb on the stick and one on attack can still aim
  let atkX: number | null = null;
  attackBtn.addEventListener('pointerdown', (e) => (atkX = e.clientX));
  for (const ev of ['pointerup', 'pointercancel'] as const) attackBtn.addEventListener(ev, () => (atkX = null));
  attackBtn.addEventListener('pointermove', (e) => {
    if (atkX !== null && ctx.scene && e.buttons) {
      ctx.scene.camYaw -= (e.clientX - atkX) * 0.0065;
      atkX = e.clientX;
    }
    if (!ctx.scene?.throwAiming) return;
    throwCancel.classList.toggle('hot', overCancel(e));
    ctx.scene.setThrowFrac(Math.max(0, Math.min(1, 1 - (e.clientY - throwY0) / 150)));
  });
  let atkDownAt = 0;
  attackBtn.addEventListener('pointerdown', () => (atkDownAt = performance.now()));
  const releaseAttack = (e: PointerEvent) => {
    controls.setFireHold(false);
    // a quick tap: make sure the press reaches the game even if it was shorter than a frame
    if (e.type === 'pointerup' && performance.now() - atkDownAt < 160 && !ctx.scene?.throwAiming && !state.me?.fishing && !holdsRod()) controls.tapFire();
    if (ctx.scene?.throwAiming) {
      const d = ctx.scene.throwDir();
      const f = ctx.scene.throwFrac;
      const go = e.type === 'pointerup' && !overCancel(e);
      ctx.scene.setThrowAim(false, go);
      clearInterval(throwPing);
      throwHint.classList.remove('on');
      throwCancel.classList.remove('on', 'hot');
      if (go) act('throw', { ax: d.x, ay: d.y, f });
      else act('throwAim', { on: false });
    }
  };
  attackBtn.addEventListener('pointerup', releaseAttack);
  attackBtn.addEventListener('pointercancel', releaseAttack);

  const fishing = h('div', { class: 'fishing', id: 'fishing' }, h('div', { class: 'fish-title' }, ''), h('div', { class: 'bar big' }, h('div', { class: 'fill' })), h('button', { class: 'reel-btn', onclick: () => reel() }, '릴 감기!'), h('button', { class: 'btn small ghost', onclick: () => act('fishStop') }, '그만두기'));
  const placeBar = h('div', { class: 'place-bar', id: 'place-bar' }, h('button', { class: 'btn ghost', onclick: () => { if (ctx.scene?.placing) ctx.scene.placing.rot = (ctx.scene.placing.rot + 1) % 4; } }, '↻ 회전'), h('button', { class: 'btn', id: 'place-ok', onclick: () => confirmPlace() }, '✔ 설치'), h('button', { class: 'btn ghost', onclick: () => stopPlacing() }, '✕ 취소'), h('button', { class: 'btn ghost hidden', id: 'place-flip', title: '다음 울타리를 반대쪽으로', onclick: () => ctx.scene?.flipChain() }, '⇄ 반대쪽'), h('div', { class: 'place-why', id: 'place-why' }));
  const death = h('div', { class: 'death', id: 'death' });
  // what goes on over time, at the foot of the screen: the dish on the fire, the sauna's warmth, a greenhouse without power
  const cookBar = h('div', { class: 'cookbar', id: 'cookbar' }, h('span', { class: 'i' }), h('span', { class: 'v' }));
  const bathBar = h('div', { class: 'cookbar', id: 'bathbar' }, art('hot_pack'), h('span', { class: 'v' }));
  const darkBar = h('div', { class: 'cookbar', id: 'darkbar' }, h('span', { class: 'pw-bolt', html: BOLT_SVG }), '전력이 없어 온실이 멈췄어요');
  root.append(
    top,
    chatDock,
    chatWrap,
    h('div', { class: 'stick-zone', id: 'stick-move' }, h('div', { class: 'stick-base' }, h('div', { class: 'stick-knob' }))),
    h('div', { class: 'stick-zone right', id: 'stick-aim' }, h('div', { class: 'stick-base aim' }, h('div', { class: 'stick-knob' }))),
    actionBtn,
    side,
    quick,
    br,
    attackBtn,
    throwHint,
    throwCancel,
    fishing,
    placeBar,
    makeSowBar(),
    h('div', { class: 'pills' }, cookBar, bathBar, darkBar),
    death,
    h('div', { class: 'crosshair', id: 'crosshair' }),
    photoBar(),
  );
  initSheets(root);
  initPopups(root);
  els = {
    bolts,
    eqSlot,
    eqIcon: eqSlot.querySelector('.eq-icon') as HTMLElement,
    eqCount: eqSlot.querySelector('.eq-count') as HTMLElement,
    eqName: eqSlot.querySelector('.eq-name') as HTMLElement,
    mk: top.querySelector('#hud-mk') as HTMLElement,
    ammo: top.querySelector('#hud-ammo') as HTMLElement,
    buffs: top.querySelector('#hud-buffs') as HTMLElement,
    region: top.querySelector('#hud-region') as HTMLElement,
    coords: top.querySelector('#hud-coords') as HTMLElement,
    clock: top.querySelector('#hud-clock') as HTMLElement,
    chatLog,
    chatDock,
    chatToggle,
    chatWrap,
    chatHist,
    chatInput,
    actionBtn,
    actIcon: actionBtn.querySelector('.act-icon') as HTMLElement,
    actLabel: actionBtn.querySelector('.act-label') as HTMLElement,
    fishing,
    placeBar,
    death,
    quick,
    cookBar,
    bathBar,
    darkBar,
    mount: side.querySelector('#btn-mount') as HTMLElement,
  };
  (top.querySelector('#minimap') as HTMLElement).addEventListener('click', () => openMap());
  setChatShown(chatShown);

  controls.onKey = (code) => {
    if (code === 'Enter') toggleChat(!chatOpen);
    if (chatOpen) return;
    if (code === 'KeyE') current?.run();
    if (code === 'Tab' || code === 'KeyI') sheetOpen('inv') ? closeSheet() : openInventory('bag');
    if (code === 'KeyM') sheetOpen('map') ? closeSheet() : openMap();
    if (code === 'Escape') {
      closePopup();
      closeSheet();
      if (placing) stopPlacing();
      stopSowing();
      if (ctx.scene?.photo) photoMode(false);
    }
    if (code === 'Space' || (code === 'KeyF' && state.me?.fishing)) reel();
    if (code === 'Backquote') cheatMenu();
    if (code === 'KeyR' && ctx.scene?.placing) ctx.scene.placing.rot = (ctx.scene.placing.rot + 1) % 4;
    if (code === 'KeyQ') act('mount');
    if (/^Digit[1-6]$/.test(code)) quickUse(Number(code.slice(5)) - 1);
  };

  state.on('me', () => {
    noteGains();
    updateAttackIcon();
    updateStats();
    refreshOpenPanels();
    updateQuickbar();
  });
  state.on('snap', () => updateStats());
  state.on('struct', (s) => structChanged(s as Struct));
  state.on('unstruct', (id) => structGone(id as number));
  state.on('chat', (ev) => addChat(ev as Extract<GameEvent, { k: 'chat' }>));
  state.on('notice', (ev) => {
    const e = ev as Extract<GameEvent, { k: 'notice' }>;
    // the place name would sit on top of an open panel; the top-left chip already shows it
    if (e.tag === 'region' && sheetOpen()) return;
    toast(e.text, e.kind ?? 'info', e.tag === 'region' ? 'region' : '');
  });
  state.on('ui', (ev) => routeUi(ev as Extract<GameEvent, { k: 'ui' }>));
  state.on('ach', (ev) => {
    const a = ACHIEVEMENTS.find((x) => x.id === (ev as { id: string }).id);
    if (a) achPopup(a.name, a.desc);
  });
  state.on('mount', (ev) => mountPopup((ev as Extract<GameEvent, { k: 'mount' }>).id));
  state.on('catch', (ev) => catchPopup(ev as { fish: string; cm?: number; g?: number; best?: 'me' | 'island'; again?: boolean }));
  setInterval(() => {
    updateInteract();
    updateFishButton();
    drawMinimap();
    updateOverlays();
  }, 120);
}

const CH_LABEL = { local: '근처', global: '전체', team: '팀' };

/** Chat lines over the world on or off. Speech bubbles show either way. */
function setChatShown(on: boolean) {
  chatShown = on;
  try {
    localStorage.setItem(CHAT_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  els.chatDock.classList.toggle('muted', !on);
  els.chatDock.classList.remove('unread');
  (els.chatToggle.querySelector('.v') as HTMLElement).textContent = on ? '채팅 켬' : '채팅 끔';
  els.chatToggle.title = on ? '눌러서 채팅 숨기기' : '눌러서 채팅 보기';
  // back on: the recent lines show again (they fade out as usual)
  els.chatLog.replaceChildren();
  if (on) for (const c of state.chat.slice(-CHAT_LINES)) liveLine(c.from, c.text, c.ch);
}

/** lines shown over the world at once */
const CHAT_LINES = 7;
/** lines kept in the chat box's history */
const CHAT_HIST = 50;

/** A line over the world: it dims after a while and then fades away. */
function liveLine(from: string, text: string, ch: string) {
  const line = chatLine(from, text, ch);
  els.chatLog.append(line);
  while (els.chatLog.children.length > CHAT_LINES) els.chatLog.firstElementChild?.remove();
  setTimeout(() => line.classList.add('old'), 9000);
  setTimeout(() => line.classList.add('gone'), 45000);
  setTimeout(() => line.remove(), 46500);
}

function fillHistory() {
  const lines = state.chat.slice(-CHAT_HIST);
  els.chatHist.replaceChildren(...(lines.length ? lines.map((c) => chatLine(c.from, c.text, c.ch)) : [h('div', { class: 'chat-hist-empty' }, '아직 채팅이 없어요.')]));
  els.chatHist.scrollTop = els.chatHist.scrollHeight;
}

function chatLine(from: string, text: string, ch: string): HTMLElement {
  return h('div', { class: 'chat-line ' + ch }, from ? h('b', null, `${ch === 'global' ? '[전체] ' : ch === 'team' ? '[팀] ' : ''}${from}: `) : null, text);
}

function toggleChat(open: boolean) {
  chatOpen = open;
  els.chatWrap.classList.toggle('open', open);
  // the box shows the conversation so far, whether the lines over the world are on or off
  if (open) {
    els.chatDock.classList.remove('unread');
    fillHistory();
  }
  ctx.send({ t: 'typing', on: open });
  controls.enabled = !open;
  if (open) setTimeout(() => (els.chatInput as HTMLInputElement).focus(), 30);
  else (els.chatInput as HTMLInputElement).blur();
}

function addChat(ev: Extract<GameEvent, { k: 'chat' }>) {
  if (chatShown) liveLine(ev.from, ev.text, ev.ch);
  else if (!chatOpen) els.chatDock.classList.add('unread');
  if (chatOpen) {
    const end = els.chatHist.scrollHeight - els.chatHist.scrollTop - els.chatHist.clientHeight < 30;
    els.chatHist.querySelector('.chat-hist-empty')?.remove();
    els.chatHist.append(chatLine(ev.from, ev.text, ev.ch));
    while (els.chatHist.children.length > CHAT_HIST) els.chatHist.firstElementChild?.remove();
    if (end) els.chatHist.scrollTop = els.chatHist.scrollHeight;
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
    }
  } catch {
    toast('이 화면에서는 전체 화면이 막혀 있습니다. 링크를 휴대폰 브라우저(크롬)에서 열어 주세요.', 'bad');
  }
}

/** Cheat: tap a point on the island map to teleport there. */
function cheatTeleportMap() {
  closePopup();
  const m = state.map;
  const cv = h('canvas', { class: 'tp-map' }) as HTMLCanvasElement;
  cv.width = m.w;
  cv.height = SURFACE_H;
  const g = cv.getContext('2d')!;
  g.drawImage(mapImage(), 0, 0);
  const ent = state.myEnt();
  if (ent) {
    g.fillStyle = '#ff3b3b';
    g.beginPath();
    g.arc(ent.rx / TILE, ent.ry / TILE, 4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffd54f';
  for (const t of m.towns) g.fillRect(t.x / TILE - 3, t.y / TILE - 3, 6, 6);
  cv.addEventListener('click', (e) => {
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * m.w * TILE;
    const y = ((e.clientY - r.top) / r.height) * SURFACE_H * TILE;
    act('cheat', { op: 'tp', x, y });
    closePopup();
  });
  popup(h('div', null, h('div', { class: 'pop-title' }, '🗺️ 순간이동할 곳을 누르세요'), h('div', { class: 'muted' }, '빨간 점: 내 위치 · 노란 점: 마을'), cv));
}

function cheatMenu() {
  const ops: [string, string][] = [
    ['mk', '💰 +10,000mk'], ['energy', '⚡ 에너지 가득'], ['tools', '🪓 도구·무기 세트'], ['mats', '🪵 재료 세트'],
    ['god', '🛡️ 무적 켜기/끄기'], ['speed', '🏃 빠른 이동 켜기/끄기'], ['ghost', '👻 유령 모드 켜기/끄기'], ['day', '☀️ 낮으로'], ['night', '🌙 밤으로'],
    ['town', '📍 다음 마을로 이동'], ['weather', '날씨 바꾸기'], ['airdrop', '📦 공중 보급 부르기'],
  ];
  const tpBtn = h('button', { class: 'btn', onclick: () => cheatTeleportMap() }, '🗺️ 지도에서 골라 순간이동');
  const itemsBtn = h('button', { class: 'btn gold', onclick: () => { closePopup(); cheatItems(); } }, '📦 모든 아이템 꺼내기');
  const animalsBtn = h('button', { class: 'btn gold', onclick: () => { closePopup(); cheatAnimals(); } }, '🦌 동물 소환');
  const soundsBtn = h('button', { class: 'btn', onclick: () => { closePopup(); soundBoard(); } }, '🔊 효과음 전부 듣기');
  popup(
    h('div', null,
      h('div', { class: 'pop-title' }, '🛠 테스트 치트'),
      h('div', { class: 'muted' }, '테스트 버전 전용입니다. 혼자 하기에서는 항상, 서버에서는 Cheats=true일 때만 동작합니다.'),
      h('div', { class: 'cheat-grid' }, itemsBtn, animalsBtn),
      h('div', { class: 'cheat-grid' }, ...ops.map(([op, label]) => h('button', { class: 'btn ghost', onclick: () => act('cheat', { op }) }, label))),
      tpBtn,
      soundsBtn,
    ),
  );
}

// cheat item browser: every item in the game by category, with search
const CHEAT_CATS: [string, string][] = [
  ['all', '전체'], ['tool', '도구'], ['weapon', '무기'], ['ammo', '탄약'], ['explosive', '폭발물'], ['furniture', '가구'], ['resource', '자원'], ['part', '부품'],
  ['fish', '물고기'], ['cooked', '요리'], ['meat', '고기'], ['ingredient', '식재료'], ['berry', '열매'], ['fruit', '과일'], ['crop', '작물'], ['mushroom', '버섯'],
  ['flower', '꽃'], ['seed', '씨앗'], ['hat', '모자'], ['back', '등 장비'], ['gadget', '장치'], ['belt', '벨트'], ['trophy', '전리품'], ['valuable', '귀중품'],
  ['blueprint', '청사진'], ['key', '열쇠'], ['misc', '잡화'],
];
let cheatCat = 'all';
let cheatQty: 1 | 10 | 0 = 1; // 0 = one full stack
let cheatSearch = '';
function cheatItems() {
  const all = Object.values(ITEMS);
  const cats = CHEAT_CATS.filter(([c]) => c === 'all' || all.some((d) => d.cat === c));
  const grid = h('div', { class: 'cheat-items' });
  const draw = () => {
    grid.innerHTML = '';
    const q = cheatSearch.trim();
    const list = all.filter((d) => (cheatCat === 'all' || d.cat === cheatCat) && (!q || d.name.includes(q) || d.id.includes(q)));
    for (const d of list) {
      const n = cheatQty === 0 ? Math.max(1, d.stack) : cheatQty;
      grid.append(h('button', { class: 'named cheat-item', onclick: () => act('cheat', { op: 'give', id: d.id, n }) }, h('div', { class: 'slot full' }, icon(d.id)), h('div', { class: 'tile-name' }, d.name)));
    }
    if (!list.length) grid.append(h('div', { class: 'muted' }, '찾는 아이템이 없습니다.'));
  };
  const chips = h('div', { class: 'cheat-cats' });
  const drawChips = () => {
    chips.innerHTML = '';
    for (const [c, label] of cats) chips.append(h('button', { class: 'chip' + (cheatCat === c ? ' on' : ''), onclick: () => { cheatCat = c; drawChips(); draw(); } }, label));
  };
  const qty = h('div', { class: 'row cheat-qty' });
  const drawQty = () => {
    qty.innerHTML = '';
    for (const [v, label] of [[1, '1개'], [10, '10개'], [0, '한 묶음']] as [1 | 10 | 0, string][]) qty.append(h('button', { class: 'chip' + (cheatQty === v ? ' on' : ''), onclick: () => { cheatQty = v; drawQty(); draw(); } }, label));
  };
  const search = h('input', { class: 'input', placeholder: '아이템 이름 검색', value: cheatSearch, oninput: (e: Event) => { cheatSearch = (e.target as HTMLInputElement).value; draw(); } }) as HTMLInputElement;
  drawChips();
  drawQty();
  draw();
  const body = h('div', { class: 'cheat-browser' }, h('div', { class: 'row cheat-top' }, search, qty), chips, grid);
  openSheet('cheat-items', '📦 모든 아이템 (테스트)', body, { full: true });
}

// cheat animal browser: tap one and it stands in front of me
const TEMPERS: Partial<Record<Behavior, string>> = { flee: '도망가요', defensive: '반격해요', aggressive: '공격해요' };
let cheatHerd = 1;
function cheatAnimals() {
  const summon = (id: string) => {
    // the window closes so the animal can be seen (and what it does)
    closeSheet();
    const me = state.myEnt();
    const yaw = ctx.scene?.camYaw ?? 0;
    act('cheat', { op: 'animal', id, n: cheatHerd, x: (me?.rx ?? 0) - Math.sin(yaw) * 10 * TILE, y: (me?.ry ?? 0) - Math.cos(yaw) * 10 * TILE });
  };
  const order = Object.keys(TEMPERS);
  const list = ANIMALS.map((id) => CREATURES[id]).sort((a, b) => order.indexOf(a.behavior) - order.indexOf(b.behavior));
  const grid = h('div', { class: 'cheat-items cheat-animals' }, ...list.map((d) =>
    h('button', { class: 'cheat-animal', onclick: () => summon(d.id) },
      h('img', { src: `assets/animals/${d.id}.webp`, alt: '' }),
      h('div', { class: 'tile-name' }, d.name),
      h('div', { class: 'temper ' + d.behavior }, TEMPERS[d.behavior]!),
    )));
  const qty = h('div', { class: 'row cheat-qty' });
  const drawQty = () => {
    qty.innerHTML = '';
    for (const n of [1, 3, 5, 10]) qty.append(h('button', { class: 'chip' + (cheatHerd === n ? ' on' : ''), onclick: () => { cheatHerd = n; drawQty(); } }, `${n}마리`));
  };
  drawQty();
  const body = h('div', { class: 'cheat-browser' },
    h('div', { class: 'row cheat-top' }, qty, h('div', { class: 'grow muted' }, '누르면 바라보는 쪽 앞에 나타나요.'), h('button', { class: 'btn ghost small', onclick: () => act('cheat', { op: 'animalsoff' }) }, '소환한 동물 모두 지우기')),
    grid);
  openSheet('cheat-animals', '🦌 동물 소환 (테스트)', body, { full: true });
}

/** The emote wheel: a ring of pictures of my character doing each emote; tap one to act it out. */
// ---------------------------------------------------------------- photo mode
const CAMERA_SVG = '<svg viewBox="0 0 48 48" class="ui-art" aria-hidden="true"><rect x="5" y="13" width="38" height="27" rx="7" fill="#4a3626"/><rect x="8" y="16" width="32" height="21" rx="5" fill="#f39c3d"/><path d="M16 13l3-5h10l3 5z" fill="#4a3626"/><circle cx="24" cy="26.5" r="9" fill="#4a3626"/><circle cx="24" cy="26.5" r="6.3" fill="#8fd3e8"/><circle cx="21.8" cy="24.3" r="2" fill="#fff" opacity=".85"/><rect x="33" y="18.5" width="4.5" height="3" rx="1.2" fill="#fcf2d9"/></svg>';
function cameraIcon(): HTMLElement {
  const el = h('span', { class: 'photo-ic' });
  el.innerHTML = CAMERA_SVG;
  return el;
}

let photoNames = false;
function photoBar(): HTMLElement {
  const names = h('button', { class: 'btn ghost', id: 'photo-names', onclick: () => {
    photoNames = !photoNames;
    document.body.classList.toggle('photo-names', photoNames);
    names.textContent = photoNames ? '이름표 끄기' : '이름표 켜기';
  } }, '이름표 켜기');
  return h('div', { class: 'photo-bar', id: 'photo-bar' },
    h('div', { class: 'photo-hint' }, '드래그: 돌리기 · 두 손가락: 가까이/멀리'),
    h('div', { class: 'photo-btns' },
      h('button', { class: 'btn ghost', onclick: () => emoteMenu() }, '감정 표현'),
      names,
      h('button', { class: 'photo-shot', onclick: () => takePhoto(), title: '찍기' }, cameraIcon()),
      h('button', { class: 'btn ghost', onclick: () => photoMode(false) }, '✕ 나가기'),
    ),
  );
}

function photoMode(on: boolean) {
  if (on && (placing || isSowing() || state.me?.fishing || state.me?.dead)) return toast('지금은 사진 모드를 열 수 없어요.', 'bad');
  ctx.scene?.setPhotoMode(on);
  document.body.classList.toggle('photo-mode', on);
  document.body.classList.toggle('photo-names', on && photoNames);
  if (on) {
    closeSheet();
    toggleChat(false);
    controls.setFireHold(false);
  }
}

async function takePhoto() {
  const flash = h('div', { class: 'photo-flash' });
  document.body.append(flash);
  setTimeout(() => flash.remove(), 450);
  const blob = await ctx.scene?.capture();
  if (!blob) return toast('사진을 찍지 못했어요.', 'bad');
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const name = `nordvik-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
  const save = () => {
    try {
      const a = h('a', { href: url, download: name }) as HTMLAnchorElement;
      document.body.append(a);
      a.click();
      a.remove();
    } catch {
      toast('이 화면에서는 저장이 막혀 있어요. 사진을 길게 눌러 저장해 주세요.', 'bad');
    }
  };
  popup(
    h('div', { class: 'photo-result' },
      h('img', { src: url, alt: '찍은 사진' }),
      h('div', { class: 'muted' }, '저장이 안 되면 사진을 길게 눌러 저장하세요.'),
      h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: () => { closePopup(); URL.revokeObjectURL(url); } }, '닫기'), h('button', { class: 'btn', onclick: save }, '저장')),
    ),
  );
}

function emoteMenu() {
  const old = document.querySelector('.emote-wheel');
  if (old) return old.remove();
  const pics = ctx.scene?.emotePreviews(EMOTES.map((e) => e.id)) ?? new Map<string, string>();
  const owned = new Set(ownedItems());
  const close = () => wheel.remove();
  const ring = h('div', { class: 'ew-ring' },
    ...EMOTES.map((e) => {
      // the usual emotes round the outside, the rare ones on an inner ring set
      // in the gaps between them (in line with an outer one they would touch)
      const ring = EMOTES.filter((x) => !!x.rare === !!e.rare);
      const k = ring.indexOf(e);
      const outer = EMOTES.length - ring.length;
      const a = -Math.PI / 2 + (e.rare ? Math.PI / outer : 0) + (k * Math.PI * 2) / ring.length;
      const rad = e.rare ? 20 : 40;
      const pic = pics.get(e.id);
      const locked = e.rare && !owned.has(e.id);
      return h('button', {
        class: 'ew-slot' + (e.rare ? ' rare' : '') + (locked ? ' locked' : ''),
        style: `left:${(50 + rad * Math.cos(a)).toFixed(1)}%;top:${(50 + rad * Math.sin(a)).toFixed(1)}%`,
        onclick: () => {
          if (locked) return toast(`'${e.name}'은(는) 레어 모션이에요. 타이틀 화면의 상점에서 구할 수 있어요.`);
          act('emote', { e: e.id });
          close();
        },
      }, pic ? h('img', { src: pic, alt: '' }) : null, e.rare ? h('span', { class: 'ew-rare' }, '레어') : null, locked ? h('span', { class: 'ew-lock' }, art('ui_lock')) : null, h('span', { class: 'ew-name' }, e.name));
    }),
    h('button', { class: 'ew-center', onclick: close, title: '닫기' }, '✕'),
  );
  const wheel = h('div', { class: 'emote-wheel', onclick: (ev: Event) => { if (ev.target === wheel) close(); } }, ring);
  document.body.append(wheel);
}

// ---------------------------------------------------------------- stats
function updateStats() {
  const me = state.me;
  if (!me) return;
  const e = Math.max(0, Math.min(100, state.energy));
  const boltEls = els.bolts.children;
  for (let k = 0; k < boltEls.length; k++) {
    const fill = Math.max(0, Math.min(1, e / 10 - k));
    (boltEls[k] as HTMLElement).style.setProperty('--empty', ((1 - fill) * 100).toFixed(0) + '%');
  }
  els.bolts.classList.toggle('low', e < 25);
  els.bolts.title = `에너지 ${Math.floor(e)}`;
  const cash = amount(me.mk);
  if (els.mk.dataset.v !== cash) {
    // the gold face of the digits is drawn from data-v (styles.css)
    els.mk.dataset.v = cash;
    const v = els.mk.querySelector('.v') as HTMLElement;
    v.textContent = cash;
    v.dataset.v = cash;
    els.mk.setAttribute('aria-label', mk(me.mk));
  }
  const hand = me.equip.hand ? ITEMS[me.equip.hand.id] : undefined;
  const w = hand?.weapon;
  const ammoTxt = w?.ammo === 'arrow' ? `${me.arrows}` : w?.ammo === 'ammo' ? `${me.ammo}/${me.ammoMax}` : w?.ammo === 'fuel' ? `${me.fuel}s` : '';
  els.ammo.textContent = hand ? hand.name : '맨손';
  els.ammo.style.display = 'none';
  els.eqName.textContent = hand ? hand.name : '맨손';
  document.getElementById('crosshair')?.classList.toggle('on', !!w && w.kind !== 'melee' && w.kind !== 'throw' && !me.inBoat && !me.inside);
  const handKey = (me.equip.hand?.id ?? '') + ':' + (me.equip.hand?.n ?? 0);
  if (els.eqSlot.dataset.k !== handKey) {
    els.eqSlot.dataset.k = handKey;
    els.eqIcon.innerHTML = '';
    els.eqIcon.append(me.equip.hand ? icon(me.equip.hand.id, me.equip.hand.n) : art('ui_hand'));
  }
  els.eqCount.textContent = ammoTxt;
  els.eqCount.style.display = ammoTxt ? '' : 'none';
  const now = state.serverTime;
  const b = me.buffs.filter((x) => x.until > now);
  const buffKey = b.map((x) => x.id).join(',') + (me.fullUntil > now ? '|full' : '') + (me.aggro ? '|aggro' : '');
  if (els.buffs.dataset.k !== buffKey) {
    els.buffs.dataset.k = buffKey;
    els.buffs.replaceChildren(
      ...b.map((x) => art(BUFF_ICON[x.id] ?? 'ui_heart')),
      ...(me.fullUntil > now ? [h('span', { class: 'full-dot' }, '●')] : []),
      ...(me.aggro ? [art('ui_warning'), h('span', null, '공격자')] : []),
    );
  }
  els.buffs.style.display = buffKey ? '' : 'none';
  const reg = state.map.regions.find((r) => r.id === me.region);
  const climate = me.climate === Biome.COLD ? 'ui_snow' : me.climate === Biome.WARM ? 'ui_leaf' : me.climate === Biome.SWAMP ? 'ui_fog' : me.climate === Biome.CAVE ? 'ui_cave' : me.climate === Biome.VOLCANO ? 'ui_sun' : '';
  setIcon(els.region, climate);
  setText(els.region, reg?.name ?? '');
  els.region.style.display = climate || reg ? '' : 'none';
  const ent = state.myEnt();
  const sat = me.equip.gadget?.id === 'satcom';
  setText(els.coords, sat && ent ? `${Math.floor(ent.rx / TILE)}, ${Math.floor(ent.ry / TILE)}` : '');
  els.coords.style.display = sat ? '' : 'none';
  const t = state.dayTime();
  const hh = Math.floor(t * 24);
  const mm = Math.floor((t * 24 - hh) * 60);
  const dayLen = Number(state.cfg.DayLengthMinutes ?? 24);
  const phase = t >= 0.25 && t < 0.79 ? '낮' : t >= 0.79 && t < 0.86 ? '저녁' : t >= 0.2 && t < 0.25 ? '새벽' : '밤';
  const dIcon = phase === '낮' ? 'ui_sun' : phase === '저녁' || phase === '새벽' ? 'ui_dusk' : 'ui_moon';
  const toMorning = Math.ceil((((0.25 - t + 1) % 1) * dayLen));
  // weather: what falls depends on where you are (snow on the cold island, nothing in caves)
  const wx = state.weather === 'clear' || me.climate === Biome.CAVE ? '' : state.weather === 'fog' ? '안개' : me.climate === Biome.COLD ? '눈' : '비';
  setIcon(els.clock, wx === '안개' ? 'ui_fog' : wx === '눈' ? 'ui_snow' : wx === '비' ? 'ui_rain' : dIcon);
  setText(els.clock, `${phase} ${String(hh).padStart(2, '0')}:${String(Math.floor(mm / 10) * 10).padStart(2, '0')}${wx ? ' · ' + wx : ''}${phase === '밤' || phase === '저녁' ? ` · 아침까지 ${toMorning}분` : ''}`);
  els.clock.classList.toggle('night', phase === '밤' || phase === '저녁');
  // the ride button: the animal I ride
  els.mount.style.display = me.mount ? '' : 'none';
  els.mount.classList.toggle('on', me.riding);
  if (els.mount.dataset.k !== me.mount) {
    els.mount.dataset.k = me.mount;
    els.mount.replaceChildren(me.mount ? h('img', { class: 'beast-ic', src: `assets/animals/${me.mount}.webp`, alt: '' }) : art('ui_mount'));
  }
}

/** Each buff shows the picture of the thing that gives it. */
const BUFF_ICON: Record<string, string> = {
  cold_resist_50: 'cloudberry_jam', cold_resist_60: 'tea', cold_resist_80: 'coffee', cold_resist_90: 'hot_pack', gun_resist_30: 'raspberry_jam',
  speed_5: 'blackberry_jam', speed_15: 'energy_mild', speed_25: 'energy_normal', speed_35: 'energy_strong', fish_luck: 'blueberry_jam', bait: 'blueberry_pack', bait_worm: 'bait_worm', bait_shrimp: 'bait_shrimp', bait_squid: 'bait_squid', regen: 'lingonberry_jam',
};

/** The text part of a chip made of a picture and a value. */
function setText(chip: HTMLElement, text: string) {
  const v = chip.querySelector('.v') as HTMLElement;
  if (v.textContent !== text) v.textContent = text;
}
/** The picture part of such a chip ('' for none). */
function setIcon(chip: HTMLElement, id: string) {
  const i = chip.querySelector('.i') as HTMLElement;
  if (i.dataset.k === id) return;
  i.dataset.k = id;
  i.replaceChildren(...(id ? [art(id)] : []));
}

// ---------------------------------------------------------------- quickbar: food & equippables
function updateQuickbar() {
  const me = state.me;
  if (!me) return;
  const q = els.quick;
  q.innerHTML = '';
  const picks: number[] = [];
  me.inv.forEach((s, i) => {
    if (!s || picks.length >= 5) return;
    const d = ITEMS[s.id];
    if (!d) return;
    if ((d.equip === 'hand' && !d.place) || (d.food && !d.raw)) picks.push(i);
  });
  picks.forEach((i, k) => {
    const s = me.inv[i]!;
    q.append(h('button', { class: 'qslot', onclick: () => quickUse(k), title: itemName(s.id) }, icon(s.id, s.n, { small: true })));
  });
  (q as HTMLElement).dataset.picks = picks.join(',');
}

function quickUse(k: number) {
  const picks = (els.quick.dataset.picks ?? '').split(',').filter(Boolean).map(Number);
  const i = picks[k];
  if (i === undefined) return;
  act('use', { slot: i });
}

// ---------------------------------------------------------------- interaction
function updateInteract() {
  const me = state.me;
  const ent = state.myEnt();
  if (!me || !ent || me.dead) {
    current = null;
    els.actionBtn.classList.add('hidden');
    return;
  }
  if (me.inBoat) {
    // in a boat the big button gets you out, dimmed until there is land to step onto
    const land = landNear(ent.rx, ent.ry);
    current = { label: '내리기', icon: 'boat', d: 0, pri: 0, run: () => act('boat'), hint: land ? undefined : '육지 가까이에서' };
    els.actionBtn.classList.toggle('dim', !land);
  } else {
    els.actionBtn.classList.remove('dim');
    const list = findInteractables(ent.rx, ent.ry);
    // what the character faces comes first: distance, plus a penalty for things
    // to the side or behind, plus a little for the kind of thing
    const face = (ent.snap.f ?? 0) / 100;
    const fx = Math.cos(face);
    const fy = Math.sin(face);
    const score = (it: Interactable) => {
      let s = it.d + it.pri * 6;
      if (it.x !== undefined && it.y !== undefined) {
        const dx = it.x - ent.rx;
        const dy = it.y - ent.ry;
        const L = Math.hypot(dx, dy);
        if (L > 6) s += (1 - (dx * fx + dy * fy) / L) * 32;
      }
      return s;
    };
    list.sort((a, b) => score(a) - score(b));
    current = list[0] ?? null;
  }
  els.actionBtn.classList.toggle('hidden', !current || !!me.fishing || placing || isSowing());
  if (current) {
    if (els.actIcon.dataset.k !== current.icon) {
      els.actIcon.dataset.k = current.icon;
      els.actIcon.replaceChildren(current.icon.startsWith('bolt') ? h('span', { class: 'act-bolt' + (current.icon === 'bolt-off' ? ' off' : ''), html: BOLT_SVG }) : art(current.icon));
    }
    els.actLabel.textContent = current.label;
    if (current.hint) els.actLabel.append(h('span', { class: 'act-hint' }, current.hint));
    els.actionBtn.classList.toggle('hinted', !!current.hint);
  }
}

function findInteractables(x: number, y: number): Interactable[] {
  const me = state.me!;
  const out: Interactable[] = [];
  const dist = (ax: number, ay: number) => Math.hypot(ax - x, ay - y);
  if (me.inside) {
    // inside a tent, house, greenhouse or sauna: the door, what is built into the room, and the furniture in it
    const home = state.structs.get(roomHome(me.inside));
    if (home) {
      const R = roomRect(home);
      const dd = dist(R.doorX, R.doorY + 10);
      // upstairs has no door out: the stairs are walked back down
      if (me.inside > 0 && dd < 56) out.push({ label: '밖으로 나가기', icon: 'ui_door', d: dd, pri: 0, x: R.doorX, y: R.doorY + 10, run: () => act('exit') });
      const box = me.inside > 0 ? powerBox(home) : null;
      if (box && dist(box.x, box.y) < 58) out.push({ label: '전력', icon: 'bolt', d: dist(box.x, box.y), pri: 2, x: box.x, y: box.y, run: () => openPower(home.id) });
      if (home.kind === 'greenhouse') out.push(...plotButtons(home, x, y));
      if (home.kind === 'sauna' && benchHeight(home, x, y) && !state.myEnt()?.snap.e?.startsWith('emote:')) out.push({ label: '앉기', icon: 'bench', d: 20, pri: 4, run: () => act('emote', { e: 'sit' }) });
    }
    for (const s of state.structs.values()) {
      if (s.room !== me.inside) continue;
      const d = structDist(s, x, y);
      if (d < 70) out.push({ ...structInteract(s, d), x: s.x, y: s.y });
    }
    return out;
  }
  // cave mouths, and the ways back out of the caves
  for (const c of state.map.caves) {
    const din = dist(c.out.x, c.out.y);
    if (din < 80) out.push({ label: '동굴로 들어가기', icon: 'ui_cave', d: din, pri: 0, x: c.out.x, y: c.out.y, run: () => act('cave', { id: c.id, dir: 'in' }) });
    const dout = dist(c.in.x, c.in.y);
    if (dout < 80) out.push({ label: '밖으로 나가기', icon: 'ui_sun', d: dout, pri: 0, x: c.in.x, y: c.in.y, run: () => act('cave', { id: c.id, dir: 'out' }) });
  }
  // death bags
  for (const v of state.ents.values()) {
    if (v.snap.k !== 'd' || v.snap.s !== 'bag') continue;
    const d = dist(v.rx, v.ry);
    if (d < 64) out.push({ label: '가방 열기', icon: 'ui_bag', d, pri: 1, x: v.rx, y: v.ry, run: () => act('open', { kind: 'bag', id: v.snap.id }) });
  }
  // crates
  for (const c of state.crates.values()) {
    const d = dist(c.x, c.y);
    if (d > 72) continue;
    const locked = c.unlockAt > state.serverTime;
    out.push({ label: locked ? `잠김 ${Math.ceil((c.unlockAt - state.serverTime) / 60)}분` : c.ready ? '상자 열기' : '상자 확인', icon: locked ? 'ui_lock' : 'ui_crate', d, pri: 2, x: c.x, y: c.y, run: () => act('open', { kind: 'crate', id: c.id }) });
  }
  // npcs and vending machines
  for (const n of state.map.npcs) {
    const d = dist(n.x, n.y);
    if (d > 84) continue;
    const def = SHOPS[n.shop];
    out.push({ label: def.name, icon: n.kind === 'vending' ? 'vending' : n.kind === 'board' ? 'sign' : 'ui_chat', d, pri: 2, x: n.x, y: n.y, run: () => act('open', { kind: 'shop', shop: n.shop, x: n.x, y: n.y }) });
  }
  const tr = state.traveler;
  if (tr && dist(tr.x, tr.y) < 90) out.push({ label: '떠돌이 상인', icon: 'ui_suitcase', d: dist(tr.x, tr.y), pri: 2, x: tr.x, y: tr.y, run: () => act('open', { kind: 'shop', shop: 'traveler', x: tr.x, y: tr.y }) });
  // structures
  for (const s of state.structs.values()) {
    if (s.room) continue;
    const d = structDist(s, x, y);
    // (a boat lies a little way off the shore)
    if (d > (s.kind === 'boat' ? 88 : 70)) continue;
    // what one goes into is reached at its door
    const at = hasRoom(s) ? doorOutside(s, 0) : s;
    out.push({ ...structInteract(s, d), x: at.x, y: at.y });
  }
  // map campfires: cooking
  state.map.campfires.forEach((c, i) => {
    const d = dist(c.x, c.y);
    if (d < 76) out.push({ label: '요리하기', icon: 'ui_cook', d, pri: 3, x: c.x, y: c.y, run: () => openCook(-(i + 1), '모닥불') });
  });
  // gatherable plants
  for (const n of nearNodes(x, y, 60)) {
    const k = NODE_KINDS[n.kind];
    if (k.tool !== 'hand' || state.nodesDown.has(n.id)) continue;
    const d = dist(n.x, n.y);
    if (d < 54) out.push({ label: '채집: ' + itemName(k.item!), icon: k.item!, d, pri: 4, x: n.x, y: n.y, run: () => act('gather', { id: n.id }) });
  }
  // fruit on the trees (reached from beside the trunk)
  for (const n of nearNodes(x, y, 60)) {
    const f = NODE_KINDS[n.kind].fruit;
    if (!f || state.nodesDown.has(n.id) || state.fruitLeft.get(n.id) === 0) continue;
    const d = dist(n.x, n.y);
    if (d < 58) out.push({ label: '채집: ' + itemName(f.item), icon: f.item, d, pri: 4, x: n.x, y: n.y, run: () => act('gather', { id: n.id }) });
  }
  // research tables
  state.map.researchTables.forEach((r, i) => {
    const d = dist(r.x, r.y);
    if (d < 70) out.push({ label: '연구 탁자 조사', icon: 'research_doc', d, pri: 2, x: r.x, y: r.y, run: () => act('table', { i }) });
  });
  // treasure
  for (const t of me.treasure) {
    const d = dist(t.x, t.y);
    if (d < 60) out.push({ label: '땅 파기', icon: 'treasure_map', d, pri: 1, run: () => act('dig') });
  }
  return out;
}

/** Holding a fishing rod. */
function holdsRod(): boolean {
  const id = state.me?.equip.hand?.id;
  return !!id && !!ITEMS[id]?.rod;
}

type FishTarget = { spot: number; label: string } | { why: string; short: string };

/**
 * With a rod in hand the attack button casts at a fishing spot in reach,
 * ringed on the water: the one picked by tapping its ripples, else the one the
 * camera looks most nearly towards (turn the view to pick another). Or (none
 * near, swimming, fished out) it says why not. Null without a rod, or while
 * already fishing.
 */
function fishTarget(): FishTarget | null {
  const me = state.me;
  const ent = state.myEnt();
  const rod = me?.equip.hand ? ITEMS[me.equip.hand.id]?.rod : undefined;
  const scene = ctx.scene;
  if (!rod && scene) scene.fishPick = 0;
  if (!me || !ent || !rod || me.fishing || me.dead) return null;
  const x = ent.rx;
  const y = ent.ry;
  // swimming as the game counts it: standing on a deck's pallets where they stick out over the water is not
  if (!me.inBoat && ((ent.snap.st ?? 0) & EntFlags.SWIM)) return { why: '헤엄치면서는 낚시할 수 없어요. 물가나 보트에서 던지세요.', short: '헤엄치는 중' };
  const reach = rod.range + 10;
  const near = state.map.fishSpots.filter((f) => Math.hypot(f.x - x, f.y - y) < reach);
  // fished-out spots aren't drawn, so they aren't picked either
  const has = (f: { id: number }) => !!rod.noDeplete || (state.fishLeft.get(f.id) ?? FISH_SPOT_MAX) > 0;
  // a tapped spot holds until it is out of reach or fished out
  let spot = scene?.fishPick ? near.find((f) => f.id === scene.fishPick && has(f)) : undefined;
  if (!spot && scene) scene.fishPick = 0;
  if (!near.length) return { why: '근처에 낚시터가 없어요. 물고기가 노는 물결 가까이 가세요.', short: '낚시터 없음' };
  if (!spot) {
    const face = (ent.snap.f ?? 0) / 100;
    const look = scene?.throwDir() ?? { x: Math.cos(face), y: Math.sin(face) };
    spot = spotToward(near, x, y, look.x, look.y, reach, has) ?? undefined;
  }
  if (!spot) return { why: '이 낚시터엔 물고기가 없어요. 잠시 뒤에 다시 와요.', short: '물고기 없음' };
  // two or more to choose from: say how, once
  if (!tipSeen('fishPick') && near.filter(has).length > 1) {
    markTipSeen('fishPick');
    toast('노란 고리가 있는 낚시터에 던져요. 다른 물결을 톡 누르거나 화면을 돌려서 바꿀 수 있어요.', 'info');
  }
  const hat = me.equip.hat?.id === 'hat_fishing';
  return { spot: spot.id, label: '낚시하기' + (hat ? ' · ' + tableHint(spot.table) + timedHint(spot.table) : '') };
}

/** With the fishing hat: the night, rain or snow fish that can bite here right now. */
function timedHint(table: string): string {
  const sky = fishSky(table, isNightTime(state.dayTime()), state.weather);
  const now = new Set<string>();
  for (const id of FISH_TABLES[table] ?? []) {
    const when = FISH.find((f) => f.id === id)?.when;
    if (when && fishBites(id, sky)) now.add({ night: '밤', rain: '비', snow: '눈' }[when]);
  }
  return now.size ? ` · ${[...now].join('·')} 물고기` : '';
}

/** The attack button with a rod in hand: bright with "낚시하기" when a cast would work, greyed with the reason when not. */
function updateFishButton() {
  const btn = document.querySelector('.tps-attack') as HTMLElement | null;
  if (!btn) return;
  const f = fishTarget();
  const ok = !!f && 'spot' in f;
  // the spot a cast would go to: ringed on the water
  ctx.scene?.setFishAim(f && 'spot' in f ? f.spot : null);
  btn.classList.toggle('fish-ok', ok);
  btn.classList.toggle('fish-no', !!f && !ok);
  let tag = btn.querySelector('.atk-tag') as HTMLElement | null;
  if (!f) {
    tag?.remove();
    return;
  }
  if (!tag) btn.append((tag = h('span', { class: 'atk-tag' })));
  const text = 'spot' in f ? f.label : f.short;
  if (tag.textContent !== text) {
    tag.textContent = text;
    // a long one (the fishing hat's notes) slides left to stay on the screen
    tag.style.transform = '';
    const over = tag.getBoundingClientRect().right - (window.innerWidth - 6);
    if (over > 0) tag.style.transform = `translateX(calc(-50% - ${Math.ceil(over)}px))`;
  }
}

/** Land to step out onto from a boat here (the same places the game tries). */
function landNear(x: number, y: number): boolean {
  const m = state.map;
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    for (const d of [36, 60]) {
      const t = m.tiles[Math.floor((y + Math.sin(ang) * d) / TILE) * m.w + Math.floor((x + Math.cos(ang) * d) / TILE)];
      if (t !== undefined && !isWaterTile(t) && !isSolidTile(t)) return true;
    }
  }
  return false;
}

function tableHint(table: string): string {
  const T: Record<string, string> = { lake: '호수', lake_heart: '호수 한가운데 (좋은 물고기↑)', coast: '연안', cold: '찬 바다', warm: '따뜻한 바다', swamp: '늪', cave: '동굴', deep: '먼 바다' };
  return T[table] ?? '';
}

function boatMenu(s: Struct, mine: boolean) {
  if (s.pub) markTipSeen('pubBoat');
  popup(
    h(
      'div',
      null,
      h('div', { class: 'pop-title' }, s.pub ? '공용 보트' : mine ? '내 보트' : `${s.ownerName}의 보트`),
      h('div', { class: 'muted' }, s.pub
        ? '누구나 탈 수 있는 보트예요. 호수 한가운데 낚시터와 팔레트 갑판은 보트로만 갈 수 있어요. 내리면 그 자리에 남고, 2분 동안 아무도 안 타면 동쪽 부두로 돌아가요. 갑판 위에 사람이 있으면 기다려요.'
        : '타고 나서 육지 가까이에서 내리기 버튼을 누르면 내립니다. 보트는 그 자리에 묶여 있어요.'),
      h('div', { class: 'row end' },
        mine ? h('button', { class: 'btn ghost', onclick: () => { closePopup(); act('pickup', { id: s.id }); } }, '회수') : null,
        h('button', { class: 'btn', onclick: () => { closePopup(); act('board', { id: s.id }); } }, '타기')),
    ),
  );
}

function structDist(s: Struct, x: number, y: number): number {
  const sh = structShape(s);
  if (hasRoom(s) && sh) {
    // measured from the entrance (which turns with the building)
    const d = doorOutside(s, 0);
    return Math.max(0, Math.hypot(x - d.x, y - d.y) - 10);
  }
  return Math.hypot(x - s.x, y - s.y) - (sh?.type === 'circle' ? sh.r : 0);
}

function structInteract(s: Struct, d: number): Interactable {
  const me = state.me!;
  const mine = s.owner === me.pid;
  const name = s.house ? (s.house.stage === 'house' ? (mine ? '내 집' : `${s.ownerName}의 집`) : mine ? '내 텐트' : `${s.ownerName}의 텐트`)
    : s.kind === 'shop_counter' ? (mine ? '내 상점' : `${s.ownerName}의 상점`) : ITEMS[s.kind]?.name ?? '작물';
  let label = name;
  let ic: string = s.kind;
  if (s.kind === 'crop') {
    const pl = s.plots?.[0];
    if (!pl) return { label, icon: 'ui_tools', d, pri: 3, run: () => {} };
    const see = () => act('open', { kind: 'struct', id: s.id });
    if (ripe(pl, state.serverTime)) return { label: '수확: ' + itemName(pl.seed), icon: pl.seed, d, pri: 3, run: () => act('harvest', { id: s.id, plot: 0 }) };
    return { label: itemName(pl.seed), icon: pl.seed, d, pri: 3, run: see, hint: leftText(pl) };
  }
  if (s.kind === 'planter' || s.kind === 'slab_planter') {
    // tap: everything ripe at once; hold (or nothing ripe): its plots
    const plots = s.plots ?? [];
    const see = () => act('open', { kind: 'struct', id: s.id });
    const done = plots.filter((pl) => pl && ripe(pl, state.serverTime)) as Plot[];
    const free = plots.filter((pl) => !pl).length;
    if (done.length) return { label: done.length > 1 ? `모두 수확 ${done.length}` : '수확: ' + itemName(done[0].seed), icon: done[0].seed, d, pri: 3, run: () => act('beds', { id: s.id, op: 'harvestAll' }), more: see, hint: '길게: 화분 보기' };
    const next = (plots.filter(Boolean) as Plot[]).sort((a, b) => growth(a, state.serverTime).left - growth(b, state.serverTime).left)[0];
    return { label: free ? '씨앗 심기' : name, icon: free ? 'seed_carrot' : s.kind, d, pri: 3, run: see, hint: free ? `빈 칸 ${free}개` : leftText(next) };
  }
  if (COOK_STATIONS.includes(s.kind)) return { label: '요리하기', icon: 'ui_cook', d, pri: 3, run: () => openCook(s.id, s.kind === 'matches' ? '모닥불' : name) };
  if (s.kind === 'boat') {
    if (s.pub && tipSeen('pubBoat')) return { label: '공용 보트 타기', icon: 'boat', d, pri: 2, run: () => act('board', { id: s.id }) };
    return { label: s.pub ? '공용 보트' : mine ? '내 보트' : `${s.ownerName}의 보트`, icon: 'boat', d, pri: 2, run: () => boatMenu(s, mine) };
  }
  // tap: go in; hold: the owner's window (a house's upgrades and power; move or pick up the others)
  const view = mine ? () => act('open', { kind: 'struct', id: s.id }) : undefined;
  if (s.house) return { label: name + ' 들어가기', icon: s.house.stage === 'house' ? 'ui_house' : 'tent', d, pri: 2, run: () => act('enter', { id: s.id }), more: view, hint: !mine ? undefined : s.house.stage === 'house' ? '길게: 집 관리·전력' : '길게: 텐트 관리' };
  if (hasRoom(s)) return { label: (mine ? name : `${s.ownerName}의 ${name}`) + ' 들어가기', icon: s.kind, d, pri: 2, run: () => act('enter', { id: s.id }), more: view, hint: mine ? '길게: 옮기기·회수' : undefined };
  if (s.kind === 'elec_well') {
    const n = count(me.inv, 'empty_bottle');
    // (its pump runs on power: without it the window tells why, and the way to the switch)
    if (!s.powered) return { label: name, icon: s.kind, d, pri: 3, run: view ?? (() => act('fill', { id: s.id })), hint: s.off ? '전원 꺼짐' : '전력 없음' };
    return { label: '물 채우기', icon: 'water_bottle', d, pri: 3, run: () => act('fill', { id: s.id }), more: view, hint: n ? `빈 병 ${n}개` : '빈 병 없음' };
  }
  if (s.kind === 'gate' || s.kind === 'lock_door') {
    // tap: open or shut it; hold: the owner's panel (move, pick up)
    return { label: s.open ? '문 닫기' : '문 열기', icon: s.kind === 'lock_door' && !s.open ? 'ui_lock' : 'ui_door', d, pri: 2, run: () => act('gate', { id: s.id }), more: () => act('open', { kind: 'struct', id: s.id }), hint: mine ? '길게: 옮기기·회수' : undefined };
  }
  if (s.kind.startsWith('fence') || s.kind === 'stone_wall' || s.kind === 'shooting_plate') return { label: name, icon: s.kind, d: d + 20, pri: 7, run: () => act('open', { kind: 'struct', id: s.id }) };
  return { label, icon: ic, d, pri: 3, run: () => act('open', { kind: 'struct', id: s.id }) };
}

/** Standing at a greenhouse's beds: what can be done with each plot in reach (planting, picking, or how long it still takes). */
function plotButtons(s: Struct, x: number, y: number): Interactable[] {
  const out: Interactable[] = [];
  (s.plots ?? []).forEach((pl, i) => {
    const b = plotBox(s, i);
    const d = Math.hypot(x - Math.max(b.x, Math.min(x, b.x + b.w)), y - Math.max(b.y, Math.min(y, b.y + b.h)));
    if (d > 34) return;
    const at = { ...plotSpot(s, i), d, pri: 3 };
    const view = () => openBeds(s.id, i);
    // (it works only with power)
    if (!s.powered) return void out.push({ ...at, label: pl ? itemName(pl.seed) : '빈 칸', icon: 'bolt-off', run: view, hint: '전력이 없어 멈춤' });
    if (!pl) return void out.push({ ...at, label: '씨앗 심기', icon: 'seed_carrot', run: view });
    if (ripe(pl, state.serverTime)) out.push({ ...at, pri: 2, label: '수확: ' + itemName(pl.seed), icon: pl.seed, run: () => act('harvest', { id: s.id, plot: i }), more: view, hint: '길게: 화단 보기' });
    else out.push({ ...at, label: itemName(pl.seed), icon: pl.seed, run: view, hint: leftText(pl) });
  });
  return out;
}

/** How long a plant still takes, for the action button. */
function leftText(pl: Plot): string {
  const { left } = growth(pl, state.serverTime);
  return left >= 60 ? `${Math.ceil(left / 60)}분 남음` : `${Math.ceil(left)}초 남음`;
}

let nodeIndex: Map<string, { id: number; kind: string; x: number; y: number }[]> | null = null;
function nearNodes(x: number, y: number, r: number) {
  if (!nodeIndex) {
    nodeIndex = new Map();
    for (const n of state.map.nodes) {
      const k = Math.floor(n.x / 256) + ',' + Math.floor(n.y / 256);
      if (!nodeIndex.has(k)) nodeIndex.set(k, []);
      nodeIndex.get(k)!.push(n);
    }
  }
  const out: { id: number; kind: string; x: number; y: number }[] = [];
  for (let cy = Math.floor((y - r) / 256); cy <= Math.floor((y + r) / 256); cy++) for (let cx = Math.floor((x - r) / 256); cx <= Math.floor((x + r) / 256); cx++) out.push(...(nodeIndex.get(cx + ',' + cy) ?? []));
  return out;
}

// ---------------------------------------------------------------- overlays
function updateOverlays() {
  const me = state.me;
  if (!me) return;
  // fishing
  const f = me.fishing;
  els.fishing.classList.toggle('open', !!f);
  if (!f) {
    document.querySelector('.tps-attack')?.classList.remove('reeling', 'bite');
    document.querySelector('.tps-attack .reel-mark')?.remove();
  }
  if (f) {
    const title = els.fishing.querySelector('.fish-title')!;
    const fill = els.fishing.querySelector('.fill') as HTMLElement;
    const reel = els.fishing.querySelector('.reel-btn') as HTMLElement;
    const atk = document.querySelector('.tps-attack');
    if (atk && !atk.classList.contains('reeling')) atk.append(h('span', { class: 'reel-mark' }, art(me.equip.hand?.id ?? 'rod', 'rod')));
    atk?.classList.toggle('reeling', true);
    document.querySelector('.tps-attack')?.classList.toggle('bite', f.phase === 'bite');
    if (f.phase === 'wait') {
      title.textContent = '찌를 보는 중…';
      fill.style.width = '0%';
      reel.classList.add('dim');
    } else if (f.phase === 'bite') {
      title.replaceChildren(art('ui_warning'), ' 입질! 공격 버튼을 누르세요!');
      reel.classList.remove('dim');
      reel.classList.add('pulse');
    } else {
      const pulling = !!f.fight && (f.surge ?? 0) > state.serverTime;
      const tight = !!f.fight && (f.tension ?? 0) > 80;
      title.textContent = pulling ? '물고기가 당겨요! 잠깐 멈추세요!' : tight ? '줄이 팽팽해요! 천천히…' : f.fight ? '힘센 물고기! 줄이 끊어지지 않게 감으세요' : '공격 버튼을 연타해서 끌어올리세요!';
      title.classList.toggle('warn', pulling || tight);
      fill.style.width = Math.min(100, f.progress) + '%';
      reel.classList.remove('dim', 'pulse');
    }
  }
  // cooking progress
  if (me.cooking) {
    const left = me.cooking.until - state.serverTime;
    setIcon(els.cookBar, me.cooking.out.id);
    setText(els.cookBar, `${itemName(me.cooking.out.id)} ${Math.max(0, left).toFixed(1)}초${me.cooking.left ? ` · ${me.cooking.left}개 더` : ''}`);
    els.cookBar.classList.add('open');
  } else els.cookBar.classList.remove('open');
  // in the sauna: how much good it has done so far; in a greenhouse without power: why nothing grows
  const host = me.inside && !me.dead ? state.structs.get(roomHome(me.inside)) : undefined;
  const bath = host?.kind === 'sauna' ? host : undefined;
  const dark = host?.kind === 'greenhouse' && !host.powered;
  els.bathBar.classList.toggle('open', !!bath);
  els.darkBar.classList.toggle('open', dark);
  if (bath) {
    const warm = Math.max(0, (me.buffs.find((b) => b.id === 'cold_resist_90')?.until ?? 0) - state.serverTime);
    const t = warm >= 60 ? `${Math.floor(warm / 60)}분` : `${Math.floor(warm)}초`;
    setText(els.bathBar, `${me.energy >= 99.5 ? '기력 가득' : '기력 회복 중'} · 나가도 ${t} 동안 따뜻해요${bath.powered ? ' · 전력 2배' : ''}`);
  }
  // death screen (world name labels are hidden behind it)
  document.body.classList.toggle('dead', !!me.dead);
  if (me.dead) {
    if (!els.death.classList.contains('open')) {
      els.death.innerHTML = '';
      els.death.append(
        h('div', { class: 'death-title' }, '쓰러졌습니다'),
        h('div', { class: 'muted' }, '가방과 장비는 쓰러진 자리에 떨어졌습니다. 돈(mk)과 도감은 그대로입니다.'),
        h('div', { class: 'death-list' }, ...me.respawnOptions.map((o) => h('button', { class: 'btn' + (o.id.startsWith('house') ? ' gold' : ''), onclick: () => act('respawn', { choice: o.id }) }, o.name))),
      );
      els.death.classList.add('open');
      closeSheet();
    }
  } else els.death.classList.remove('open');
  // placement bar
  els.placeBar.classList.toggle('open', placing);
  document.getElementById('place-flip')?.classList.toggle('hidden', !placing || !ctx.scene?.chainActive);
  if (isSowing()) placing = false;
  updateSowBar();
}

// ---------------------------------------------------------------- placement
function startPlacing(slot: number, kind: string) {
  stopSowing();
  placing = true;
  ctx.scene?.startPlacing(slot, kind);
  closeSheet();
  toast(`${itemName(kind)} 설치: 움직여서 위치를 정하고 ✔ 설치를 누르세요.`);
}
function stopPlacing() {
  placing = false;
  ctx.scene?.stopPlacing();
}
function confirmPlace() {
  const sc = ctx.scene;
  if (!sc?.placing) return;
  const t = sc.ghostTarget();
  if (sc.placeProblem) return toast(sc.placeProblem, 'bad');
  act('place', { slot: sc.placing.slot, x: t.x, y: t.y, rot: sc.placing.rot });
  const me = state.me;
  const s = me?.inv[sc.placing.slot];
  // keep placing fences while we still have them; the next fence waits at the end of this one
  if (!(s && s.n > 1 && ['fence', 'fence_mint', 'fence_blush', 'stone_wall', 'garden_tile', 'garden_tile2'].includes(s.id))) stopPlacing();
  else sc.notePlaced(t.x, t.y, sc.placing.rot);
}

// ---------------------------------------------------------------- attack button shows what's in hand
let attackShows = '?';
function updateAttackIcon() {
  const btn = document.querySelector('.tps-attack') as HTMLElement | null;
  const id = state.me?.equip.hand?.id ?? '';
  if (!btn || id === attackShows) return;
  attackShows = id;
  btn.innerHTML = '';
  const pic = id ? iconArt(id, 'atk-art') : null;
  btn.append(pic ?? art('ui_hand')); // bare hands
  btn.classList.toggle('has-art', !!pic);
  btn.title = id ? `${itemName(id)} 사용 (누르고 있기)` : '공격 (누르고 있기)';
}

// ---------------------------------------------------------------- feeling of getting things
// Whenever the bag gains something (chopping, mining, picking, buying...), its
// icon pops out where it came from and flies into the bag button with "+N".
let lastTotals: Map<string, number> | null = null;
let lastMeId = '';
function noteGains() {
  const me = state.me;
  if (!me) return;
  const totals = new Map<string, number>();
  const add = (s: { id: string; n: number } | null | undefined) => s && totals.set(s.id, (totals.get(s.id) ?? 0) + s.n);
  me.inv.forEach(add);
  Object.values(me.equip ?? {}).forEach(add);
  const prev = lastMeId === me.pid ? lastTotals : null;
  lastTotals = totals;
  lastMeId = me.pid;
  // nothing to compare with yet (just joined)
  if (!prev) return;
  const gains: [string, number][] = [];
  for (const [id, n] of totals) {
    const d = n - (prev.get(id) ?? 0);
    if (d > 0) gains.push([id, d]);
  }
  // chopping or mining: show it when the blow lands, not when the swing starts
  const hand = me.equip?.hand?.id ?? '';
  const swingRate = ['hatchet', 'pickaxe', 'obsidian_pickaxe', 'machete'].includes(hand) ? ITEMS[hand]?.weapon?.rate ?? 0 : 0;
  const wait = swingRate ? Math.min(800, 920 / swingRate) * 0.5 + 40 : 0;
  gains.slice(0, 3).forEach(([id, n], i) => setTimeout(() => flyGain(id, n), wait + i * 120));
}

function flyGain(id: string, n: number) {
  // nothing flies over an open window (it covered the quest cards); its own notice says what came
  if (sheetOpen()) return;
  const bag = document.getElementById('bag-btn');
  const from = ctx.scene?.gatherScreenPos() ?? { x: innerWidth / 2, y: innerHeight / 2 };
  // "+2 나무" rising where it came from
  const label = h('div', { class: 'gain-text' }, icon(id, undefined, { small: true }), `+${n} ${itemName(id)}`);
  label.style.left = from.x + 'px';
  label.style.top = from.y + 'px';
  document.body.append(label);
  setTimeout(() => label.remove(), 1300);
  sfx('pick', 0.7);
  if (!bag) return;
  // the icon flies into the bag
  const to = bag.getBoundingClientRect();
  const fly = h('div', { class: 'gain-fly' }, icon(id));
  fly.style.left = from.x + 'px';
  fly.style.top = from.y + 'px';
  document.body.append(fly);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fly.style.transform = `translate(${to.left + to.width / 2 - from.x}px, ${to.top + to.height / 2 - from.y}px) scale(0.45)`;
    fly.style.opacity = '0.2';
  }));
  setTimeout(() => {
    fly.remove();
    bag.classList.remove('bump');
    void bag.offsetWidth; // restart the animation
    bag.classList.add('bump');
    const badge = h('span', { class: 'bag-plus' }, `+${n}`);
    bag.append(badge);
    setTimeout(() => badge.remove(), 900);
  }, 620);
}

/** Reel in: the reel clicks once a fish is on (while the line just waits it does nothing). */
function reel() {
  if (state.me?.fishing && state.me.fishing.phase !== 'wait') sfx('fish_reel');
  act('reel');
}

// ---------------------------------------------------------------- server UI events
function routeUi(ev: Extract<GameEvent, { k: 'ui' }>) {
  const data = ev.data as Record<string, unknown>;
  switch (ev.ui) {
    case 'shop': return showShop(data);
    case 'container':
      // a lid opens (not when the open window just refreshes)
      if (data.slots && !sheetOpen('cont')) sfx('chest');
      return showContainer(data as never);
    case 'struct': {
      const s = data.s as Struct | undefined;
      if (s && (s.kind === 'container' || s.kind === 'cabinet') && !sheetOpen('struct:' + s.id)) sfx('chest');
      return showStruct(data as never);
    }
    case 'vend': return showVend(data as never);
    case 'pin': return pinDialog(data as never);
    case 'houseSetup': return houseSetupDialog(Number(data.id));
    case 'place': return startPlacing(Number(data.slot), String(data.kind));
    case 'map': return openMap();
    case 'recipesCraft': return recipeBook('craft');
    case 'recipesCook': return recipeBook('cook');
    case 'people': return showPeople(data as never);
    case 'ptrade': return showTrade((ev.data ?? null) as never);
  }
}

function achPopup(name: string, desc: string) {
  sfx('ach');
  achToast(name, desc);
}

/** An animal hunted for the hundredth time: mine to ride from now on. */
function mountPopup(id: string) {
  sfx('ach');
  const el = h('div', { class: 'catch-pop r-legendary mount-pop' }, beastPic(id),
    h('div', null, h('div', { class: 'muted' }, `${MOUNT_KILLS}마리 사냥 · 새 탈것`), h('b', null, `${josa(mountName(id), '을', '를')} 탈 수 있어요!`),
      h('div', { class: 'muted' }, '화면 위쪽 버튼으로 타고 내려요.')));
  // beside the item gains (not in #ui, which lies under them): the meat of the kill flies to the bag behind the card
  document.body.append(el);
  setTimeout(() => el.classList.add('out'), 4200);
  setTimeout(() => el.remove(), 4800);
}

function catchPopup(ev: { fish: string; cm?: number; g?: number; best?: 'me' | 'island'; again?: boolean }) {
  const d = ITEMS[ev.fish];
  const size = ev.cm && ev.g ? fmtSize({ cm: ev.cm, g: ev.g }) : '';
  if (ev.again) {
    // a kind caught before: a short line at the top, the big card is for new kinds
    const rec = ev.best === 'island' ? ' · 🏆 섬 기록!' : ev.best === 'me' ? ' · 개인 기록!' : '';
    toast(`${d.name} 낚음${size ? ' · ' + size : ''}${rec}`, ev.best ? 'event' : 'good');
    return;
  }
  const badge = ev.best === 'island' ? h('span', { class: 'rec-badge island' }, '🏆 섬 기록!') : ev.best === 'me' ? h('span', { class: 'rec-badge' }, '개인 기록!') : null;
  const el = h('div', { class: 'catch-pop r-' + (d.rarity ?? 'common') }, icon(ev.fish),
    h('div', null, h('div', { class: 'muted' }, rarityLabel(d.rarity) + ' 물고기'), h('b', null, d.name + ' 낚음!'),
      size ? h('div', { class: 'catch-size' }, size, badge) : null, h('div', { class: 'muted' }, `약 ${mk(d.value)}`)));
  document.getElementById('ui')!.append(el);
  setTimeout(() => el.classList.add('out'), 2200);
  setTimeout(() => el.remove(), 2800);
}

// ---------------------------------------------------------------- minimap
function drawMinimap() {
  const cv = document.getElementById('minimap') as HTMLCanvasElement | null;
  const ent = state.myEnt();
  if (!cv || !ent || !state.map) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const css = cv.clientWidth || 110;
  if (cv.width !== Math.round(css * dpr)) {
    cv.width = Math.round(css * dpr);
    cv.height = Math.round(css * dpr);
  }
  const g = cv.getContext('2d')!;
  const span = 70; // tiles shown across
  const px = ent.rx / TILE;
  const py = ent.ry / TILE;
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#1f5683';
  g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(mapImage(), px - span / 2, py - span / 2, span, span, 0, 0, cv.width, cv.height);
  const sc = cv.width / span;
  const toX = (wx: number) => (wx / TILE - (px - span / 2)) * sc;
  const toY = (wy: number) => (wy / TILE - (py - span / 2)) * sc;
  for (const v of state.ents.values()) {
    if (v.snap.id === state.myId) continue;
    if (v.snap.k === 'p') g.fillStyle = '#ffffff';
    else if (v.snap.k === 'c') g.fillStyle = CREATURES[v.snap.s!]?.behavior === 'flee' ? '#a5d6a7' : '#ff7043';
    else continue;
    g.fillRect(toX(v.rx) - 2 * dpr, toY(v.ry) - 2 * dpr, 4 * dpr, 4 * dpr);
  }
  for (const s of state.structs.values()) {
    if (s.house && s.owner === state.me?.pid) {
      g.fillStyle = '#ffd54f';
      g.fillRect(toX(s.x) - 3 * dpr, toY(s.y) - 3 * dpr, 6 * dpr, 6 * dpr);
    }
  }
  for (const m of state.markers.values()) {
    if (m.until < state.serverTime) continue;
    g.fillStyle = '#e040fb';
    g.beginPath();
    g.arc(Math.max(4, Math.min(cv.width - 4, toX(m.x))), Math.max(4, Math.min(cv.height - 4, toY(m.y))), 4 * dpr, 0, Math.PI * 2);
    g.fill();
  }
  // caves: the way out when inside one (pinned to the edge, pointing, when it's
  // off the map); the mouth when it's in view up above
  const inCave = state.me?.climate === Biome.CAVE;
  for (const c of state.map.caves) {
    const at = inCave ? c.in : c.out;
    let mx = toX(at.x);
    let my = toY(at.y);
    const r = 10 * dpr;
    const inView = mx > r && my > r && mx < cv.width - r && my < cv.height - r;
    if (!inView) {
      if (!inCave) continue;
      const cx = cv.width / 2;
      const cy = cv.height / 2;
      const a = Math.atan2(my - cy, mx - cx);
      const lim = cv.width / 2 - r - 2 * dpr;
      const k = lim / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
      mx = cx + Math.cos(a) * k;
      my = cy + Math.sin(a) * k;
      g.fillStyle = '#ffd54f';
      g.beginPath();
      g.moveTo(mx + Math.cos(a) * r * 1.25, my + Math.sin(a) * r * 1.25);
      g.lineTo(mx + Math.cos(a + 2.4) * r * 0.9, my + Math.sin(a + 2.4) * r * 0.9);
      g.lineTo(mx + Math.cos(a - 2.4) * r * 0.9, my + Math.sin(a - 2.4) * r * 0.9);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255, 230, 150, 0.85)';
    g.beginPath();
    g.arc(mx, my, r * 0.95, 0, Math.PI * 2);
    g.fill();
    drawArt(g, inCave ? 'ui_door' : 'ui_cave', mx - r * 0.85, my - r * 0.85, r * 1.7);
  }
  // quest destinations, pinned to the edge (with an arrow) when off the minimap
  if (!inCave) {
    for (const q of questTargets(state.me)) {
      let mx = toX(q.x);
      let my = toY(q.y);
      const r = 7 * dpr;
      if (!(mx > r && my > r && mx < cv.width - r && my < cv.height - r)) {
        const cx = cv.width / 2;
        const cy = cv.height / 2;
        const a = Math.atan2(my - cy, mx - cx);
        const lim = cv.width / 2 - r - 3 * dpr;
        const k = lim / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        mx = cx + Math.cos(a) * k;
        my = cy + Math.sin(a) * k;
        g.fillStyle = q.turnIn ? '#3c9f66' : '#f6b73c';
        g.beginPath();
        g.moveTo(mx + Math.cos(a) * r * 1.6, my + Math.sin(a) * r * 1.6);
        g.lineTo(mx + Math.cos(a + 2.3) * r, my + Math.sin(a + 2.3) * r);
        g.lineTo(mx + Math.cos(a - 2.3) * r, my + Math.sin(a - 2.3) * r);
        g.closePath();
        g.fill();
      }
      drawQuestPin(g, mx, my, r, q.turnIn);
    }
  }
  g.fillStyle = '#ff1744';
  g.beginPath();
  g.arc(cv.width / 2, cv.height / 2, 3.5 * dpr, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = dpr;
  g.stroke();
}

export function hudCurrentSheet() {
  return currentSheet();
}

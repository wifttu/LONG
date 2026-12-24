// Bottom-sheet panels: inventory & progress, shops, containers, structures,
// crafting, cooking and small dialogs.

import { ARROW_MAX, BASE_SLOTS, CLAIM_RADIUS, SURFACE_H } from '../../shared/constants';
import { CREATURES, isPerson } from '../../shared/data/creatures';
import { PET_BY_ID, josa, petName } from '../../shared/data/pets';
import { FISH, FISH_WHEN_HINT, ITEMS, PAINTABLE, compendiumItems, type CompendiumCat, type EquipSlot } from '../../shared/data/items';
import { ACHIEVEMENTS, FAME_COST, QUESTS, type Objective } from '../../shared/data/progress';
import { RECIPES, matchCooking, partsOf, storeWorth, type Recipe } from '../../shared/data/recipes';
import { SHOPS, sellTotal } from '../../shared/data/shops';
import { STORE_SKINS } from '../../shared/data/skins';
import { talkLine } from '../../shared/data/dialogue';
import { taskLabel } from '../../shared/sim/daily';
import type { ContestView } from '../../shared/sim/contest';
import type { PetOffer } from '../../shared/sim/pets';
import { fmtSize, fmtWeight } from '../../shared/sim/fishsize';
import { requestFee, requestTotal, type BoardRow, type BoardView, type RequestKind } from '../../shared/sim/board';
import { auctionFee, auctionable, type AuctionRow, type AuctionView } from '../../shared/sim/auction';
import { HOUSE_COLORS, HOUSE_UPGRADES, objectiveValue, recipeAvailable } from '../../shared/sim/actions';
import { growProblem } from '../../shared/sim/placement';
import { count } from '../../shared/sim/inventory';
import type { MeState, Slot, Stack, Struct } from '../../shared/sim/types';
import type { HouseLook } from '../three/house';
import { ctx } from '../ctx';
import { clearLocalSave } from '../net';
import { applyBackup, backupFileName, exportCode, readCode } from '../backup';
import { screenRows, setRow, slider, soundRows } from './devset';
import { state } from '../state';
import { Biome, T } from '../../shared/world/mapgen';
import { amountBox, art, cashNum, clear, coin, closePopup, closeSheet, compPct, confirmBox, currentSheet, drawArt, emojiIcon, fmtTime, h, icon, iconArt, itemName, mk, openSheet, popup, rarityLabel, refreshSheet, sheetOpen, toast } from './core';
import { drawNpcPin, drawQuestPin, questTargets } from './questnav';

const act = (a: string, extra: Record<string, unknown> = {}) => ctx.act(a, extra);

// ================================================================ inventory sheet
type InvTab = 'bag' | 'gear' | 'comp' | 'quest' | 'ach' | 'settings';
let invTab: InvTab = 'bag';
let compTab: CompendiumCat = 'fish';

export function openInventory(tab?: InvTab) {
  if (tab) invTab = tab;
  const render = () => {
    const me = state.me;
    if (!me) return;
    const tabs = h(
      'div',
      { class: 'tabs' },
      ...(
        [
          ['bag', '가방'],
          ['gear', '장비'],
          ['comp', '도감'],
          ['quest', '퀘스트'],
          ['ach', '업적'],
          ['settings', '설정'],
        ] as [InvTab, string][]
      ).map(([id, label]) => h('button', { class: 'tab' + (invTab === id ? ' on' : ''), onclick: () => { invTab = id; render(); } }, label)),
    );
    let body: HTMLElement;
    switch (invTab) {
      case 'gear': body = gearTab(me); break;
      case 'comp': body = compTabView(me); break;
      case 'quest': body = questTab(me); break;
      case 'ach': body = achTab(me); break;
      case 'settings': body = settingsTab(); break;
      default: body = bagTab(me);
    }
    openSheet('inv', '내 정보', body, { tabs, refresh: render, full: true });
  };
  render();
}

let bagSel: number | null = null;

/** Two side-by-side panes (landscape): each with a title row and its own scroll. */
export function dual(...panes: HTMLElement[]): HTMLElement {
  return h('div', { class: 'dual' }, ...panes);
}
export function pane(title: string | HTMLElement, tools: HTMLElement | null, ...body: (HTMLElement | null)[]): HTMLElement {
  return h('div', { class: 'pane' }, h('div', { class: 'pane-head' }, h('div', { class: 'pane-title' }, title), tools), h('div', { class: 'pane-body' }, ...body));
}

function bagTab(me: MeState): HTMLElement {
  const used = me.inv.filter(Boolean).length;
  if (bagSel !== null && !me.inv[bagSel]) bagSel = null;
  const left = pane(
    h('span', null, '가방 ', h('span', { class: 'cap' }, `${used}/${me.inv.length}`)),
    h('div', { class: 'tools' }, h('span', { class: 'move-hint' }, '끌어서 옮기기'), h('button', { class: 'btn ghost small', onclick: () => act('sort') }, '정리')),
    slotGrid(me.inv, (i) => { bagSel = bagSel === i ? null : i; refreshSheet(); }, { sel: bagSel, onDrop: (a, b) => { if (bagSel === a) bagSel = b; act('slotMove', { from: a, to: b }); } }),
  );
  const right = bagSel !== null ? itemDetail(bagSel) : pane(
    '소지품',
    null,
    h(
      'div',
      { class: 'purse' },
      h('div', { class: 'purse-row gold' }, h('span', null, coin(), '소지금'), cashNum(me.mk, { class: 'cash', 'aria-label': mk(me.mk) })),
      h('div', { class: 'purse-row' }, h('span', null, art('ammo_box'), '탄약'), h('b', null, `${me.ammo} / ${me.ammoMax}`)),
      h('div', { class: 'purse-row' }, h('span', null, art('arrow_box'), '화살'), h('b', null, `${me.arrows} / 25`)),
      me.fuel ? h('div', { class: 'purse-row' }, h('span', null, art('fuel'), '연료'), h('b', null, `${me.fuel}초`)) : null,
    ),
    h('div', { class: 'hint' }, '아이템을 누르면 여기에 자세한 정보와 사용 버튼이 나옵니다.'),
    h('button', { class: 'btn ghost small', onclick: () => amountBox('mk 버리기', me.mk, (n) => act('dropMk', { n }), 10, 'mk') }, 'mk 버리기'),
  );
  return dual(left, right);
}

export function slotGrid(slots: Slot[], onTap: (i: number) => void, opts: { extraFrom?: number; sel?: number | null; onDrop?: (a: number, b: number) => void } = {}): HTMLElement {
  const grid = h('div', { class: 'grid' + (opts.onDrop ? ' draggable' : '') });
  slots.forEach((s, i) => {
    const extra = opts.extraFrom !== undefined ? i >= opts.extraFrom : i >= BASE_SLOTS;
    const cell = h(
      'button',
      { class: 'slot' + (extra ? ' extra' : '') + (s ? ' full' : '') + (opts.sel === i ? ' sel' : ''), 'data-i': String(i), onclick: () => {
        if (grid.dataset.dragged) return void delete grid.dataset.dragged;
        if (!s) return;
        cell.classList.add('tap');
        onTap(i);
      } },
      s ? icon(s.id, s.n) : null,
    );
    grid.append(cell);
  });
  if (opts.onDrop) dragSlots(grid, opts.onDrop);
  return grid;
}

/** Drag a filled slot onto another slot of the bag (move, merge or swap). The
 * panel may redraw mid-drag, so the drag follows the window, not this grid. */
function dragSlots(grid: HTMLElement, onDrop: (a: number, b: number) => void) {
  grid.addEventListener('pointerdown', (e) => {
    const cell = (e.target as HTMLElement).closest('.slot.full[data-i]') as HTMLElement | null;
    if (!cell) return;
    const from = Number(cell.dataset.i);
    const sx = e.clientX;
    const sy = e.clientY;
    const pid = e.pointerId;
    const art = (cell.querySelector('.icon') as HTMLElement | null)?.cloneNode(true) as HTMLElement | undefined;
    let ghost: HTMLElement | null = null;
    const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('.grid.draggable .slot[data-i]') as HTMLElement | null;
    const clearHover = () => document.querySelectorAll('.drop-hover').forEach((el) => el.classList.remove('drop-hover'));
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!ghost) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 10 || !art) return;
        ghost = h('div', { class: 'drag-ghost' }, art);
        document.body.append(ghost);
        document.querySelector(`.grid.draggable .slot[data-i="${from}"]`)?.classList.add('dragging');
      }
      ghost.style.transform = `translate(${ev.clientX - 29}px, ${ev.clientY - 29}px)`;
      clearHover();
      targetAt(ev.clientX, ev.clientY)?.classList.add('drop-hover');
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (!ghost) return;
      ghost.remove();
      clearHover();
      document.querySelector('.slot.dragging')?.classList.remove('dragging');
      // the click that follows a drag is not a tap
      document.querySelectorAll('.grid.draggable').forEach((g) => ((g as HTMLElement).dataset.dragged = '1'));
      setTimeout(() => document.querySelectorAll('.grid.draggable').forEach((g) => delete (g as HTMLElement).dataset.dragged), 60);
      const t = targetAt(ev.clientX, ev.clientY);
      const to = t ? Number(t.dataset.i) : -1;
      if (to >= 0 && to !== from) onDrop(from, to);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}

export function itemInfo(id: string): HTMLElement {
  const d = ITEMS[id];
  const lines: (string | HTMLElement)[] = [];
  if (d.desc) lines.push(d.desc);
  if (d.food) lines.push(`에너지 ${d.food.energy > 0 ? '+' : ''}${d.food.energy}${d.food.heavy ? ' ● 소화 필요' : ''}`);
  if (d.raw) lines.push('익혀서 먹어야 합니다.');
  if (d.weapon) {
    const w = d.weapon;
    lines.push(`대미지 ${w.dmg}${w.pellets ? '×' + w.pellets : ''}${w.burst ? '×' + w.burst + ' 점사' : ''} · 초당 ${w.rate}회 · 사거리 ${w.range}${w.auto ? ' · 연사' : ''}${w.ammo === 'arrow' ? ' · 화살' : w.ammo === 'ammo' ? ' · 탄약' : w.ammo === 'fuel' ? ' · 연료' : ''}`);
    if (w.falloff) lines.push(`거리에 따라 대미지 최대 ${Math.round(w.falloff * 100)}% 감소`);
  }
  if (d.rod) lines.push(`낚시 속도 ×${d.rod.speed} · 거리 ${d.rod.range}${d.rod.noDeplete ? ' · 낚시터 고갈 없음' : ''}`);
  if (d.slots) lines.push(`배낭 +${d.slots}칸`);
  lines.push(`기준 가치: ${mk(d.value)}`);
  return h('div', { class: 'info' }, ...lines.map((l) => h('div', null, l)));
}

/** Action buttons for the bag item in slot i. */
function itemButtons(i: number, after: () => void = () => {}): HTMLElement[] {
  const me = state.me!;
  const s = me.inv[i];
  if (!s) return [];
  const d = ITEMS[s.id];
  const btns: HTMLElement[] = [];
  const b = (label: string, f: () => void, cls = 'btn') => btns.push(h('button', { class: cls, onclick: () => { after(); f(); } }, label));
  if (d.food && !d.raw) b('먹기', () => act('use', { slot: i }));
  if (d.equip) b('장착', () => act('equip', { slot: i }));
  if (d.seed) b('땅에 심기', () => act('use', { slot: i }));
  if (d.place) b('설치하기', () => { closeSheet(); act('use', { slot: i }); });
  if (d.blueprint) b('공부하기', () => act('use', { slot: i }));
  if (d.tool && !d.equip && d.tool !== 'paint') {
    const labels: Record<string, string> = { ammo_box: '탄띠에 넣기', arrow_box: '화살통에 넣기', hot_pack: '흔들기', bait: '미끼 달기', research_bp: '연구하기', treasure: '지도 펼치기', boat: '보트 타기/내리기', map: '지도 보기', book_craft: '읽기', book_cook: '읽기' };
    b(labels[d.tool] ?? '사용', () => {
      if (d.tool === 'map') openMap();
      else if (d.tool === 'book_craft') recipeBook('craft');
      else if (d.tool === 'book_cook') recipeBook('cook');
      else act('use', { slot: i });
    });
  }
  if (s.id === 'empty_bottle') b('물 채우기', () => act('use', { slot: i }));
  if (s.n > 1) b('나누기', () => amountBox(`${d.name} 나누기 (몇 개를 뗄까요?)`, s.n - 1, (n) => act('split', { slot: i, n }), Math.floor(s.n / 2)), 'btn ghost');
  b('버리기', () => (s.n > 1 ? amountBox(`${d.name} 버리기`, s.n, (n) => act('drop', { slot: i, n }), s.n) : act('drop', { slot: i, n: 1 })), 'btn ghost');
  return btns;
}

const RARITY_STARS: Record<string, number> = { common: 1, rare: 3, epic: 4, legendary: 5 };

/** Item card: coloured header with name and rarity, big icon, description and actions. */
function itemCard(id: string, n: number, buttons: HTMLElement[]): HTMLElement {
  const d = ITEMS[id];
  const r = d.rarity ?? 'common';
  return h(
    'div',
    { class: 'item-card r-' + r },
    h(
      'div',
      { class: 'item-card-head' },
      h('div', { class: 'item-card-icon' }, iconArt(id) ?? emojiIcon(id), n > 1 ? h('span', { class: 'item-card-n' }, '×' + n) : null),
      h(
        'div',
        { class: 'item-card-text' },
        h('div', { class: 'item-card-name' }, d.name),
        h('div', { class: 'item-card-sub' }, h('span', { class: 'tag' }, catLabel(d.cat)), h('span', { class: 'tag r-' + r }, rarityLabel(r) || '일반')),
        h('div', { class: 'stars' }, '★'.repeat(RARITY_STARS[r] ?? 1)),
      ),
    ),
    h('div', { class: 'item-card-body' }, itemInfo(id), d.cat === 'fish' ? fishRecords(id) : null),
    buttons.length ? h('div', { class: 'item-card-btns' }, ...buttons) : null,
  );
}

/** My biggest of this fish and the island's (who caught it). */
function fishRecords(id: string): HTMLElement {
  const mine = state.me?.fishBest?.[id];
  const isl = state.fishRec.get(id);
  return h('div', { class: 'fish-rec' },
    h('div', null, h('span', { class: 'tag' }, '내 기록'), ' ', mine ? fmtSize(mine) : '아직 없음'),
    h('div', null, h('span', { class: 'tag gold' }, '섬 기록'), ' ', isl ? `${fmtSize(isl)} · ${isl.name}` : '아직 없음'),
  );
}

const CAT_LABEL: Record<string, string> = {
  fish: '물고기', cooked: '요리', meat: '고기', berry: '열매', flower: '꽃', crop: '작물', mushroom: '버섯', fruit: '과일', ingredient: '식재료',
  resource: '자원', part: '부품', tool: '도구', weapon: '무기', ammo: '탄약', explosive: '폭발물', hat: '모자', back: '등 장비', gadget: '장치',
  belt: '벨트', furniture: '가구', seed: '씨앗', trophy: '전리품', valuable: '귀중품', blueprint: '청사진', key: '열쇠', misc: '잡화',
};
function catLabel(cat?: string): string {
  return (cat && CAT_LABEL[cat]) || '아이템';
}

function itemDetail(i: number): HTMLElement {
  const me = state.me!;
  const s = me.inv[i]!;
  return h('div', { class: 'pane detail' }, h('div', { class: 'pane-body' }, itemCard(s.id, s.n, itemButtons(i))));
}


const EQUIP_LABEL: Record<EquipSlot, string> = { hand: '손', hat: '모자', back: '등', gadget: '장치', belt: '벨트' };

/** pictures shown faintly in an empty equipment slot */
const EQUIP_ICON: Record<EquipSlot, string> = { hand: 'ui_hand', hat: 'hat_fishing', back: 'backpack_hike', gadget: 'satcom', belt: 'ammo_pouch' };
const BUFF_NAMES: Record<string, string> = {
  cold_resist_50: '추위 저항 50%', cold_resist_60: '추위 저항 60%', cold_resist_80: '추위 저항 80%', cold_resist_90: '추위 저항 90%', gun_resist_30: '총기 피해 -30%',
  speed_5: '이동 +5%', speed_15: '이동 +15%', speed_25: '이동 +25%', speed_35: '이동 +35%', fish_luck: '낚시 행운', bait: '블루베리 미끼', bait_worm: '지렁이 미끼', bait_shrimp: '새우 미끼', bait_squid: '오징어 미끼', regen: '회복',
};

/** Item tile with its name right underneath. */
function namedTile(id: string | null, opts: { n?: number; unknown?: boolean; sel?: boolean; label?: string; sub?: string; ph?: string; onTap?: () => void } = {}): HTMLElement {
  const tile = h(
    'button',
    { class: 'slot' + (id ? ' full' : '') + (opts.unknown ? ' unknown' : '') + (opts.sel ? ' sel' : ''), onclick: () => opts.onTap?.() },
    id ? icon(id, opts.n, { unknown: opts.unknown }) : h('div', { class: 'icon empty ph' }, opts.ph ? art(opts.ph) : ''),
  );
  const name = opts.label ?? (id ? (opts.unknown ? '???' : itemName(id)) : '비어 있음');
  return h('div', { class: 'named' + (opts.unknown ? ' dim' : '') }, tile, h('div', { class: 'tile-name' }, name), opts.sub ? h('div', { class: 'tile-sub' }, opts.sub) : null);
}

function prog(pct: number, cls = ''): HTMLElement {
  return h('div', { class: 'prog ' + cls }, h('i', { style: `width:${Math.max(0, Math.min(100, pct))}%` }));
}

/** A painted gold star in the same outlined style as the atlas icons (for fame). */
const STAR_SVG = '<svg viewBox="0 0 48 48" class="ui-art" aria-hidden="true"><path d="M24 4.5l5.9 12.2 13.3 1.8-9.7 9.3 2.4 13.2L24 34.6 12.1 41l2.4-13.2-9.7-9.3 13.3-1.8z" fill="#4a3626" stroke="#4a3626" stroke-width="4" stroke-linejoin="round"/><path d="M24 8.6l4.9 10.1 11 1.5-8 7.7 2 10.9L24 33.5l-9.9 5.3 2-10.9-8-7.7 11-1.5z" fill="#f6cf55"/><path d="M24 8.6l4.9 10.1 11 1.5-3.4 3.3C31 21 26 20 21.6 16.2z" fill="#fde58f"/><circle cx="19.5" cy="20.5" r="2" fill="#fff" opacity=".8"/></svg>';
function starArt(): HTMLElement {
  const s = h('span', { class: 'ui-art-wrap' });
  s.innerHTML = STAR_SVG;
  return s;
}

/** A record or status number on a small card. pic: a picture from the icon atlas, 'star', or a plain symbol. */
function statCard(pic: string, k: string, v: string | number): HTMLElement {
  const ic = pic === 'star' ? starArt() : /^[a-z_]+$/.test(pic) ? art(pic) : h('span', { class: 'star' }, pic);
  return h('div', { class: 'stat-card' }, h('div', { class: 'stat-ic' }, ic), h('div', { class: 'stat-v' }, String(v)), h('div', { class: 'stat-k' }, k));
}

/** What my equipment does, as short lines. */
function gearEffects(me: MeState): string[] {
  const out: string[] = [];
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
  const hat = me.equip.hat ? ITEMS[me.equip.hat.id]?.hat : undefined;
  for (const [k, v] of Object.entries(hat ?? {}) as [string, number][]) {
    const line: Record<string, string> = {
      spread: `탄퍼짐 ${pct(v - 1)}`, dmgDealt: `주는 피해 ${pct(v - 1)}`, dmgTaken: `받는 피해 ${pct(v - 1)}`, fishSpeed: `낚시 속도 ${pct(v - 1)}`,
      showFish: '낚시터의 어종이 보임', harvest: `수확 2배 확률 ${Math.round(v * 100)}%`, regen: `기력 서서히 회복`, speed: `이동 속도 ${pct(v - 1)}`,
      sellBonus: `판매 가격 ${pct(v - 1)}`, fareDiscount: `뱃삯 ${pct(v - 1)}`, wood: `벌목 나무 ×${v}`, lootDouble: `보급 상자 2배 확률 ${Math.round(v * 100)}%`,
      cookSpeed: `요리 속도 ${pct(v - 1)}`, mine: `채굴량 ${pct(v - 1)}`, cold: `추위 피해 ${pct(v - 1)}`,
    };
    if (line[k]) out.push(line[k]);
  }
  const back = me.equip.back ? ITEMS[me.equip.back.id] : undefined;
  if (back?.slots) out.push(`가방 +${back.slots}칸`);
  if (me.equip.gadget?.id === 'satcom') out.push('좌표 표시 · 전체·팀 채팅');
  if (me.equip.belt?.id === 'ammo_pouch') out.push('탄약 최대치 2배');
  return out;
}

/** A filled equipment slot: what it is, and take it off. */
function equippedCard(k: EquipSlot) {
  const s = state.me?.equip[k];
  if (!s) return;
  popup(itemCard(s.id, s.n, [
    h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'),
    h('button', { class: 'btn', onclick: () => { closePopup(); act('unequip', { slot: k }); } }, '해제'),
  ]));
}

/** An empty equipment slot: what in the bag can go there. */
function pickForSlot(k: EquipSlot) {
  const me = state.me;
  if (!me) return;
  const fits = me.inv.map((s, i) => ({ s, i })).filter((x): x is { s: Stack; i: number } => !!x.s && ITEMS[x.s.id]?.equip === k);
  // nothing in the bag fits here: no window at all
  if (!fits.length) return;
  popup(h('div', { class: 'gear-pick' },
    h('div', { class: 'gear-pick-title' }, `${EQUIP_LABEL[k]}에 장착하기`),
    h('div', { class: 'gear-pick-list' }, ...fits.map(({ s, i }) => h('button', { class: 'gear-pick-item', onclick: () => { closePopup(); act('equip', { slot: i }); } },
      icon(s.id, s.n), h('div', { class: 'gp-text' }, h('b', null, itemName(s.id)), h('small', null, ITEMS[s.id]?.desc ?? ''))))),
    h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '닫기')),
  ));
}

/** The pet card on the status list: tap to choose which pet comes along. */
function petChip(me: MeState): HTMLElement {
  const c = statCard(me.pet ? PET_BY_ID[me.pet]?.icon ?? '🐾' : '🐾', '펫', me.pet ? petName(me.pet) : me.pets.length ? '쉬는 중' : '없음');
  c.classList.add('tap');
  c.onclick = petPicker;
  return c;
}

function gearTab(me: MeState): HTMLElement {
  const now = state.serverTime;
  const slot = (k: EquipSlot) => {
    const s = me.equip[k];
    return h('div', { class: 'gs-slot' }, h('div', { class: 'eq-kind' }, EQUIP_LABEL[k]),
      namedTile(s?.id ?? null, { n: s?.n, ph: EQUIP_ICON[k], onTap: () => (s ? equippedCard(k) : pickForSlot(k)) }));
  };
  // my character in the middle, turned by dragging (a flat picture where 3D is not running)
  const skin = state.myEnt()?.snap.s ?? '';
  const fig = ctx.scene?.gearCanvas() ?? (STORE_SKINS.includes(skin) ? h('img', { class: 'gear-img', src: `assets/chars/${skin}.webp`, alt: '' }) : h('div', { class: 'gear-img' }));
  const buffs = me.buffs.filter((b) => b.until > now).map((b) => h('div', { class: 'buff' }, h('span', null, BUFF_NAMES[b.id] ?? b.id), h('b', null, fmtTime(b.until - now))));
  if (me.fullUntil > now) buffs.push(h('div', { class: 'buff warn' }, h('span', null, '● 소화 중'), h('b', null, fmtTime(me.fullUntil - now))));
  const fx = gearEffects(me);
  const e = Math.max(0, Math.min(100, me.energy));
  const bolts = h('div', { class: 'gs-bolts' + (e < 25 ? ' low' : '') }, ...Array.from({ length: 10 }, (_, i) => h('i', { class: e >= (i + 1) * 10 - 5 ? 'on' : '' })));
  const line = (k: string, v: string) => h('div', { class: 'gs-line' }, h('span', null, k), h('b', null, v));
  return dual(
    pane('내 캐릭터', h('div', { class: 'tools' }, h('span', { class: 'move-hint' }, '↔ 끌어서 돌려 보기')),
      h('div', { class: 'gear-stage' },
        h('div', { class: 'gear-col' }, slot('hat'), slot('hand'), slot('back')),
        h('div', { class: 'gear-fig' }, fig),
        h('div', { class: 'gear-col' }, slot('gadget'), slot('belt')),
      )),
    pane('상태', null,
      h('div', { class: 'gs-energy' }, h('span', { class: 'gs-k' }, '기력'), bolts, h('b', null, `${Math.round(e)}/100`)),
      h('div', { class: 'gs-chips' },
        statCard('star', '명성', '★'.repeat(me.fame) || '0'), statCard('ui_house', '집 슬롯', `${me.houseSlots}/${me.houseMax}`),
        statCard('ui_mount', '탈것', me.hasMount ? '순록' : '없음'), petChip(me), statCard('ui_chat', '팀', me.team || '없음')),
      h('div', { class: 'gs-lines' }, line('가방', `${me.inv.length}칸`), line('탄약', `${me.ammo}/${me.ammoMax}`), line('화살', `${me.arrows}/${ARROW_MAX}`)),
      // the two effect lists side by side, so both fit without scrolling
      h('div', { class: 'gs-fx2' },
        h('div', null,
          h('div', { class: 'sub-title' }, '장비 효과'),
          fx.length ? h('div', { class: 'gs-fx' }, ...fx.map((t) => h('div', null, t))) : h('div', { class: 'gs-none' }, '없음')),
        h('div', null,
          h('div', { class: 'sub-title' }, '받고 있는 효과'),
          buffs.length ? h('div', { class: 'buffs' }, ...buffs) : h('div', { class: 'gs-none' }, '없음'))),
    ),
  );
}

const COMP_TABS: [CompendiumCat, string, string, string][] = [
  ['fish', '물고기', '50%: 낚시섬 비밀 석호 · 100%: 베르그 상사 거래', 'cod'],
  ['trophy', '깃털·전리품', '50%: 사냥섬 비밀 사냥터 · 100%: 필로 거래', 'hazel_feather'],
  ['plant', '식물', '50%: 농사섬 비밀 정원 · 100%: 아넬리 거래', 'windflower'],
  ['mineral', '광물', '50%: 채굴섬 동굴 깊은 곳 · 100%: 광부 도윤 거래', 'pickaxe'],
  ['cooking', '요리', '요리사 마르코가 파는 요리 모자를 쓰면 요리가 빨라져요', 'fish_soup'],
  ['blueprint', '청사진', '배운 청사진마다 새 레시피 해금', 'research_bp'],
];

function compTabView(me: MeState): HTMLElement {
  const cats = COMP_TABS.map(([id, label, , pic]) => {
    const pct = compPct(me, id);
    return h('button', { class: 'side-tab' + (compTab === id ? ' on' : ''), onclick: () => { compTab = id; refreshSheet(); } },
      h('div', { class: 'side-tab-row' }, h('span', null, art(pic), label), h('b', null, pct + '%')), prog(pct, pct >= 100 ? 'gold' : ''));
  });
  const [, label, note] = COMP_TABS.find((c) => c[0] === compTab)!;
  const all = compendiumItems(compTab);
  const got = all.filter((id) => me.comp[compTab].includes(id)).length;
  const grid = h('div', { class: 'grid named-grid' });
  for (const id of all) {
    const known = me.comp[compTab].includes(id);
    const best = compTab === 'fish' && known ? me.fishBest?.[id] : undefined;
    // a fish not caught yet that bites only at some times says when
    const when = compTab === 'fish' && !known ? FISH.find((f) => f.id === id)?.when : undefined;
    grid.append(namedTile(id, { unknown: !known, sub: best ? fmtWeight(best.g) : when ? FISH_WHEN_HINT[when] : undefined, onTap: () => known && popup(itemCard(id, 1, [])) }));
  }
  return h(
    'div',
    { class: 'dual comp-layout' },
    pane('도감', null, h('div', { class: 'side-tabs' }, ...cats)),
    pane(h('span', null, label + ' ', h('span', { class: 'cap' }, `${got}/${all.length}`)), null, h('div', { class: 'reward-note' }, h('span', { class: 'tag gold' }, '보상'), note), grid),
  );
}

// ---------------------------------------------------------------- pictures on the upgrade window's sky tile
/** A small picture on the upgrade window's sky tile (wide: the size of the upgrade pictures). */
function skyPic(content: Node, cls = ''): HTMLElement {
  return h('div', { class: 'sky-pic' + (cls ? ' ' + cls : '') }, content);
}

/** A character's painted picture (an NPC or an animal), or an atlas picture when it has none. */
function charPic(sprite: string, fallback: string): HTMLElement {
  const img = h('img', { src: `assets/chars/${sprite}.webp`, alt: '' }) as HTMLImageElement;
  img.onerror = () => img.replaceWith(art(fallback, fallback, 'ico'));
  return img;
}

/** The house as it would look, drawn by the 3D view (the pictures of the upgrade window). */
function housePic(l: HouseLook, big = false): HTMLImageElement {
  const img = h('img', { class: 'upg-pic' + (big ? ' big' : ''), alt: '' }) as HTMLImageElement;
  ctx.scene?.housePicture(l, (url) => (img.src = url));
  return img;
}

/** Name line of an upgrade-window item: a gold badge, and a green pill once done. */
function upgHead(name: string, sub: string, badge?: string, done?: boolean | string): HTMLElement {
  return h('div', { class: 'upg-title' },
    h('div', { class: 'upg-name' }, name, badge ? h('span', { class: 'upg-badge' }, badge) : null, done ? h('span', { class: 'upg-done' }, done === true ? '완료' : done) : null),
    h('div', { class: 'upg-sub' }, sub));
}

const COMP_PIC: Record<CompendiumCat, string> = { fish: 'cod', trophy: 'feather', plant: 'poppy', cooking: 'ui_cook', blueprint: 'crafting_book', mineral: 'stone' };
const DAILY_PIC: Record<string, string> = { fish: 'cod', trees: 'wood', mined: 'stone', cooked: 'ui_cook', crafted: 'ui_tools', planted: 'seed_carrot', soldMk: 'ui_coin' };

/** What a quest goal is about: the item, the place, the animal or the person. */
function goalPic(o: Objective): HTMLElement {
  switch (o.type) {
    case 'have': case 'craft': return skyPic(icon(o.id, undefined, { small: true }));
    case 'place': return skyPic(ITEMS[o.kind] ? icon(o.kind, undefined, { small: true }) : art('stool', 'ui_house', 'ico'));
    case 'visit': return skyPic(art('ui_map', 'ui_map', 'ico'));
    case 'house': return skyPic(art('ui_house', 'ui_house', 'ico'));
    case 'comp': return skyPic(art(COMP_PIC[o.cat], 'crafting_book', 'ico'));
    case 'kill': return skyPic(charPic(o.creature, 'ui_warning'), 'char');
    case 'catch': return skyPic(art('cod', 'cod', 'ico'));
    case 'plant': return skyPic(art('seed_carrot', 'seed_carrot', 'ico'));
    case 'talk': return skyPic(charPic(SHOPS[o.npc]?.sprite ?? o.npc, 'ui_chat'), 'char');
  }
}

/** Today's three tasks: a picture, the task and its bar, the count, and the coins it pays. */
function dailyCard(me: MeState): HTMLElement | null {
  const d = me.daily;
  if (!d) return null;
  const rows = d.tasks.map((t) => {
    const cur = Math.max(0, Math.min(t.need, (me.stats[t.kind] ?? 0) - t.base));
    const num = (n: number) => (t.kind === 'soldMk' ? n.toLocaleString('ko-KR') : String(n));
    return h(
      'div',
      { class: 'q-goal' + (t.done ? ' done' : '') },
      skyPic(art(DAILY_PIC[t.kind] ?? 'ui_hand', 'ui_hand', 'ico')),
      h('div', { class: 'q-goal-t' }, taskLabel(t), prog((cur / t.need) * 100, t.done ? 'gold' : '')),
      h('span', { class: 'q-goal-n' }, `${num(cur)}/${num(t.need)}`),
      priceTag(t.reward),
      h('span', { class: 'q-chk' }),
    );
  });
  return h('div', { class: 'upg-group q-daily' }, h('div', { class: 'upg-tag' }, '오늘의 과제'), h('div', { class: 'q-note' }, '자정에 새 과제'), ...rows);
}

export function questTab(me: MeState): HTMLElement {
  const list = me.quests.map((q) => questCard(me, q.id, false));
  return h(
    'div',
    null,
    dailyCard(me),
    h('div', { class: 'q-head' }, h('div', { class: 'upg-banner' }, `진행 중인 퀘스트 ${me.quests.length}개`), h('span', { class: 'cap' }, `완료한 퀘스트 ${me.questsDone.length}개`)),
    list.length ? h('div', { class: 'q-grid' }, ...list) : h('div', { class: 'empty-card' }, h('div', { class: 'empty-ic' }, art('treasure_map')), h('div', null, '진행 중인 퀘스트가 없습니다.'), h('div', { class: 'hint' }, 'NPC 머리 위의 ! 표시를 찾아 말을 걸어보세요.')),
  );
}

/** A quest in the upgrade window's look: its name on the brown tab, each goal with its picture and a tick,
 * then the reward and what to do next (take it, hand it in, or how far along it is). */
function questCard(me: MeState, id: string, withButtons: boolean, shop?: { shop: string; x: number; y: number }): HTMLElement {
  const def = QUESTS[id];
  const active = me.quests.some((q) => q.id === id);
  const vals = def.objectives.map((o, i) => (active ? objectiveValue(null, me, id, i, o, (c) => compPct(me, c)) : null));
  const doneN = vals.filter((v) => v && v.cur >= v.need).length;
  const allDone = active && doneN === def.objectives.length;
  const goals = def.objectives.map((o, i) => {
    const v = vals[i];
    const done = !!v && v.cur >= v.need;
    return h(
      'div',
      { class: 'q-goal' + (done ? ' done' : '') },
      goalPic(o),
      h('span', { class: 'q-goal-t' }, objectiveText(o)),
      v && v.need > 1 && !done ? h('span', { class: 'q-goal-n' }, `${v.cur}/${v.need}`) : null,
      h('span', { class: 'q-chk' }),
    );
  });
  const rewards: HTMLElement[] = (def.reward.items ?? []).map((r) =>
    h('button', { class: 'q-rw', onclick: () => popup(itemCard(r.id, 1, [])) }, icon(r.id, undefined, { small: true }), h('span', null, itemName(r.id), h('small', null, ` ×${r.n}`))));
  if (def.reward.mk) rewards.push(priceTag(def.reward.mk));
  if (!rewards.length) rewards.push(h('span', { class: 'q-rw plain' }, '특별한 거래'));
  const giver = SHOPS[def.giver];
  const status = (cls: string, text: string) => h('span', { class: 'q-state ' + cls }, text);
  const progress = `진행 중 ${doneN}/${def.objectives.length}`;
  const next = withButtons && shop
    ? !active
      ? h('button', { class: 'btn small', onclick: () => act('quest', { op: 'accept', id, ...shop }) }, '수락')
      : allDone
        ? h('button', { class: 'btn small go', onclick: () => act('quest', { op: 'turnin', id, ...shop }) }, '완료하기')
        : status('doing', progress)
    : allDone ? status('ready', `${(def.report ? SHOPS[def.report] : giver)?.name ?? ''}에게 보고`) : status('doing', progress);
  return h(
    'div',
    { class: 'upg-group q-card' + (allDone ? ' ready' : active ? '' : ' new') },
    h('div', { class: 'upg-tag' }, def.name),
    !withButtons && giver ? h('div', { class: 'q-note who' }, giver.sprite ? charPic(giver.sprite, 'ui_chat') : null, giver.name) : null,
    h('div', { class: 'q-desc' }, def.desc),
    h('div', { class: 'q-goals' }, ...goals),
    h('div', { class: 'q-foot' }, h('span', { class: 'upg-badge' }, '보상'), h('div', { class: 'q-rws' }, ...rewards), next),
  );
}

function objectiveText(o: (typeof QUESTS)[string]['objectives'][number]): string {
  switch (o.type) {
    case 'have': return `${itemName(o.id)} ${o.n}개 ${o.consume ? '납품' : '보유'}`;
    case 'visit': return `${state.map.regions.find((r) => r.id === o.loc)?.name ?? o.loc} 방문`;
    case 'craft': return `${itemName(o.id)} 제작`;
    case 'place': return o.kind === '*' ? `가구 ${o.n ?? 1}개 설치` : `${itemName(o.kind)} 설치`;
    case 'house': return '텐트를 집으로 업그레이드';
    case 'comp': return `도감 ${o.pct}% 달성`;
    case 'kill': return `${CREATURES[o.creature]?.name ?? o.creature} ${o.n}${isPerson(o.creature) ? '명' : '마리'} 처치`;
    case 'catch': return `물고기 ${o.n}마리 잡기`;
    case 'plant': return `씨앗 ${o.n}개 심기`;
    case 'talk': return `${SHOPS[o.npc]?.name ?? o.npc}에게 말 걸기`;
  }
}

function achTab(me: MeState): HTMLElement {
  const got = me.ach.length;
  const st = me.stats;
  return h(
    'div',
    null,
    h('div', { class: 'quest-head' }, h('span', null, `${got} / ${ACHIEVEMENTS.length} 달성`), prog((got / Math.max(1, ACHIEVEMENTS.length)) * 100, 'gold wide')),
    h('div', { class: 'sub-title' }, '기록'),
    h('div', { class: 'stat-grid ach-stats' },
      statCard('cod', '잡은 물고기', st.fish ?? 0), statCard('hatchet', '벤 나무', st.trees ?? 0), statCard('ui_tools', '제작', st.crafted ?? 0),
      statCard('stool', '설치', st.placed ?? 0), statCard('seed_carrot', '심은 씨앗', st.planted ?? 0), statCard('machete', '처치', st.kills ?? 0), statCard('ui_sad', '사망', st.deaths ?? 0)),
    h('div', { class: 'sub-title' }, '업적'),
    h('div', { class: 'ach-grid' }, ...ACHIEVEMENTS.map((a) => {
      const on = me.ach.includes(a.id);
      return h('div', { class: 'ach-card' + (on ? ' on' : '') }, h('div', { class: 'ach-badge' }, on ? h('span', { class: 'star' }, '★') : art('ui_lock')), h('div', { class: 'ach-text' }, h('div', { class: 'ach-name' }, a.name), h('div', { class: 'ach-desc' }, a.desc)));
    })),
  );
}


// ---------------------------------------------------------------- save backup
async function backupOut() {
  // save right now so the code has the latest
  (ctx.conn as unknown as { persist?: () => void }).persist?.();
  const code = await exportCode();
  const box = h('textarea', { class: 'input backup-code', readonly: 'readonly', rows: '4' }) as HTMLTextAreaElement;
  box.value = code;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast('백업 코드를 복사했어요.', 'good');
    } catch {
      // clipboard blocked: select it so a long press can copy
      box.focus();
      box.select();
      toast('코드를 길게 눌러 직접 복사해 주세요.', 'info');
    }
  };
  const save = () => {
    try {
      const url = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
      const a = h('a', { href: url, download: backupFileName() }) as HTMLAnchorElement;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast('이 화면에서는 파일 저장이 막혀 있어요. 코드를 복사해 주세요.', 'bad');
    }
  };
  popup(
    h('div', { class: 'backup' },
      h('div', { class: 'card-title' }, '섬 백업'),
      h('p', { class: 'muted' }, `이 코드를 복사해 두거나 파일로 저장하세요. 다른 브라우저나 휴대폰에서 '백업 가져오기'로 이어서 할 수 있어요. (${(code.length / 1024).toFixed(0)}KB)`),
      box,
      h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'), h('button', { class: 'btn ghost', onclick: save }, '파일로 저장'), h('button', { class: 'btn', onclick: copy }, '코드 복사')),
    ),
  );
}

function backupIn() {
  const box = h('textarea', { class: 'input backup-code', rows: '4', placeholder: '백업 코드를 붙여 넣으세요' }) as HTMLTextAreaElement;
  const file = h('input', { type: 'file', accept: '.txt,text/plain', style: 'display:none' }) as HTMLInputElement;
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (f) box.value = await f.text();
  });
  const go = async () => {
    const b = await readCode(box.value);
    if (!b) return toast('백업 코드가 아니거나 잘려 있어요. 처음부터 끝까지 붙여 넣었는지 확인해 주세요.', 'bad');
    const when = new Date(b.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    confirmBox(`${when}에 만든 백업으로 바꿀까요? 지금 이 브라우저의 섬은 사라져요.`, () => {
      (ctx.conn as unknown as { close(): void }).close();
      try {
        applyBackup(b);
      } catch {
        return toast('저장 공간에 쓸 수 없어요.', 'bad');
      }
      location.reload();
    }, '불러오기');
  };
  popup(
    h('div', { class: 'backup' },
      h('div', { class: 'card-title' }, '백업 가져오기'),
      h('p', { class: 'muted' }, '내보낸 백업 코드를 붙여 넣거나 백업 파일을 여세요.'),
      box,
      file,
      h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '취소'), h('button', { class: 'btn ghost', onclick: () => file.click() }, '파일 열기'), h('button', { class: 'btn', onclick: go }, '불러오기')),
    ),
  );
}

function settingsTab(): HTMLElement {
  const cfg = state.cfg;
  const zoom = slider(60, 160, 1, Math.round((ctx.scene?.zoomMul ?? 1) * 100), (v) => ctx.scene?.setZoomMul(v / 100));
  return dual(
    pane(
      '화면 · 조작',
      null,
      setRow('화면 거리', zoom),
      ...screenRows(),
      h('div', { class: 'set-btns' },
        h('button', { class: 'btn ghost', onclick: () => location.reload() }, '타이틀로'),
        ctx.conn?.local ? h('button', { class: 'btn', onclick: () => backupOut() }, '백업 내보내기') : null,
        ctx.conn?.local ? h('button', { class: 'btn', onclick: () => backupIn() }, '백업 가져오기') : null,
        ctx.conn?.local ? h('button', { class: 'btn danger', onclick: () => confirmBox('저장된 섬을 지우고 처음부터 시작할까요?', () => { (ctx.conn as unknown as { close(): void }).close(); clearLocalSave(); location.reload(); }, '지우기') }, '세이브 삭제') : null),
    ),
    pane(
      '소리',
      null,
      ...soundRows(),
      h('div', { class: 'sub-title' }, '서버'),
      h('div', { class: 'server-card' }, h('div', { class: 'server-name' }, String(cfg.ServerName ?? '')), h('div', { class: 'hint' }, String(cfg.ServerMOTD ?? '')),
        h('div', { class: 'row wrap' }, h('span', { class: 'chip' }, cfg.PVP ? 'PVP' : 'PVE'), cfg.Hardcore ? h('span', { class: 'chip' }, '하드코어') : null, h('span', { class: 'chip' }, `집 최대 ${cfg.MaxTents}`), cfg.TentDecay ? h('span', { class: 'chip' }, `텐트 ${cfg.TentUpgradeHours}시간`) : null)),
      h('div', { class: 'sub-title' }, '조작법'),
      h('div', { class: 'howto' },
        h('div', null, h('b', null, '왼쪽 조이스틱'), ' 이동 (끝까지 밀면 달리기)'),
        h('div', null, h('b', null, '화면 드래그'), ' 시점 회전 · 두 손가락 확대'),
        h('div', null, h('b', null, '공격 버튼'), ' 공격 · 총은 화면 정면으로'),
        h('div', null, h('b', null, '채팅'), ' /kill /roll /team /emote /help')),
    ),
  );
}

// ================================================================ shop
let shopTab = 'buy';
let lastShop: Record<string, unknown> | null = null;

/** which line each person is on (a new one each time you come back) */
const talkSeen = new Map<string, number>();

export function showShop(data: Record<string, unknown>) {
  const isNew = !lastShop || lastShop.shop !== data.shop || !sheetOpen('shop');
  if (isNew && talkSeen.has(String(data.shop))) talkSeen.set(String(data.shop), talkSeen.get(String(data.shop))! + 1);
  else if (isNew) talkSeen.set(String(data.shop), 0);
  lastShop = data;
  if (isNew) {
    const sp = data.special as string;
    shopTab = sp === 'board' ? 'board' : sp === 'auction' ? 'auc' : sp === 'contest' ? 'contest' : sp === 'dock' ? 'dock' : sp === 'plane' ? 'plane' : sp === 'lri' ? 'lri' : sp === 'pets' ? 'pets' : sp === 'quest_only' ? 'quest' : (data.sells as unknown[] | undefined)?.length ? 'buy' : (data.buys as unknown[] | undefined)?.length || data.buyAll ? 'sell' : (data.trades as unknown[]).length ? 'trade' : 'quest';
  }
  renderShop();
}

function renderShop() {
  const d = lastShop!;
  const me = state.me!;
  const where = { shop: d.shop, x: d.x, y: d.y };
  const tabsDef: [string, string, boolean][] = [
    ['buy', '구매', !!(d.sells as unknown[] | undefined)?.length],
    ['sell', '판매', !!((d.buys as unknown[] | undefined)?.length || d.buyAll)],
    ['trade', '교환', !!(d.trades as unknown[]).length],
    ['quest', '퀘스트', !!(d.quests as unknown[]).length],
    ['dock', '항로', d.special === 'dock'],
    ['plane', '비행', d.special === 'plane'],
    ['lri', '서비스', d.special === 'lri'],
    ['pets', '펫·탈것', d.special === 'pets'],
    ['contest', '대회', d.special === 'contest'],
    ['board', '의뢰 목록', d.special === 'board'],
    ['mine', boardWaitingAny(d.board as BoardView | undefined) ? '내 의뢰 •' : '내 의뢰', d.special === 'board'],
    ['post', '의뢰 올리기', d.special === 'board'],
    ['auc', '경매 목록', d.special === 'auction'],
    ['aucmine', aucWaiting(d.auction as AuctionView | undefined) ? '내 경매 •' : '내 경매', d.special === 'auction'],
    ['aucpost', '출품하기', d.special === 'auction'],
  ];
  // a request just posted: show my requests (before the tabs are drawn, so the right one is lit)
  const bv = d.board as BoardView | undefined;
  if (bv && boardPostedAt >= 0 && bv.open > boardPostedAt) {
    boardPostedAt = -1;
    shopTab = 'mine';
  }
  // the same for a sale just put up
  const av = d.auction as AuctionView | undefined;
  if (av && aucPostedAt >= 0 && av.open > aucPostedAt) {
    aucPostedAt = -1;
    shopTab = 'aucmine';
  }
  const avail = tabsDef.filter((t) => t[2]);
  if (!avail.some((t) => t[0] === shopTab)) shopTab = avail[0]?.[0] ?? '';
  // the request board changes while others use it: a tab tap also fetches it again
  const tabs = h('div', { class: 'tabs' }, ...avail.map(([id, label]) => h('button', { class: 'tab' + (shopTab === id ? ' on' : ''), onclick: () => { shopTab = id; renderShop(); if (d.special === 'board' || d.special === 'auction') act('open', { kind: 'shop', ...where }); } }, label)));
  const body = h('div');
  // what they say: the greeting first, then a new line each visit or tap
  const shopId = String(d.shop);
  const hasHouse = [...state.structs.values()].some((st) => st.owner === me.pid && st.house?.stage === 'house');
  const line = talkLine(shopId, String(d.greet), talkSeen.get(shopId) ?? 0, { house: hasHouse });
  const bubble = h('button', { class: 'greet' + (line.more ? ' more' : ''), onclick: () => { talkSeen.set(shopId, (talkSeen.get(shopId) ?? 0) + 1); renderShop(); } }, line.text);
  body.append(h('div', { class: 'shop-top' }, bubble, money(me.mk)));
  // the hermit trades only with someone who did his errand: say where it comes from
  if (d.shop === 'hermit' && !me.unlocks.includes('hermit')) {
    body.append(h('div', { class: 'card warn' }, art('ui_lock'), me.quests.some((q) => q.id === 'hermit')
      ? ' 퀘스트를 완료하면 물건을 바꿔 줍니다.'
      : ` 은둔자는 아직 당신을 믿지 않습니다. ${SHOPS[QUESTS.hermit.giver].name}에서 퀘스트 '${QUESTS.hermit.name}'를 받아 오세요.`));
  }
  const list = h('div', { class: 'plist' });
  if (d.locked && ['buy', 'sell'].includes(shopTab)) {
    const req = d.require as { comp: CompendiumCat; pct: number };
    body.append(h('div', { class: 'card warn' }, art('ui_lock'), ` ${COMP_TABS.find((c) => c[0] === req.comp)?.[1]} 도감 ${req.pct}%를 채워야 거래할 수 있습니다. (현재 ${compPct(me, req.comp)}%)`));
  } else if (shopTab === 'buy') {
    for (const l of (d.sells as { id: string; price: number; qty: number; stock: number }[]) ?? []) {
      const def = ITEMS[l.id];
      if (!def) continue;
      const canAfford = me.mk >= l.price;
      list.append(
        priceRow(itemTile(l.id, l.qty), def.name, l.stock >= 0 ? `재고 ${l.stock}` : '', l.price,
          h('button', { class: 'btn small' + (canAfford ? '' : ' disabled'), onclick: () => act('buy', { ...where, id: l.id, n: 1 }) }, '구매'),
          h('button', { class: 'btn small ghost', onclick: () => amountBox(`${def.name} 구매 (${mk(l.price)}/개)`, Math.max(1, Math.min(l.stock >= 0 ? l.stock : 99, Math.floor(me.mk / l.price))), (n) => act('buy', { ...where, id: l.id, n })) }, '×N')),
      );
    }
    if (!(d.sells as unknown[])?.length) body.append(h('div', { class: 'hint' }, '지금은 파는 물건이 없습니다.'));
  } else if (shopTab === 'sell') {
    // what the shop pays right now, with how far the price of what I sold a lot has fallen
    const mine = new Map((d.mine as { id: string; price: number; demand: number }[]).map((x) => [x.id, x]));
    const buyAll = Number(d.buyAll ?? 0);
    // something that came into the bag after the window opened: its usual price
    const usual = (id: string) => {
      const price = (d.buys as { id: string; price: number }[]).find((b) => b.id === id)?.price ?? (buyAll ? Math.max(1, Math.floor(storeWorth(id) * buyAll)) : 0);
      return price ? { id, price, demand: 1 } : null;
    };
    me.inv.forEach((s, i) => {
      if (!s) return;
      const q = mine.get(s.id) ?? usual(s.id);
      if (!q) return;
      const all = s.n > 1 ? `모두 ${sellTotal(q.price, q.demand, s.n).total.toLocaleString('ko-KR')}` : '1개 가격';
      list.append(
        priceRow(itemTile(s.id, s.n), ITEMS[s.id].name, q.demand < 0.97 ? `${all} · 값 내려감` : all, q.price,
          h('button', { class: 'btn small', onclick: () => act('sell', { ...where, slot: i, n: 1 }) }, '1개'),
          s.n > 1 ? h('button', { class: 'btn small ghost', onclick: () => act('sell', { ...where, slot: i, n: s.n }) }, `모두(${s.n})`) : null),
      );
    });
    if (!list.childElementCount) body.append(h('div', { class: 'hint' }, '이 상점이 사는 물건이 가방에 없습니다.'));
    if (!buyAll) body.append(h('div', { class: 'hint' }, '매입 품목: ' + (d.buys as { id: string }[]).map((b) => itemName(b.id)).join(', ')));
    body.append(h('div', { class: 'hint' }, '같은 물건을 많이 팔수록 값이 조금씩 내려가고, 시간이 지나면 회복됩니다.'));
  } else if (shopTab === 'trade') {
    (d.trades as { give: Stack[]; get: Stack[] }[]).forEach((t, idx) => {
      const ok = t.give.every((g) => count(me.inv, g.id) >= g.n);
      list.append(
        h(
          'div',
          { class: 'rrow' + (ok ? '' : ' dim') },
          h('div', { class: 'rrow-name' }, t.get.map((g) => itemName(g.id)).join(', ')),
          h('div', { class: 'rrow-eq' }, ...t.give.map((g) => ingTile(g.id, count(me.inv, g.id) >= g.n, `${count(me.inv, g.id)}/${g.n}`)), h('span', { class: 'eq' }, '→'), ...t.get.map((g) => h('div', { class: 'ing out' }, itemTile(g.id, g.n))),
            h('button', { class: 'btn small rrow-btn' + (ok ? '' : ' disabled'), onclick: () => act('trade', { ...where, idx }) }, '교환')),
        ),
      );
    });
  } else if (shopTab === 'quest') {
    const offers = d.quests as { id: string }[];
    if (!offers.length) body.append(h('div', { class: 'hint' }, '받을 수 있는 퀘스트가 없습니다.'));
    list.className = 'q-grid';
    for (const q of offers) list.append(questCard(me, q.id, true, where as { shop: string; x: number; y: number }));
  } else if (shopTab === 'dock') {
    body.append(h('div', { class: 'hint' }, '배를 타고 다른 부두로 이동합니다.' + (me.equip.hat?.id === 'hat_navigator' ? ' (항해사 모자 할인 적용)' : '')));
    for (const dk of d.docks as { id: string; name: string; fare: number }[]) {
      list.append(priceRow(picTile('ui_suitcase'), dk.name, '배편', dk.fare, h('button', { class: 'btn small' + (me.mk >= dk.fare ? '' : ' disabled'), onclick: () => { act('travel', { dock: dk.id }); closeSheet(); } }, '출발')));
    }
    const boat = (d.sells as { id: string; price: number }[] | undefined)?.find((s) => s.id === 'boat');
    if (boat) list.append(priceRow(itemTile('boat'), '노 젓는 보트', '깊은 바다를 직접 건널 수 있습니다', boat.price, h('button', { class: 'btn small', onclick: () => act('buy', { ...where, id: 'boat', n: 1 }) }, '구매')));
  } else if (shopTab === 'plane') {
    for (const f of d.flights as { id: string; name: string; fare: number }[]) {
      list.append(priceRow(picTile('ui_suitcase'), f.name, '비행기', f.fare, h('button', { class: 'btn small' + (me.mk >= f.fare ? '' : ' disabled'), onclick: () => { act('fly', { to: f.id }); closeSheet(); } }, '탑승')));
    }
    body.append(h('div', { class: 'hint' }, '늪섬은 비행기로만 갈 수 있습니다. 유령을 조심하세요!'));
  } else if (shopTab === 'lri') {
    const l = d.lri as { slots: number; nextPrice: number | null; vault: boolean; vaultPrice: number; fame: number; fameNext: number | null };
    const max = state.cfg.MaxTents;
    const row = (...els: (HTMLElement | null)[]) => h('div', { class: 'upg-act' }, ...els);
    const btn = (label: string, ok: boolean, fn: () => void, cls = '') => h('button', { class: 'btn small' + cls + (ok ? '' : ' disabled'), onclick: () => ok && fn() }, label);
    const slot = h('div', { class: 'upg-item' },
      housePic({ floors: 1, color: '' }),
      h('div', { class: 'upg-body' },
        upgHead('집 슬롯', l.nextPrice ? `${l.slots + 1}번째 집을 지을 수 있게 돼요 (서버 최대 ${max}개)` : `집을 ${l.slots}개까지 가질 수 있어요`, `${l.slots}/${max}`, l.nextPrice ? undefined : '모두 구매'),
        l.nextPrice ? row(priceTag(l.nextPrice), btn('구매', me.mk >= l.nextPrice, () => act('lri', { op: 'slot' }))) : null));
    const vault = h('div', { class: 'upg-item' },
      skyPic(art('container', 'ui_lock', 'ico'), 'wide'),
      h('div', { class: 'upg-body' },
        upgHead('공용 금고', '모든 복지센터에서 열 수 있는 24칸 보관함', undefined, l.vault ? '해금됨' : undefined),
        l.vault ? row(btn('금고 열기', true, () => act('open', { kind: 'vault' }))) : row(priceTag(l.vaultPrice), btn('해금', me.mk >= l.vaultPrice, () => act('lri', { op: 'vault' })))));
    const fame = h('div', { class: 'upg-item' },
      skyPic(starArt(), 'wide'),
      h('div', { class: 'upg-body' },
        upgHead(`명성 ${l.fame}단계`, '명성을 올리면 이름 옆에 별이 붙고 집 슬롯이 늘어나요.', l.fame ? '★'.repeat(l.fame) : undefined, l.fameNext ? undefined : '최고 명성'),
        h('div', { class: 'upg-lock' }, '돈·가방·집·도감·퀘스트가 모두 초기화됩니다.'),
        l.fameNext ? row(priceTag(l.fameNext), btn('명성 올리기', me.mk >= l.fameNext, () => confirmBox(`${mk(l.fameNext!)}을 내고 명성을 올릴까요? 진행도가 초기화됩니다.`, () => act('fame'), '명성 올리기'), ' danger')) : null));
    body.append(h('div', { class: 'upg-cols' },
      h('div', { class: 'upg-col' }, h('div', { class: 'upg-group' }, h('div', { class: 'upg-tag' }, '집과 금고'), slot, vault)),
      h('div', { class: 'upg-col' }, h('div', { class: 'upg-group' }, h('div', { class: 'upg-tag' }, '명성'), fame))));
  } else if (shopTab === 'pets') {
    body.append(...petCards(d.pets as PetShopView, where));
  } else if (shopTab === 'contest') {
    body.append(...contestCards(d.contest as ContestView, where));
  } else if (d.special === 'board' && ['board', 'mine', 'post'].includes(shopTab)) {
    body.append(...boardCards(d.board as BoardView, where));
  } else if (d.special === 'auction' && ['auc', 'aucmine', 'aucpost'].includes(shopTab)) {
    body.append(...auctionCards(d.auction as AuctionView, where));
  }
  if (list.childElementCount) body.insertBefore(list, body.children[1] ?? null);
  openSheet('shop:' + d.shop, String(d.name), body, { tabs, refresh: renderShop });
}

// ---------------------------------------------------------------- the mount-and-pet merchant
type PetShopView = { need: number; pets: PetOffer[]; mount: PetOffer; out: string };

/** The merchant's list: the riding reindeer, then every pet, with how many of each I have hunted. */
function petCards(v: PetShopView, where: Record<string, unknown>): HTMLElement[] {
  const me = state.me!;
  const row = (o: PetOffer) => {
    const ready = o.kills >= v.need;
    const isMount = o.id === 'mount';
    const out = v.out === o.id;
    const sub = o.owned
      ? isMount ? '보유 중 · 🦌 버튼으로 타고 내려요' : out ? '데리고 다니는 중' : '보유 중 · 집에서 쉬는 중'
      : `사냥 ${Math.min(o.kills, v.need)}/${v.need}마리`;
    const btn = o.owned
      ? isMount ? null : h('button', { class: 'btn small' + (out ? ' ghost' : ''), onclick: () => act('pet', { ...where, op: out ? 'away' : 'out', id: o.id }) }, out ? '돌려보내기' : '데리고 다니기')
      : h('button', { class: 'btn small' + (ready && me.mk >= o.price ? '' : ' disabled'), onclick: () => act('pet', { ...where, op: 'buy', id: o.id }) }, '구매');
    return h('div', { class: 'prow' + (o.owned || ready ? '' : ' dim') },
      h('div', { class: 'slot full pic' }, h('div', { class: 'icon' }, o.icon)),
      h('div', { class: 'prow-main' },
        h('div', { class: 'prow-name' }, isMount ? o.name : `${o.name} 펫`),
        h('div', { class: 'prow-sub' }, sub),
        o.owned ? null : prog((o.kills / v.need) * 100, ready ? 'gold' : '')),
      o.owned ? null : priceTag(o.price),
      h('div', { class: 'prow-btns' }, btn));
  };
  return [
    h('div', { class: 'hint' }, `한 동물을 ${v.need}마리 사냥하면 그 동물의 펫을 살 수 있어요. 펫은 따라다니며 근처의 적을 먼저 알려 주고, 다치지 않아요.`),
    h('div', { class: 'sub-title' }, '탈것'),
    h('div', { class: 'plist' }, row(v.mount)),
    h('div', { class: 'sub-title' }, '펫'),
    h('div', { class: 'plist' }, ...v.pets.map(row)),
  ];
}

/** The pets I own: take one along, or send the one out back home. */
function petPicker() {
  const me = state.me;
  if (!me) return;
  const close = h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'));
  if (!me.pets.length) {
    popup(h('div', { class: 'gear-pick' },
      h('div', { class: 'gear-pick-title' }, '펫'),
      h('div', { class: 'muted' }, '본섬의 탈것·펫 상인에게서 살 수 있어요. 한 동물을 100마리 사냥하면 그 동물의 펫을 팔아요.'),
      close));
    return;
  }
  // three to a row, so even a dozen fit without scrolling
  popup(h('div', { class: 'gear-pick' },
    h('div', { class: 'gear-pick-title' }, '데리고 다닐 펫'),
    h('div', { class: 'gear-pick-list pet-pick' }, ...me.pets.map((id) => {
      const out = me.pet === id;
      return h('button', { class: 'gear-pick-item' + (out ? ' on' : ''), onclick: () => { closePopup(); if (!out) act('pet', { op: 'out', id }); } },
        h('div', { class: 'icon' }, PET_BY_ID[id]?.icon ?? '🐾'),
        h('div', { class: 'gp-text' }, h('b', null, petName(id)), out ? h('small', null, '함께 다니는 중') : null));
    })),
    h('div', { class: 'row end' },
      me.pet ? h('button', { class: 'btn ghost', onclick: () => { closePopup(); act('pet', { op: 'away' }); } }, '집으로 돌려보내기') : null,
      h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'))));
}

// ---------------------------------------------------------------- the players' request board
const BOARD_KIND: Record<RequestKind, string> = { deliver: '납품', buy: '구매 주문' };
/** the post form, kept while the window is redrawn */
const boardForm: { kind: RequestKind; item: string; n: number; mk: number } = { kind: 'deliver', item: '', n: 10, mk: 100 };
/** my open count when I pressed 'post': once it goes up, show my requests */
let boardPostedAt = -1;

function boardWaitingAny(v: BoardView | undefined): boolean {
  return !!v && (v.waiting.items.length > 0 || v.waiting.mk > 0);
}

/** A request's title: '나무 100개 가져오기' / '돌 30개 사요'. */
function boardTitle(r: { kind: RequestKind; item: string; n: number }): string {
  return r.kind === 'deliver' ? `${itemName(r.item)} ${r.n}개 가져오기` : `${itemName(r.item)} ${r.n}개 사요`;
}

/** Fill in a board row: the kind badge and title, and '개당' over a unit price. */
function boardRow(row: HTMLElement, r: { kind: RequestKind; item: string; n: number }): HTMLElement {
  row.querySelector('.prow-name')!.append(h('span', { class: 'rq-tag ' + r.kind }, BOARD_KIND[r.kind]), ' ', boardTitle(r));
  if (r.kind === 'buy') row.querySelector('.price')?.prepend(h('small', { class: 'rq-unit' }, '개당 '));
  return row;
}

function boardCards(v: BoardView, where: Record<string, unknown>): HTMLElement[] {
  const out: HTMLElement[] = [];
  const me = state.me!;
  if (shopTab === 'board') {
    const rows = v.rows.filter((r) => !r.mine && !r.closed);
    const list = h('div', { class: 'plist rq-list' });
    for (const r of rows) {
      const left = r.n - r.filled;
      const sub = `${r.name} · ${timeLeft(r.expires - v.now)} 남음` + (r.kind === 'buy' ? ` · 남은 수량 ${left}개` : '') + ` · 내 가방 ${r.have}개`;
      if (r.kind === 'deliver') {
        const ok = r.have >= left;
        list.append(priceRow(itemTile(r.item, r.n), '', sub, r.mk,
          h('button', { class: 'btn small' + (ok ? '' : ' disabled'), onclick: () => confirmBox(`${itemName(r.item)} ${left}개를 건네고 ${mk(r.mk)}을 받을까요?`, () => act('reqboard', { ...where, op: 'fill', id: r.id, n: left }), '건네기') }, '가져다주기')));
      } else {
        const most = Math.min(r.have, left);
        list.append(priceRow(itemTile(r.item, left), '', sub, r.mk,
          h('button', { class: 'btn small' + (most > 0 ? '' : ' disabled'), onclick: () => amountBox(`${itemName(r.item)} 팔기 (개당 ${mk(r.mk)})`, most, (k) => act('reqboard', { ...where, op: 'fill', id: r.id, n: k }), most) }, '팔기')));
      }
      boardRow(list.lastElementChild as HTMLElement, r);
    }
    if (rows.length) out.push(list);
    else out.push(h('div', { class: 'card' },
      h('div', null, '지금 올라온 다른 사람의 의뢰가 없습니다.'),
      h('div', { class: 'muted' }, '필요한 물건이 있으면 직접 의뢰를 올려 보세요. 다른 플레이어가 가져다줍니다.'),
      h('button', { class: 'btn small', onclick: () => { shopTab = 'post'; renderShop(); } }, '의뢰 올리기')));
  } else if (shopTab === 'mine') {
    if (boardWaitingAny(v)) {
      const what = [...v.waiting.items.map((it) => `${itemName(it.id)} ${it.n}개`), ...(v.waiting.mk ? [`돌려받을 ${mk(v.waiting.mk)}`] : [])].join(', ');
      out.push(h('div', { class: 'card ask' },
        h('div', { class: 'card-title' }, '📦 게시판 보관함'),
        h('div', null, what),
        h('button', { class: 'btn', onclick: () => act('reqboard', { ...where, op: 'collect' }) }, '받기')));
    }
    const mine = v.rows.filter((r) => r.mine);
    const list = h('div', { class: 'plist rq-list' });
    for (const r of mine) {
      const held = r.kind === 'deliver' ? r.mk : r.mk * (r.n - r.filled);
      const state_ = r.closed === 'done' ? '완료' : r.closed === 'expired' ? '기한 지남' : r.closed === 'cancelled' ? '내림'
        : (r.kind === 'buy' ? `${r.filled}/${r.n}개 받음 · ` : '기다리는 중 · ') + `${timeLeft(r.expires - v.now)} 남음`;
      const sub = state_ + (r.box ? ` · 받을 물건 ${r.box}개` : '');
      const btn = r.closed ? null : h('button', { class: 'btn small ghost', onclick: () => confirmBox(`의뢰를 내릴까요? 맡긴 ${mk(held)}은 돌려받고, 등록비는 돌려받지 못합니다.`, () => act('reqboard', { ...where, op: 'cancel', id: r.id }), '내리기') }, '내리기');
      const row = boardRow(priceRow(itemTile(r.item, r.n), '', sub, r.mk, btn), r);
      if (r.closed) row.classList.add('dim');
      list.append(row);
    }
    if (mine.length) out.push(list);
    else out.push(h('div', { class: 'hint' }, '올린 의뢰가 없습니다.'));
    out.push(h('div', { class: 'hint' }, `한 번에 ${v.maxOpen}개까지 올릴 수 있습니다 (지금 ${v.open}개). ${v.days}일이 지나면 마감되고, 남은 코인은 보관함에서 돌려받습니다.`));
  } else {
    out.push(...boardPostForm(v, where, me.mk));
  }
  return out;
}

function boardPostForm(v: BoardView, where: Record<string, unknown>, have: number): HTMLElement[] {
  const f = boardForm;
  const kinds = h('div', { class: 'row rq-kinds' }, ...(['deliver', 'buy'] as RequestKind[]).map((k) =>
    h('button', { class: 'chip' + (f.kind === k ? ' on' : ''), onclick: () => { f.kind = k; renderShop(); } }, BOARD_KIND[k])));
  const explain = f.kind === 'deliver'
    ? '정한 수량을 한 번에 가져다준 사람이 보상을 모두 받습니다.'
    : '여러 사람이 조금씩 팔 수 있습니다. 판 만큼 개당 가격을 받습니다.';
  const itemBtn = pickButton(f.item, () => itemPicker('의뢰할 물건 고르기', () => true, (id) => { f.item = id; renderShop(); }, renderShop));
  const field = (label: string, value: string, onTap: () => void) =>
    h('button', { class: 'rq-field', onclick: onTap }, h('small', null, label), h('b', null, value));
  const nField = field('수량', `${f.n}개`, () => amountBox('수량', v.maxN, (n) => { f.n = n; renderShop(); }, f.n, '개'));
  const mkLabel = f.kind === 'deliver' ? '보상 (전체)' : '개당 가격';
  const mkField = field(mkLabel, mk(f.mk), () => amountBox(mkLabel, f.kind === 'deliver' ? v.maxMk : Math.max(1, Math.floor(v.maxMk / f.n)), (n) => { f.mk = n; renderShop(); }, f.mk, 'mk'));
  const total = requestTotal(f.kind, f.n, f.mk);
  const fee = requestFee(total);
  const full = v.open >= v.maxOpen;
  const ok = !!f.item && have >= total + fee && !full && total <= v.maxMk;
  const why = full ? `의뢰는 한 번에 ${v.maxOpen}개까지 올릴 수 있습니다.` : !f.item ? '의뢰할 물건을 골라 주세요.' : total > v.maxMk ? `맡길 코인은 ${mk(v.maxMk)}까지입니다.` : have < total + fee ? '코인이 모자랍니다.' : '';
  const sum = h('div', { class: 'rq-sum' },
    h('span', null, `맡길 코인 ${mk(total)} + 등록비 ${mk(fee)} (${Math.round(v.fee * 100)}%)`),
    h('b', null, `= ${mk(total + fee)}`));
  const post = h('button', { class: 'btn' + (ok ? '' : ' disabled'), onclick: () => {
    if (!ok) return;
    boardPostedAt = v.open;
    act('reqboard', { ...where, op: 'post', rk: f.kind, item: f.item, n: f.n, mk: f.mk });
  } }, '의뢰 올리기');
  return [
    h('div', { class: 'card rq-form' },
      h('div', { class: 'row rq-top' }, kinds, h('span', { class: 'muted' }, explain)),
      h('div', { class: 'row rq-fields' }, itemBtn, nField, mkField),
      sum,
      h('div', { class: 'row rq-go' }, why ? h('span', { class: 'rq-why' }, why) : h('span', { class: 'muted' }, `${v.days}일 동안 게시됩니다. 내리거나 기한이 지나면 맡긴 코인은 돌려받고, 등록비는 돌려받지 못합니다.`), post)),
  ];
}

/** The groups of the item picker below. */
const PICK_CATS: [string, string][] = [
  ['all', '전체'], ['resource', '자원'], ['part', '부품'], ['fish', '물고기'], ['cooked', '요리'], ['meat', '고기'], ['ingredient', '식재료'],
  ['berry', '열매'], ['fruit', '과일'], ['crop', '작물'], ['mushroom', '버섯'], ['flower', '꽃'], ['seed', '씨앗'], ['furniture', '가구'],
  ['tool', '도구'], ['weapon', '무기'], ['ammo', '탄약'], ['explosive', '폭발물'], ['hat', '모자'], ['back', '등 장비'], ['gadget', '장치'],
  ['belt', '벨트'], ['trophy', '전리품'], ['valuable', '귀중품'], ['blueprint', '청사진'], ['key', '열쇠'], ['misc', '잡화'],
];
let pickCat = 'all';
let pickSearch = '';

/** A full-screen list of every item (that is `ok`) to pick one from. */
function itemPicker(title: string, ok: (d: (typeof ITEMS)[string]) => boolean, pick: (id: string) => void, back: () => void) {
  const all = Object.values(ITEMS).filter(ok);
  const cats = PICK_CATS.filter(([c]) => c === 'all' || all.some((d) => d.cat === c));
  const grid = h('div', { class: 'cheat-items' });
  const draw = () => {
    grid.innerHTML = '';
    const q = pickSearch.trim();
    const list = all.filter((d) => (pickCat === 'all' || d.cat === pickCat) && (!q || d.name.includes(q)));
    for (const d of list) {
      grid.append(h('button', { class: 'named cheat-item', onclick: () => pick(d.id) }, h('div', { class: 'slot full' }, icon(d.id)), h('div', { class: 'tile-name' }, d.name)));
    }
    if (!list.length) grid.append(h('div', { class: 'muted' }, '찾는 물건이 없습니다.'));
  };
  const chips = h('div', { class: 'cheat-cats' });
  const drawChips = () => {
    chips.innerHTML = '';
    for (const [c, label] of cats) chips.append(h('button', { class: 'chip' + (pickCat === c ? ' on' : ''), onclick: () => { pickCat = c; drawChips(); draw(); } }, label));
  };
  const search = h('input', { class: 'input', placeholder: '물건 이름 검색', value: pickSearch, oninput: (e: Event) => { pickSearch = (e.target as HTMLInputElement).value; draw(); } }) as HTMLInputElement;
  drawChips();
  draw();
  const backBtn = h('button', { class: 'btn small ghost', onclick: back }, '← 돌아가기');
  const body = h('div', { class: 'cheat-browser' }, h('div', { class: 'row cheat-top' }, backBtn, search), chips, grid);
  openSheet('item-pick', title, body, { full: true });
}

/** The button that shows the picked item and opens the list of items. */
function pickButton(id: string, onTap: () => void): HTMLElement {
  return h('button', { class: 'rq-pick', onclick: onTap },
    id ? h('div', { class: 'slot full' }, icon(id)) : h('div', { class: 'slot' }, '+'),
    h('span', null, id ? itemName(id) : '물건 고르기'));
}

// ---------------------------------------------------------------- the auction board
/** the post form, kept while the window is redrawn */
const aucForm: { item: string; n: number; start: number; buyout: number; hours: number } = { item: '', n: 1, start: 100, buyout: 0, hours: 6 };
/** my open count when I pressed 'post': once it goes up, show my sales */
let aucPostedAt = -1;

function aucWaiting(v: AuctionView | undefined): boolean {
  return !!v && (v.box.items.length > 0 || v.box.mk > 0);
}

/** A sale's row: the item, who and how long, the price now, and what I can do. */
function aucRow(v: AuctionView, r: AuctionRow, where: Record<string, unknown>): HTMLElement {
  const me = state.me!;
  const name = `${itemName(r.item)}${r.n > 1 ? ` ${r.n}개` : ''}`;
  const bidNote = r.bids ? `입찰 ${r.bids}회` : '입찰 없음';
  const sub = r.mine
    ? `${bidNote}${r.bids ? ` · 최고 ${r.bidderName}` : ''} · ${timeLeft(r.ends - v.now)} 남음`
    : `${r.name} · ${timeLeft(r.ends - v.now)} 남음 · ${bidNote}${r.buyout ? ` · 즉시 구매 ${mk(r.buyout)}` : ''}`;
  const btns: (HTMLElement | null)[] = [];
  if (r.mine) {
    if (!r.bids) btns.push(h('button', { class: 'btn small ghost', onclick: () => confirmBox(`${name} 경매를 내릴까요? 물건은 가방으로 돌아옵니다.`, () => act('auction', { ...where, op: 'cancel', id: r.id }), '내리기') }, '내리기'));
  } else {
    // a bid: at least the minimum, at most the buyout price (that buys it)
    const most = Math.min(v.maxMk, r.buyout || v.maxMk);
    const canBid = !r.leading && me.mk >= r.min && (!r.buyout || r.min < r.buyout);
    btns.push(h('button', { class: 'btn small' + (canBid ? '' : ' disabled'), onclick: () => {
      if (!canBid) return;
      amountBox(`${name} 입찰 (${mk(r.min)} 이상)`, Math.min(most, me.mk), (n) => act('auction', { ...where, op: 'bid', id: r.id, mk: n }), r.min, 'mk');
    } }, '입찰'));
    if (r.buyout) {
      const pay = r.leading ? r.buyout - r.bid : r.buyout;
      btns.push(h('button', { class: 'btn small gold' + (me.mk >= pay ? '' : ' disabled'), onclick: () => {
        if (me.mk < pay) return;
        confirmBox(`${josa(name, '을', '를')} ${mk(r.buyout)}에 바로 살까요?${r.leading ? ` (내 입찰 ${mk(r.bid)}을 빼고 ${mk(pay)}을 더 냅니다)` : ''}`, () => act('auction', { ...where, op: 'bid', id: r.id, mk: r.buyout }), '즉시 구매');
      } }, '즉시 구매'));
    }
  }
  const row = priceRow(itemTile(r.item, r.n), '', sub, r.bid || r.start, ...btns);
  row.querySelector('.prow-name')!.append(...(r.leading ? [h('span', { class: 'rq-tag lead' }, '최고 입찰'), ' '] : []), name);
  row.querySelector('.price')?.prepend(h('small', { class: 'rq-unit' }, r.bid ? '현재가 ' : '시작가 '));
  return row;
}

function auctionCards(v: AuctionView, where: Record<string, unknown>): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (shopTab === 'auc') {
    const rows = v.rows.filter((r) => !r.mine);
    const list = h('div', { class: 'plist rq-list' });
    for (const r of rows) list.append(aucRow(v, r, where));
    if (rows.length) out.push(list);
    else out.push(h('div', { class: 'card' },
      h('div', null, '지금 올라온 다른 사람의 경매가 없습니다.'),
      h('div', { class: 'muted' }, '가방에 있는 물건을 경매에 올려 보세요. 가장 높게 입찰한 사람에게 팔립니다.'),
      h('button', { class: 'btn small', onclick: () => { shopTab = 'aucpost'; renderShop(); } }, '출품하기')));
  } else if (shopTab === 'aucmine') {
    if (aucWaiting(v)) {
      const what = [...v.box.items.map((it) => `${itemName(it.id)} ${it.n}개`), ...(v.box.mk ? [mk(v.box.mk)] : [])].join(', ');
      out.push(h('div', { class: 'card ask' },
        h('div', { class: 'card-title' }, '📦 경매 보관함'),
        h('div', null, what),
        h('button', { class: 'btn', onclick: () => act('auction', { ...where, op: 'collect' }) }, '받기')));
    }
    const mine = v.rows.filter((r) => r.mine);
    const bids = v.rows.filter((r) => r.leading);
    if (mine.length) {
      const list = h('div', { class: 'plist rq-list' });
      for (const r of mine) list.append(aucRow(v, r, where));
      out.push(h('div', { class: 'sec-title' }, '내가 올린 경매'), list);
    }
    if (bids.length) {
      const list = h('div', { class: 'plist rq-list' });
      for (const r of bids) list.append(aucRow(v, r, where));
      out.push(h('div', { class: 'sec-title' }, '내가 최고 입찰 중'), list);
    }
    if (!mine.length && !bids.length && !aucWaiting(v)) out.push(h('div', { class: 'hint' }, '올린 경매나 입찰 중인 경매가 없습니다.'));
    out.push(h('div', { class: 'hint' }, `한 번에 ${v.maxOpen}개까지 올릴 수 있습니다 (지금 ${v.open}개). 경매가 끝나면 물건과 대금은 이 보관함에 모입니다. 판매 대금에서 수수료 ${Math.round(v.fee * 100)}%를 뗍니다.`));
  } else {
    out.push(...aucPostForm(v, where));
  }
  return out;
}

function aucPostForm(v: AuctionView, where: Record<string, unknown>): HTMLElement[] {
  const me = state.me!;
  const f = aucForm;
  const have = f.item ? count(me.inv, f.item) : 0;
  // the item may have left the bag since it was picked
  if (f.item && !have) f.item = '';
  if (have) f.n = Math.max(1, Math.min(f.n, have));
  const itemBtn = h('button', { class: 'rq-pick', onclick: () => aucPicker() },
    f.item ? h('div', { class: 'slot full' }, icon(f.item)) : h('div', { class: 'slot' }, '+'),
    h('span', null, f.item ? itemName(f.item) : '가방에서 고르기'));
  const field = (label: string, value: string, onTap: () => void) =>
    h('button', { class: 'rq-field', onclick: onTap }, h('small', null, label), h('b', null, value));
  const nField = field('수량', f.item ? `${f.n}개` : '-', () => { if (have) amountBox('수량', have, (n) => { f.n = n; renderShop(); }, f.n, '개'); });
  const startField = field('시작가', mk(f.start), () => amountBox('시작가', v.maxMk, (n) => { f.start = n; if (f.buyout && f.buyout < n) f.buyout = 0; renderShop(); }, f.start, 'mk'));
  const setBuyout = () => amountBox('즉시 구매가', v.maxMk, (n) => { f.buyout = n; renderShop(); }, f.buyout || f.start * 2, 'mk');
  const buyField = field('즉시 구매가', f.buyout ? mk(f.buyout) : '없음', () => {
    if (!f.buyout) return setBuyout();
    popup(h('div', null, h('p', { class: 'confirm-text' }, `즉시 구매가 ${mk(f.buyout)}`), h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', onclick: () => { closePopup(); f.buyout = 0; renderShop(); } }, '없애기'),
      h('button', { class: 'btn', onclick: () => { closePopup(); setBuyout(); } }, '바꾸기'))));
  });
  const hours = h('div', { class: 'row rq-kinds' }, ...v.hours.map((hr) =>
    h('button', { class: 'chip' + (f.hours === hr ? ' on' : ''), onclick: () => { f.hours = hr; renderShop(); } }, `${hr}시간`)));
  const full = v.open >= v.maxOpen;
  const badBuy = !!f.buyout && f.buyout < f.start;
  const ok = !!f.item && have >= f.n && !full && !badBuy;
  const why = full ? `경매는 한 번에 ${v.maxOpen}개까지 올릴 수 있습니다.` : !f.item ? '올릴 물건을 가방에서 골라 주세요.' : badBuy ? '즉시 구매가는 시작가보다 낮을 수 없습니다.' : '';
  const sum = h('div', { class: 'rq-sum' },
    h('span', null, `낙찰되면 수수료 ${Math.round(v.fee * 100)}%를 뗍니다 · 시작가로 팔리면`),
    h('b', null, `${mk(f.start - auctionFee(f.start))} 받음`));
  const post = h('button', { class: 'btn' + (ok ? '' : ' disabled'), onclick: () => {
    if (!ok) return;
    const slot = me.inv.findIndex((x) => x?.id === f.item);
    aucPostedAt = v.open;
    act('auction', { ...where, op: 'post', slot, n: f.n, start: f.start, buyout: f.buyout, hours: f.hours });
  } }, '경매에 올리기');
  return [
    h('div', { class: 'card rq-form' },
      h('div', { class: 'row rq-fields' }, itemBtn, nField, startField, buyField),
      h('div', { class: 'row rq-top' }, hours, h('span', { class: 'muted' }, '입찰이 없으면 물건은 보관함으로 돌아옵니다. 입찰 전에는 직접 내릴 수 있습니다.')),
      sum,
      h('div', { class: 'row rq-go' }, why ? h('span', { class: 'rq-why' }, why) : h('span', { class: 'muted' }, `${f.hours}시간 동안 경매합니다. 올린 물건은 게시판이 맡아 둡니다.`), post)),
  ];
}

/** My bag, to pick what to put up. */
function aucPicker() {
  const me = state.me!;
  const seen = new Map<string, number>();
  for (const sl of me.inv) if (sl && auctionable(sl.id)) seen.set(sl.id, (seen.get(sl.id) ?? 0) + sl.n);
  const grid = h('div', { class: 'cheat-items' });
  for (const [id, n] of seen) {
    grid.append(h('button', { class: 'named cheat-item', onclick: () => { aucForm.item = id; aucForm.n = n; renderShop(); } }, h('div', { class: 'slot full' }, icon(id, n)), h('div', { class: 'tile-name' }, itemName(id))));
  }
  if (!seen.size) grid.append(h('div', { class: 'muted' }, '가방에 경매에 올릴 물건이 없습니다.'));
  const back = h('button', { class: 'btn small ghost', onclick: () => renderShop() }, '← 돌아가기');
  const body = h('div', { class: 'cheat-browser' }, h('div', { class: 'row cheat-top' }, back), grid);
  openSheet('auc-pick', '경매에 올릴 물건 고르기', body, { full: true });
}

// ---------------------------------------------------------------- the weekly fishing contest
const RANK_LABEL: Record<string, string> = { common: '일반', rare: '희귀', epic: '에픽', legendary: '전설' };

function prizeText(p: { mk: number; items: { id: string; n: number }[] }): string {
  return [mk(p.mk), ...p.items.map((it) => `${itemName(it.id)} ${it.n}개`)].join(' + ');
}

/** 'n일 n시간' / 'n시간 n분' until a time. */
function timeLeft(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440);
  const hr = Math.floor((m % 1440) / 60);
  return d ? (hr ? `${d}일 ${hr}시간` : `${d}일`) : hr ? `${hr}시간 ${m % 60}분` : `${m % 60}분`;
}

function contestCards(v: ContestView, where: Record<string, unknown>): HTMLElement[] {
  const out: HTMLElement[] = [];
  const day = (ms: number) => {
    const t = new Date(ms + 9 * 3600e3);
    return `${t.getUTCMonth() + 1}.${t.getUTCDate()}`;
  };
  // this week: my standing
  const mine = h('div', { class: 'card contest-me' },
    h('div', { class: 'card-title' }, '🎣 이번 주 대회', ` · ${day(v.endsAt - 7 * 86400e3)} ~ ${day(v.endsAt - 1)}`),
    h('div', { class: 'contest-stats' },
      h('div', null, h('small', null, '내 점수'), h('b', null, `${v.score}점`)),
      h('div', null, h('small', null, '순위'), h('b', null, v.rank ? `${v.rank}위` : '-'), h('small', null, ` / ${v.entrants}명`)),
      h('div', null, h('small', null, '제출한 수'), h('b', null, `${v.catches}마리`)),
    ),
    h('div', { class: 'muted' }, `순위 확정까지 ${timeLeft(v.endsAt - v.now)}` + (v.best ? ` · 최고 기록: ${itemName(v.best)}` : '')),
  );
  out.push(mine);
  // venue catches to hand in: only these score
  const ready = v.creel.filter((c) => c.n > 0);
  const readyN = ready.reduce((a, c) => a + c.n, 0);
  const readyPts = ready.reduce((a, c) => a + c.points, 0);
  out.push(h('div', { class: 'card' + (ready.length ? ' ask' : '') },
    h('div', { class: 'card-title' }, '📋 물고기 제출'),
    ready.length
      ? h('div', { class: 'contest-creel' }, ...ready.map((c) => icon(c.id, c.n)))
      : h('div', { class: 'muted' }, '대회장 호수에서 잡은 물고기를 여기서 제출해야 점수가 됩니다.'),
    ready.length ? h('button', { class: 'btn', onclick: () => act('contest', { ...where, op: 'submit' }) }, `${readyN}마리 제출하기 (+${readyPts}점)`) : null,
  ));
  // last week's prize
  if (v.claim) {
    out.push(h('div', { class: 'card ask' },
      h('div', { class: 'card-title' }, '🏆 지난주 결과'),
      h('div', null, h('b', null, `${v.claim.rank}위`), ` · ${v.claim.score}점`),
      h('div', { class: 'muted' }, '보상: ' + prizeText(v.claim.prize)),
      h('button', { class: 'btn', onclick: () => act('contest', { ...where, op: 'claim' }) }, '보상 받기'),
    ));
  } else if (v.last) {
    out.push(h('div', { class: 'card' }, h('div', { class: 'muted' }, `지난주 ${v.last.rank}위 (${v.last.score}점) · 보상을 받았습니다.`)));
  }
  // the board
  const board = h('div', { class: 'card contest-board' }, h('div', { class: 'card-title' }, '순위표'));
  if (!v.board.length) board.append(h('div', { class: 'muted' }, '아직 물고기를 제출한 사람이 없습니다. 가장 먼저 제출하면 1위입니다.'));
  v.board.forEach((r, k) => {
    if (k > 0 && r.rank !== v.board[k - 1].rank + 1) board.append(h('div', { class: 'cb-gap' }, '⋯'));
    board.append(h('div', { class: 'cb-row' + (r.me ? ' me' : '') + (r.rank <= 3 ? ' top' : '') },
      h('span', { class: 'cb-rank' }, r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : String(r.rank)),
      h('span', { class: 'cb-name' }, r.me ? `${r.name} (나)` : r.name),
      h('b', { class: 'cb-score' }, `${r.score}점`),
    ));
  });
  out.push(board);
  // the rules
  const pts = Object.entries(v.points).map(([r, n]) => `${RANK_LABEL[r]} ${n}`).join(' · ');
  const prizes = v.prizes.map((p, k) => {
    const from = k ? (v.prizes[k - 1].upTo || 0) + 1 : 1;
    const label = !p.upTo ? '그 밖의 참가자' : from === p.upTo ? `${p.upTo}위` : `${from}~${p.upTo}위`;
    return h('div', { class: 'cb-prize' }, h('span', null, label), h('span', null, prizeText(p)));
  });
  out.push(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, '대회 규칙'),
    h('div', { class: 'muted' }, `대회장 호수에서 잡아 진행자에게 제출한 물고기만 점수가 됩니다. 제출한 물고기는 돌려받지 않고, 그 주 안에 제출하지 않은 물고기는 점수가 되지 않습니다. 점수: ${pts}점`),
    h('div', { class: 'muted' }, '매주 월요일 0시(한국 시간)에 순위가 확정되고, 보상은 다음 주에 진행자에게 받습니다.'),
    ...prizes,
  ));
  return out;
}

/** My money as a little coin chip: the island's coin and the number in gold. */
function money(n: number): HTMLElement {
  return h('span', { class: 'chip gold money', 'aria-label': mk(n) }, coin(), cashNum(n));
}

/** Price tag: the island's coin and the number in gold. */
function priceTag(n: number): HTMLElement {
  return h('div', { class: 'price', 'aria-label': mk(n) }, coin(), cashNum(n));
}

/** An item on its cream tile; tap shows what it is. */
function itemTile(id: string, n = 1): HTMLElement {
  return h('button', { class: 'slot full', onclick: () => popup(itemCard(id, 1, [])) }, icon(id, n));
}

/** A painted picture (not an item) on a cream tile. */
function picTile(pic: string): HTMLElement {
  return h('div', { class: 'slot full pic' }, h('div', { class: 'icon art' }, art(pic, pic, 'ico')));
}

/** A price-list row: tile, name, small note, price tag, buttons. */
function priceRow(tile: HTMLElement, name: string, sub: string, price: number | null, ...btns: (HTMLElement | null)[]): HTMLElement {
  return h(
    'div',
    { class: 'prow' },
    tile,
    h('div', { class: 'prow-main' }, h('div', { class: 'prow-name' }, name), sub ? h('div', { class: 'prow-sub' }, sub) : null),
    price !== null ? priceTag(price) : null,
    h('div', { class: 'prow-btns' }, ...btns),
  );
}

/** An ingredient tile with a count underneath (red when there aren't enough). */
function ingTile(id: string, ok: boolean, label: string, opts: { any?: boolean; title?: string } = {}): HTMLElement {
  return h(
    'div',
    { class: 'ing' + (ok ? '' : ' need'), title: opts.title ?? itemName(id) },
    h('button', { class: 'slot full', onclick: () => popup(itemCard(id, 1, [])) }, icon(id), opts.any ? h('span', { class: 'any' }, '아무') : null),
    h('span', { class: 'ing-n' }, label),
  );
}

// ================================================================ containers
let lastContainer: { ref: string; slots: Slot[]; title: string } | null = null;

export function showContainer(data: { ref: string; slots: Slot[] | null; title: string }) {
  if (!data.slots) {
    if (sheetOpen('cont')) closeSheet();
    return;
  }
  lastContainer = data as { ref: string; slots: Slot[]; title: string };
  renderContainer();
}

/** My bag on the left, the container on the right; tapping moves the stack across. */
function transferView(title: string, slots: Slot[], me: MeState, take: (i: number) => void, put: ((i: number) => void) | null, takeAll: (() => void) | null): HTMLElement {
  const used = me.inv.filter(Boolean).length;
  const inside = slots.filter(Boolean).length;
  return dual(
    pane(
      h('span', null, '내 가방 ', h('span', { class: 'cap' }, `${used}/${me.inv.length}`)),
      h('div', { class: 'tools' }, h('span', { class: 'move-hint' }, put ? '눌러서 넣기 ▶' : '넣을 수 없음')),
      slotGrid(me.inv, put ?? (() => {})),
    ),
    pane(
      h('span', null, title + ' ', h('span', { class: 'cap' }, `${inside}/${slots.length}`)),
      h('div', { class: 'tools' }, h('span', { class: 'move-hint' }, '◀ 눌러서 꺼내기'), takeAll && inside ? h('button', { class: 'btn small', onclick: takeAll }, '모두 가져오기') : null),
      slotGrid(slots, take, { extraFrom: 999 }),
      inside ? null : h('div', { class: 'hint center' }, '비어 있습니다'),
    ),
  );
}

function renderContainer() {
  const c = lastContainer!;
  const me = state.me!;
  const takeOnly = c.ref.startsWith('crate') || c.ref.startsWith('bag');
  const body = transferView(c.title, c.slots, me, (i) => act('take', { src: c.ref, i }), takeOnly ? null : (i) => act('put', { slot: i, dst: c.ref }), () => act('takeAll', { src: c.ref }));
  openSheet('cont:' + c.ref, c.title, body, { refresh: renderContainer, full: true });
}

// ================================================================ structures
let lastStruct: { s: Struct; house: Record<string, unknown> | null; vend: Record<string, unknown> | null; canCook: boolean; isOwner: boolean } | null = null;
let structTab = '';

export function showStruct(data: typeof lastStruct) {
  if (!lastStruct || lastStruct.s.id !== data!.s.id) structTab = vendWant = '';
  lastStruct = data;
  renderStruct();
}

/** Move or pick up your own placed thing (not houses or crops). */
function ownerTools(s: Struct, isOwner: boolean): HTMLElement | null {
  if (!isOwner || s.house || s.kind === 'crop') return null;
  const take = (ask: string, label: string) => h('button', { class: 'btn ghost small', onclick: () => confirmBox(ask, () => { closeSheet(); act('pickup', { id: s.id }); }, label) }, label);
  // the matches are spent once the fire is lit: it can only be put out
  if (s.kind === 'matches') return h('div', { class: 'head-tools' }, take('모닥불을 끌까요? 쓴 성냥은 돌아오지 않습니다.', '끄기'));
  return h(
    'div',
    { class: 'head-tools' },
    h('button', { class: 'btn small', onclick: () => { closeSheet(); act('move', { id: s.id }); } }, '↔ 옮기기'),
    PAINTABLE.has(s.kind) && paintsInBag().length ? h('button', { class: 'btn ghost small', onclick: () => paintPicker(s) }, '칠하기') : null,
    take(`${josa(itemName(s.kind), '을', '를')} 회수할까요?${s.inv || s.plots || s.vend || s.show || s.gh ? ' 안에 든 물건도 가방으로 옵니다.' : ''}`, '회수'),
  );
}

/** The kinds of paint in my bag. */
function paintsInBag(): string[] {
  return [...new Set((state.me?.inv ?? []).filter((x) => x && ITEMS[x.id]?.paint).map((x) => x!.id))];
}

/** Which of the paints in my bag goes on a thing of mine. */
function paintPicker(s: Struct) {
  const me = state.me!;
  const row = (id: string) => {
    const same = s.color === ITEMS[id].paint;
    return priceRow(itemTile(id, count(me.inv, id)), itemName(id), same ? '지금 이 색이에요' : '한 통을 써요', null,
      h('button', { class: 'btn small' + (same ? ' disabled' : ''), onclick: () => { closePopup(); closeSheet(); act('paint', { id: s.id, slot: me.inv.findIndex((x) => x?.id === id) }); } }, '칠하기'));
  };
  popup(h('div', { class: 'gear-pick' },
    h('div', { class: 'gear-pick-title' }, `${itemName(s.kind)} 칠하기`),
    h('div', { class: 'plist' }, ...paintsInBag().map(row)),
    h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '닫기'))));
}

function renderStruct() {
  const d = lastStruct!;
  const s = d.s;
  const me = state.me!;
  const name = s.house ? (s.house.stage === 'house' ? `${s.ownerName}의 집` : `${s.ownerName}의 텐트`) : s.kind === 'crop' ? '작물' : ITEMS[s.kind]?.name ?? s.kind;
  const body = h('div');
  const tabs: [string, string][] = [];
  if (s.kind === 'workbench' || s.kind === 'adv_workbench') tabs.push(['craft', '제작'], ['house', '집 관리']);
  if (s.house) tabs.push(['house', '집 관리']);
  if (tabs.length && !tabs.some((t) => t[0] === structTab)) structTab = tabs[0][0];
  const tabBar = tabs.length ? h('div', { class: 'tabs' }, ...tabs.map(([id, label]) => h('button', { class: 'tab' + (structTab === id ? ' on' : ''), onclick: () => { structTab = id; renderStruct(); } }, label))) : undefined;

  if (structTab === 'craft') body.append(craftView(s.kind === 'adv_workbench'));
  else if (structTab === 'house') body.append(houseView(d.house));
  else if (structTab === 'storage' || s.kind === 'container' || s.kind === 'cabinet') {
    const src = 'struct:' + s.id;
    const view = transferView(name, s.inv ?? [], me, (i) => act('take', { src, i }), (i) => act('put', { slot: i, dst: src }), null);
    if (!tabBar) return openSheet('struct:' + s.id, name, view, { refresh: renderStruct, full: true, tabs: ownerTools(s, d.isOwner) ?? undefined });
    body.append(view);
  } else if (d.canCook) {
    return openCook(s.id, s.kind === 'matches' ? '모닥불' : name);
  } else if (s.plots) {
    body.append(plotsView(s));
  } else if (s.vend) {
    body.append(vendOwnerView(s));
  } else if (s.kind === 'sign') {
    const inp = h('input', { class: 'input', value: s.text ?? '', maxlength: '60', placeholder: '간판 문구' }) as HTMLInputElement;
    body.append(inp, h('button', { class: 'btn', onclick: () => act('sign', { id: s.id, text: inp.value }) }, '저장'));
  } else if (s.gh) {
    const gh = s.gh;
    body.append(
      h('div', { class: 'card' }, gh.seed ? `재배 중: ${itemName(gh.seed)} · 저장 ${gh.stored}/33 · 자동 재배 ${gh.auto ? '켜짐' : '꺼짐'}` : '씨앗을 넣으면 계속 자동으로 재배합니다 (90초마다 1개, 최대 33개).'),
      h('div', { class: 'row wrap' }, gh.seed ? h('button', { class: 'btn', onclick: () => act('gh', { id: s.id, op: 'take' }) }, '수확물 꺼내기') : null, gh.seed ? h('button', { class: 'btn ghost', onclick: () => act('gh', { id: s.id, op: 'auto' }) }, gh.auto ? '자동 재배 끄기' : '자동 재배 켜기') : null, gh.seed && !gh.auto ? h('button', { class: 'btn ghost', onclick: () => act('gh', { id: s.id, op: 'remove' }) }, '씨앗 꺼내기') : null),
      !gh.seed ? seedPicker((slot) => act('gh', { id: s.id, op: 'seed', slot })) : '',
    );
  } else if (s.kind === 'fish_tank' || s.kind === 'fish_mount') {
    body.append(showView(s));
  } else if (s.kind === 'portable_gen') {
    const left = (s.fuelUntil ?? 0) - state.serverTime;
    body.append(h('div', { class: 'card' }, left > 0 ? `가동 중 · 남은 시간 ${fmtTime(left)} · 전력 +40` : '연료가 없습니다.'), h('button', { class: 'btn', onclick: () => act('fuelGen', { id: s.id }) }, '연료 1통 넣기 (1시간)'));
  } else if (s.kind === 'disassembler') {
    const grid = slotGrid(me.inv, (i) => {
      const id = me.inv[i]!.id;
      const parts = partsOf(id);
      if (!parts.length) return toast('이 아이템은 분해할 수 없습니다.', 'bad');
      confirmBox(`${itemName(id)} 1개를 분해하면 나오는 것`, () => act('disassemble', { slot: i }), '분해',
        h('div', { class: 'dis-parts' }, ...parts.map((x) => h('div', { class: 'dis-part' }, h('div', { class: 'slot full' }, icon(x.id, x.n)), h('span', null, itemName(x.id))))));
    });
    // things that can't come apart are greyed out
    me.inv.forEach((s, i) => { if (s && !partsOf(s.id).length) grid.children[i]?.classList.add('no-dis'); });
    body.append(h('div', { class: 'muted' }, '분해할 물건을 고르세요. 만든 재료의 절반쯤을 돌려받습니다. 전구는 그대로 나옵니다. 흐린 칸은 분해할 수 없는 아이템입니다.'), grid);
  } else if (s.turret) {
    const off = s.turret.disabledUntil > state.serverTime;
    body.append(h('div', { class: 'card' }, off ? `무력화됨 · ${fmtTime(s.turret.disabledUntil - state.serverTime)} 후 재가동` : s.kind !== 'mini_turret' && !s.powered ? '전력이 부족해 작동하지 않습니다. 집 전력 업그레이드가 필요합니다.' : '작동 중 · 내 구역에 들어온 침입자와 위험한 동물을 공격합니다.'));
  } else if (['lamp_post', 'village_lamp', 'sprinkler', 'elec_well', 'fountain', 'sauna'].includes(s.kind)) {
    body.append(h('div', { class: 'card' }, s.powered ? '전력 공급 중' : '전력이 없습니다. 집 전력 업그레이드(송신기 + 발전 방식)가 필요합니다.'));
  } else {
    body.append(h('div', { class: 'muted' }, ITEMS[s.kind]?.desc ?? ''));
  }
  // common actions
  const foot = h('div', { class: 'row wrap foot' });
  // furniture has 회수 in the header (ownerTools); a tent has no header tools, so it gets it here
  if (d.isOwner && s.house && s.house.stage !== 'house') foot.append(h('button', { class: 'btn ghost', onclick: () => confirmBox(`${name}을(를) 회수할까요? 안에 든 물건도 가방으로 옵니다.`, () => { act('pickup', { id: s.id }); closeSheet(); }, '회수') }, '회수'));
  if (foot.childNodes.length) body.append(foot);
  const tools = ownerTools(s, d.isOwner);
  const head = tabBar && tools ? h('div', { class: 'head-row' }, tabBar, tools) : tabBar ?? tools ?? undefined;
  openSheet('struct:' + s.id, name, body.childElementCount === 1 && body.firstElementChild?.classList.contains('dual') ? (body.firstElementChild as HTMLElement) : body, { tabs: head, refresh: renderStruct, full: structTab === 'storage' });
}

function seedPicker(onPick: (slot: number) => void): HTMLElement {
  const me = state.me!;
  const seeds = me.inv.map((s, i) => ({ s, i })).filter((x) => x.s && ITEMS[x.s.id]?.seed);
  if (!seeds.length) return h('div', { class: 'muted' }, '가방에 씨앗이 없습니다. 작업대에서 수확물 4개로 씨앗을 만들 수 있습니다.');
  return h('div', { class: 'row wrap' }, ...seeds.map(({ s, i }) => h('button', { class: 'pick', onclick: () => onPick(i) }, icon(s!.id, s!.n, { small: true }), itemName(s!.id))));
}

const FISH_IDS = new Set(FISH.map((f) => f.id));

/** A fish tank or mount: the fish on show and its record, or the bag's fish to put in. */
function showView(s: Struct): HTMLElement {
  const sh = s.show;
  if (sh) {
    const rec = sh.cm && sh.g ? `${fmtSize({ cm: sh.cm, g: sh.g })} · 넣은 사람의 최고 기록` : '넣은 사람이 직접 잡은 기록이 없습니다.';
    return h(
      'div',
      null,
      h('div', { class: 'card row' }, icon(sh.fish, 1, { small: true }), h('div', null, h('div', { class: 'card-title' }, itemName(sh.fish)), h('div', { class: 'muted' }, rec))),
      h('button', { class: 'btn', onclick: () => act('show', { id: s.id, op: 'take' }) }, '물고기 꺼내기'),
    );
  }
  const fish = state.me!.inv.map((x, i) => ({ x, i })).filter((o) => o.x && FISH_IDS.has(o.x.id));
  return h(
    'div',
    null,
    h('div', { class: 'muted' }, '가방의 물고기 한 마리를 넣으면 내 최고 기록과 함께 보여 줍니다.'),
    fish.length
      ? h('div', { class: 'row wrap' }, ...fish.map(({ x, i }) => h('button', { class: 'pick', onclick: () => act('show', { id: s.id, op: 'put', slot: i }) }, icon(x!.id, x!.n, { small: true }), itemName(x!.id))))
      : h('div', { class: 'muted' }, '가방에 물고기가 없습니다.'),
  );
}

function plotsView(s: Struct): HTMLElement {
  const wrap = h('div');
  const now = state.serverTime;
  wrap.append(h('div', { class: 'muted' }, '물가나 스프링클러 근처 화분은 2배 빨리 자랍니다. 베리 덤불은 수확 후 다시 열매를 맺습니다.'));
  s.plots!.forEach((pl, i) => {
    if (!pl) {
      if (s.kind === 'crop') return;
      wrap.append(h('div', { class: 'card' }, h('div', { class: 'card-title' }, `${i + 1}번 칸 · 비어 있음`), seedPicker((slot) => act('plant', { id: s.id, plot: i, slot }))));
      return;
    }
    const left = pl.grow - (now - pl.plantedAt);
    const pct = Math.min(100, Math.floor(((now - pl.plantedAt) / pl.grow) * 100));
    wrap.append(
      h(
        'div',
        { class: 'card row' },
        icon(pl.seed),
        h('div', { class: 'line-main' }, h('div', null, itemName(pl.seed)), h('div', { class: 'bar' }, h('div', { class: 'fill', style: `width:${pct}%` })), h('div', { class: 'muted' }, left > 0 ? `${fmtTime(left)} 남음` : '수확 가능!')),
        left <= 0 ? h('button', { class: 'btn small', onclick: () => act('harvest', { id: s.id, plot: i }) }, '수확') : null,
      ),
    );
  });
  return wrap;
}

/** Short names and what each house upgrade gives, for the upgrade window. */
const UPG_TEXT: Record<string, [string, string]> = {
  transmitter: ['전력 송신기', '전기를 쓰려면 먼저 있어야 해요'],
  floor2: ['2층', '계단으로 올라가는 2층 방 · 1층도 넓어져요'],
  dark: ['어두운 바닥 인테리어', '방바닥이 짙은 나무로 바뀌어요'],
  shop: ['상점', '집 앞 카운터에서 16칸 판매'],
  solar: ['태양광 패널', '지붕에 패널 · 낮에만'],
  windmill: ['풍력 발전기', '집 옆에 바람개비'],
  generator: ['대형 발전기', '집 뒤에 발전기 · 연료가 들어요'],
};

/**
 * The house window at a workbench, laid out like a builder's board: my house
 * as it stands now, then the upgrades in groups, each with a picture of the
 * house wearing it and its materials one line each (in / needed, what the bag
 * has, and a button to put that one in).
 */
function houseView(house: Record<string, unknown> | null): HTMLElement {
  const me = state.me!;
  if (!house) return h('div', { class: 'muted' }, '이 작업대 근처에 내 텐트나 집이 없습니다.');
  const id = house.id as number;
  const stage = house.stage as string;
  const wrap = h('div', { class: 'upg' });
  const now = state.serverTime;
  // no paint yet: the house keeps its own colours and no swatch is picked
  const color = house.colorSet ? String(house.color) : '';
  const look = (extra: Partial<HouseLook>): HouseLook => ({
    floors: house.floors === 2 ? 2 : 1, color, transmitter: !!house.transmitter, solar: !!house.solar, windmill: !!house.windmill, generator: !!house.generator, ...extra,
  });
  const pic = housePic;
  /** one material: in / needed, what the bag has, and its own button */
  const mat = (itemId: string, have: number, need: number, put: (() => void) | null, why = '') => {
    const bag = count(me.inv, itemId);
    if (have >= need) return h('div', { class: 'upg-mat done' }, icon(itemId, undefined, { small: true }), h('span', { class: 'upg-n' }, `${need}/${need}`), h('span', { class: 'upg-ok' }, '✓'));
    return h('div', { class: 'upg-mat' },
      icon(itemId, undefined, { small: true }),
      h('span', { class: 'upg-n' }, `${have}/${need}`),
      h('span', { class: 'upg-bag' + (bag ? '' : ' none') }, `가방 ${bag}`),
      why ? h('span', { class: 'upg-why' }, why) : h('button', { class: 'btn small' + (bag && put ? '' : ' disabled'), onclick: () => bag && put?.() }, '넣기'));
  };
  // wood goes in through a workbench near the player, as the sim asks
  const at = state.myEnt()?.snap;
  const bench = !!at && [...state.structs.values()].some((s) => (s.kind === 'workbench' || s.kind === 'adv_workbench') && Math.hypot(s.x - at.x, s.y - at.y) <= 120);
  const putWood = () => act('house', { id, op: 'deposit', n: count(me.inv, 'wood') });
  const woodWhy = bench ? '' : '작업대에서 넣기';
  const group = (tag: string, ...items: (HTMLElement | null)[]) => h('div', { class: 'upg-group' }, h('div', { class: 'upg-tag' }, tag), ...items);
  const head = upgHead;

  if (stage === 'tent') {
    const woodIn = Number(house.woodIn);
    const deadline = Number(state.cfg.TentUpgradeHours ?? 24) * 3600 - (now - Number(house.placedAt));
    wrap.append(
      h('div', { class: 'upg-banner' }, '텐트 업그레이드'),
      group('통나무집',
        h('div', { class: 'upg-item' },
          pic({ floors: 1, color: '' }, true),
          h('div', { class: 'upg-body' },
            head('통나무집', '텐트가 집이 돼요. 방이 넓어지고 업그레이드를 할 수 있어요.'),
            mat('wood', woodIn, 100, putWood, woodWhy),
            state.cfg.TentDecay ? h('div', { class: 'upg-sub' }, `남은 시간 ${fmtTime(deadline)} · 시간이 지나면 텐트와 내용물이 사라집니다.`) : null))),
    );
    return wrap;
  }

  // my house now: its upkeep wood and who may come in
  const perWood = 6 * 60;
  const wood = Number(house.wood);
  const pin = h('input', { class: 'input', inputmode: 'numeric', maxlength: '5', placeholder: 'PIN 숫자 5자리', value: String(house.pin ?? '') }) as HTMLInputElement;
  wrap.append(
    h('div', { class: 'upg-banner' }, '집 업그레이드'),
    h('div', { class: 'upg-top' },
      pic(look({}), true),
      h('div', { class: 'upg-body' },
        head(house.floors === 2 ? '2층 통나무집' : '통나무집', `부패 방지 나무 · 약 ${fmtTime(wood * perWood)} 유지 (0이 되면 집과 안의 물건이 사라져요)`),
        mat('wood', wood, 600, putWood, woodWhy),
        h('div', { class: 'upg-pin' }, pin, h('button', { class: 'btn small', onclick: () => act('house', { id, op: 'pin', pin: pin.value }) }, 'PIN 설정'),
          h('label', { class: 'upg-share' }, h('input', { type: 'checkbox', checked: !!house.shareTeam, onchange: (e: Event) => act('house', { id, op: 'share', on: (e.target as HTMLInputElement).checked }) }), ' 팀원은 PIN 없이')))),
  );

  const paidAll = (house.paid ?? {}) as Record<string, Record<string, number>>;
  const flags: Record<string, boolean> = { transmitter: !!house.transmitter, solar: !!house.solar, windmill: !!house.windmill, generator: !!house.generator, dark: !!house.darkFloor, floor2: house.floors === 2, shop: !!house.shop };
  /** an upgrade: the house wearing it, its name, and its materials (or why they can't go in yet) */
  const item = (what: string, shows: Partial<HouseLook> | null, badge?: string, locked?: string) => {
    const u = HOUSE_UPGRADES[what];
    const [name, sub] = UPG_TEXT[what] ?? [u.name, ''];
    const done = flags[what];
    const body = h('div', { class: 'upg-body' }, head(name, sub, badge, done));
    const el = h('div', { class: 'upg-item' + (done ? ' is-done' : '') + (locked ? ' is-locked' : '') }, shows ? pic(look(shows)) : null, body);
    if (done) return el;
    if (locked) body.append(h('div', { class: 'upg-lock' }, locked));
    const paid = paidAll[what] ?? {};
    for (const c of u.cost) body.append(mat(c.id, Math.min(c.n, paid[c.id] ?? 0), c.n, locked ? null : () => act('house', { id, op: 'upgrade', what, item: c.id })));
    return el;
  };

  // paint: picked once
  const paint = h('div', { class: 'upg-item' },
    h('div', { class: 'upg-body' },
      head('페인트', house.colorSet ? '집 색깔은 한 번 정하면 바꿀 수 없어요' : '한 번 정하면 바꿀 수 없어요', undefined, !!house.colorSet),
      h('div', { class: 'upg-swatches' }, ...HOUSE_COLORS.map((c) => h('button', {
        class: 'swatch' + (color === c ? ' on' : '') + (house.colorSet && color !== c ? ' off' : ''),
        style: `background:${c}`,
        onclick: () => !house.colorSet && confirmBox('이 색으로 정할까요? 한 번 정하면 바꿀 수 없습니다.', () => act('house', { id, op: 'color', color: c }), '정하기'),
      })))));
  // the shop's counter once built: out in front, still in the bag, or lost (then a new one, free)
  let shopLine: HTMLElement | null = null;
  if (house.shop) {
    const hs = state.structs.get(id);
    const out = !!hs && [...state.structs.values()].some((o) => o.kind === 'shop_counter' && !o.room && o.owner === hs.owner && Math.hypot(o.x - hs.x, o.y - hs.y) <= CLAIM_RADIUS + 60);
    const inBag = count(me.inv, 'shop_counter') > 0;
    shopLine = h('div', { class: 'upg-sub' }, out ? '카운터에서 영업 중' : inBag ? '가방의 상점 카운터를 집 앞에 놓으세요' : '카운터가 없어요 ',
      !out && !inBag ? h('button', { class: 'btn small', onclick: () => act('house', { id, op: 'upgrade', what: 'shop' }) }, '카운터 받기') : null);
  }
  const shop = item('shop', null);
  if (shopLine) shop.querySelector('.upg-body')?.append(shopLine);
  // the second floor widens the house: the sides of it must be clear first
  const hs = state.structs.get(id);
  const growWhy = hs && house.floors !== 2 ? growProblem(state.map, state.structs.values(), (nid) => !state.nodesDown.has(nid), hs) ?? undefined : undefined;
  const common = group('공통 업그레이드', item('transmitter', { transmitter: true }), paint, item('floor2', { floors: 2 }, undefined, growWhy), item('dark', null), shop);

  // power: eco or fuel, picked once after the transmitter
  const power = house.power as string;
  const pick = (path: 'sustainable' | 'fuel', label: string) => h('button', { class: 'btn small', onclick: () => confirmBox(`${label} 방식으로 정할까요? 한 번 고르면 바꿀 수 없습니다.`, () => act('house', { id, op: 'power', path }), '정하기') }, '이 방식으로 정하기');
  const lockFor = (path: string) => (!house.transmitter ? '전력 송신기를 먼저 지으세요.' : power === 'none' ? '위에서 이 방식을 먼저 정하세요.' : power !== path ? '다른 전력 방식을 골랐어요.' : undefined);
  const eco = group('친환경',
    power === 'none' && house.transmitter ? pick('sustainable', '친환경') : null,
    item('solar', { solar: true }, '전력 +25 · 낮', lockFor('sustainable')),
    item('windmill', { windmill: true }, '전력 +50', lockFor('sustainable')));
  const left = Number(house.fuelUntil) - now;
  const gen = item('generator', { generator: true }, '전력 +110', lockFor('fuel'));
  if (house.generator) gen.querySelector('.upg-body')?.append(h('div', { class: 'upg-mat' }, icon('fuel', undefined, { small: true }), h('span', { class: 'upg-n' }, left > 0 ? `연료 ${fmtTime(left)}` : '연료 없음'), h('span', { class: 'upg-bag' + (count(me.inv, 'fuel') ? '' : ' none') }, `가방 ${count(me.inv, 'fuel')}`), h('button', { class: 'btn small' + (count(me.inv, 'fuel') ? '' : ' disabled'), onclick: () => act('house', { id, op: 'fuel', n: 1 }) }, '1통 넣기')));
  const fuel = group('연료', power === 'none' && house.transmitter ? pick('fuel', '연료') : null, gen);
  if (power === 'fuel') eco.classList.add('is-off');
  if (power === 'sustainable') fuel.classList.add('is-off');
  wrap.append(h('div', { class: 'upg-cols' }, h('div', { class: 'upg-col' }, common), h('div', { class: 'upg-col' }, eco, fuel)));
  return wrap;
}

// ---------------------------------------------------------------- crafting
let craftFilter = '';
/** the order the list was first shown in while this workbench stays open: crafting
 *  must not reshuffle the rows under the finger (a quick second tap made the wrong thing) */
let craftOrder: { key: string; ids: string[] } | null = null;
function craftView(adv: boolean): HTMLElement {
  const me = state.me!;
  const hasBook = me.inv.some((s) => s?.id === 'crafting_book');
  const wrap = h('div');
  const search = h('input', { class: 'input', placeholder: '검색', value: craftFilter }) as HTMLInputElement;
  search.addEventListener('input', () => {
    craftFilter = search.value;
    renderList();
  });
  const list = h('div', { class: 'rlist' });
  wrap.append(search, list);
  const renderList = () => {
    clear(list);
    const recipes = RECIPES.filter((r) => r.station !== 'cook' && (adv || r.station === 'workbench'))
      .filter((r) => recipeAvailable(me, r) || hasBook)
      .filter((r) => !craftFilter || ITEMS[r.out].name.includes(craftFilter));
    const can = (r: Recipe) => r.inputs.every((i) => count(me.inv, i.id!) >= i.n);
    // what can be made first, decided once when the workbench opens (or the search changes)
    const sheet = 'struct:' + (lastStruct?.s.id ?? '');
    const key = `${sheet}|${adv}|${craftFilter}`;
    if (!craftOrder || craftOrder.key !== key || currentSheet() !== sheet) {
      craftOrder = { key, ids: [...recipes].sort((a, b) => Number(can(b)) - Number(can(a))).map((r) => r.id) };
    }
    const rank = new Map(craftOrder.ids.map((id, k) => [id, k]));
    recipes.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
    for (const r of recipes.slice(0, 80)) {
      const locked = !recipeAvailable(me, r);
      const ok = can(r) && !locked;
      list.append(
        recipeRow(r, locked, ok, (i) => ({ ok: count(me.inv, i.id!) >= i.n, label: `${count(me.inv, i.id!)}/${i.n}` }),
          h('button', { class: 'btn small' + (ok ? '' : ' disabled'), onclick: () => act('craft', { recipe: r.id, n: 1 }) }, '제작'),
          ok ? h('button', { class: 'btn small ghost', onclick: () => act('craft', { recipe: r.id, n: 5 }) }, '×5') : null),
      );
    }
  };
  renderList();
  if (!hasBook) wrap.append(h('div', { class: 'hint' }, '제작 책이 있으면 아직 배우지 못한 청사진 레시피도 볼 수 있습니다.'));
  return wrap;
}

/** A recipe as a picture sum: ingredient tiles = result tile, name on top. */
function recipeRow(r: Recipe, locked: boolean, ok: boolean, have: (i: Recipe['inputs'][number]) => { ok: boolean; label: string }, ...btns: (HTMLElement | null)[]): HTMLElement {
  const ings = r.inputs.map((i) => {
    if (i.id) {
      const v = have(i);
      return ingTile(i.id, v.ok, v.label);
    }
    const tag = i.tag!;
    return ingTile(TAG_PIC[tag] ?? 'ui_cook', true, '×' + i.n, { any: ANY_TAGS.has(tag), title: TAG_NAMES[tag] ?? tag });
  });
  return h(
    'div',
    { class: 'rrow' + (ok ? '' : ' dim') },
    h('div', { class: 'rrow-name' }, ITEMS[r.out].name, locked ? h('span', { class: 'tag lock' }, '청사진 필요') : null, r.station === 'adv_workbench' ? h('span', { class: 'tag' }, '고급') : null),
    h('div', { class: 'rrow-eq' }, ...ings, h('span', { class: 'eq' }, '='), h('div', { class: 'ing out' }, itemTile(r.out, r.outN)), btns.some(Boolean) ? h('div', { class: 'rrow-btns' }, ...btns) : null),
  );
}

// ---------------------------------------------------------------- cooking
let cookSel: number[] = [];
let cookTimes = 1;
let cookStation = 0;
let cookTitle = '';

export function openCook(station: number, title: string) {
  if (cookStation !== station) {
    cookSel = [];
    cookTimes = 1;
  }
  cookStation = station;
  cookTitle = title;
  renderCook();
}

function renderCook() {
  const me = state.me!;
  const hasBook = me.inv.some((s) => s?.id === 'cooking_book');
  // drop selections that no longer exist
  const used = new Map<number, number>();
  cookSel = cookSel.filter((i) => {
    const s = me.inv[i];
    const u = (used.get(i) ?? 0) + 1;
    if (!s || u > s.n) return false;
    used.set(i, u);
    return true;
  });
  const stacks: { id: string; n: number }[] = [];
  for (const i of cookSel) {
    const id = me.inv[i]!.id;
    const st = stacks.find((x) => x.id === id);
    if (st) st.n++;
    else stacks.push({ id, n: 1 });
  }
  let result = '';
  let resultId = '';
  if (cookSel.length === 1) {
    const d = ITEMS[stacks[0].id];
    if (d.cooksTo) {
      resultId = d.cooksTo;
      result = ITEMS[d.cooksTo].name;
    } else result = '이것만으로는 요리할 수 없어요';
  } else if (cookSel.length > 1) {
    const r = matchCooking(stacks, (rr) => recipeAvailable(me, rr));
    if (r && (hasBook || me.known.includes(r.id))) {
      resultId = r.out;
      result = ITEMS[r.out].name;
    } else if (r) result = '??? (처음 보는 조합)';
    else result = '탄 음식이 될 것 같다…';
  }
  const body = h('div');
  if (me.cooking) {
    const left = me.cooking.until - state.serverTime;
    body.append(h('div', { class: 'card' }, `${itemName(me.cooking.out.id)} 요리 중… ${Math.max(0, left).toFixed(1)}초${me.cooking.left ? ` (남은 반복 ${me.cooking.left})` : ''}`, h('button', { class: 'btn ghost small', onclick: () => act('cancelCook') }, '취소')));
  }
  body.append(
    h('div', { class: 'hint' }, '재료를 눌러 요리 칸(최대 5개)에 넣으세요. 생선·고기 하나만 넣으면 그대로 익힙니다.'),
    h(
      'div',
      { class: 'cook-board' },
      h('div', { class: 'cook-slots' }, ...[0, 1, 2, 3, 4].map((k) => h('button', { class: 'slot' + (cookSel[k] !== undefined ? ' full' : ''), onclick: () => { cookSel.splice(k, 1); renderCook(); } }, cookSel[k] !== undefined ? icon(me.inv[cookSel[k]]!.id) : null))),
      h('span', { class: 'eq' }, '='),
      h('div', { class: 'slot cook-out' + (resultId ? ' full' : '') }, resultId ? icon(resultId) : null),
      h('div', { class: 'cook-result' }, result || '재료를 넣어주세요'),
    ),
    h('div', { class: 'row' }, h('span', null, '반복'), h('button', { class: 'btn small ghost', onclick: () => { cookTimes = Math.max(1, cookTimes - 1); renderCook(); } }, '-'), h('b', null, String(cookTimes)), h('button', { class: 'btn small ghost', onclick: () => { cookTimes = Math.min(20, cookTimes + 1); renderCook(); } }, '+'), h('button', { class: 'btn' + (cookSel.length && !me.cooking ? '' : ' disabled'), onclick: () => { act('cook', { station: cookStation, slots: cookSel, times: cookTimes }); } }, '요리하기')),
  );
  const grid = h('div', { class: 'grid' });
  me.inv.forEach((s, i) => {
    if (!s) return;
    const d = ITEMS[s.id];
    if (!d.cooksTo && !d.cookTags) return;
    const usedN = cookSel.filter((x) => x === i).length;
    grid.append(h('button', { class: 'slot full' + (usedN ? ' sel' : ''), onclick: () => { if (cookSel.length < 5 && usedN < s.n) { cookSel.push(i); renderCook(); } } }, icon(s.id, s.n - usedN)));
  });
  body.append(h('h4', null, '재료'), grid.childNodes.length ? grid : h('div', { class: 'hint' }, '요리할 재료가 없습니다.'));
  body.append(h('button', { class: 'btn ghost', onclick: () => recipeBook('cook') }, hasBook ? '요리 책 보기' : '아는 레시피 보기'));
  // my own cooking furniture can be moved or picked up from here, like any other furniture
  const st = cookStation > 0 ? state.structs.get(cookStation) : undefined;
  openSheet('cook', '요리 · ' + cookTitle, body, { refresh: renderCook, tabs: (st && ownerTools(st, st.owner === me.pid)) ?? undefined });
}

export function recipeBook(kind: 'craft' | 'cook') {
  const me = state.me!;
  const hasBook = me.inv.some((s) => s?.id === (kind === 'cook' ? 'cooking_book' : 'crafting_book'));
  const list = RECIPES.filter((r) => (kind === 'cook' ? r.station === 'cook' : r.station !== 'cook')).filter((r) => hasBook || me.known.includes(r.id));
  const body = h('div', null, hasBook ? null : h('div', { class: 'hint' }, '책이 없어서 직접 만들어 본 레시피만 보입니다.'));
  const grid = h('div', { class: 'rlist book' });
  for (const r of list) grid.append(recipeRow(r, !!r.blueprint && !me.blueprints.includes(r.id), true, (i) => ({ ok: true, label: '×' + i.n })));
  if (list.length) body.append(grid);
  else body.append(h('div', { class: 'hint' }, '아직 아는 레시피가 없습니다.'));
  openSheet('book:' + kind, kind === 'cook' ? '요리 레시피' : '제작 레시피', body, { full: true });
}

/** A picture for an ingredient that can be any of a kind ('아무 생선' shows a cod). */
const TAG_PIC: Record<string, string> = {
  fish: 'cod', meat: 'meat', veg: 'carrot', berry: 'blueberry', mushroom: 'chanterelle', spice: 'salt', oil: 'oil', milk: 'milk', water: 'water_bottle', butter: 'butter',
  flour: 'flour', sugar: 'sugar', bread: 'bread', jam: 'blueberry_jam', croissant: 'croissant', crab: 'cave_crab', potato: 'potato', pumpkin: 'pumpkin', apple: 'apple', cabbage: 'cabbage', carrot: 'carrot',
  onion: 'onion', chanterelle: 'chanterelle', coffee: 'coffee_beans', tea: 'tea_bag',
};
const ANY_TAGS = new Set(['fish', 'meat', 'veg', 'berry', 'jam', 'spice', 'mushroom']);

const TAG_NAMES: Record<string, string> = {
  fish: '아무 생선', meat: '아무 고기', veg: '아무 채소', berry: '아무 베리', mushroom: '버섯', spice: '향신료(소금·후추·칠리)', oil: '식용유', milk: '우유', water: '물병', butter: '버터',
  flour: '밀가루', sugar: '설탕', bread: '빵', jam: '아무 잼', croissant: '크루아상', crab: '동굴 게', potato: '감자', pumpkin: '호박', apple: '사과', cabbage: '양배추', carrot: '당근',
  onion: '양파', chanterelle: '살구버섯', coffee: '커피 콩', tea: '티백',
};

// ---------------------------------------------------------------- player vending machines
/** what I am about to order for my vending machine */
let vendWant = '';

function vendOwnerView(s: Struct): HTMLElement {
  const me = state.me!;
  const v = s.vend!;
  const wrap = h('div');
  // a house shop's counter: twice the lines, no buy orders; the takings wait in it
  const counter = s.kind === 'shop_counter';
  const max = counter ? 16 : 8;
  wrap.append(h('div', { class: 'card' }, counter ? `카운터에 쌓인 판매 대금: ${mk(s.earned ?? 0)} ` : `판매 수익: ${mk(s.earned ?? 0)} · 구매 주문 예치금: ${mk(v.escrow)} `, h('button', { class: 'btn small', onclick: () => act('vend', { id: s.id, op: 'collect' }) }, counter ? '대금 받기' : '수익 받기')));
  wrap.append(h('h4', null, `판매 중 (${v.sells.length}/${max}칸)`));
  wrap.append(h('div', { class: 'plist' }, ...v.sells.map((l, idx) => priceRow(itemTile(l.stack.id, l.stack.n), itemName(l.stack.id), `${l.stack.n}개 · 개당`, l.price, h('button', { class: 'btn small ghost', onclick: () => amountBox('새 가격', 999999, (p) => act('vend', { id: s.id, op: 'price', idx, price: p }), l.price, 'mk') }, '가격')))));
  wrap.append(h('div', { class: 'hint' }, v.sells.length >= max ? '판매 칸이 가득 찼습니다.' : counter ? '가방의 물건을 눌러 판매대에 올리세요. 내가 없어도 손님이 카운터에서 사 가고, 대금은 카운터에 쌓입니다. (올린 물건은 카운터를 회수해야 돌려받습니다)' : '가방의 물건을 눌러 판매 목록에 올리세요. (올린 물건은 자판기를 회수해야 돌려받습니다)'));
  wrap.append(slotGrid(me.inv, (i) => {
    const st = me.inv[i]!;
    amountBox(`${itemName(st.id)} 개당 가격`, 999999, (price) => amountBox('몇 개?', st.n, (n) => act('vend', { id: s.id, op: 'list', slot: i, n, price }), st.n), ITEMS[st.id].value, 'mk');
  }));
  if (counter) return wrap;
  wrap.append(h('h4', null, '구매 주문'));
  wrap.append(h('div', { class: 'plist' }, ...v.buys.map((b, idx) => priceRow(itemTile(b.id, b.n), itemName(b.id), `${b.n}개 · 개당`, b.price, h('button', { class: 'btn small ghost', onclick: () => act('vend', { id: s.id, op: 'cancel', kind: 'order', idx }) }, '취소')))));
  const want = vendWant;
  const canOrder = !!want && v.buys.length < 8;
  wrap.append(h('div', { class: 'row vend-want' },
    pickButton(want, () => itemPicker('살 물건 고르기', (d) => d.cat !== 'blueprint', (id) => { vendWant = id; renderStruct(); }, renderStruct)),
    h('button', { class: 'btn small' + (canOrder ? '' : ' disabled'), onclick: () => canOrder && amountBox(`${itemName(want)} 개당 가격`, 999999, (price) => amountBox('몇 개?', 999, (n) => act('vend', { id: s.id, op: 'order', item: want, n, price })), ITEMS[want].value, 'mk') }, '주문 추가')));
  wrap.append(h('div', { class: 'hint' }, v.buys.length >= 8 ? '구매 주문이 가득 찼습니다.' : '살 물건을 고르고 값과 개수를 정하면, 내가 없어도 다른 사람이 팔고 갑니다. 코인은 주문할 때 미리 맡깁니다.'));
  if (s.inv?.some(Boolean)) wrap.append(h('h4', null, '주문으로 받은 물건'), slotGrid(s.inv, (i) => act('take', { src: 'struct:' + s.id, i })));
  return wrap;
}

export function showVend(d: { id: number; owner: string; sells: { stack: Stack; price: number }[]; buys: { id: string; n: number; price: number }[]; shop?: boolean }) {
  const me = state.me!;
  const title = `${d.owner}의 ${d.shop ? '상점' : '자판기'}`;
  const body = h('div', null, h('div', { class: 'shop-top' }, h('div', { class: 'greet' }, d.shop ? `${d.owner}의 상점에 어서 오세요!` : `${d.owner}의 자판기입니다.`), money(me.mk)), h('h4', null, '판매 중'));
  if (!d.sells.length) body.append(h('div', { class: 'hint' }, '판매 중인 물건이 없습니다.'));
  body.append(h('div', { class: 'plist' }, ...d.sells.map((l, idx) => priceRow(itemTile(l.stack.id, l.stack.n), itemName(l.stack.id), `${l.stack.n}개 남음`, l.price,
    h('button', { class: 'btn small' + (me.mk >= l.price ? '' : ' disabled'), onclick: () => amountBox(`${itemName(l.stack.id)} 구매`, Math.max(1, Math.min(l.stack.n, Math.floor(me.mk / l.price))), (n) => act('vend', { id: d.id, op: 'buy', idx, n })) }, '구매')))));
  if (d.shop) return openSheet('vend:' + d.id, title, body);
  body.append(h('h4', null, '삽니다'));
  if (!d.buys.length) body.append(h('div', { class: 'hint' }, '구매 주문이 없습니다.'));
  body.append(h('div', { class: 'plist' }, ...d.buys.map((b, idx) => priceRow(itemTile(b.id, b.n), itemName(b.id), `${b.n}개 필요 · 보유 ${count(me.inv, b.id)}`, b.price,
    h('button', { class: 'btn small' + (count(me.inv, b.id) ? '' : ' disabled'), onclick: () => act('vend', { id: d.id, op: 'fill', idx, n: count(me.inv, b.id) }) }, '팔기')))));
  openSheet('vend:' + d.id, title, body);
}

// ================================================================ dialogs
export function pinDialog(data: { id: number; owner: string; door?: number }) {
  let pin = '';
  const disp = h('div', { class: 'pin-disp' }, '_____');
  const upd = () => (disp.textContent = pin.padEnd(5, '_').replace(/\d/g, '●'));
  const key = (k: string) => h('button', { class: 'btn ghost key', onclick: () => { if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 5) pin += k; upd(); if (pin.length === 5) { act('pin', { id: data.id, pin, door: data.door ?? 0 }); closePopup(); } } }, k);
  popup(h('div', null, h('div', { class: 'pop-title' }, data.door ? `${data.owner}의 잠긴 문` : `${data.owner}의 집`), h('div', { class: 'muted' }, 'PIN 5자리를 입력하세요.'), disp, h('div', { class: 'keypad' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0'].map(key))));
}

export function houseSetupDialog(id: number) {
  const pin = h('input', { class: 'input', inputmode: 'numeric', maxlength: '5', placeholder: 'PIN 숫자 5자리' }) as HTMLInputElement;
  let color = HOUSE_COLORS[0];
  const sw = h('div', { class: 'row' });
  const draw = () => {
    clear(sw);
    for (const c of HOUSE_COLORS) sw.append(h('button', { class: 'swatch' + (c === color ? ' on' : ''), style: `background:${c}`, onclick: () => { color = c; draw(); } }));
  };
  draw();
  popup(h('div', null, h('div', { class: 'pop-title' }, '집이 완성되었습니다!'), h('div', { class: 'muted' }, '색상을 고르고 PIN을 정하세요. 색상은 한 번 정하면 바꿀 수 없습니다. PIN을 아는 사람은 집에 들어올 수 있습니다.'), sw, pin, h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => { act('house', { id, op: 'color', color }); if (/^\d{5}$/.test(pin.value)) act('house', { id, op: 'pin', pin: pin.value }); closePopup(); } }, '완료'))));
}

// ================================================================ full map
/** The island map's view: zoom (1 = the whole island world) and its centre in world pixels. The zoom is kept between openings. */
const mapView = { z: 1, cx: 0, cy: 0 };
const MAP_ZOOM_MAX = 8;

function clampMapView() {
  const W = state.map.w * 32;
  const H = SURFACE_H * 32;
  const v = mapView;
  v.z = Math.min(MAP_ZOOM_MAX, Math.max(1, v.z));
  const hw = W / v.z / 2;
  const hh = H / v.z / 2;
  v.cx = Math.min(W - hw, Math.max(hw, v.cx));
  v.cy = Math.min(H - hh, Math.max(hh, v.cy));
}

/** Zoom by k and move so the place under canvas point a (CSS px) ends up under point b. */
function moveMapView(ax: number, ay: number, bx: number, by: number, k: number, cssW: number) {
  const W = state.map.w * 32;
  const H = SURFACE_H * 32;
  const v = mapView;
  const s0 = cssW / (W / v.z);
  const wx = v.cx - W / v.z / 2 + ax / s0;
  const wy = v.cy - H / v.z / 2 + ay / s0;
  v.z = Math.min(MAP_ZOOM_MAX, Math.max(1, v.z * k));
  const s1 = cssW / (W / v.z);
  v.cx = wx - bx / s1 + W / v.z / 2;
  v.cy = wy - by / s1 + H / v.z / 2;
  clampMapView();
}

/** One finger drags the map, two fingers pinch to zoom (the mouse wheel zooms too). */
function mapGestures(cv: HTMLCanvasElement, redraw: () => void) {
  const pts = new Map<number, { x: number; y: number }>();
  let last: { x: number; y: number; d: number } | null = null;
  const sample = () => {
    const r = cv.getBoundingClientRect();
    const p = [...pts.values()].slice(0, 2);
    return {
      x: p.reduce((a, q) => a + q.x, 0) / p.length - r.left,
      y: p.reduce((a, q) => a + q.y, 0) / p.length - r.top,
      d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0,
    };
  };
  cv.addEventListener('pointerdown', (e) => {
    try {
      cv.setPointerCapture(e.pointerId);
    } catch {
      /* not a live pointer */
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last = sample();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = sample();
    if (last) {
      moveMapView(last.x, last.y, now.x, now.y, last.d > 0 && now.d > 0 ? now.d / last.d : 1, cv.getBoundingClientRect().width);
      redraw();
    }
    last = now;
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    last = pts.size ? sample() : null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    moveMapView(x, y, x, y, e.deltaY < 0 ? 1.2 : 1 / 1.2, r.width);
    redraw();
  }, { passive: false });
}

export function openMap() {
  const me = state.me;
  const hasMap = !!me && (me.inv.some((s) => s?.id === 'map_item') || me.questsDone.includes('start'));
  const cv = h('canvas', { class: 'map-canvas' }) as HTMLCanvasElement;
  const box = h('div', { class: 'map-box' }, cv);
  const body = h('div', { class: 'map-wrap' }, box);
  let raf = 0;
  const draw = () => {
    raf = 0;
    if (cv.isConnected) drawFullMap(cv, hasMap);
  };
  const redraw = () => {
    if (!raf) raf = requestAnimationFrame(draw);
  };
  // the island map zooms and moves; the cave's own map stays whole
  if (me?.climate !== Biome.CAVE) {
    const ent = state.myEnt();
    if (ent) {
      mapView.cx = ent.rx;
      mapView.cy = ent.ry;
    }
    clampMapView();
    const zoomBy = (k: number) => {
      const w = cv.getBoundingClientRect().width;
      const hh = (w * SURFACE_H) / state.map.w;
      moveMapView(w / 2, hh / 2, w / 2, hh / 2, k, w);
      redraw();
    };
    box.append(h('div', { class: 'map-ctl' },
      h('button', { class: 'big', onclick: () => zoomBy(1.6), 'aria-label': '확대' }, '＋'),
      h('button', { class: 'big', onclick: () => zoomBy(1 / 1.6), 'aria-label': '축소' }, '−'),
      h('button', { onclick: () => {
        const e = state.myEnt();
        if (!e) return;
        mapView.z = Math.max(mapView.z, 3);
        mapView.cx = e.rx;
        mapView.cy = e.ry;
        clampMapView();
        redraw();
      } }, h('i', { class: 'me-dot' }), '내 위치'),
    ));
    mapGestures(cv, redraw);
  }
  openSheet('map', '지도', body, { wide: true, tabs: hasMap ? undefined : h('div', { class: 'head-note' }, '지명은 지도 아이템이 있어야 보입니다') });
  requestAnimationFrame(draw);
}

let baseMap: HTMLCanvasElement | null = null;
/** The map was changed (the map editor): draw its picture again when next asked. */
export function forgetMapImage() {
  baseMap = null;
}
export function mapImage(): HTMLCanvasElement {
  if (baseMap) return baseMap;
  const m = state.map;
  const c = document.createElement('canvas');
  c.width = m.w;
  c.height = m.h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(m.w, m.h);
  const COL: Record<number, [number, number, number]> = {
    0: [31, 86, 131], 1: [60, 147, 210], 2: [234, 214, 160], 3: [136, 190, 79], 4: [96, 155, 61], 5: [238, 244, 248], 6: [217, 153, 76], 7: [111, 128, 73],
    8: [163, 158, 145], 9: [94, 88, 81], 10: [198, 166, 117], 11: [171, 122, 75], 12: [156, 166, 172], 13: [77, 68, 58], 14: [210, 235, 247], 15: [148, 97, 48],
    16: [80, 64, 52], 17: [83, 110, 74], 18: [203, 176, 122], 19: [95, 88, 83], 20: [255, 112, 28],
  };
  // the volcano's beaches are black sand and its rocks dark basalt
  const VOLC: Record<number, [number, number, number]> = { 2: [87, 81, 76], 8: [122, 114, 107] };
  for (let i = 0; i < m.tiles.length; i++) {
    const [r, gg, b] = (m.biome[i] === Biome.VOLCANO && VOLC[m.tiles[i]]) || (COL[m.tiles[i]] ?? [255, 0, 255]);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = gg;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  baseMap = c;
  return c;
}

/** The cave's own map (opened inside the cave): its tunnels, the way out and me. */
let caveBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
function drawCaveMap(cv: HTMLCanvasElement) {
  const m = state.map;
  if (!caveBox) {
    let x0 = m.w, x1 = 0, y0 = m.h, y1 = 0;
    for (let y = SURFACE_H; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (m.tiles[y * m.w + x] !== T.CAVE) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    caveBox = { x0: x0 - 4, y0: y0 - 4, x1: x1 + 5, y1: y1 + 5 };
  }
  const b = caveBox;
  const W = b.x1 - b.x0;
  const H = b.y1 - b.y0;
  const rect = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = rect.width;
  cv.width = width * dpr;
  cv.height = (width * H) / W * dpr;
  cv.style.height = (width * H) / W + 'px';
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#2b241e';
  g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(mapImage(), b.x0, b.y0, W, H, 0, 0, cv.width, cv.height);
  const sc = cv.width / W;
  const toX = (px: number) => (px / 32 - b.x0) * sc;
  const toY = (py: number) => (py / 32 - b.y0) * sc;
  g.font = `${Math.round(13 * dpr)}px Jua, sans-serif`;
  g.textAlign = 'center';
  for (const c of m.caves) {
    const x = toX(c.in.x);
    const y = toY(c.in.y);
    const r = 13 * dpr;
    g.fillStyle = 'rgba(255, 230, 150, 0.9)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    drawArt(g, 'ui_door', x - r * 0.85, y - r * 0.85, r * 1.7);
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.lineWidth = 3 * dpr;
    g.strokeText('출구', x, y - r - 4 * dpr);
    g.fillText('출구', x, y - r - 4 * dpr);
  }
  const me = state.myEnt();
  if (me) {
    g.fillStyle = '#ff1744';
    g.beginPath();
    g.arc(toX(me.rx), toY(me.ry), 5 * dpr, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 2 * dpr;
    g.stroke();
  }
}

function drawFullMap(cv: HTMLCanvasElement, names: boolean) {
  if (state.me?.climate === Biome.CAVE) return drawCaveMap(cv);
  const rect = cv.getBoundingClientRect();
  // the island world is wider than it is tall (it grew east): the canvas keeps its shape
  const W = rect.width;
  const H = (W * SURFACE_H) / state.map.w;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr;
  cv.height = H * dpr;
  cv.style.height = H + 'px';
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  // the island world only (the caves below it are not on the map), the part the view shows
  clampMapView();
  const vw = (state.map.w * 32) / mapView.z;
  const vh = (SURFACE_H * 32) / mapView.z;
  const vx0 = mapView.cx - vw / 2;
  const vy0 = mapView.cy - vh / 2;
  g.drawImage(mapImage(), vx0 / 32, vy0 / 32, vw / 32, vh / 32, 0, 0, cv.width, cv.height);
  // pins and names keep their size at any zoom
  const sc = cv.width / vw;
  const X = (x: number) => (x - vx0) * sc;
  const Y = (y: number) => (y - vy0) * sc;
  g.font = `${Math.round(11 * dpr)}px Jua, sans-serif`;
  g.textAlign = 'center';
  if (names) {
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.lineWidth = 3 * dpr;
    for (const isl of [...new Set(state.map.regions.map((r) => r.id))]) void isl;
    for (const t of state.map.towns) {
      g.strokeText(t.name, X(t.x), Y(t.y) - 6 * dpr);
      g.fillText(t.name, X(t.x), Y(t.y) - 6 * dpr);
    }
    for (const r of state.map.regions.filter((r) => ['swamp', 'arena', 'bunker', 'boss_base', 'mine_island', 'hermit', 'casino_hall', 'military_base', 'military_bunker', 'main_lake', 'farm_garden', 'fish_lagoon', 'hunt_valley'].includes(r.id))) {
      g.strokeText(r.name, X(r.x), Y(r.y));
      g.fillText(r.name, X(r.x), Y(r.y));
    }
  }
  for (const d of state.map.docks) {
    g.fillStyle = '#ffd54f';
    g.fillRect(X(d.x) - 2 * dpr, Y(d.y) - 2 * dpr, 4 * dpr, 4 * dpr);
  }
  // people you can talk or trade with
  for (const n of state.map.npcs) if (n.kind === 'npc' && n.y < SURFACE_H * 32) drawNpcPin(g, X(n.x), Y(n.y), 5.5 * dpr);
  // cave mouths
  for (const c of state.map.caves) {
    const r = 9 * dpr;
    g.fillStyle = 'rgba(255, 230, 150, 0.9)';
    g.beginPath();
    g.arc(X(c.out.x), Y(c.out.y), r, 0, Math.PI * 2);
    g.fill();
    drawArt(g, 'ui_cave', X(c.out.x) - r * 0.85, Y(c.out.y) - r * 0.85, r * 1.7);
    if (names) {
      g.fillStyle = '#fff';
      g.strokeStyle = '#000';
      g.lineWidth = 3 * dpr;
      g.strokeText('동굴 입구', X(c.out.x), Y(c.out.y) - r - 3 * dpr);
      g.fillText('동굴 입구', X(c.out.x), Y(c.out.y) - r - 3 * dpr);
    }
  }
  for (const mkr of state.markers.values()) {
    if (mkr.until < state.serverTime) continue;
    const r = 9 * dpr;
    const x = X(mkr.x);
    const y = Y(mkr.y);
    if (mkr.id.startsWith('treasure')) {
      // a red cross where the treasure is
      g.strokeStyle = '#d93025';
      g.lineWidth = 4 * dpr;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x - r * 0.7, y - r * 0.7);
      g.lineTo(x + r * 0.7, y + r * 0.7);
      g.moveTo(x + r * 0.7, y - r * 0.7);
      g.lineTo(x - r * 0.7, y + r * 0.7);
      g.stroke();
    } else if (mkr.id === 'wreck') {
      // a ship on a round badge (the badge keeps it readable where emoji draw plain)
      g.fillStyle = '#1d5c63';
      g.strokeStyle = '#fff';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(x, y, r * 1.15, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `${Math.round(r * 1.5)}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('🚢', x, y + r * 0.08);
    } else drawArt(g, mkr.id === 'heli' ? 'ui_warning' : 'ui_crate', x - r, y - r, r * 2);
  }
  for (const s of state.structs.values()) {
    if (s.house && s.owner === state.me?.pid) {
      drawArt(g, 'ui_house', X(s.x) - 8 * dpr, Y(s.y) - 8 * dpr, 16 * dpr);
    }
  }
  // house shops: anyone may go and buy there
  for (const s of state.structs.values()) {
    if (s.kind !== 'shop_counter' || s.room) continue;
    const x = X(s.x);
    const y = Y(s.y);
    const r = 8 * dpr;
    g.fillStyle = '#e8892b';
    g.strokeStyle = '#fff';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    drawArt(g, 'ui_coin', x - r * 0.72, y - r * 0.72, r * 1.44);
    if (names) {
      const label = `${s.ownerName}의 상점`;
      g.font = `${Math.round(11 * dpr)}px Jua, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#fff';
      g.strokeStyle = '#000';
      g.lineWidth = 3 * dpr;
      g.strokeText(label, x, y - r - 3 * dpr);
      g.fillText(label, x, y - r - 3 * dpr);
    }
  }
  // where my quests send me
  for (const q of questTargets(state.me)) {
    const x = X(q.x);
    const y = Y(q.y);
    drawQuestPin(g, x, y, 8 * dpr, q.turnIn);
    g.font = `${Math.round(11 * dpr)}px Jua, sans-serif`;
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(0,0,0,.8)';
    g.lineWidth = 3 * dpr;
    g.strokeText(q.label, x, y + 20 * dpr);
    g.fillText(q.label, x, y + 20 * dpr);
  }
  const me = state.myEnt();
  if (me) {
    g.fillStyle = '#ff1744';
    g.beginPath();
    g.arc(X(me.rx), Y(me.ry), 5 * dpr, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 2 * dpr;
    g.stroke();
  }
}

export function refreshOpenPanels() {
  const cur = currentSheet();
  if (!cur) return;
  if (cur === 'inv' || cur === 'cook' || cur.startsWith('struct:') || cur.startsWith('shop:') || cur.startsWith('cont:')) refreshSheet();
}

export { toast };

// ================================================================ people: team and trading
interface PeopleData {
  team: string;
  /** most people on a team (0: no limit) */
  teamMax?: number;
  members: { id: number; name: string; me: boolean; away?: boolean }[];
  players: { id: number; name: string; team: string; near: boolean; friend?: boolean; asked?: boolean }[];
  friends?: { pid: string; name: string; id: number; team: string }[];
  friendAsks?: { pid: string; name: string }[];
  invite: { team: string; from: string } | null;
  request: { from: string; id: number } | null;
}
let lastPeople: PeopleData | null = null;

let peopleWanted = false;

/** Open the people window (asks the server for the latest). */
export function openPeople() {
  peopleWanted = true;
  act('team', { op: 'view' });
}

/** Updates come when things change; they only show when the window is open or was just asked for. */
export function showPeople(d: PeopleData) {
  lastPeople = d;
  if (!peopleWanted && !sheetOpen('people')) return;
  peopleWanted = false;
  renderPeople();
}

function renderPeople() {
  const d = lastPeople;
  if (!d) return;
  const asks: HTMLElement[] = [];
  if (d.request) {
    asks.push(h('div', { class: 'card ask' }, h('div', { class: 'card-title' }, `${d.request.from} 님이 거래를 원해요`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => act('ptrade', { op: 'accept' }) }, '거래하기'), h('button', { class: 'btn ghost', onclick: () => act('ptrade', { op: 'decline' }) }, '거절'))));
  }
  if (d.invite) {
    asks.push(h('div', { class: 'card ask' }, h('div', { class: 'card-title' }, `${d.invite.from} 님이 팀 "${d.invite.team}"에 초대했어요`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => act('team', { op: 'accept' }) }, '수락'), h('button', { class: 'btn ghost', onclick: () => act('team', { op: 'decline' }) }, '거절'))));
  }
  for (const a of d.friendAsks ?? []) {
    asks.push(h('div', { class: 'card ask' }, h('div', { class: 'card-title' }, `${a.name} 님이 친구 요청을 보냈어요`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => act('friend', { op: 'accept', arg: a.pid }) }, '수락'), h('button', { class: 'btn ghost', onclick: () => act('friend', { op: 'decline', arg: a.pid }) }, '거절'))));
  }
  let teamBody: HTMLElement;
  if (d.team) {
    teamBody = h('div', null,
      h('div', { class: 'members' }, ...d.members.map((m) => h('span', { class: 'chip' + (m.me ? ' gold' : '') + (m.away ? ' away' : '') }, m.name + (m.me ? ' (나)' : m.away ? ' · 자리 비움' : '')))),
      h('div', { class: 'hint' }, '팀원끼리는 서로의 집과 물건을 공유하고, 팀 채팅을 쓸 수 있어요.'),
      h('button', { class: 'btn ghost small', onclick: () => confirmBox('팀을 떠날까요?', () => act('team', { op: 'leave' }), '떠나기') }, '팀 나가기'));
  } else {
    const name = h('input', { class: 'input', maxlength: '12', placeholder: '팀 이름' }) as HTMLInputElement;
    teamBody = h('div', null, h('div', { class: 'hint' }, '팀을 만들고 다른 연구원을 초대해 보세요.'), h('div', { class: 'row' }, name, h('button', { class: 'btn', onclick: () => act('team', { op: 'create', arg: name.value }) }, '팀 만들기')));
  }
  const full = !!d.teamMax && d.members.length >= d.teamMax;
  const inviteBtn = (id: number, team: string) => (d.team && team !== d.team
    ? h('button', { class: 'btn small ghost' + (full ? ' disabled' : ''), onclick: () => (full ? toast(`팀은 최대 ${d.teamMax}명까지예요.`, 'bad') : act('team', { op: 'invite', arg: String(id) })) }, '팀 초대')
    : null);
  const rows = d.players.map((o) => h(
    'div',
    { class: 'prow' },
    h('div', { class: 'prow-main' }, h('div', { class: 'prow-name' }, o.name, o.friend ? h('span', { class: 'tag gold' }, '친구') : null), h('div', { class: 'prow-sub' }, (o.team ? `팀 ${o.team}` : '팀 없음') + (o.near ? ' · 가까이 있음' : ''))),
    h('div', { class: 'prow-btns' },
      !o.friend ? h('button', { class: 'btn small ghost' + (o.asked ? ' disabled' : ''), onclick: () => (o.asked ? toast('이미 친구 요청을 보냈어요.') : act('friend', { op: 'ask', arg: String(o.id) })) }, o.asked ? '요청함' : '친구 추가') : null,
      inviteBtn(o.id, o.team),
      h('button', { class: 'btn small' + (o.near ? '' : ' disabled'), onclick: () => (o.near ? act('ptrade', { op: 'request', id: o.id }) : toast('가까이 가야 거래할 수 있어요.', 'bad')) }, '거래')),
  ));
  const friends = d.friends ?? [];
  const friendRows = friends.map((f) => h(
    'div',
    { class: 'prow' + (f.id ? '' : ' away') },
    h('div', { class: 'prow-main' }, h('div', { class: 'prow-name' }, h('i', { class: 'dot' + (f.id ? ' on' : '') }), f.name), h('div', { class: 'prow-sub' }, f.id ? (f.team ? `섬에 있음 · 팀 ${f.team}` : '섬에 있음') : '자리 비움')),
    h('div', { class: 'prow-btns' },
      f.id ? inviteBtn(f.id, f.team) : null,
      h('button', { class: 'btn small ghost', onclick: () => confirmBox(`${f.name} 님을 친구 목록에서 뺄까요?`, () => act('friend', { op: 'remove', arg: f.pid }), '빼기') }, '삭제')),
  ));
  const friendCard = h('div', { class: 'card friends' },
    h('div', { class: 'card-title' }, '친구 ', h('span', { class: 'cap' }, `${friends.length}명`)),
    friendRows.length ? h('div', { class: 'plist' }, ...friendRows) : h('div', { class: 'hint' }, '섬에 있는 연구원에게 친구 추가를 눌러 보세요. 친구는 멀리 있어도 팀에 초대할 수 있어요.'));
  openSheet('people', '사람들', dual(
    pane(d.team ? h('span', null, '팀 ', h('span', { class: 'cap' }, d.teamMax ? `${d.team} · ${d.members.length}/${d.teamMax}명` : d.team)) : '팀', null, ...asks, teamBody, friendCard),
    pane(h('span', null, '섬에 있는 연구원 ', h('span', { class: 'cap' }, `${d.players.length}명`)), null,
      rows.length ? h('div', { class: 'plist' }, ...rows) : h('div', { class: 'hint' }, '지금 섬에 다른 연구원이 없어요. 멀티플레이 서버에서 친구와 같이 놀 수 있어요.')),
  ), { refresh: renderPeople, full: true });
}

interface TradeSide { items: Stack[]; mk: number; ok: boolean }
let lastTrade: { id: number; with: string; mine: TradeSide; theirs: TradeSide } | null = null;

export function showTrade(d: typeof lastTrade) {
  if (!d) {
    lastTrade = null;
    if (sheetOpen('ptrade')) closeSheet();
    return;
  }
  lastTrade = d;
  renderTrade();
}

function renderTrade() {
  const d = lastTrade;
  const me = state.me;
  if (!d || !me) return;
  const side = (s: TradeSide, mine: boolean) => h(
    'div',
    { class: 'tside' + (s.ok ? ' ok' : '') },
    h('div', { class: 'tside-head' }, h('b', null, mine ? '내가 줄 것' : `${d.with} 님이 줄 것`), h('span', { class: 'tag' + (s.ok ? ' gold' : '') }, s.ok ? '확인함' : '고르는 중')),
    s.items.length
      ? h('div', { class: 'grid' }, ...s.items.map((it, i) => h('button', { class: 'slot full', onclick: () => (mine ? act('ptrade', { op: 'back', i }) : popup(itemCard(it.id, it.n, []))) }, icon(it.id, it.n))))
      : h('div', { class: 'hint' }, mine ? '왼쪽 가방에서 물건을 눌러 올리세요.' : '아직 아무것도 없어요.'),
    h('div', { class: 'tmk' }, money(s.mk), mine ? h('button', { class: 'btn small ghost', onclick: () => amountBox('올릴 돈', me.mk + s.mk, (n) => act('ptrade', { op: 'mk', n }), s.mk || 100, 'mk') }, '돈 올리기') : null),
  );
  const bag = pane(h('span', null, '내 가방 ', h('span', { class: 'cap' }, '눌러서 올리기')), null,
    slotGrid(me.inv, (i) => {
      const s = me.inv[i]!;
      if (s.n > 1) amountBox(`${itemName(s.id)} 몇 개 올릴까요?`, s.n, (n) => act('ptrade', { op: 'offer', slot: i, n }), s.n);
      else act('ptrade', { op: 'offer', slot: i, n: 1 });
    }));
  const table = pane('거래', null,
    side(d.mine, true),
    side(d.theirs, false),
    h('div', { class: 'hint' }, '어느 쪽이든 바뀌면 확인이 풀려요. 둘 다 확인하면 바로 교환돼요.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn' + (d.mine.ok ? ' gold' : ''), onclick: () => act('ptrade', { op: 'ok' }) }, d.mine.ok ? '확인 취소' : '확인'),
      h('button', { class: 'btn ghost', onclick: () => act('ptrade', { op: 'cancel' }) }, '거래 취소')),
  );
  openSheet('ptrade', `${d.with} 님과 거래`, dual(bag, table), { refresh: renderTrade, full: true, onClose: () => lastTrade && act('ptrade', { op: 'cancel' }) });
}

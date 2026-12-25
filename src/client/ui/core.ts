// DOM helpers shared by the HUD and panels.

import { ITEMS, compendiumItems, type CompendiumCat } from '../../shared/data/items';
import type { MeState } from '../../shared/sim/types';
import { sfx } from '../sound';
import ATLAS from '../icon-atlas.json';
import { emojiUrl } from '../emoji';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; style?: string; onclick?: (e: MouseEvent) => void };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') {
        const ev = k.slice(2).toLowerCase();
        el.addEventListener(ev, (e) => {
          if (ev === 'click') sfx('click');
          (v as (e: Event) => void)(e);
        });
      } else if (k === 'html') el.innerHTML = String(v);
      else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el: HTMLElement) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function mk(n: number): string {
  return Math.floor(n).toLocaleString('ko-KR') + 'mk';
}

/** An amount without the unit (the coin beside it says what it is). */
export function amount(n: number): string {
  return Math.floor(n).toLocaleString('ko-KR');
}

/** The island's coin: gold, with the pine tree of the title emblem pressed into it. */
export function coin(): HTMLElement {
  return h('i', { class: 'coin', 'aria-hidden': 'true' });
}

/** Money digits in gold. The number is also kept in data-v: styles.css draws the gold face from it. */
export function cashNum(n: number, attrs: Attrs = {}): HTMLElement {
  const s = amount(n);
  return h('b', { ...attrs, 'data-v': s }, s);
}

export function itemName(id: string): string {
  return ITEMS[id]?.name ?? id;
}

const RARITY_LABEL: Record<string, string> = { common: '일반', rare: '희귀', epic: '에픽', legendary: '전설' };
export function rarityLabel(r?: string) {
  return r ? RARITY_LABEL[r] ?? r : '';
}

/** Painted icon for an item from the generated atlas, or null (emoji fallback). */
export function iconArt(id: string, cls = 'ico'): HTMLElement | null {
  const k = (ATLAS.ids as Record<string, number>)[id];
  if (k === undefined) return null;
  const col = k % ATLAS.cols;
  const row = Math.floor(k / ATLAS.cols);
  return h('span', {
    class: cls,
    style: `background-image:url(assets/icons.webp);background-size:${ATLAS.cols * 100}% ${ATLAS.rows * 100}%;background-position:${(col / (ATLAS.cols - 1)) * 100}% ${(row / Math.max(1, ATLAS.rows - 1)) * 100}%`,
  });
}

/** Draw an atlas picture onto a canvas (skipped until the atlas has loaded). */
let atlasImg: HTMLImageElement | null = null;
export function drawArt(g: CanvasRenderingContext2D, id: string, x: number, y: number, size: number) {
  const k = (ATLAS.ids as Record<string, number>)[id];
  if (k === undefined) return;
  if (!atlasImg) {
    atlasImg = new Image();
    atlasImg.src = 'assets/icons.webp';
  }
  if (!atlasImg.complete || !atlasImg.naturalWidth) return;
  const cell = ATLAS.cell;
  g.drawImage(atlasImg, (k % ATLAS.cols) * cell, Math.floor(k / ATLAS.cols) * cell, cell, cell, x, y, size, size);
}

/** A painted picture from the atlas (items and screen icons: 'ui_bag', 'ui_coin'...),
 * falling back to another picture when there is none for `id`. */
export function art(id: string, fallback = 'ui_hand', cls = 'ui-art'): HTMLElement {
  return iconArt(id, cls) ?? iconArt(fallback, cls) ?? h('span', { class: cls });
}

/** The same picture as HTML, for labels drawn over the 3D view. */
export function artHtml(id: string, cls = 'ui-art'): string {
  return iconArt(id, cls)?.outerHTML ?? '';
}

/** An item's emoji, shown where it has no painted icon: repainted when its emoji is the wrong colour. */
export function emojiIcon(id: string): Node | string {
  const def = ITEMS[id];
  if (!def) return '❔';
  return def.emojiColor ? h('span', { class: 'emo', style: `background-image:url(${emojiUrl(def.icon, def.emojiColor)})` }) : def.icon;
}

/** Square item icon with optional count badge. */
export function icon(id: string, n?: number, opts: { small?: boolean; unknown?: boolean } = {}): HTMLElement {
  const def = ITEMS[id];
  const art = iconArt(id);
  const el = art && !opts.unknown
    ? h('div', { class: 'icon art' + (opts.small ? ' small' : '') }, art)
    : h('div', { class: 'icon' + (opts.small ? ' small' : '') + (opts.unknown ? ' unknown' : ''), style: def?.tint && !opts.unknown ? `background:${def.tint}55` : '' }, opts.unknown ? '?' : emojiIcon(id));
  if (n !== undefined && n > 1) el.append(h('span', { class: 'count' }, n > 999 ? Math.floor(n / 1000) + 'k' : n));
  if (def?.rarity && !opts.unknown) el.classList.add('r-' + def.rarity);
  return el;
}

// ---------------------------------------------------------------- toasts
let toastBox: HTMLElement;
export function initToasts(root: HTMLElement) {
  toastBox = h('div', { class: 'toasts' });
  root.append(toastBox);
}
export function toast(text: string, kind: 'info' | 'good' | 'bad' | 'event' = 'info', cls = '') {
  if (!toastBox) return;
  // merge repeats
  const last = toastBox.lastElementChild as HTMLElement | null;
  if (last && last.dataset.text === text) {
    const n = Number(last.dataset.n ?? 1) + 1;
    last.dataset.n = String(n);
    last.textContent = `${text} ×${n}`;
    return;
  }
  const el = h('div', { class: 'toast ' + kind + (cls ? ' ' + cls : '') }, text);
  el.dataset.text = text;
  toastBox.append(el);
  while (toastBox.children.length > 3) toastBox.firstElementChild?.remove();
  if (kind === 'bad') sfx('bad');
  setTimeout(() => el.classList.add('out'), kind === 'event' ? 6000 : 2800);
  setTimeout(() => el.remove(), kind === 'event' ? 6600 : 3400);
}

/** An achievement, as a gold notice in the same lane as the others: never a card over the
 *  middle of the screen (it covered the respawn buttons and the workbench list). */
export function achToast(name: string, desc: string) {
  if (!toastBox) return;
  const el = h('div', { class: 'toast ach' }, h('span', { class: 'star' }, '★'), h('span', null, h('small', null, '업적 달성 '), h('b', null, name), h('small', null, ' · ' + desc)));
  toastBox.append(el);
  while (toastBox.children.length > 3) toastBox.firstElementChild?.remove();
  setTimeout(() => el.classList.add('out'), 3600);
  setTimeout(() => el.remove(), 4200);
}

// ---------------------------------------------------------------- sheets (modal panels)
let sheetHost: HTMLElement;
let current: { el: HTMLElement; id: string; onClose?: () => void; refresh?: () => void } | null = null;

export function initSheets(root: HTMLElement) {
  sheetHost = h('div', { class: 'sheet-host' });
  sheetHost.addEventListener('pointerdown', (e) => {
    if (e.target === sheetHost) closeSheet();
  });
  root.append(sheetHost);
}

export function openSheet(id: string, title: string, body: HTMLElement, opts: { onClose?: () => void; refresh?: () => void; wide?: boolean; tabs?: HTMLElement; full?: boolean } = {}) {
  // (another tab of the same window starts at its top)
  const tab = (e?: Element | null) => e?.querySelector('.tab.on')?.textContent ?? '';
  const wasOpen = current?.id === id;
  const keep = wasOpen && tab(current!.el) === tab(opts.tabs);
  const scroll = wasOpen ? (current!.el.querySelector('.sheet-body') as HTMLElement)?.scrollTop ?? 0 : 0;
  const paneScroll = wasOpen ? [...current!.el.querySelectorAll('.pane-body')].map((e) => e.scrollTop) : [];
  if (current && !wasOpen) current.onClose?.();
  clear(sheetHost);
  const el = h(
    'div',
    { class: 'sheet' + (opts.wide ? ' wide' : '') + (opts.full ? ' full' : '') + (wasOpen ? ' no-anim' : '') },
    h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-title' }, title), opts.tabs ?? h('div', { class: 'head-gap' }), h('button', { class: 'x', onclick: () => closeSheet(), 'aria-label': '닫기' }, '✕')),
    h('div', { class: 'sheet-body' + (body.classList.contains('dual') ? ' fill' : '') }, body),
  );
  sheetHost.append(el);
  sheetHost.classList.add('open');
  document.body.classList.add('sheet-on');
  // list names break between words; one that still needs a third line may break inside a word instead
  el.querySelectorAll<HTMLElement>('.prow-name').forEach((n) => {
    if (n.scrollHeight > n.clientHeight + 1) n.classList.add('wrap-any');
  });
  current = { el, id, onClose: opts.onClose, refresh: opts.refresh };
  if (keep) {
    (el.querySelector('.sheet-body') as HTMLElement).scrollTop = scroll;
    el.querySelectorAll('.pane-body').forEach((e, i) => (e.scrollTop = paneScroll[i] ?? 0));
  }
}

export function closeSheet() {
  if (!current) return;
  const c = current;
  current = null;
  c.onClose?.();
  sheetHost.classList.remove('open');
  document.body.classList.remove('sheet-on');
  clear(sheetHost);
}

export function sheetOpen(id?: string): boolean {
  return !!current && (!id || current.id === id || current.id.startsWith(id + ':'));
}

export function currentSheet(): string | null {
  return current?.id ?? null;
}

export function refreshSheet() {
  current?.refresh?.();
}

// ---------------------------------------------------------------- popups
let popHost: HTMLElement;
export function initPopups(root: HTMLElement) {
  popHost = h('div', { class: 'pop-host' });
  popHost.addEventListener('pointerdown', (e) => {
    if (e.target === popHost) closePopup();
  });
  root.append(popHost);
}
export function popup(content: HTMLElement) {
  clear(popHost);
  popHost.append(h('div', { class: 'popup' }, content));
  popHost.classList.add('open');
}
export function closePopup() {
  popHost.classList.remove('open');
  clear(popHost);
}

export function confirmBox(text: string, ok: () => void, okLabel = '확인', more?: HTMLElement) {
  popup(
    h('div', null, h('p', { class: 'confirm-text' }, text), more ?? null, h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '취소'), h('button', { class: 'btn', onclick: () => { closePopup(); ok(); } }, okLabel))),
  );
}

/** Ask for a number with +/- buttons; the number itself can be tapped and typed in. */
export function amountBox(title: string, max: number, ok: (n: number) => void, start = 1, unit = '') {
  let n = Math.min(max, Math.max(1, start));
  const input = h('input', { class: 'amount-input', type: 'text', inputmode: 'numeric', enterkeyhint: 'done', autocomplete: 'off', 'aria-label': title }) as HTMLInputElement;
  // money gets the coin in front, anything else its unit after
  const val = h('label', { class: 'amount-val' }, unit === 'mk' ? coin() : null, input, unit && unit !== 'mk' ? h('span', { class: 'amount-unit' }, unit) : null);
  const fit = () => (input.style.width = `${Math.max(2, input.value.length) + 0.6}ch`);
  const set = (v: number) => {
    n = Math.max(1, Math.min(max, Math.floor(v) || 1));
    input.value = String(n);
    fit();
  };
  set(n);
  // typing: digits only, never over the most there is; empty means "not yet"
  input.addEventListener('input', () => {
    const digits = input.value.replace(/[^0-9]/g, '').slice(0, 9);
    const v = Number(digits);
    input.value = digits === '' ? '' : String(Math.min(max, v));
    if (digits !== '') n = Math.max(1, Math.min(max, v));
    fit();
  });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => set(Number(input.value) || n));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
  });
  const done = () => {
    set(Number(input.value) || n);
    closePopup();
    ok(n);
  };
  popup(
    h(
      'div',
      null,
      h('div', { class: 'pop-title' }, title),
      h('div', { class: 'amount' }, h('button', { class: 'btn ghost', onclick: () => set(1) }, '1'), h('button', { class: 'btn ghost', onclick: () => set(n - 10) }, '-10'), h('button', { class: 'btn ghost', onclick: () => set(n - 1) }, '-'), val, h('button', { class: 'btn ghost', onclick: () => set(n + 1) }, '+'), h('button', { class: 'btn ghost', onclick: () => set(n + 10) }, '+10'), h('button', { class: 'btn ghost', onclick: () => set(max) }, '최대')),
      h('div', { class: 'row end' }, h('button', { class: 'btn ghost', onclick: closePopup }, '취소'), h('button', { class: 'btn', onclick: done }, '확인')),
    ),
  );
}

// ---------------------------------------------------------------- game helpers
export function compPct(me: MeState, cat: CompendiumCat): number {
  const all = compendiumItems(cat);
  if (!all.length) return 0;
  return Math.floor((me.comp[cat].filter((id) => all.includes(id)).length / all.length) * 100);
}

export function fmtTime(sec: number): string {
  sec = Math.max(0, Math.ceil(sec));
  const hh = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (hh) return `${hh}시간 ${m}분`;
  if (m) return `${m}분 ${s}초`;
  return `${s}초`;
}
/** A length of time in a sentence: 3분, 2분 30초, 1시간 20분, 2시간. */
export function fmtSpan(sec: number): string {
  return fmtTime(sec).replace(/(\S) 0[초분]$/, '$1');
}

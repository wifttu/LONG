// Pieces of the house upgrade window, shared by the windows in its look.

import type { HouseLook } from '../three/house';
import { ctx } from '../ctx';
import { h, icon } from './core';

/** A small picture on the upgrade window's sky tile (wide: the size of the upgrade pictures). */
export function skyPic(content: Node, cls = ''): HTMLElement {
  return h('div', { class: 'sky-pic' + (cls ? ' ' + cls : '') }, content);
}

/** An animal's picture on the sky tile. */
export function beastPic(id: string): HTMLElement {
  return skyPic(h('img', { src: `assets/animals/${id}.webp`, alt: '' }), 'beast');
}

/** The house as it would look, drawn by the 3D view (the pictures of the upgrade window). */
export function housePic(l: HouseLook, big = false): HTMLImageElement {
  const img = h('img', { class: 'upg-pic' + (big ? ' big' : ''), alt: '' }) as HTMLImageElement;
  ctx.scene?.housePicture(l, (url) => (img.src = url));
  return img;
}

/** Name line of an upgrade-window item: a gold badge, and a green pill once done. */
export function upgHead(name: string, sub: string, badge?: string, done?: boolean | string): HTMLElement {
  return h('div', { class: 'upg-title' },
    h('div', { class: 'upg-name' }, name, badge ? h('span', { class: 'upg-badge' }, badge) : null, done ? h('span', { class: 'upg-done' }, done === true ? '완료' : done) : null),
    h('div', { class: 'upg-sub' }, sub));
}

/** One material: in / needed, what the bag has, and its own button (or why it can't go in here). */
export function matLine(itemId: string, have: number, need: number, bag: number, put: (() => void) | null, why = ''): HTMLElement {
  if (have >= need) return h('div', { class: 'upg-mat done' }, icon(itemId, undefined, { small: true }), h('span', { class: 'upg-n' }, `${need}/${need}`), h('span', { class: 'upg-ok' }, '✓'));
  return h('div', { class: 'upg-mat' },
    icon(itemId, undefined, { small: true }),
    h('span', { class: 'upg-n' }, `${have}/${need}`),
    h('span', { class: 'upg-bag' + (bag ? '' : ' none') }, `가방 ${bag}`),
    why ? h('span', { class: 'upg-why' }, why) : h('button', { class: 'btn small' + (bag && put ? '' : ' disabled'), onclick: () => bag && put?.() }, '넣기'));
}

/** Short names and what each house upgrade gives. */
export const UPG_TEXT: Record<string, [string, string]> = {
  transmitter: ['전력 송신기', '집에서 만든 전력을 온실·사우나·전등에 보내요'],
  floor2: ['2층', '계단으로 올라가는 2층 방 · 1층도 넓어져요'],
  dark: ['어두운 바닥 인테리어', '방바닥이 짙은 나무로 바뀌어요'],
  shop: ['상점', '집 앞 카운터에서 16칸 판매'],
  solar: ['태양광 패널', '지붕에 패널 · 낮에만 만들어요'],
  windmill: ['풍력 발전기', '집 옆에 바람개비 · 밤낮없이 만들어요'],
  generator: ['대형 발전기', '집 뒤에 발전기 · 연료 1통에 3시간'],
};

// The store screen, opened from the title screen (never inside a game):
// rare emotes, things for the wardrobe and character skins.
// Prices are in gems; for now buying is a test purchase that unlocks the item
// without charging anything (real payments come with the app release).

import { fullButton } from './fullscreen';
import { SOLD } from '../../shared/data/wardrobe';
import { GEM_NAME, STORE_ITEMS, itemPicture, owns, testPurchase, wearing, type StoreItem } from '../store';
import { LookThumbs, type ThumbView } from '../three/lookthumbs';
import { h, iconArt, rarityLabel } from './core';
import { TITLE_BG } from './title';

export type StoreTab = 'emote' | 'wear' | 'skin';
const TABS: [StoreTab, string][] = [['emote', '모션'], ['wear', '옷장'], ['skin', '스킨']];
const VIEW: Record<string, ThumbView> = { hat: 'hat', face: 'mask', neck: 'neck', pack: 'pack', outfit: 'clothes' };
/** the wardrobe's things, in the order of the wardrobe's own tabs */
const SHELVES = [['outfit', '옷'], ['hat', '모자'], ['face', '얼굴'], ['neck', '목 장식'], ['pack', '가방']] as const;
let tab: StoreTab = 'emote';
/** makes the pictures of the wardrobe's things while the store is open */
let painter: LookThumbs | null = null;

/** `tab`: open on that tab; `onClose`: told when the player leaves the store (to show what they bought). */
export function openStore(opts: { tab?: StoreTab; onClose?: () => void } = {}) {
  document.querySelector('.store')?.remove();
  if (opts.tab) tab = opts.tab;
  const body = h('div', { class: 'store-body' });
  const tabs = h('div', { class: 'store-tabs' });
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    painter?.dispose();
    painter = null;
    opts.onClose?.();
  };
  const back = h('button', { class: 'store-back', onclick: close, title: '메인화면으로' });
  back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>뒤로</span>';
  // its own screen over the title's island picture
  const wrap = h(
    'div',
    { class: 'store' },
    h('div', { class: 'store-bg', style: `background-image:url(${TITLE_BG})` }),
    h(
      'div',
      { class: 'store-panel' },
      h(
        'div',
        { class: 'store-head' },
        back,
        h('div', { class: 'store-title' }, gem('store-gem'), '상점'),
        tabs,
        h('div', { class: 'store-note' }, '테스트 버전: 구매해도 결제되지 않아요'),
        fullButton(),
      ),
      body,
    ),
  );
  document.addEventListener('keydown', onKey);
  const draw = () => {
    tabs.replaceChildren(...TABS.map(([id, label]) => h('button', { class: 'chip' + (tab === id ? ' on' : ''), onclick: () => { tab = id; body.scrollTop = 0; draw(); } }, label)));
    painter?.cancel();
    const things = STORE_ITEMS.filter((i) => i.kind === tab);
    if (tab === 'wear') {
      body.replaceChildren(
        ...SHELVES.flatMap(([slot, label]) => [h('div', { class: 'store-shelf' }, label), h('div', { class: 'store-grid small' }, ...things.filter((i) => i.slot === slot).map((i) => card(i, draw)))]),
      );
    } else body.replaceChildren(h('div', { class: 'store-grid' }, ...things.map((i) => card(i, draw))));
    paint();
  };
  /** one picture a frame until they are all made */
  let going = false;
  const paint = () => {
    if (going) return;
    going = true;
    const next = () => {
      going = false;
      if (wrap.isConnected && painter?.step()) {
        going = true;
        requestAnimationFrame(next);
      }
    };
    requestAnimationFrame(next);
  };
  draw();
  document.body.append(wrap);
}

function gem(cls: string): HTMLElement {
  return iconArt('amethyst', cls) ?? h('span', { class: cls });
}

function card(item: StoreItem, redraw: () => void): HTMLElement {
  const have = owns(item.id);
  let asking = false;
  const buy = h('button', { class: 'btn store-buy' + (have ? ' owned' : '') }) as HTMLButtonElement;
  const label = () => {
    buy.replaceChildren(...(have ? ['보유 중'] : asking ? [item.kind === 'wear' ? '구매할까요?' : '구매할까요? (테스트)'] : [gem('price-gem'), item.price.toLocaleString('ko-KR') + (item.kind === 'wear' ? '' : ` ${GEM_NAME}`)]));
    buy.classList.toggle('asking', asking);
  };
  buy.disabled = have;
  buy.onclick = () => {
    if (have) return;
    if (!asking) {
      asking = true;
      label();
      setTimeout(() => {
        asking = false;
        label();
      }, 3500);
      return;
    }
    testPurchase(item.id);
    redraw();
  };
  label();
  const img = h('img', { alt: '' }) as HTMLImageElement;
  if (item.kind === 'wear') picture(item, img);
  else img.src = itemPicture(item);
  return h(
    'div',
    { class: `store-card ${item.kind === 'wear' ? `r-${item.grade}` : 'rare'} ${item.kind}` + (have ? ' have' : '') },
    h('div', { class: 'store-pic' }, img, h('span', { class: 'store-grade' }, item.kind === 'skin' ? '스킨' : item.kind === 'wear' ? rarityLabel(item.grade) : '레어')),
    h('div', { class: 'store-name' }, item.name),
    item.kind === 'wear' ? '' : h('div', { class: 'store-desc' }, item.kind === 'skin' ? '옷장에서 이 캐릭터로 갈아입어요' : '몸 동작과 함께 표정이 바뀌어요'),
    buy,
  );
}

/** the picture of a thing for the wardrobe, drawn when its turn comes */
function picture(item: StoreItem, img: HTMLImageElement) {
  try {
    painter ??= new LookThumbs();
  } catch (err) {
    console.warn('store: no 3D', err);
    return;
  }
  const slot = item.slot!;
  painter.want(wearing(slot, SOLD.get(item.id)!.id), VIEW[slot], (url) => {
    if (url) img.src = url;
  });
}

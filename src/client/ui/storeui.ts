// The store screen, opened from the title screen (never inside a game):
// rare emotes now, skins later.
// Prices are in gems; for now buying is a test purchase that unlocks the item
// without charging anything (real payments come with the app release).

import { GEM_NAME, STORE_ITEMS, owns, testPurchase, type StoreItem } from '../store';
import { h, iconArt } from './core';
import { TITLE_BG } from './title';

let tab: 'emote' | 'skin' = 'emote';

export function openStore() {
  document.querySelector('.store')?.remove();
  const body = h('div', { class: 'store-body' });
  const tabs = h('div', { class: 'store-tabs' });
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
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
      ),
      body,
    ),
  );
  document.addEventListener('keydown', onKey);
  const draw = () => {
    tabs.replaceChildren(
      h('button', { class: 'chip' + (tab === 'emote' ? ' on' : ''), onclick: () => { tab = 'emote'; draw(); } }, '모션'),
      h('button', { class: 'chip' + (tab === 'skin' ? ' on' : ''), onclick: () => { tab = 'skin'; draw(); } }, '스킨'),
    );
    if (tab === 'skin') {
      body.replaceChildren(h('div', { class: 'store-empty' }, h('b', null, '스킨은 준비 중이에요'), h('div', null, '새 옷과 모자가 곧 들어올 예정이에요.')));
      return;
    }
    body.replaceChildren(h('div', { class: 'store-grid' }, ...STORE_ITEMS.filter((i) => i.kind === 'emote').map((i) => card(i, draw))));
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
    buy.replaceChildren(...(have ? ['보유 중'] : asking ? ['구매할까요? (테스트)'] : [gem('price-gem'), `${item.price.toLocaleString('ko-KR')} ${GEM_NAME}`]));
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
  return h(
    'div',
    { class: 'store-card rare' + (have ? ' have' : '') },
    h('div', { class: 'store-pic' }, h('img', { src: `assets/store/${item.id}.webp`, alt: '' }), h('span', { class: 'store-grade' }, '레어')),
    h('div', { class: 'store-name' }, item.name),
    h('div', { class: 'store-desc' }, '몸 동작과 함께 표정이 바뀌어요'),
    buy,
  );
}

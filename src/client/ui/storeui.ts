// The store screen, opened from the title screen (never inside a game):
// things for the wardrobe (today's picks and the newest first, then a shelf
// for each place on the body), rare emotes and character skins. A thing's
// picture opens it on the player's own character, in all its colours.
// Prices are in gems; for now buying is a test purchase that unlocks the item
// without charging anything (real payments come with the app release).

import { fullButton } from './fullscreen';
import { DEFAULT_LOOK_CODE, decodeLook } from '../../shared/data/looks';
import { CLOTHES, FACES, HATS, NECKS, PACKS, rankOf, wearId, type WearSlot } from '../../shared/data/wardrobe';
import { loadPrefs } from '../prefs';
import { GEM_NAME, STORE_ITEMS, itemPicture, ownedItems, owns, testPurchase, todaysPicks, wearing, type StoreItem } from '../store';
import { LookPreview, type Focus } from '../three/lookpreview';
import { h, iconArt, rarityLabel } from './core';
import { TITLE_BG } from './title';
import { picked, shelfOf, stillOf, themeRail, type Pick, type ShelfItem } from './wearshelf';

export type StoreTab = 'top' | WearSlot | 'emote' | 'skin';
const TABS: [StoreTab, string][] = [['top', '추천'], ['outfit', '옷'], ['hat', '모자'], ['face', '얼굴'], ['neck', '목 장식'], ['pack', '가방·날개'], ['emote', '모션'], ['skin', '스킨']];
const isSlot = (t: StoreTab): t is WearSlot => t !== 'top' && t !== 'emote' && t !== 'skin';
/** what the front page calls the newest of each shelf */
const NEWEST: [WearSlot, string][] = [['outfit', '새로 나온 옷'], ['hat', '새로 나온 모자'], ['pack', '새로 나온 가방·날개'], ['face', '새로 나온 얼굴 장식'], ['neck', '새로 나온 목 장식']];
let tab: StoreTab = 'top';
/** the part of each shelf that was looked at last */
const partOf = new Map<WearSlot, Pick>();

const ITEM = new Map(STORE_ITEMS.map((i) => [i.id, i]));
const forSale = (slot: WearSlot) => shelfOf(slot).filter((d) => d.price > 0);

/** `tab`: open on that tab; `onClose`: told when the player leaves the store (to show what they bought). */
export function openStore(opts: { tab?: StoreTab; onClose?: () => void } = {}) {
  document.querySelector('.store')?.remove();
  if (opts.tab) tab = opts.tab;
  const mine = new Set(ownedItems());
  const today = todaysPicks(undefined, (id) => mine.has(id));
  const body = h('div', { class: 'store-body' });
  const row = h('div', { class: 'store-row' }, body);
  const tabs = h('div', { class: 'store-tabs' });
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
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
      h('div', { class: 'store-head' }, back, h('div', { class: 'store-title' }, gem('store-gem'), '상점'), tabs, fullButton()),
      row,
      h('div', { class: 'store-note' }, '테스트 버전: 구매해도 결제되지 않아요'),
    ),
  );
  document.addEventListener('keydown', onKey);

  const go = (t: StoreTab, part?: Pick) => {
    tab = t;
    if (part && isSlot(t)) partOf.set(t, part);
    body.scrollTop = 0;
    draw();
  };
  const cards = (items: readonly StoreItem[], small = true) => {
    const have = new Set(ownedItems());
    return h('div', { class: 'store-grid' + (small ? ' small' : '') }, ...items.map((i) => card(i, have.has(i.id))));
  };
  const things = (slot: WearSlot, list: readonly ShelfItem[]) => list.map((d) => ITEM.get(wearId(slot, d.id))!);
  const draw = () => {
    tabs.replaceChildren(...TABS.map(([id, label]) => h('button', { class: 'chip' + (tab === id ? ' on' : ''), onclick: () => go(id) }, label)));
    tabs.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let rail: HTMLElement | null = null;
    if (tab === 'top') {
      const shelves = NEWEST.map(([slot, label]) => [slot, label, forSale(slot).filter((d) => d.fresh)] as const).filter(([, , list]) => list.length);
      body.replaceChildren(
        h('div', { class: 'store-shelf' }, '오늘의 추천', h('span', { class: 'store-until' }, '밤 12시에 바뀌어요')),
        cards(today.map((id) => ITEM.get(id)!)),
        ...shelves.flatMap(([slot, label, list]) => [
          h('div', { class: 'store-shelf' }, label, h('button', { class: 'store-more', onclick: () => go(slot, 'new') }, `모두 보기 ${list.length}`)),
          // (one of every so many, so that a row shows how different they are)
          cards(things(slot, Array.from({ length: Math.min(6, list.length) }, (_, i) => list[Math.floor((i * list.length) / Math.min(6, list.length))]))),
        ]),
      );
    } else if (isSlot(tab)) {
      const slot = tab;
      const all = forSale(slot);
      let part = partOf.get(slot) ?? 'all';
      if (!picked(all, part).length) part = 'all';
      const old = row.querySelector('.rail')?.scrollTop ?? 0;
      rail = themeRail(all, part, (p) => go(slot, p));
      body.replaceChildren(cards(things(slot, picked(all, part))));
      if (rail) requestAnimationFrame(() => (rail!.scrollTop = old));
    } else body.replaceChildren(cards(STORE_ITEMS.filter((i) => i.kind === tab), false));
    row.replaceChildren(...(rail ? [rail] : []), body);
  };
  draw();
  document.body.append(wrap);
}

function gem(cls: string): HTMLElement {
  return iconArt('amethyst', cls) ?? h('span', { class: cls });
}

const slotOf = (item: StoreItem) => item.id.slice(item.slot!.length + 1);
const gradeOf = (item: StoreItem) => (item.kind === 'skin' ? '스킨' : item.kind === 'wear' ? rarityLabel(item.grade) : '레어');

/** The button that asks once and then buys; `done`: told when it was bought. */
function buyButton(item: StoreItem, have: boolean, done: () => void): HTMLButtonElement {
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
    done();
  };
  label();
  return buy;
}

function card(item: StoreItem, have: boolean): HTMLElement {
  const wear = item.kind === 'wear';
  const el = h('div', { class: `store-card ${wear ? `r-${item.grade}` : 'rare'} ${item.kind}` + (have ? ' have' : '') });
  const again = () => el.replaceWith(card(item, owns(item.id)));
  let pic: HTMLElement;
  if (wear) {
    const d = shelfOf(item.slot!).find((x) => x.id === slotOf(item))!;
    pic = h('button', { class: 'store-pic', title: `${item.name} 입어 보기`, onclick: () => tryOn(item, again) }, stillOf(item.slot!, d.n, 'store-img'), h('span', { class: 'store-grade' }, gradeOf(item)), d.fresh ? h('span', { class: 'cz-new' }, 'NEW') : null);
  } else pic = h('div', { class: 'store-pic' }, h('img', { alt: '', src: itemPicture(item) }), h('span', { class: 'store-grade' }, gradeOf(item)));
  el.append(
    pic,
    h('div', { class: 'store-name' }, item.name),
    ...(wear ? [] : [h('div', { class: 'store-desc' }, item.kind === 'skin' ? '옷장에서 이 캐릭터로 갈아입어요' : '몸 동작과 함께 표정이 바뀌어요')]),
    buyButton(item, have, again),
  );
  return el;
}

// ---------------------------------------------------------------- on the player's own character

const LOOK_AT: Record<WearSlot, [Focus, number]> = { outfit: ['body', 0.35], hat: ['head', 0.4], face: ['head', 0.2], neck: ['chest', 0.3], pack: ['body', Math.PI - 0.55] };
/** A thing on the player's own character, turning when dragged, with its colours and its price. */
function tryOn(item: StoreItem, bought: () => void) {
  let view: LookPreview;
  try {
    view = new LookPreview();
  } catch (err) {
    console.warn('store: no 3D', err);
    return;
  }
  const slot = item.slot!;
  const id = slotOf(item);
  const mine = decodeLook(loadPrefs().look) ?? decodeLook(DEFAULT_LOOK_CODE)!;
  const colors = slot === 'outfit' ? CLOTHES[id].sets : { hat: HATS, face: FACES, neck: NECKS, pack: PACKS }[slot].find((d) => d.id === id)!.colors;
  let color = 0;
  const show = () => void view.setLook(wearing(slot, id, color, mine));
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    view.dispose();
    box.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  const sws = h('div', { class: 'try-sws' });
  const drawColors = () =>
    sws.replaceChildren(
      ...(colors.length < 2 ? [] : colors.map((c, i) => h('button', { class: 'cz-sw' + (i === color ? ' on' : ''), style: `--c:${c[0] || '#7a4a2a'};--d:${c[1] ?? c[0]}`, 'aria-label': `${i + 1}번 색`, 'aria-pressed': String(i === color), onclick: () => { color = i; drawColors(); show(); } }))),
    );
  const buy = h('div', { class: 'try-buy' });
  const drawBuy = () => {
    const have = owns(item.id);
    buy.replaceChildren(
      buyButton(item, have, () => {
        drawBuy();
        bought();
      }),
      h('div', { class: 'try-note' }, have ? '옷장에서 입을 수 있어요' : '누르면 한 번 더 물어봐요'),
    );
  };
  drawColors();
  drawBuy();
  const round = h('button', { class: 'cz-turn', title: '뒤로 돌리기', 'aria-label': '뒤로 돌리기', onclick: () => view.turnRound() });
  round.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" width="21" height="21"><path d="M4.6 12.2a7.4 7.4 0 1 0 2.3-5.4"/><path d="M7.6 2.9 6.6 7.2l4.3 1"/></svg>';
  const box = h(
    'div',
    { class: 'try', onclick: (e: Event) => e.target === box && close() },
    h(
      'div',
      { class: 'try-panel' },
      h('div', { class: 'try-stage' }, view.canvas, round),
      h(
        'div',
        { class: 'try-side' },
        h('button', { class: 'try-close', 'aria-label': '닫기', onclick: close }, '✕'),
        h('span', { class: `cz-rank r-${rankOf(item.price)}` }, gradeOf(item)),
        h('div', { class: 'try-name' }, item.name),
        sws,
        buy,
      ),
    ),
  );
  document.addEventListener('keydown', onKey, true);
  document.querySelector('.store')?.append(box);
  view.setFocus(...LOOK_AT[slot]);
  show();
}

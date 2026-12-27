// The store screen, opened from the title screen (never inside a game):
// things for the wardrobe (today's picks, sets and the newest first, then a
// shelf of whole sets and one for each place on the body), rare emotes and
// character skins. A thing's picture opens it on the player's own character, in
// all its colours; a set's, with the list of what is in it.
// Prices are in gems; for now buying is a test purchase that unlocks the item
// without charging anything (real payments come with the app release).

import { fullButton } from './fullscreen';
import { DEFAULT_LOOK_CODE, decodeLook, encodeLook, type LookParts } from '../../shared/data/looks';
import { SET_FX, SET_OFF, WEAR_SETS, missingOf, setOn, setPrice, setRank, type WearSet } from '../../shared/data/sets';
import { CLOTHES, FACES, HATS, NECKS, PACKS, rankOf, wearId, type WearSlot } from '../../shared/data/wardrobe';
import { loadPrefs } from '../prefs';
import { GEM_NAME, STORE_ITEMS, itemPicture, ownedItems, owns, testPurchase, todaysPicks, todaysSets, wearing, type StoreItem } from '../store';
import { LookPreview, type Focus } from '../three/lookpreview';
import { thingSays } from '../three/wearfx';
import { h, iconArt, rarityLabel } from './core';
import { TITLE_BG } from './title';
import { picked, shelfOf, stillOf, themeRail, type Pick, type Shelf, type ShelfItem } from './wearshelf';

export type StoreTab = 'top' | Shelf | 'emote' | 'skin';
const TABS: [StoreTab, string][] = [['top', '추천'], ['set', '세트'], ['outfit', '옷'], ['hat', '모자'], ['face', '얼굴'], ['neck', '목 장식'], ['pack', '가방·날개'], ['emote', '모션'], ['skin', '스킨']];
const isShelf = (t: StoreTab): t is Shelf => t !== 'top' && t !== 'emote' && t !== 'skin';
/** what the front page calls the newest of each shelf */
const NEWEST: [WearSlot, string][] = [['outfit', '새로 나온 옷'], ['hat', '새로 나온 모자'], ['pack', '새로 나온 가방·날개'], ['face', '새로 나온 얼굴 장식'], ['neck', '새로 나온 목 장식']];
let tab: StoreTab = 'top';
/** the part of each shelf that was looked at last */
const partOf = new Map<Shelf, Pick>();

const ITEM = new Map(STORE_ITEMS.map((i) => [i.id, i]));
const forSale = (slot: Shelf) => shelfOf(slot).filter((d) => d.price > 0);

/** `tab`: open on that tab; `onClose`: told when the player leaves the store (to show what they bought). */
export function openStore(opts: { tab?: StoreTab; onClose?: () => void } = {}) {
  document.querySelector('.store')?.remove();
  if (opts.tab) tab = opts.tab;
  const mine = new Set(ownedItems());
  const today = todaysPicks(undefined, (id) => mine.has(id));
  const todaySets = todaysSets(undefined, undefined, (id) => mine.has(id));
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
    if (part && isShelf(t)) partOf.set(t, part);
    body.scrollTop = 0;
    draw();
  };
  const cards = (items: readonly StoreItem[], small = true) => {
    const have = new Set(ownedItems());
    return h('div', { class: 'store-grid' + (small ? ' small' : '') }, ...items.map((i) => card(i, have.has(i.id))));
  };
  const setCards = (list: readonly WearSet[], cls = '') => h('div', { class: `store-grid small sets ${cls}` }, ...list.map((s) => setCard(s)));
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
        h('div', { class: 'store-shelf' }, '한 벌 세트', h('span', { class: 'store-off' }, `${SET_OFF * 100}% 할인`), h('button', { class: 'store-more', onclick: () => go('set', 'all') }, `모두 보기 ${WEAR_SETS.length}`)),
        setCards(todaySets, 'five'),
        ...shelves.flatMap(([slot, label, list]) => [
          h('div', { class: 'store-shelf' }, label, h('button', { class: 'store-more', onclick: () => go(slot, 'new') }, `모두 보기 ${list.length}`)),
          // (one of every so many, so that a row shows how different they are)
          cards(things(slot, Array.from({ length: Math.min(6, list.length) }, (_, i) => list[Math.floor((i * list.length) / Math.min(6, list.length))]))),
        ]),
      );
    } else if (isShelf(tab)) {
      const slot = tab;
      const all = forSale(slot);
      let part = partOf.get(slot) ?? 'all';
      if (!picked(all, part).length) part = 'all';
      const old = row.querySelector('.rail')?.scrollTop ?? 0;
      rail = themeRail(all, part, (p) => go(slot, p));
      body.replaceChildren(slot === 'set' ? setCards(picked(all, part).map((d) => WEAR_SETS[d.n])) : cards(things(slot, picked(all, part))));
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

const won = (n: number) => n.toLocaleString('ko-KR');
/** The button that asks once and then buys (`act`); `price`: what it says before. */
function askButton(have: boolean, price: () => (Node | string)[], ask: string, act: () => void): HTMLButtonElement {
  let asking = false;
  const buy = h('button', { class: 'btn store-buy' + (have ? ' owned' : '') }) as HTMLButtonElement;
  const label = () => {
    buy.replaceChildren(...(have ? ['보유 중'] : asking ? [ask] : price()));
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
    act();
  };
  label();
  return buy;
}
/** `done`: told when it was bought. */
const buyButton = (item: StoreItem, have: boolean, done: () => void) =>
  askButton(have, () => [gem('price-gem'), won(item.price) + (item.kind === 'wear' ? '' : ` ${GEM_NAME}`)], item.kind === 'wear' ? '구매할까요?' : '구매할까요? (테스트)', () => {
    testPurchase(item.id);
    done();
  });
/** What is missing of a set, for less than one by one. */
function buySet(s: WearSet, done: () => void): HTMLButtonElement {
  const { gems, before } = setPrice(s, owns);
  return askButton(!missingOf(s, owns).length, () => [gem('price-gem'), won(gems), before > gems ? h('s', { class: 'store-was' }, won(before)) : ''], '구매할까요?', () => {
    for (const p of missingOf(s, owns)) testPurchase(wearId(p.slot, p.id));
    done();
  });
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

/** A whole set: the figure in it, from the front and from behind. */
function setCard(s: WearSet): HTMLElement {
  const rank = setRank(s), miss = missingOf(s, owns).length, paid = s.parts.filter((p) => p.price > 0).length;
  const el = h('div', { class: `store-card wear set r-${rank}` + (miss ? '' : ' have') });
  const again = () => el.replaceWith(setCard(s));
  el.append(
    h(
      'button',
      { class: 'store-pic', title: `${s.name} 세트 입어 보기`, onclick: () => tryOnSet(s, again) },
      stillOf('set', WEAR_SETS.indexOf(s), 'store-img'),
      h('span', { class: 'store-grade' }, rarityLabel(rank)),
      miss > 1 ? h('span', { class: 'cz-new' }, `-${SET_OFF * 100}%`) : null,
      miss && miss < paid ? h('span', { class: 'store-got' }, `${paid - miss}개 보유`) : null,
    ),
    h('div', { class: 'store-name' }, s.name),
    buySet(s, again),
  );
  return el;
}

// ---------------------------------------------------------------- on the player's own character

const LOOK_AT: Record<WearSlot, [Focus, number]> = { outfit: ['body', 0.35], hat: ['head', 0.4], face: ['head', 0.2], neck: ['chest', 0.3], pack: ['body', Math.PI - 0.55] };
/** The player's own character on the left, turning when dragged; what is told about the thing on the right. */
function onFigure(focus: [Focus, number], side: (show: (code: string) => void, mine: LookParts) => (HTMLElement | null)[]) {
  let view: LookPreview;
  try {
    view = new LookPreview();
  } catch (err) {
    console.warn('store: no 3D', err);
    return;
  }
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
  const round = h('button', { class: 'cz-turn', title: '뒤로 돌리기', 'aria-label': '뒤로 돌리기', onclick: () => view.turnRound() });
  round.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" width="21" height="21"><path d="M4.6 12.2a7.4 7.4 0 1 0 2.3-5.4"/><path d="M7.6 2.9 6.6 7.2l4.3 1"/></svg>';
  const mine = decodeLook(loadPrefs().look) ?? decodeLook(DEFAULT_LOOK_CODE)!;
  const box = h(
    'div',
    { class: 'try', onclick: (e: Event) => e.target === box && close() },
    h(
      'div',
      { class: 'try-panel' },
      h('div', { class: 'try-stage' }, view.canvas, round),
      h('div', { class: 'try-side' }, h('button', { class: 'try-close', 'aria-label': '닫기', onclick: close }, '✕'), ...side((code) => void view.setLook(code), mine)),
    ),
  );
  document.addEventListener('keydown', onKey, true);
  document.querySelector('.store')?.append(box);
  view.setFocus(...focus);
}

/** what moves when it is on */
const effect = (says: string | null): HTMLElement | null => (says ? h('div', { class: 'try-fx' }, h('b', {}, '효과'), says) : null);

/** A thing in all its colours, with its price. */
const tryOn = (item: StoreItem, bought: () => void) => onFigure(LOOK_AT[item.slot!], (put, mine) => {
  const slot = item.slot!;
  const id = slotOf(item);
  const colors = slot === 'outfit' ? CLOTHES[id].sets : { hat: HATS, face: FACES, neck: NECKS, pack: PACKS }[slot].find((d) => d.id === id)!.colors;
  let color = 0;
  const show = () => put(wearing(slot, id, color, mine));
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
  show();
  return [h('span', { class: `cz-rank r-${rankOf(item.price)}` }, gradeOf(item)), h('div', { class: 'try-name' }, item.name), effect(thingSays(item.id)), sws, buy];
});

/** A whole set, with what is in it (and what of it the player has). */
const tryOnSet = (s: WearSet, bought: () => void) => onFigure(['body', 0.35], (put, mine) => {
  const list = h('div', { class: 'try-parts' });
  const buy = h('div', { class: 'try-buy' });
  const draw = () => {
    const miss = missingOf(s, owns);
    list.replaceChildren(
      ...s.parts.map((p) => {
        const d = shelfOf(p.slot).find((x) => x.id === p.id)!, have = !miss.includes(p);
        return h('div', { class: 'try-part' + (have ? ' have' : '') }, stillOf(p.slot, d.n, 'try-still'), h('span', { class: 'try-pname' }, p.name), h('span', { class: 'try-pp' }, have ? '✓ 보유' : won(p.price)));
      }),
    );
    buy.replaceChildren(
      buySet(s, () => {
        draw();
        bought();
      }),
      h('div', { class: 'try-note' }, !miss.length ? '옷장의 "세트"에서 한 번에 입어요' : miss.length < s.parts.filter((p) => p.price > 0).length ? '가진 것은 빼고 계산했어요' : '산 뒤에는 따로따로 입을 수도 있어요'),
    );
  };
  draw();
  put(encodeLook(setOn(s, mine)));
  return [h('span', { class: `cz-rank r-${setRank(s)}` }, `세트 · ${rarityLabel(setRank(s))}`), h('div', { class: 'try-name' }, s.name), effect(SET_FX[s.fx]), list, buy];
});

// The customize screen on the title: the character stands on the left and
// turns when dragged; on the right, a tab for each part (hair, hair colour,
// eyes, mouth, skin, clothes, clothes colours, store skins) with pictures or
// colour swatches to pick from. Nothing is kept until 적용 (apply); 취소
// (cancel) or 뒤로 (back) leave it all as it was.

import { CLOTH_COLORS, DEFAULT_LOOK_CODE, EYE_STYLES, HAIR_COLORS, HAIR_STYLES, MOUTH_STYLES, OFFERED, OUTFITS, SKIN_TONES, decodeLook, encodeLook, randomLook, type LookParts } from '../../shared/data/looks';
import { STORE_SKINS } from '../../shared/data/skins';
import type { Prefs } from '../prefs';
import { GEM_NAME, STORE_ITEMS, itemPicture, owns } from '../store';
import { LookPreview, type Focus, type ThumbView } from '../three/lookpreview';
import { confirmBox, h } from './core';
import { openStore } from './storeui';

type Tab = 'hair' | 'hairColor' | 'mouth' | 'skin' | 'outfit' | 'colors' | 'skins';
type ColorPart = 'top' | 'accent' | 'pants' | 'shoes';

/** focus: how close the camera comes; turn: which way the character is turned for it (the hair a little from behind, the face from the front) */
const TABS: { id: Tab; label: string; focus: Focus; turn: number | null }[] = [
  { id: 'hair', label: '머리', focus: 'head', turn: 0.65 },
  { id: 'hairColor', label: '머리색', focus: 'head', turn: 0.45 },
  { id: 'mouth', label: '입', focus: 'head', turn: 0.12 },
  { id: 'skin', label: '피부', focus: 'body', turn: null },
  { id: 'outfit', label: '옷', focus: 'body', turn: null },
  { id: 'colors', label: '옷 색', focus: 'body', turn: null },
  { id: 'skins', label: '스킨', focus: 'body', turn: null },
];

/** names in the order of the lists in looks.ts */
const NAMES = {
  hair: ['단정한 머리', '넘긴 앞머리', '삐죽 머리', '스포츠머리', '단발머리', '포니테일', '똥머리', '곱슬머리'],
  eyes: ['동글 눈', '반짝 눈', '웃는 눈', '졸린 눈', '윙크'],
  mouth: ['미소', '활짝 웃는 입', '고양이 입', '일자 입'],
  outfit: ['패딩 점퍼', '후드티', '반팔 티', '멜빵바지'],
} satisfies Record<'hair' | 'eyes' | 'mouth' | 'outfit', string[]>;

// the lists and their names must line up
if (NAMES.hair.length !== HAIR_STYLES.length || NAMES.eyes.length !== EYE_STYLES.length || NAMES.mouth.length !== MOUTH_STYLES.length || NAMES.outfit.length !== OUTFITS.length) console.warn('customize: part names out of step');

let lastTab: Tab = 'hair';
let showAll = false;

export interface CustomizeHooks {
  prefs: Prefs;
  /** remember the prefs on this device */
  save(): void;
  /** back to the main screen */
  leave(): void;
  icon(name: 'back'): HTMLElement;
  gem(): HTMLElement;
}

export interface CustomizeView {
  el: HTMLElement;
  /** 뒤로 / Escape: asks first when something was changed */
  back(): void;
  dispose(): void;
}

export function customizeView(hooks: CustomizeHooks): CustomizeView {
  const { prefs } = hooks;
  const start = { look: prefs.look, skin: prefs.skin, name: prefs.name };
  let parts: LookParts = decodeLook(prefs.look) ?? decodeLook(DEFAULT_LOOK_CODE)!;
  /** a store skin being worn (or tried on), else null: their own character */
  let skinSel: string | null = STORE_SKINS.includes(prefs.skin) ? prefs.skin : null;
  let tab: Tab = lastTab;
  let colorPart: ColorPart = 'top';
  const code = () => encodeLook(parts);
  const worn = () => skinSel ?? code();

  let preview: LookPreview | null = null;
  try {
    preview = new LookPreview();
  } catch (err) {
    console.warn('customize: no 3D', err);
  }

  // ---------------------------------------------------------------- left: the character and their name
  const fallback = h('img', { class: 'cz-still', alt: '' }) as HTMLImageElement;
  const stage = h(
    'div',
    { class: 'cz-stage' },
    preview?.canvas ?? null,
    fallback,
    h('div', { class: 'cz-hint' }, h('span', null, preview ? '좌우로 끌어서 돌려 보기' : '3D 미리보기를 열 수 없어요')),
  );
  preview?.canvas.addEventListener('pointerdown', () => stage.classList.add('turned'), { once: true });
  const name = h('input', { class: 'input cz-name', maxlength: '14', placeholder: '연구원 이름', value: prefs.name, autocomplete: 'off', 'aria-label': '연구원 이름' }) as HTMLInputElement;
  name.addEventListener('input', () => drawFoot());
  name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());

  /** the picture over the stage: a store skin when 3D is missing or its model did not load */
  const showStill = (src: string | null) => {
    fallback.hidden = !src;
    if (src) fallback.src = src;
    preview?.canvas.classList.toggle('off', !!src);
  };
  const showLook = () => {
    const want = worn();
    if (!preview) return showStill(skinSel ? `assets/chars/${skinSel}.webp` : null);
    showStill(null);
    void preview.setLook(want).then((ok) => {
      if (!ok && worn() === want && skinSel) showStill(`assets/chars/${skinSel}.webp`);
    });
  };

  // ---------------------------------------------------------------- right: tabs, choices, buttons
  const tabs = h('div', { class: 'cz-tabs', role: 'tablist' });
  const sub = h('div', { class: 'cz-sub' });
  const grid = h('div', { class: 'cz-grid' });
  const foot = h('div', { class: 'cz-foot' });
  const seg = h('div', { class: 'cz-seg' });

  const changed = () => code() !== start.look || (skinSel ?? code()) !== start.skin || name.value.trim() !== start.name;
  const skinOwned = () => !skinSel || owns(skinSel);

  const pick = (key: keyof LookParts, i: number) => {
    parts = { ...parts, [key]: i };
    // changing a part means wearing their own character again
    skinSel = null;
    showLook();
    drawGrid();
    drawFoot();
  };

  /** a picture tile: the character with one part changed */
  const tile = (label: string, on: boolean, onclick: () => void, pic: (img: HTMLImageElement) => void, extra?: HTMLElement | null) => {
    const img = h('img', { class: 'cz-img', alt: '', draggable: false }) as HTMLImageElement;
    img.hidden = true;
    const el = h('button', { class: 'cz-item' + (on ? ' on' : ''), onclick, title: label, 'aria-pressed': String(on) }, h('div', { class: 'cz-pic' }, img, extra ?? null), h('span', { class: 'cz-cap' }, label));
    pic(img);
    return el;
  };
  const thumbOf = (code: string, view: ThumbView) => (img: HTMLImageElement) => {
    if (!preview) return;
    preview.thumb(code, view, (url) => {
      if (!url) return;
      img.src = url;
      img.hidden = false;
    });
  };
  /** the choices of a part on offer (all outfits; only some hair and mouths) */
  const offered = (key: 'hair' | 'mouth' | 'outfit'): readonly number[] => (key === 'outfit' ? OUTFITS.map((_, i) => i) : OFFERED[key]);
  const partTiles = (key: 'hair' | 'mouth' | 'outfit', view: ThumbView) =>
    offered(key).map((i) => tile(NAMES[key][i], !skinSel && parts[key] === i, () => pick(key, i), thumbOf(encodeLook({ ...parts, [key]: i }), view)));
  const swatches = (key: keyof LookParts, colors: readonly string[]) =>
    h(
      'div',
      { class: 'cz-sws' },
      ...colors.map((c, i) => {
        const on = !skinSel && parts[key] === i;
        return h('button', { class: 'cz-sw' + (on ? ' on' : ''), style: `--c:${c}`, title: c, 'aria-pressed': String(on), onclick: () => pick(key, i) });
      }),
    );

  const skinTiles = () => {
    const list: HTMLElement[] = [tile('내 캐릭터', !skinSel, () => wearSkin(null), thumbOf(code(), 'body'))];
    const skins = STORE_ITEMS.filter((i) => i.kind === 'skin' && (showAll || owns(i.id)));
    for (const item of skins) {
      const have = owns(item.id);
      const lock = have ? null : h('span', { class: 'cz-lock' }, hooks.gem(), item.price.toLocaleString('ko-KR'));
      list.push(
        tile(item.name, skinSel === item.id, () => wearSkin(item.id), (img) => {
          img.src = itemPicture(item);
          img.hidden = false;
        }, lock),
      );
    }
    if (!skins.length) {
      list.push(
        h(
          'div',
          { class: 'cz-empty' },
          h('b', null, '가진 스킨이 없어요'),
          h('div', null, '모든 아이템을 누르면 상점 스킨을 입어 볼 수 있어요.'),
        ),
      );
    }
    return list;
  };
  const wearSkin = (id: string | null) => {
    skinSel = id;
    showLook();
    drawGrid();
    drawFoot();
  };

  const drawTabs = () => {
    tabs.replaceChildren(
      ...TABS.map((t) =>
        h('button', { class: 'cz-tab' + (t.id === tab ? ' on' : ''), role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => setTab(t.id) }, t.label),
      ),
    );
  };
  const setTab = (t: Tab) => {
    tab = lastTab = t;
    preview?.cancelThumbs();
    const def = TABS.find((x) => x.id === t)!;
    preview?.setFocus(def.focus, def.turn);
    drawTabs();
    drawGrid();
    grid.scrollTop = 0;
  };

  const drawSub = () => {
    if (tab !== 'colors') {
      sub.hidden = true;
      return;
    }
    sub.hidden = false;
    const overalls = OUTFITS[parts.outfit] === 'overalls';
    const labels: Record<ColorPart, string> = { top: overalls ? '멜빵' : '윗옷', accent: overalls ? '셔츠' : '포인트', pants: '바지', shoes: '신발' };
    sub.replaceChildren(
      ...(Object.keys(labels) as ColorPart[]).map((p) =>
        h('button', { class: 'cz-chip' + (p === colorPart ? ' on' : ''), onclick: () => { colorPart = p; drawGrid(); } }, h('span', { class: 'cz-dot', style: `--c:${CLOTH_COLORS[parts[p]]}` }), labels[p]),
      ),
    );
  };

  const drawGrid = () => {
    drawSub();
    preview?.cancelThumbs();
    preview?.prewarm([]);
    grid.className = 'cz-grid';
    let items: HTMLElement[];
    // the fine shapes of the choices on show, made ahead so a pick shows at once
    const ahead = (key: keyof LookParts, choices: readonly number[]) => preview?.prewarm(choices.map((i) => encodeLook({ ...parts, [key]: i })));
    switch (tab) {
      case 'hair':
        items = partTiles('hair', 'hair');
        ahead('hair', OFFERED.hair);
        break;
      case 'mouth':
        items = partTiles('mouth', 'face');
        break;
      case 'outfit':
        items = partTiles('outfit', 'body');
        break;
      case 'hairColor':
        items = [swatches('hairColor', HAIR_COLORS)];
        grid.className = 'cz-grid one';
        ahead('hairColor', HAIR_COLORS.map((_, i) => i));
        break;
      case 'skin':
        items = [swatches('skin', SKIN_TONES)];
        grid.className = 'cz-grid one';
        break;
      case 'colors':
        items = [swatches(colorPart, CLOTH_COLORS)];
        grid.className = 'cz-grid one';
        break;
      default:
        items = skinTiles();
    }
    grid.replaceChildren(...items);
  };

  const setShowAll = (all: boolean) => {
    showAll = all;
    // a skin only tried on goes back once the unowned ones are hidden again
    if (!all && skinSel && !owns(skinSel)) {
      skinSel = null;
      showLook();
      drawFoot();
    }
    drawSeg();
    drawGrid();
  };
  const drawSeg = () => {
    seg.replaceChildren(
      h('button', { class: 'cz-segb' + (!showAll ? ' on' : ''), 'aria-pressed': String(!showAll), onclick: () => setShowAll(false) }, '내 아이템'),
      h('button', { class: 'cz-segb' + (showAll ? ' on' : ''), 'aria-pressed': String(showAll), onclick: () => setShowAll(true) }, '모든 아이템'),
    );
  };

  const shop = () => {
    if (preview) preview.paused = true;
    openStore({
      tab: 'skin',
      onClose: () => {
        if (preview) preview.paused = false;
        // a skin bought in there can be worn now
        drawGrid();
        drawFoot();
      },
    });
  };

  const apply = () => {
    if (!skinOwned()) return shop();
    prefs.look = code();
    prefs.skin = skinSel ?? prefs.look;
    prefs.name = name.value.trim();
    hooks.save();
    hooks.leave();
  };
  const cancel = () => hooks.leave();
  const back = () => (changed() ? confirmBox('바꾼 모습을 적용하지 않고 나갈까요?', cancel, '나가기') : cancel());

  const drawFoot = () => {
    const buyFirst = !skinOwned();
    const item = buyFirst ? STORE_ITEMS.find((i) => i.id === skinSel) : null;
    foot.replaceChildren(
      h('button', { class: 'cz-btn plain', onclick: () => { parts = decodeLook(randomLook(Math.random))!; skinSel = null; showLook(); drawGrid(); drawFoot(); }, title: '무작위로 꾸미기' }, '무작위'),
      h('button', { class: 'cz-btn shop', onclick: () => shop(), title: '상점 열기' }, hooks.gem(), '상점'),
      h('div', { class: 'cz-gap' }, buyFirst && item ? h('span', { class: 'cz-warn' }, `상점에서 ${item.price.toLocaleString('ko-KR')} ${GEM_NAME}에 살 수 있어요`) : null),
      h('button', { class: 'cz-btn plain', onclick: back }, '취소'),
      buyFirst
        ? h('button', { class: 'cz-btn buy', onclick: () => shop() }, '구매하러 가기')
        : h('button', { class: 'cz-btn apply', onclick: apply }, '적용'),
    );
  };

  const head = h(
    'div',
    { class: 't-head' },
    h('button', { class: 't-back', onclick: back }, hooks.icon('back'), '뒤로'),
    h('div', { class: 't-htitle' }, '꾸미기'),
    seg,
  );
  const el = h(
    'div',
    { class: 't-sheet t-cust' },
    head,
    h(
      'div',
      { class: 't-body cz' },
      h('div', { class: 'cz-left' }, stage, name),
      h('div', { class: 'cz-right' }, tabs, sub, grid, foot),
    ),
  );

  drawSeg();
  drawTabs();
  setTab(tab);
  drawFoot();
  showLook();

  return {
    el,
    back,
    dispose: () => {
      preview?.dispose();
      preview = null;
    },
  };
}

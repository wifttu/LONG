// The wardrobe on the title: the character stands in a small room on the left
// and turns when dragged; on the right, a tab for each kind of thing (clothes,
// whole sets, hats, things on the face, scarves, backpacks and wings, hair,
// skin, store skins), with a column of themes beside a long shelf. What is
// picked is put on at once; its colours are in the bar over the choices.
// Things not owned can be tried on and bought here. Nothing is kept until
// 적용 (apply); 취소 (cancel) or 뒤로 (back) leave it all as it was.

import { fullButton } from './fullscreen';
import {
  CLOTH_COLORS, DEFAULT_LOOK, DEFAULT_LOOK_CODE, HAIR_COLORS, HAIR_STYLES, MOUTH_STYLES, OFFERED, OUTFITS, SKIN_TONES,
  decodeLook, encodeLook, ownedLook, randomLook, soldIn, type LookParts,
} from '../../shared/data/looks';
import { SET_FX, WEAR_SETS, missingOf, setOf, setOn, setPrice, setRank } from '../../shared/data/sets';
import { STORE_SKINS } from '../../shared/data/skins';
import { CLOTHES, FACES, HATS, NECKS, PACKS, SOLD, rankOf, wearId, type WearSlot } from '../../shared/data/wardrobe';
import type { Prefs } from '../prefs';
import { GEM_NAME, STORE_ITEMS, itemPicture, ownedItems, owns, testPurchase, together, wearing } from '../store';
import { LookPreview, type Focus, type ThumbView } from '../three/lookpreview';
import { shownOnFace } from '../three/lookthumbs';
import { thingSays } from '../three/wearfx';
import { confirmBox, h, rarityLabel } from './core';
import { openStore } from './storeui';
import { picked, shelfOf, stillOf, themeRail, type Pick as Part, type Shelf, type ShelfItem } from './wearshelf';

type Tab = Shelf | 'hair' | 'skin' | 'skins';
type ColorPart = 'top' | 'accent' | 'pants' | 'shoes';

/** focus: how close the camera comes; turn: which way the character turns for it (backpacks from behind) */
const TABS: { id: Tab; label: string; focus: Focus; turn: number }[] = [
  { id: 'outfit', label: '옷', focus: 'body', turn: 0.35 },
  { id: 'set', label: '세트', focus: 'body', turn: 0.35 },
  { id: 'hat', label: '모자', focus: 'head', turn: 0.4 },
  { id: 'face', label: '얼굴', focus: 'head', turn: 0.2 },
  { id: 'neck', label: '목 장식', focus: 'chest', turn: 0.3 },
  { id: 'pack', label: '가방·날개', focus: 'body', turn: Math.PI - 0.55 },
  { id: 'hair', label: '머리', focus: 'head', turn: 0.65 },
  { id: 'skin', label: '피부', focus: 'body', turn: 0.35 },
  { id: 'skins', label: '스킨', focus: 'body', turn: 0.35 },
];

const LISTS = { hat: HATS, face: FACES, neck: NECKS, pack: PACKS } as const;
const VIEW: Record<Exclude<WearSlot, 'outfit'>, ThumbView> = { hat: 'hat', face: 'mask', neck: 'neck', pack: 'pack' };
const NOTHING: Record<Exclude<WearSlot, 'outfit'>, string> = { hat: '모자 없음', face: '꾸밈 없음', neck: '목 장식 없음', pack: '가방 없음' };

/** names in the order of the lists in looks.ts */
const HAIR_NAMES = ['단정한 머리', '넘긴 앞머리', '삐죽 머리', '스포츠머리', '단발머리', '포니테일', '똥머리', '곱슬머리'];
const MOUTH_NAMES = ['미소', '활짝 웃는 입', '고양이 입', '일자 입'];
// the lists and their names must line up
if (HAIR_NAMES.length !== HAIR_STYLES.length || MOUTH_NAMES.length !== MOUTH_STYLES.length) console.warn('customize: part names out of step');

const COLOR_PARTS: Record<ColorPart, string> = { top: '윗옷', accent: '포인트', pants: '바지', shoes: '신발' };

let lastTab: Tab = 'outfit';
let showAll = false;
/** the part of each shelf that was looked at last */
const partOf = new Map<Shelf, Part>();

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

const won = (n: number) => n.toLocaleString('ko-KR');
const svg = (cls: string, inner: string) => {
  const el = h('span', { class: cls });
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  return el;
};

export function customizeView(hooks: CustomizeHooks): CustomizeView {
  const { prefs } = hooks;
  const start = { look: prefs.look, skin: prefs.skin, name: prefs.name };
  let parts: LookParts = decodeLook(prefs.look) ?? decodeLook(DEFAULT_LOOK_CODE)!;
  /** a store skin being worn (or tried on), else null: their own character */
  let skinSel: string | null = STORE_SKINS.includes(prefs.skin) ? prefs.skin : null;
  let tab: Tab = lastTab;
  /** choosing each colour of the clothes by hand */
  let byHand = false;
  let colorPart: ColorPart = 'top';
  /** the face tab: things on the face, or the mouth */
  let faceOn: 'wear' | 'mouth' = 'wear';
  /** the colouring last picked for each thing, so going back to it finds it as it was */
  const colorOf = new Map<string, number>();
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
  const turn = h('button', { class: 'cz-turn', title: '뒤로 돌리기', 'aria-label': '뒤로 돌리기', onclick: () => { stage.classList.add('turned'); preview?.turnRound(); } }, svg('cz-turn-ic', '<path d="M4.6 12.2a7.4 7.4 0 1 0 2.3-5.4"/><path d="M7.6 2.9 6.6 7.2l4.3 1"/>'));
  const stage = h(
    'div',
    { class: 'cz-stage' },
    preview?.canvas ?? null,
    fallback,
    h('div', { class: 'cz-hint' }, h('span', null, preview ? '끌어서 돌려 보기' : '3D 미리보기를 열 수 없어요')),
    preview ? turn : null,
  );
  preview?.canvas.addEventListener('pointerdown', () => stage.classList.add('turned'), { once: true });
  const name = h('input', { class: 'input cz-name', maxlength: '14', placeholder: '연구원 이름', value: prefs.name, autocomplete: 'off', 'aria-label': '연구원 이름' }) as HTMLInputElement;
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

  // ---------------------------------------------------------------- right: tabs, colours, choices, buttons
  const tabs = h('div', { class: 'cz-tabs', role: 'tablist' });
  const bar = h('div', { class: 'cz-bar' });
  const grid = h('div', { class: 'cz-grid' });
  const shelfRow = h('div', { class: 'cz-shelf' }, grid);
  const foot = h('div', { class: 'cz-foot' });
  const seg = h('div', { class: 'cz-seg' });

  /** the store names of what is on and not owned yet (only being tried on) */
  const trying = (): string[] => (skinSel ? (owns(skinSel) ? [] : [skinSel]) : soldIn(parts).filter((id) => !owns(id)));
  const nameOf = (id: string) => SOLD.get(id)?.name ?? STORE_ITEMS.find((i) => i.id === id)?.name ?? id;
  /** what is being tried on costs together (a set whole: less) */
  const cost = (ids: readonly string[]) => (skinSel ? { gems: STORE_ITEMS.find((i) => i.id === ids[0])?.price ?? 0, before: 0, set: null } : together(ids));
  const changed = () => code() !== start.look || (skinSel ?? code()) !== start.skin || name.value.trim() !== start.name;

  const put = (next: Partial<LookParts>) => {
    parts = { ...parts, ...next };
    // changing a part means wearing their own character again
    skinSel = null;
    showLook();
    draw();
  };
  const draw = () => {
    drawBar();
    drawGrid();
    drawFoot();
  };

  interface TileOpts {
    label: string;
    on: boolean;
    pick: () => void;
    pic?: (img: HTMLImageElement) => void;
    price?: number;
    /** how special it is, when its price does not tell */
    rank?: ReturnType<typeof rankOf>;
    /** not owned: its price shows, and it is only tried on */
    lock?: boolean;
    /** came with the newest lot */
    fresh?: boolean;
    extra?: HTMLElement | null;
  }
  const tile = (o: TileOpts) => {
    const img = h('img', { class: 'cz-img', alt: '', draggable: false }) as HTMLImageElement;
    img.hidden = true;
    const rank = o.rank ?? rankOf(o.price ?? 0);
    const el = h(
      'button',
      { class: `cz-item r-${rank}` + (o.on ? ' on' : '') + (o.lock ? ' lock' : ''), onclick: o.pick, title: o.label, 'aria-label': o.label + (o.lock ? `, ${won(o.price ?? 0)} ${GEM_NAME}` : ''), 'aria-pressed': String(o.on) },
      o.pic ? img : null,
      o.extra ?? null,
      o.fresh ? h('span', { class: 'cz-new' }, 'NEW') : null,
      o.lock ? h('span', { class: 'cz-price' }, hooks.gem(), won(o.price ?? 0)) : null,
    );
    o.pic?.(img);
    return el;
  };
  const thumb = (c: string, view: ThumbView) => (img: HTMLImageElement) => {
    preview?.thumb(c, view, (url) => {
      if (!url) return;
      img.src = url;
      img.hidden = false;
    });
  };
  const noneTile = (label: string, on: boolean, pick: () => void) => tile({ label, on, pick, extra: svg('cz-none', '<circle cx="12" cy="12" r="7.6"/><path d="m6.8 17.2 10.4-10.4"/>') });
  /** at the end of what is owned: a way to the rest */
  const moreTile = () => h('button', { class: 'cz-item more', onclick: () => setShowAll(true), title: '모든 아이템 보기' }, svg('cz-none', '<path d="M12 6v12M6 12h12"/>'), h('span', { class: 'cz-more' }, '더 보기'));

  // ---- a shelf of things to wear (clothes, hats, face, neck, backs)
  const colorAt = (slot: WearSlot, id: string) => colorOf.get(wearId(slot, id)) ?? 0;
  const dyeOf = (id: string, l: LookParts) => CLOTHES[id].sets.findIndex((s) => s.every((c, i) => c === CLOTH_COLORS[l[(['top', 'accent', 'pants', 'shoes'] as const)[i]]]));
  const dressIn = (id: string, set: number): Partial<LookParts> => {
    const l = decodeLook(wearing('outfit', id, set))!;
    return { outfit: l.outfit, top: l.top, accent: l.accent, pants: l.pants, shoes: l.shoes };
  };
  const isOn = (slot: Shelf, n: number) => !skinSel && (slot === 'set' ? setOf(parts) === WEAR_SETS[n] : parts[slot] === n);
  /** What a thing's picture shows when its ready-made one will not do (another colouring; what is painted on the skin or takes the hair's colour). */
  const drawnAs = (slot: Shelf, d: ShelfItem): [string, ThumbView] | null => {
    if (slot === 'set') return null;
    if (slot === 'outfit') {
      const on = isOn(slot, d.n);
      const set = on ? dyeOf(d.id, parts) : colorAt(slot, d.id);
      if (!set) return null;
      return [on ? encodeLook({ ...DEFAULT_LOOK, outfit: d.n, top: parts.top, accent: parts.accent, pants: parts.pants, shoes: parts.shoes }) : wearing(slot, d.id, set), 'clothes'];
    }
    const color = isOn(slot, d.n) ? parts[`${slot}Color`] : colorAt(slot, d.id);
    // freckles and plasters are painted on the skin, a lollipop is held in the mouth: they show on this face; a beard has the hair's colour
    const face = slot === 'face' && shownOnFace(d.n);
    if (!color && !face && (slot !== 'face' || FACES[d.n].colors[0][0])) return null;
    const base = face ? { ...DEFAULT_LOOK, skin: parts.skin, mouth: parts.mouth, hair: parts.hair, hairColor: parts.hairColor } : slot === 'face' ? { ...DEFAULT_LOOK, hairColor: parts.hairColor } : DEFAULT_LOOK;
    return [wearing(slot, d.id, color, base), face ? 'cheek' : VIEW[slot]];
  };
  const wearSet = (n: number) => {
    for (const p of WEAR_SETS[n].parts) colorOf.set(wearId(p.slot, p.id), p.color);
    put(setOn(WEAR_SETS[n], parts));
  };
  const wearIt = (slot: Shelf, d: ShelfItem) => slot === 'set' ? wearSet(d.n) : put(slot === 'outfit' ? dressIn(d.id, colorAt(slot, d.id)) : { [slot]: d.n, [`${slot}Color`]: colorAt(slot, d.id) });

  /** the shelf on show: what it was drawn for, and how each of its tiles is brought up to date */
  let shelf: { key: string; fresh: (() => void)[] } | null = null;
  const drawShelf = (slot: Shelf) => {
    const have = new Set(ownedItems());
    const has = (id: string) => have.has(id);
    const mine = (d: ShelfItem) => (slot === 'set' ? !missingOf(WEAR_SETS[d.n], has).length : d.price <= 0 || have.has(wearId(slot, d.id)));
    // (a set costs what is missing of it)
    const costs = (d: ShelfItem) => (slot === 'set' ? setPrice(WEAR_SETS[d.n], has).gems : d.price);
    const every = shelfOf(slot);
    const all = showAll ? every : every.filter(mine);
    let part = partOf.get(slot) ?? 'all';
    if (all.length < 14 || !picked(all, part).length) part = 'all';
    const list = picked(all, part);
    const key = `${slot}|${showAll}|${part}|${list.map((d) => (mine(d) ? d.n : `-${d.n}${slot === 'set' ? `:${costs(d)}` : ''}`)).join()}|${parts.skin}|${parts.hairColor}`;
    if (shelf?.key === key && grid.childElementCount) {
      for (const f of shelf.fresh) f();
      return;
    }
    const at = shelf?.key.startsWith(`${slot}|${showAll}|${part}|`) ? grid.scrollTop : 0;
    preview?.cancelThumbs();
    shelf = { key, fresh: [] };
    const rail = themeRail(all, part, (p) => {
      partOf.set(slot, p);
      drawShelf(slot);
    });
    const keep = shelfRow.querySelector('.rail')?.scrollTop ?? 0;
    const tiles: HTMLElement[] = [];
    if (slot !== 'outfit' && slot !== 'set') {
      const none = noneTile(NOTHING[slot], isOn(slot, 0), () => put({ [slot]: 0, [`${slot}Color`]: 0 }));
      tiles.push(none);
      shelf.fresh.push(() => mark(none, isOn(slot, 0)));
    }
    for (const d of list) {
      const el = tile({ label: d.name, on: isOn(slot, d.n), price: costs(d), rank: slot === 'set' ? setRank(WEAR_SETS[d.n]) : undefined, lock: !mine(d), fresh: d.fresh, pick: () => wearIt(slot, d) });
      let shown = '-';
      const paint = () => {
        mark(el, isOn(slot, d.n));
        const as = drawnAs(slot, d);
        if (shown === (as?.[0] ?? '')) return;
        shown = as?.[0] ?? '';
        const was = el.querySelector('.cz-img');
        if (!as) {
          const pic = stillOf(slot, d.n, 'cz-img');
          if (was) was.replaceWith(pic);
          else el.prepend(pic);
          return;
        }
        preview?.thumb(as[0], as[1], (url) => {
          if (!url || shown !== as[0]) return;
          const img = h('img', { class: 'cz-img', alt: '', src: url, draggable: false });
          const old = el.querySelector('.cz-img');
          if (old) old.replaceWith(img);
          else el.prepend(img);
        });
      };
      paint();
      shelf.fresh.push(paint);
      tiles.push(el);
    }
    if (all.length < every.length) tiles.push(moreTile());
    shelfRow.replaceChildren(...(rail ? [rail] : []), grid);
    if (rail) rail.scrollTop = keep;
    grid.replaceChildren(...tiles);
    grid.scrollTop = at;
  };
  const mark = (el: HTMLElement, on: boolean) => {
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
  };

  const skinTiles = () => {
    const list: HTMLElement[] = [tile({ label: '내 캐릭터', on: !skinSel, pick: () => wearSkin(null), pic: thumb(code(), 'body') })];
    let hidden = 0;
    for (const item of STORE_ITEMS) {
      if (item.kind !== 'skin') continue;
      const lock = !owns(item.id);
      if (lock && !showAll) {
        hidden++;
        continue;
      }
      list.push(
        tile({
          label: item.name, on: skinSel === item.id, price: item.price, lock, pick: () => wearSkin(item.id),
          pic: (img) => {
            img.src = itemPicture(item);
            img.hidden = false;
          },
        }),
      );
    }
    if (hidden) list.push(moreTile());
    return list;
  };
  const wearSkin = (id: string | null) => {
    skinSel = id;
    showLook();
    draw();
  };

  const swatch = (colors: readonly string[], on: boolean, pick: () => void, label: string, cls = '') =>
    h('button', { class: 'cz-sw' + (on ? ' on' : '') + (cls ? ` ${cls}` : ''), style: `--c:${colors[0]};--d:${colors[1] ?? colors[0]}`, 'aria-label': label, 'aria-pressed': String(on), onclick: pick });
  const swatches = (key: keyof LookParts, colors: readonly string[], cls = '') => colors.map((c, i) => swatch([c], !skinSel && parts[key] === i, () => put({ [key]: i }), `${i + 1}번 색`, cls));

  const drawTabs = () => {
    tabs.replaceChildren(
      ...TABS.map((t) => h('button', { class: 'cz-tab' + (t.id === tab ? ' on' : ''), role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => setTab(t.id) }, t.label)),
    );
  };
  const setTab = (t: Tab) => {
    tab = lastTab = t;
    byHand = false;
    shelf = null;
    preview?.cancelThumbs();
    const def = TABS.find((x) => x.id === t)!;
    preview?.setFocus(def.focus, def.turn);
    drawTabs();
    draw();
    grid.scrollTop = 0;
  };

  const part = (id: 'wear' | 'mouth', label: string) => h('button', { class: 'cz-part' + (faceOn === id ? ' on' : ''), 'aria-pressed': String(faceOn === id), onclick: () => { faceOn = id; draw(); grid.scrollTop = 0; } }, label);

  /** the bar over the choices: the name of what is on, how special it is, and its colours */
  const drawBar = () => {
    const fx = (says: string | null) => (says ? h('span', { class: 'cz-fx' }, h('b', {}, '효과'), says) : '');
    const say = (label: string, price: number | null, ...colors: (HTMLElement | null)[]) =>
      bar.replaceChildren(
        tab === 'face' ? h('div', { class: 'cz-parts' }, part('wear', '꾸밈'), part('mouth', '입')) : '',
        h('b', { class: 'cz-what' }, label),
        price === null ? '' : h('span', { class: `cz-rank r-${rankOf(price)}` }, rarityLabel(rankOf(price))),
        h('div', { class: 'cz-sws' }, ...colors),
      );
    if (skinSel && tab !== 'skins') return say('스토어 스킨을 입고 있어요', null);
    if (tab === 'set') {
      const s = setOf(parts);
      if (!s) return say('모자부터 가방까지 한 번에 입어요', null);
      return bar.replaceChildren(h('b', { class: 'cz-what' }, s.name), h('span', { class: `cz-rank r-${setRank(s)}` }, rarityLabel(setRank(s))), h('div', { class: 'cz-in' }, h('span', {}, s.parts.map((p) => p.name).join(' · ')), fx(SET_FX[s.fx])));
    }
    if (tab === 'outfit') {
      const id = OUTFITS[parts.outfit];
      const d = CLOTHES[id];
      const now = dyeOf(id, parts);
      const mine = [parts.top, parts.accent].map((i) => CLOTH_COLORS[i]);
      return say(
        d.name, d.price,
        ...d.sets.map((s, i) => swatch(s, now === i && !byHand, () => { byHand = false; colorOf.set(wearId('outfit', id), i); put(dressIn(id, i)); }, `${d.name} ${i + 1}번 색`)),
        h('button', { class: 'cz-hand' + (byHand || now < 0 ? ' on' : ''), 'aria-pressed': String(byHand), onclick: () => { byHand = !byHand; draw(); grid.scrollTop = 0; } }, h('span', { class: 'cz-sw tiny', style: `--c:${mine[0]};--d:${mine[1]}` }), byHand ? '옷 고르기' : '색 직접'),
      );
    }
    if (tab === 'hat' || tab === 'face' || tab === 'neck' || tab === 'pack') {
      if (tab === 'face' && faceOn === 'mouth') return say(MOUTH_NAMES[parts.mouth], null);
      const slot = tab;
      const d = LISTS[slot][parts[slot]];
      if (!parts[slot]) return say(NOTHING[slot], null);
      const says = thingSays(wearId(slot, d.id));
      return say(
        d.name, d.price,
        ...(says ? [fx(says) as HTMLElement] : []),
        ...(d.colors.length < 2 ? [] : d.colors.map((c, i) => swatch(c[0] ? c : [HAIR_COLORS[parts.hairColor], c[1]], parts[`${slot}Color`] === i, () => { colorOf.set(wearId(slot, d.id), i); put({ [`${slot}Color`]: i }); }, `${d.name} ${i + 1}번 색`))),
      );
    }
    if (tab === 'hair') return say(HAIR_NAMES[parts.hair], null, ...swatches('hairColor', HAIR_COLORS, 'small'));
    if (tab === 'skin') return say('피부색', null);
    const s = STORE_ITEMS.find((i) => i.id === skinSel);
    return say(s ? s.name : '내 캐릭터', s ? s.price : null);
  };

  const drawGrid = () => {
    preview?.prewarm([]);
    grid.className = 'cz-grid';
    if (tab === 'outfit' || tab === 'set' || tab === 'hat' || tab === 'face' || tab === 'neck' || tab === 'pack') {
      if (!(tab === 'outfit' && byHand) && !(tab === 'face' && faceOn === 'mouth')) {
        drawShelf(tab);
        // the fine shapes of what is likely to be picked next: other plain clothes; the hair pressed flat under a hat, and as it is
        const plain = (i: number) => !CLOTHES[OUTFITS[i]].model && (!SOLD.has(wearId('outfit', OUTFITS[i])) || owns(wearId('outfit', OUTFITS[i])));
        const next: Partial<LookParts>[] = tab === 'outfit' ? OFFERED.outfit.filter(plain).map((i) => dressIn(OUTFITS[i], colorAt('outfit', OUTFITS[i]))) : tab === 'hat' ? [{ hat: 1 }, { hat: 0 }] : [];
        preview?.prewarm(next.map((l) => encodeLook({ ...parts, ...l })));
        return;
      }
    }
    preview?.cancelThumbs();
    shelf = null;
    shelfRow.replaceChildren(grid);
    let items: HTMLElement[];
    // the fine shapes of the choices on show, made ahead so a pick shows at once
    const ahead = (looks: Partial<LookParts>[]) => preview?.prewarm(looks.map((l) => encodeLook({ ...parts, ...l })));
    switch (tab) {
      case 'outfit':
        items = [
          h('div', { class: 'cz-chips' }, ...(Object.keys(COLOR_PARTS) as ColorPart[]).map((p) => h('button', { class: 'cz-chip' + (p === colorPart ? ' on' : ''), onclick: () => { colorPart = p; drawGrid(); } }, h('span', { class: 'cz-dot', style: `--c:${CLOTH_COLORS[parts[p]]}` }), COLOR_PARTS[p]))),
          h('div', { class: 'cz-sws big' }, ...swatches(colorPart, CLOTH_COLORS)),
        ];
        grid.className = 'cz-grid one';
        break;
      case 'face':
        items = OFFERED.mouth.map((i) => tile({ label: MOUTH_NAMES[i], on: !skinSel && parts.mouth === i, pick: () => put({ mouth: i }), pic: thumb(encodeLook({ ...DEFAULT_LOOK, skin: parts.skin, hair: parts.hair, hairColor: parts.hairColor, mouth: i }), 'mouth') }));
        break;
      case 'hair':
        items = OFFERED.hair.map((i) => tile({ label: HAIR_NAMES[i], on: !skinSel && parts.hair === i, pick: () => put({ hair: i }), pic: thumb(encodeLook({ ...DEFAULT_LOOK, skin: parts.skin, hairColor: parts.hairColor, mouth: parts.mouth, hair: i }), 'hair') }));
        ahead(OFFERED.hair.map((hair) => ({ hair })));
        break;
      case 'skin':
        items = [h('div', { class: 'cz-sws big' }, ...swatches('skin', SKIN_TONES))];
        grid.className = 'cz-grid one';
        break;
      default:
        items = skinTiles();
    }
    grid.replaceChildren(...items);
  };

  const setShowAll = (all: boolean) => {
    showAll = all;
    // things only tried on come off once the unowned ones are hidden again
    if (!all && trying().length) {
      if (skinSel && !owns(skinSel)) skinSel = null;
      parts = ownedLook(parts, ownedItems());
      showLook();
    }
    drawSeg();
    draw();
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
      tab: tab === 'skins' ? 'skin' : tab === 'hair' || tab === 'skin' ? 'top' : tab,
      onClose: () => {
        if (preview) preview.paused = false;
        // things bought in there can be worn now
        draw();
      },
    });
  };

  const buy = () => {
    const ids = trying();
    const { gems, set } = cost(ids);
    confirmBox(
      `${set ? `${set.name} 세트 할인! ` : ''}${ids.map(nameOf).join(', ')}: ${won(gems)} ${GEM_NAME}에 살까요?`,
      () => {
        for (const id of ids) testPurchase(id);
        draw();
      },
      '구매',
      h('p', { class: 'cz-test' }, '테스트 버전이라 결제되지 않아요'),
    );
  };
  const apply = () => {
    if (trying().length) return buy();
    prefs.look = code();
    prefs.skin = skinSel ?? prefs.look;
    prefs.name = name.value.trim();
    hooks.save();
    hooks.leave();
  };
  const cancel = () => hooks.leave();
  const back = () => (changed() ? confirmBox('바꾼 모습을 적용하지 않고 나갈까요?', cancel, '나가기') : cancel());

  const drawFoot = () => {
    const ids = trying();
    const { gems, before, set } = cost(ids);
    foot.replaceChildren(
      h('button', { class: 'cz-btn plain', onclick: () => { byHand = false; skinSel = null; put(decodeLook(randomLook(Math.random, ownedItems()))!); }, title: '가진 옷으로 무작위로 꾸미기' }, '무작위'),
      h('button', { class: 'cz-btn shop', onclick: () => shop(), title: '상점 열기' }, hooks.gem(), '상점'),
      h('div', { class: 'cz-gap' }, ids.length ? h('span', { class: 'cz-warn' }, h('b', null, set ? '세트 할인' : '입어 보는 중'), ` ${set ? `${set.name} ${won(before)} → ${won(gems)}` : ids.map(nameOf).join(', ')}`) : null),
      h('button', { class: 'cz-btn plain', onclick: back }, '취소'),
      ids.length
        ? h('button', { class: 'cz-btn buy', onclick: buy }, hooks.gem(), `${won(gems)} 구매`)
        : h('button', { class: 'cz-btn apply', onclick: apply }, '적용'),
    );
  };

  const head = h(
    'div',
    { class: 't-head' },
    h('button', { class: 't-back', onclick: back }, hooks.icon('back'), '뒤로'),
    h('div', { class: 't-htitle' }, '옷장'),
    seg,
    fullButton(),
  );
  const el = h(
    'div',
    { class: 't-sheet t-cust' },
    head,
    h(
      'div',
      { class: 't-body cz' },
      h('div', { class: 'cz-left' }, stage, name),
      h('div', { class: 'cz-right' }, tabs, bar, shelfRow, foot),
    ),
  );

  // what is worn already keeps its colouring
  for (const slot of ['hat', 'face', 'neck', 'pack'] as const) if (parts[slot]) colorOf.set(wearId(slot, LISTS[slot][parts[slot]].id), parts[`${slot}Color`]);
  const set0 = dyeOf(OUTFITS[parts.outfit], parts);
  if (set0 >= 0) colorOf.set(wearId('outfit', OUTFITS[parts.outfit]), set0);

  drawSeg();
  setTab(tab);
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

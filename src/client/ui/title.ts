// The title screen: the island in the background, the game's name and the
// main buttons (play, server, customize, store, settings). Each button opens
// its own card over the same background; the store opens as its own screen.

import { FREE_SKINS } from '../../shared/data/skins';
import type { Prefs } from '../prefs';
import { settings } from '../settings';
import { confirmBox, h, iconArt, initPopups } from './core';
import { screenRows, setRow, soundRows, toggle } from './devset';
import { openStore } from './storeui';

declare const __BUILD_DATE__: string;

export const TITLE_BG = 'assets/menu/title-bg.webp';

export interface TitleHooks {
  prefs: Prefs;
  hasSave: boolean;
  /** remember the prefs on this device */
  save(): void;
  startSolo(fresh: boolean): void;
  startOnline(password: string): void;
}

type View = 'main' | 'play' | 'online' | 'custom' | 'settings';

const ICONS = {
  play: '<path d="M8.2 4.8c-.9-.5-2 .1-2 1.1v12.2c0 1 1.1 1.6 2 1.1l10.3-6.1c.8-.5.8-1.7 0-2.2z" fill="currentColor"/>',
  globe: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M3.6 12h16.8M12 3.4c2.9 3.3 2.9 13.9 0 17.2M12 3.4c-2.9 3.3-2.9 13.9 0 17.2" fill="none" stroke="currentColor" stroke-width="2"/>',
  shirt: '<path d="M8.6 3.2 3.2 6.1l2.2 4.4 2.1-1v10.3c0 .6.4 1 1 1h7c.6 0 1-.4 1-1V9.5l2.1 1 2.2-4.4-5.4-2.9c-.5 1.5-1.8 2.5-3.4 2.5s-2.9-1-3.4-2.5z" fill="currentColor"/>',
  gear: '<path fill="currentColor" d="M19.3 13.1a7.4 7.4 0 0 0 0-2.2l2-1.5-2-3.5-2.3 1a7.4 7.4 0 0 0-1.9-1.1L14.8 3h-4l-.3 2.8a7.4 7.4 0 0 0-1.9 1.1l-2.3-1-2 3.5 2 1.5a7.4 7.4 0 0 0 0 2.2l-2 1.5 2 3.5 2.3-1a7.4 7.4 0 0 0 1.9 1.1l.3 2.8h4l.3-2.8a7.4 7.4 0 0 0 1.9-1.1l2.3 1 2-3.5zM12.8 15.4a3.4 3.4 0 1 1 0-6.8 3.4 3.4 0 0 1 0 6.8z" transform="translate(-.8 0)"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  gem: '<path d="M7 4h10l4 5-9 11L3 9z" fill="currentColor"/>',
};

// our own badge: a pine on a green hill over the sea, with the sun
const EMBLEM = `<svg viewBox="0 0 64 64" aria-hidden="true">
<defs><clipPath id="t-em-clip"><circle cx="32" cy="32" r="26.5"/></clipPath></defs>
<circle cx="32" cy="32" r="29" fill="#fff8e6" stroke="#b5652d" stroke-width="4"/>
<g clip-path="url(#t-em-clip)">
<rect x="0" y="0" width="64" height="64" fill="#cdeef0"/>
<circle cx="45" cy="19" r="6.5" fill="#f6cf55"/>
<path d="M6 46 Q16 29 30 30 Q44 31 58 46 Z" fill="#6cc06a"/>
<rect x="24.6" y="29" width="3.4" height="7" rx="1" fill="#8e5b3a"/>
<path d="M26.3 11.5 18.5 23h4.2l-5.8 8.5h18.8L29.9 23h4.2z" fill="#2f8a56"/>
<path d="M0 44 Q8 40.5 16 44 T32 44 T48 44 T64 44 V64 H0Z" fill="#1f9a93"/>
<path d="M4 51 Q10 48.5 16 51 T28 51 M36 53 Q42 50.5 48 53 T60 53" fill="none" stroke="#bfeee9" stroke-width="2" stroke-linecap="round"/>
</g></svg>`;

function icon(name: keyof typeof ICONS): HTMLElement {
  const el = h('span', { class: 't-ic' });
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return el;
}

function gem(): HTMLElement {
  return iconArt('amethyst', 't-ic t-ic-art') ?? icon('gem');
}

function buildLabel(): string {
  try {
    return __BUILD_DATE__.replace(/-/g, '.');
  } catch {
    return '';
  }
}

/** −/+ around a number, kept between min and max. */
function stepper(value: number, min: number, max: number, step: number, change: (v: number) => void, unit = ''): HTMLElement {
  let v = value;
  const out = h('span', { class: 't-num' }, `${v}${unit}`);
  const set = (n: number) => {
    v = Math.max(min, Math.min(max, n));
    out.textContent = `${v}${unit}`;
    change(v);
  };
  return h('div', { class: 't-step' }, h('button', { class: 't-stepb', onclick: () => set(v - step), title: '줄이기' }, '−'), out, h('button', { class: 't-stepb', onclick: () => set(v + step), title: '늘리기' }, '+'));
}

export function showTitle(host: HTMLElement, hooks: TitleHooks) {
  const { prefs } = hooks;
  host.innerHTML = '';
  const stage = h('div', { class: 't-stage' });
  const root = h(
    'div',
    { class: 't-title' + (settings.battery ? ' t-still' : '') },
    h('div', { class: 't-bg', style: `background-image:url(${TITLE_BG})` }),
    h('div', { class: 't-shade' }),
    h('div', { class: 't-ver' }, `노르빅 섬 테스트 버전 · ${buildLabel()}`),
    stage,
    h('div', { class: 't-credit' }, '캐릭터 이미지: Higgsfield로 생성 · 게임 시스템: Longvinter에서 영감'),
  );
  host.append(root);
  initPopups(host);
  host.classList.add('open');

  let view: View = 'main';
  const go = (v: View) => {
    view = v;
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.key === 'Escape' && view !== 'main' && !document.querySelector('.store') && !host.querySelector('.pop-host.open')) go('main');
  };
  document.addEventListener('keydown', onKey);

  const tbtn = (kind: string, ic: HTMLElement, label: string, onclick: () => void) => h('button', { class: `t-btn ${kind}`, onclick }, ic, h('span', { class: 't-tx' }, label));

  const sheet = (title: string, body: HTMLElement) =>
    h(
      'div',
      { class: 't-sheet' },
      h('div', { class: 't-head' }, h('button', { class: 't-back', onclick: () => go('main') }, icon('back'), '뒤로'), h('div', { class: 't-htitle' }, title)),
      h('div', { class: 't-body' }, body),
    );

  const mainView = () =>
    h(
      'div',
      { class: 't-main' },
      h('div', { class: 't-logo' }, h('div', { class: 't-emblem', html: EMBLEM }), h('div', { class: 't-name' }, '노르빅 섬'), h('div', { class: 't-en' }, 'NORDVIK ISLAND')),
      h(
        'div',
        { class: 't-btns' },
        tbtn('play', icon('play'), '플레이', () => go('play')),
        tbtn('online', icon('globe'), '서버 접속', () => go('online')),
        h('div', { class: 't-pair' }, tbtn('custom', icon('shirt'), '꾸미기', () => go('custom')), tbtn('gemshop', gem(), '상점', () => openStore())),
        tbtn('settings', icon('gear'), '설정', () => go('settings')),
      ),
    );

  const playView = () => {
    const fresh = () => (hooks.hasSave ? confirmBox('저장된 섬이 지워집니다. 새로 시작할까요?', () => hooks.startSolo(true), '새로 시작') : hooks.startSolo(true));
    const set = <K extends keyof Prefs>(k: K) => (v: Prefs[K]) => {
      prefs[k] = v;
      hooks.save();
    };
    return sheet(
      '플레이',
      h(
        'div',
        { class: 't-grid' },
        h(
          'div',
          { class: 't-col t-go' },
          h('div', { class: 't-sub' }, '혼자 하기 · 봇 연구원과 함께'),
          hooks.hasSave ? h('button', { class: 't-big gold', onclick: () => hooks.startSolo(false) }, icon('play'), '이어하기') : null,
          h('button', { class: 't-big' + (hooks.hasSave ? ' plain' : ''), onclick: fresh }, hooks.hasSave ? null : icon('play'), '새 섬에서 시작'),
          h('div', { class: 't-note' }, '진행은 이 기기에 저장돼요. 친구와 함께하려면 메인화면의 서버 접속을 누르세요.'),
        ),
        h(
          'div',
          { class: 't-col' },
          h('div', { class: 't-sub' }, '새 섬 설정', h('span', { class: 't-subnote' }, '새 섬을 시작할 때 적용돼요')),
          setRow('PVP', toggle(prefs.pvp, set('pvp')), '다른 연구원을 공격할 수 있어요'),
          setRow('하드코어', toggle(prefs.hardcore, set('hardcore')), '쓰러지면 돈 30%를 떨어뜨려요'),
          setRow('텐트 소멸', toggle(prefs.tentDecay, set('tentDecay')), '24시간 안에 집으로 바꿔야 해요'),
          setRow('이벤트 자주', toggle(prefs.fastEvents, set('fastEvents')), '보급 상자와 헬기 추락이 자주 와요'),
          setRow('봇 연구원 수', stepper(prefs.bots, 0, 16, 1, set('bots'), '명')),
          setRow('하루 길이', stepper(prefs.day, 6, 120, 6, set('day'), '분')),
        ),
      ),
    );
  };

  const onlineView = () => {
    const server = h('input', { class: 'input', value: prefs.server, placeholder: 'ws://주소:8787', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const pw = h('input', { class: 'input', type: 'password', placeholder: '없으면 비워 두세요', autocomplete: 'off' }) as HTMLInputElement;
    const connect = () => {
      prefs.server = server.value.trim();
      hooks.save();
      hooks.startOnline(pw.value);
    };
    pw.addEventListener('keydown', (e) => e.key === 'Enter' && connect());
    return sheet(
      '서버 접속',
      h(
        'div',
        { class: 't-grid one' },
        h(
          'div',
          { class: 't-col' },
          h('div', { class: 't-sub' }, '서버 주소'),
          server,
          h('div', { class: 't-sub' }, '비밀번호'),
          pw,
          h('button', { class: 't-big teal', onclick: connect }, icon('globe'), '접속하기'),
          h('div', { class: 't-note' }, '친구가 연 노르빅 섬 서버의 주소를 넣어 주세요.'),
        ),
      ),
    );
  };

  const customView = () => {
    const name = h('input', { class: 'input', maxlength: '14', placeholder: '연구원 이름', value: prefs.name, autocomplete: 'off' }) as HTMLInputElement;
    name.addEventListener('input', () => {
      prefs.name = name.value.trim();
      hooks.save();
    });
    const big = h('img', { class: 't-char-big', src: `assets/chars/${prefs.skin}.webp`, alt: '' }) as HTMLImageElement;
    const grid = h('div', { class: 't-skins' });
    const drawSkins = () =>
      grid.replaceChildren(
        ...FREE_SKINS.map((s) =>
          h('button', { class: 't-skin' + (prefs.skin === s ? ' on' : ''), onclick: () => { prefs.skin = s; hooks.save(); big.src = `assets/chars/${s}.webp`; drawSkins(); } }, h('img', { src: `assets/chars/${s}.webp`, alt: '' })),
        ),
      );
    drawSkins();
    return sheet(
      '꾸미기',
      h(
        'div',
        { class: 't-grid custom' },
        h('div', { class: 't-col t-char' }, big),
        h(
          'div',
          { class: 't-col' },
          h('div', { class: 't-sub' }, '이름'),
          name,
          h('div', { class: 't-sub' }, '캐릭터'),
          grid,
          h('div', { class: 't-note' }, '머리 스타일 · 눈 · 피부색 · 옷 꾸미기는 새 캐릭터와 함께 들어와요.'),
          h('button', { class: 't-big gemshop', onclick: () => openStore() }, gem(), '상점 열기'),
        ),
      ),
    );
  };

  const settingsView = () =>
    sheet(
      '설정',
      h('div', { class: 't-grid' }, h('div', { class: 't-col' }, h('div', { class: 't-sub' }, '화면 · 조작'), ...screenRows()), h('div', { class: 't-col' }, h('div', { class: 't-sub' }, '소리'), ...soundRows())),
    );

  const draw = () => {
    const el = view === 'play' ? playView() : view === 'online' ? onlineView() : view === 'custom' ? customView() : view === 'settings' ? settingsView() : mainView();
    stage.replaceChildren(el);
    root.classList.toggle('t-in', view !== 'main');
  };
  draw();
}

/** The loading text over the same island picture as the title. */
export function loadingHtml(text: string): string {
  return `<div class="t-title t-still"><div class="t-bg" style="background-image:url(${TITLE_BG})"></div><div class="t-shade"></div></div><div class="loading">${text}</div>`;
}

// The window of anything plants stand in: the greenhouse's twelve plots laid
// out like the beds in its room (the back row on top, the sides left and
// right), a planter's four or two, or a single plant in the ground. Beside the
// plots is the one picked: what to plant there, or how its plant is doing.

import { TILE } from '../../shared/constants';
import { ITEMS } from '../../shared/data/items';
import { greenhouseGrow, growTimeFor, growth, ripe, waterBy, waterPace, type Water } from '../../shared/sim/farm';
import { POWER_USE, powerHome, powerPlan } from '../../shared/sim/power';
import type { Plot, Struct } from '../../shared/sim/types';
import { GH_BACK } from '../../shared/sim/walkin';
import { isNightTime } from '../../shared/sim/fishing';
import { ctx } from '../ctx';
import { state } from '../state';
import { closeSheet, fmtSpan, fmtTime, h, icon, itemName, openSheet } from './core';
import { ticking } from './live';
import { ownerTools } from './panels';
import { boltIcon, openPower } from './power';

const act = (a: string, extra: Record<string, unknown> = {}) => ctx.act(a, extra);

/** the plot picked in the window, and whose */
let picked = 0;
let of = 0;

export function openBeds(id: number, plot?: number) {
  const s = state.structs.get(id);
  if (!s?.plots) return closeSheet();
  if (plot !== undefined) picked = plot;
  else if (of !== id) picked = 0;
  of = id;
  const plots = s.plots;
  if (picked >= plots.length) picked = 0;
  const house = s.kind === 'greenhouse';
  // a greenhouse stands still without power
  const still = house && !s.powered;
  const water = house ? '' : waterOf(s);
  /** seconds from seed to harvest here */
  const span = (seed: string) => (house ? greenhouseGrow(seed) : growTimeFor(seed) * waterPace(water, s.kind));
  /** it grows again where it stands once it has been picked */
  const again = (seed: string) => house || ITEMS[seed]?.cat === 'berry';

  // --- the plots
  const cell = (pl: Plot | null, i: number) => {
    const k = i - GH_BACK;
    const area = i < GH_BACK ? `1 / ${i + 1}` : `${2 + (k % 3)} / ${k < 3 ? 1 : 6}`;
    const b = h('button', { class: 'gh-cell' + (picked === i ? ' on' : '') + (pl ? '' : ' empty') + (still ? ' still' : ''), style: house ? `grid-area: ${area}` : '', onclick: () => openBeds(id, i) });
    if (!pl) {
      b.append(h('span', { class: 'gh-plus' }, '+'), h('small', null, '빈 칸'));
      return b;
    }
    const fill = h('i');
    const text = h('small');
    b.append(icon(pl.seed, undefined, { small: true }), h('div', { class: 'gh-side' }, h('div', { class: 'gh-bar' }, fill), text));
    return ticking(b, () => {
      const g = growth(pl, state.serverTime);
      b.classList.toggle('ripe', g.k >= 1);
      fill.style.width = `${Math.round(g.k * 100)}%`;
      text.textContent = g.k >= 1 ? '다 자랐어요' : still ? '멈춤' : shortTime(g.left);
    });
  };

  // --- the picked one
  const pl = plots[picked];
  const mid = h('div', { class: 'gh-mid' });
  if (still) mid.append(stillView(s));
  if (pl) {
    const fill = h('i');
    const line = h('div', { class: 'upg-sub' });
    const take = h('button', { class: 'btn go', onclick: () => act('harvest', { id, plot: picked }) }, '수확');
    const pull = h('button', { class: 'btn ghost', onclick: () => act('beds', { id, op: 'pull', plot: picked }) }, '뽑기 (씨앗 돌려받기)');
    mid.append(
      h('div', { class: 'gh-one' },
        h('div', { class: 'sky-pic wide' }, icon(pl.seed)),
        h('div', { class: 'gh-info' },
          h('div', { class: 'upg-name' }, itemName(pl.seed)),
          h('div', { class: 'gh-bar big' }, fill),
          line)),
      still ? '' : h('div', { class: 'upg-sub' }, `한 번에 ${pl.n ?? '2~3'}개를 따요. ${again(pl.seed) ? '따고 나면 그 자리에서 다시 자라요.' : '따고 나면 자리가 비어요.'}`),
      still ? '' : h('div', { class: 'gh-acts' },
        pull, take));
    ticking(mid, () => {
      const g = growth(pl, state.serverTime);
      fill.style.width = `${Math.round(g.k * 100)}%`;
      line.textContent = g.k >= 1 ? '다 자랐어요.' + (still ? '' : ' 지금 딸 수 있어요.') : still ? `${Math.floor(g.k * 100)}% 자라고 멈췄어요.` : `${fmtTime(g.left)} 뒤에 다 자라요.`;
      take.classList.toggle('disabled', g.k < 1);
      // (one that is used up by picking it has only its harvest left to give)
      pull.style.display = g.k >= 1 && !again(pl.seed) ? 'none' : '';
    });
  } else if (!still) {
    const free = plots.filter((x) => !x).length;
    mid.append(h('div', { class: 'gh-ask' }, h('b', null, '빈 칸'), ' 심을 씨앗을 고르세요'));
    const seeds = seedsInBag();
    if (!seeds.length) mid.append(h('div', { class: 'gh-none' }, '가방에 씨앗이 없어요.', h('br'), '작업대에서 수확물 4개로 씨앗을 만들 수 있어요.'));
    const list = h('div', { class: 'gh-seeds' });
    for (const { id: seedId, slot, n } of seeds) {
      const grown = ITEMS[seedId].seed!;
      const all = Math.min(n, free);
      list.append(h('div', { class: 'gh-seed' },
        icon(seedId, undefined, { small: true }),
        h('div', { class: 'gh-seed-t' }, h('div', null, itemName(grown), h('span', { class: 'gh-n' }, `씨앗 ${n}`)), h('small', null, `${fmtSpan(span(grown))}${again(grown) ? '마다' : ' 뒤'} 수확`)),
        h('button', { class: 'btn small', onclick: () => act('plant', { id, plot: picked, slot }) }, '심기'),
        free > 1 ? h('button', { class: 'btn small ghost' + (all > 1 ? '' : ' disabled'), onclick: () => all > 1 && act('beds', { id, op: 'plantAll', slot }) }, all > 1 ? `${all}칸 심기` : '모두 심기') : null));
    }
    mid.append(list);
  }

  // --- the line on top: its power or water, everything ripe at once, and what its owner can do with it
  const all = h('button', { class: 'btn small go', onclick: () => act('beds', { id, op: 'harvestAll' }) }, '');
  ticking(all, () => {
    const n = still ? 0 : plots.filter((x) => x && ripe(x, state.serverTime)).length;
    all.textContent = `모두 수확${n ? ' ' + n : ''}`;
    all.classList.toggle('disabled', !n);
  });
  const head = h('div', { class: 'gh-head' }, house ? powerPill(s) : waterPill(s, water), plots.length > 1 ? all : null, house ? null : ownerTools(s, s.owner === state.me?.pid));
  const shape = house ? '' : plots.length === 4 ? ' four' : plots.length === 2 ? ' two' : ' one';
  const body = h('div', { class: 'gh-grid' + shape }, ...(plots.length > 1 ? plots.map(cell) : []), mid);
  openSheet('beds:' + id, s.kind === 'crop' ? itemName(pl?.seed ?? '') : itemName(s.kind), body, { full: plots.length > 1, tabs: head, refresh: () => openBeds(id) });
}

/** The seeds in my bag, each kind once. */
function seedsInBag(): { id: string; slot: number; n: number }[] {
  const seen = new Map<string, { id: string; slot: number; n: number }>();
  state.me!.inv.forEach((x, slot) => {
    if (!x || !ITEMS[x.id]?.seed) return;
    const had = seen.get(x.id);
    if (had) had.n += x.n;
    else seen.set(x.id, { id: x.id, slot, n: x.n });
  });
  return [...seen.values()];
}

// ---------------------------------------------------------------- power (the greenhouse)
function planFor(s: Struct) {
  const home = powerHome(state.structs.values(), s);
  return { home, plan: home ? powerPlan(home, state.structs.values(), state.serverTime, !isNightTime(state.dayTime())) : null };
}

function powerPill(s: Struct): HTMLElement {
  const { home } = planFor(s);
  return h('button', { class: 'pw-pill' + (s.powered ? ' on' : ''), onclick: () => home && openPower(home.id) }, boltIcon(), s.powered ? '전력 공급 중 · 2배 빨라요' : s.off ? '전원 꺼짐' : '전력 없음');
}

/** Why a greenhouse stands still, and the way to its power. */
function stillView(s: Struct): HTMLElement {
  const { home, plan } = planFor(s);
  const need = POWER_USE[s.kind];
  const mine = s.owner === state.me?.pid;
  const why = !home || !plan ? '내 집 마당에 있어야 전력을 받아요.'
    : s.off ? '전력 창에서 온실을 꺼 두었어요.'
    : !plan.supply ? `집에 전력이 없어요. 온실은 전력 ${need}이 필요해요.`
    : plan.supply < need ? `온실은 전력 ${need}이 필요한데 집에서 ${plan.supply}만 만들어요.`
    : '집의 다른 물건들이 전력을 다 쓰고 있어요.';
  return h('div', { class: 'gh-still' },
    boltIcon(),
    h('div', { class: 'gh-still-t' }, h('b', null, '전력이 있어야 온실을 쓸 수 있어요'), h('small', null, `${why} 심어 둔 식물은 자라던 만큼 그대로 멈춰 있어요.`)),
    home && mine ? (s.off
      ? h('button', { class: 'btn small go', onclick: () => act('house', { id: home.id, op: 'switch', sid: s.id, on: true, self: true }) }, '전력 켜기')
      : h('button', { class: 'btn small', onclick: () => openPower(home.id) }, '전력 창')) : null);
}

// ---------------------------------------------------------------- water (planters and plants in the ground)
function waterOf(s: Struct): Water {
  const m = state.map;
  return waterBy(state.structs.values(), (x, y) => m.tiles[Math.floor(y / TILE) * m.w + Math.floor(x / TILE)], s);
}

function waterPill(s: Struct, water: Water): HTMLElement {
  const fast = waterPace(water, s.kind) <= 0.5;
  const text = water === 'pump' ? '물 주는 중 · 2배 빨라요' : water === 'shore' ? `물가 · ${fast ? '2배' : '조금'} 빨라요` : '스프링클러 옆이면 2배';
  return h('span', { class: 'pw-pill wet' + (water ? ' on' : '') }, h('span', { class: 'gh-drop', html: DROP_SVG }), text);
}

const DROP_SVG = '<svg viewBox="0 0 14 18" aria-hidden="true"><path d="M7 1.2C4.6 5 2 7.9 2 11.2a5 5 0 0 0 10 0C12 7.9 9.4 5 7 1.2z"/></svg>';

/** 12:05, or 1시간 20분 for the long ones. */
function shortTime(sec: number): string {
  const t = Math.ceil(sec);
  if (t >= 3600) return `${Math.floor(t / 3600)}시간 ${Math.floor((t % 3600) / 60)}분`;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

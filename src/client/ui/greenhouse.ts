// The greenhouse's window: its twelve plots laid out like the beds in its room
// (the back row on top, the sides left and right), and in the middle the one
// picked: what to plant there, or how its plant is doing.

import { ITEMS } from '../../shared/data/items';
import { greenhouseGrow } from '../../shared/sim/farm';
import { powerHome, powerPlan } from '../../shared/sim/power';
import type { Plot } from '../../shared/sim/types';
import { GH_BACK } from '../../shared/sim/walkin';
import { isNightTime } from '../../shared/sim/fishing';
import { ctx } from '../ctx';
import { state } from '../state';
import { closeSheet, fmtSpan, fmtTime, h, icon, itemName, openSheet } from './core';
import { ticking } from './live';
import { boltIcon, openPower } from './power';

const act = (a: string, extra: Record<string, unknown> = {}) => ctx.act(a, extra);

/** the plot picked in the window */
let picked = 0;

/** How far along a plant is (0..1), and the seconds left. */
export function growth(pl: Plot): { k: number; left: number } {
  const age = state.serverTime - pl.plantedAt;
  return { k: Math.max(0, Math.min(1, age / pl.grow)), left: Math.max(0, pl.grow - age) };
}

export function openGreenhouse(id: number, plot?: number) {
  if (plot !== undefined) picked = plot;
  const s = state.structs.get(id);
  if (!s?.plots) return closeSheet();
  const plots = s.plots;
  if (picked >= plots.length) picked = 0;

  // --- the beds
  const cell = (pl: Plot | null, i: number) => {
    const k = i - GH_BACK;
    const area = i < GH_BACK ? `1 / ${i + 1}` : `${2 + (k % 3)} / ${k < 3 ? 1 : 6}`;
    const b = h('button', { class: 'gh-cell' + (picked === i ? ' on' : '') + (pl ? '' : ' empty'), style: `grid-area: ${area}`, onclick: () => openGreenhouse(id, i) });
    if (!pl) {
      b.append(h('span', { class: 'gh-plus' }, '+'), h('small', null, '빈 칸'));
      return b;
    }
    const fill = h('i');
    const text = h('small');
    b.append(icon(pl.seed, undefined, { small: true }), h('div', { class: 'gh-side' }, h('div', { class: 'gh-bar' }, fill), text));
    return ticking(b, () => {
      const g = growth(pl);
      b.classList.toggle('ripe', g.k >= 1);
      fill.style.width = `${Math.round(g.k * 100)}%`;
      text.textContent = g.k >= 1 ? '다 자랐어요' : shortTime(g.left);
    });
  };

  // --- the picked one
  const pl = plots[picked];
  const mid = h('div', { class: 'gh-mid' });
  if (pl) {
    const pic = icon(pl.seed);
    const fill = h('i');
    const line = h('div', { class: 'upg-sub' });
    const pick = h('button', { class: 'btn go', onclick: () => act('harvest', { id, plot: picked }) }, '수확');
    mid.append(
      h('div', { class: 'gh-one' },
        h('div', { class: 'sky-pic wide' }, pic),
        h('div', { class: 'gh-info' },
          h('div', { class: 'upg-name' }, itemName(pl.seed)),
          h('div', { class: 'gh-bar big' }, fill),
          line)),
      h('div', { class: 'upg-sub' }, `한 번에 ${pl.n ?? '2~3'}개를 따요. 따고 나면 그 자리에서 다시 자라요.`),
      h('div', { class: 'gh-acts' },
        h('button', { class: 'btn ghost', onclick: () => act('gh', { id, op: 'pull', plot: picked }) }, '뽑기 (씨앗 돌려받기)'), pick));
    ticking(mid, () => {
      const g = growth(pl);
      fill.style.width = `${Math.round(g.k * 100)}%`;
      line.textContent = g.k >= 1 ? '다 자랐어요. 지금 딸 수 있어요.' : `${fmtTime(g.left)} 뒤에 다 자라요.`;
      pick.classList.toggle('disabled', g.k < 1);
    });
  } else {
    const me = state.me!;
    const free = plots.filter((x) => !x).length;
    const seen = new Map<string, { slot: number; n: number }>();
    me.inv.forEach((x, slot) => {
      if (!x || !ITEMS[x.id]?.seed) return;
      const had = seen.get(x.id);
      if (had) had.n += x.n;
      else seen.set(x.id, { slot, n: x.n });
    });
    mid.append(h('div', { class: 'gh-ask' }, h('b', null, '빈 칸'), ' 심을 씨앗을 고르세요'));
    if (!seen.size) mid.append(h('div', { class: 'gh-none' }, '가방에 씨앗이 없어요.', h('br'), '작업대에서 수확물 4개로 씨앗을 만들 수 있어요.'));
    const list = h('div', { class: 'gh-seeds' });
    for (const [seedId, { slot, n }] of seen) {
      const grown = ITEMS[seedId].seed!;
      const all = Math.min(n, free);
      list.append(h('div', { class: 'gh-seed' },
        icon(seedId, undefined, { small: true }),
        h('div', { class: 'gh-seed-t' }, h('div', null, itemName(grown), h('span', { class: 'gh-n' }, `씨앗 ${n}`)), h('small', null, `${fmtSpan(greenhouseGrow(grown, !!s.powered))}마다 수확`)),
        h('button', { class: 'btn small', onclick: () => act('plant', { id, plot: picked, slot }) }, '심기'),
        free > 1 ? h('button', { class: 'btn small ghost' + (all > 1 ? '' : ' disabled'), onclick: () => all > 1 && act('gh', { id, op: 'plantAll', slot }) }, all > 1 ? `${all}칸 심기` : '모두 심기') : null));
    }
    mid.append(list);
  }

  // --- the line on top: its power, and everything ripe at once
  const home = powerHome(state.structs.values(), s);
  const plan = home ? powerPlan(home, state.structs.values(), state.serverTime, !isNightTime(state.dayTime())) : null;
  const mine = plan?.things.find((t) => t.s.id === id);
  const why = s.powered ? '전력 공급 중 · 2배 빨라요' : mine?.s.off ? '전력 꺼 둠 · 켜면 2배' : '전력 없음 · 있으면 2배';
  const power = h('button', { class: 'pw-pill' + (s.powered ? ' on' : ''), onclick: () => home && openPower(home.id) }, boltIcon(), why);
  const all = h('button', { class: 'btn small go', onclick: () => act('gh', { id, op: 'harvestAll' }) }, '');
  ticking(all, () => {
    const n = plots.filter((x) => x && growth(x).k >= 1).length;
    all.textContent = `모두 수확${n ? ' ' + n : ''}`;
    all.classList.toggle('disabled', !n);
  });
  const body = h('div', { class: 'gh-grid' }, ...plots.map(cell), mid);
  openSheet('gh:' + id, '온실', body, { full: true, tabs: h('div', { class: 'gh-head' }, power, all), refresh: () => openGreenhouse(id) });
}

/** 12:05, or 1시간 20분 for the long ones. */
function shortTime(sec: number): string {
  const t = Math.ceil(sec);
  if (t >= 3600) return `${Math.floor(t / 3600)}시간 ${Math.floor((t % 3600) / 60)}분`;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

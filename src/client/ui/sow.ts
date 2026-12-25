// Sowing in the open: picked once in the bag, seed after seed goes into the
// ground without opening it again. The preview shows where the next one goes
// (beside the last, in rows), and the bar has the other seeds at hand too.

import { ITEMS } from '../../shared/data/items';
import { ctx } from '../ctx';
import { state } from '../state';
import { closeSheet, h, icon, itemName, toast } from './core';

/** The seed being sown ('': none picked yet; null: not sowing). */
let sowing: string | null = null;
let shown = '';
let bar: HTMLElement;
let seedRow: HTMLElement;
let why: HTMLElement;
let ok: HTMLElement;

export const isSowing = () => sowing !== null;

export function makeSowBar(): HTMLElement {
  seedRow = h('div', { class: 'sow-seeds' });
  ok = h('button', { class: 'btn go', onclick: () => sowOne() }, '심기');
  why = h('div', { class: 'place-why' });
  bar = h('div', { class: 'place-bar sow-bar', id: 'sow-bar' }, seedRow, ok, h('button', { class: 'btn ghost', onclick: () => stopSowing() }, '그만'), why);
  return bar;
}

/** From the bag: the bar opens with this seed picked. */
export function startSowing(seed: string) {
  closeSheet();
  pick(seed);
}

export function stopSowing() {
  if (sowing === null) return;
  sowing = null;
  ctx.scene?.stopPlacing();
}

function pick(seed: string) {
  sowing = seed;
  if (seed) ctx.scene?.startPlacing(-1, 'crop', ITEMS[seed].seed);
  else ctx.scene?.stopPlacing();
}

function sowOne() {
  const sc = ctx.scene;
  const slot = state.me?.inv.findIndex((x) => x?.id === sowing) ?? -1;
  if (!sc?.placing || !sowing || slot < 0) return;
  const t = sc.ghostTarget();
  if (sc.placeProblem) return toast(sc.placeProblem, 'bad');
  ctx.act('sow', { slot, x: t.x, y: t.y });
  sc.noteSown(t.x, t.y);
}

/** Every frame of the screen's own things: what is left to sow, and why it can't go here. */
export function updateSowBar() {
  const me = state.me;
  if (sowing !== null && (!me || me.dead || me.inside || me.fishing)) stopSowing();
  bar.classList.toggle('open', sowing !== null);
  if (sowing === null || !me) return;
  const seeds = new Map<string, number>();
  for (const x of me.inv) if (x && ITEMS[x.id]?.seed) seeds.set(x.id, (seeds.get(x.id) ?? 0) + x.n);
  if (sowing && !seeds.has(sowing)) {
    // that was the last of them
    toast(`${itemName(ITEMS[sowing].seed!)} 씨앗을 다 심었어요.`, 'good');
    if (!seeds.size) return stopSowing();
    pick('');
  }
  const key = [...seeds].join() + '|' + sowing;
  if (key !== shown) {
    shown = key;
    seedRow.replaceChildren(...[...seeds].map(([id, n]) => h('button', { class: 'sow-seed' + (id === sowing ? ' on' : ''), title: itemName(id), onclick: () => pick(id) }, icon(ITEMS[id].seed!, undefined, { small: true }), h('span', null, String(n)))));
    seedRow.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const no = sowing ? ctx.scene?.placeProblem ?? '' : '심을 씨앗을 고르세요';
  if (why.textContent !== no) why.textContent = no;
  why.classList.toggle('hint', !sowing);
  ok.classList.toggle('disabled', !!no);
}

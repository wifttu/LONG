// Windows whose contents change while they are open: a greenhouse's plants
// growing, a house's power. Their clocks and bars move in place; the window is
// only drawn again when something in it really changed, and never under a finger.

import { currentSheet, refreshSheet } from './core';

const tickers = new Set<{ el: HTMLElement; fn: () => void }>();

/** Run `fn` now and twice a second for as long as `el` is on the screen. */
export function ticking<E extends HTMLElement>(el: E, fn: (el: E) => void): E {
  fn(el);
  tickers.add({ el, fn: () => fn(el) });
  return el;
}

setInterval(() => {
  for (const t of tickers) {
    if (t.el.isConnected) t.fn();
    else tickers.delete(t);
  }
}, 500);

let finger = false;
let waiting = '';
let timer = 0;
const flush = () => {
  timer = 0;
  if (finger || !waiting) return;
  const id = waiting;
  waiting = '';
  if (currentSheet() === id) refreshSheet();
};

/** Draw the open window again, once the finger on it is lifted (a tap would be lost otherwise). */
export function refreshSoon() {
  waiting = currentSheet() ?? '';
  if (!finger && !timer) timer = window.setTimeout(flush, 0);
}

document.addEventListener('pointerdown', (e) => {
  if ((e.target as Element | null)?.closest?.('.sheet')) finger = true;
}, true);
for (const ev of ['pointerup', 'pointercancel']) {
  document.addEventListener(ev, () => {
    if (!finger) return;
    finger = false;
    // (the tap's click comes just after the finger is lifted)
    if (waiting && !timer) timer = window.setTimeout(flush, 80);
  }, true);
}

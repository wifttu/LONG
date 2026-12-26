// Full screen: one button used on the title, the wardrobe, the store and the HUD.
import { art, h } from './core';

type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/** Fills the screen and holds it sideways where the browser can. False when it is not allowed here. */
export async function enterFullscreen(): Promise<boolean> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    return false;
  }
  try {
    await (screen.orientation as Lockable).lock?.('landscape');
  } catch {
    /* full screen all the same; the phone turns by itself */
  }
  return true;
}

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) return void document.exitFullscreen().catch(() => undefined);
  if (!(await enterFullscreen())) note('이 화면에서는 전체 화면이 막혀 있어요. 링크를 크롬이나 삼성 인터넷에서 직접 열어 주세요.');
}

/** a line over everything: the title has no toasts of its own */
function note(text: string) {
  document.querySelector('.full-note')?.remove();
  const el = h('div', { class: 'full-note', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 4500);
}

export const fullButton = (cls = ''): HTMLElement =>
  h('button', { class: 'full-btn' + (cls ? ` ${cls}` : ''), onclick: () => void toggleFullscreen(), title: '전체 화면', 'aria-label': '전체 화면' }, art('ui_fullscreen'));

/** The first tap fills the screen. It waits for the finger to lift (click): browsers refuse it on touch-down. */
export function fullscreenOnFirstTap() {
  document.addEventListener(
    'click',
    (e) => {
      // the button itself does it
      if (!(e.target as Element | null)?.closest?.('.full-btn, #btn-full')) void enterFullscreen();
    },
    { once: true, capture: true },
  );
}

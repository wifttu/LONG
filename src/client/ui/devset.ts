// Settings rows shared by the title screen and the in-game settings tab:
// graphics, controls and sound. All of it is kept on this device.

import { ctx } from '../ctx';
import { buzz, setSetting, settings } from '../settings';
import { isMuted, setMuted } from '../sound';
import { h } from './core';

export function toggle(on: boolean, change: (v: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => change((e.target as HTMLInputElement).checked) });
  return h('label', { class: 'switch' }, input, h('span', { class: 'knob' }));
}

export function slider(min: number, max: number, step: number, value: number, change: (v: number) => void): HTMLInputElement {
  const el = h('input', { type: 'range', class: 'range', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  el.addEventListener('input', () => change(Number(el.value)));
  return el;
}

export function setRow(label: string, ctl: HTMLElement, sub?: string): HTMLElement {
  return h('div', { class: 'set-row' }, h('div', { class: 'set-text' }, h('div', null, label), sub ? h('div', { class: 'set-sub' }, sub) : null), ctl);
}

// the 3D view reads this when it starts; in a game it changes at once
const QUALITY_KEY = 'nordvik-quality';
function quality(): 'high' | 'low' {
  if (ctx.scene) return ctx.scene.quality;
  try {
    return localStorage.getItem(QUALITY_KEY) === 'low' ? 'low' : 'high';
  } catch {
    return 'high';
  }
}
function setQuality(q: 'high' | 'low') {
  if (ctx.scene) return ctx.scene.setQuality(q);
  try {
    localStorage.setItem(QUALITY_KEY, q);
  } catch {
    /* ignore */
  }
}

/** Graphics and controls. */
export function screenRows(): HTMLElement[] {
  return [
    setRow('고품질 그래픽', toggle(quality() === 'high', (v) => setQuality(v ? 'high' : 'low')), '그림자 · 풀 · 외곽선'),
    setRow('배터리 절약', toggle(settings.battery, (v) => setSetting('battery', v)), '초당 30번만 그려서 발열과 배터리를 줄여요'),
    setRow('카메라 회전 감도', slider(50, 200, 10, Math.round(settings.camSens * 100), (v) => setSetting('camSens', v / 100))),
    setRow('조이스틱 크기', slider(80, 140, 5, Math.round(settings.stickScale * 100), (v) => setSetting('stickScale', v / 100))),
    setRow('버튼 크기', slider(80, 140, 5, Math.round(settings.btnScale * 100), (v) => setSetting('btnScale', v / 100)), '공격 · 행동 · 손에 든 물건 버튼'),
    setRow('진동', toggle(settings.vibrate, (v) => { setSetting('vibrate', v); if (v) buzz(40); }), '입질 · 맞았을 때'),
  ];
}

/** Sound on/off and the three volumes. */
export function soundRows(): HTMLElement[] {
  const vol = (k: 'music' | 'sfx' | 'ambient') => slider(0, 100, 5, Math.round(settings[k] * 100), (v) => setSetting(k, v / 100));
  return [
    setRow('소리 켜기', toggle(!isMuted(), (v) => setMuted(!v))),
    setRow('배경 음악', vol('music')),
    setRow('효과음', vol('sfx')),
    setRow('환경음', vol('ambient'), '파도 · 바람 · 새 · 빗소리'),
  ];
}

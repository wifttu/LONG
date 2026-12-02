// Player settings kept on this device: sound levels, camera feel, control
// sizes, vibration and a battery saver. Read anywhere; `onSettings` lets
// parts of the game react when something changes.

export interface Settings {
  /** 0..1 */
  music: number;
  sfx: number;
  ambient: number;
  /** camera turn speed multiplier (0.5..2) */
  camSens: number;
  /** joystick and action button size multipliers (0.8..1.4) */
  stickScale: number;
  btnScale: number;
  vibrate: boolean;
  /** cap drawing at 30 frames a second */
  battery: boolean;
}

const KEY = 'nordvik-settings';
const DEFAULTS: Settings = { music: 0.55, sfx: 0.9, ambient: 0.7, camSens: 1, stickScale: 1, btnScale: 1, vibrate: true, battery: false };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULTS };
}

export const settings: Settings = load();
const listeners: ((s: Settings) => void)[] = [];

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
  settings[k] = v;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
  applyCss();
  for (const f of listeners) f(settings);
}

export function onSettings(f: (s: Settings) => void) {
  listeners.push(f);
  f(settings);
}

/** Control sizes are CSS variables on the page. */
export function applyCss() {
  const r = document.documentElement.style;
  r.setProperty('--stick-k', String(settings.stickScale));
  r.setProperty('--btn-k', String(settings.btnScale));
}

/** A short buzz on phones that can (and when the player wants it). */
export function buzz(ms: number | number[]) {
  if (!settings.vibrate) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}

// Game sounds. The recorded effects made for this game (tools/sfx) ship as one
// JSON pack of mp3 clips that loads after the first tap; until it has loaded,
// or if it can't, a tiny WebAudio synth stands in. Sounds go through three
// volume buses (effects, music, ambience) set in the settings. Sounds of the
// world (not the screens' clicks and chimes) ring out in caves (setCaveEcho).
// The music tracks stream through one audio element into the music bus
// (musicPlayer), made on a tap so phones let it play later.

import { onSettings, settings } from './settings';

let ctx: AudioContext | null = null;
let buses: { master: GainNode; sfx: GainNode; music: GainNode; ambient: GainNode } | null = null;
/** sounds of the world: into the effects bus, and through the cave echo while it's on */
let world: GainNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem('nordvik-muted') === '1';
} catch {
  /* ignore */
}

export function setMuted(m: boolean) {
  muted = m;
  applyVolumes();
  try {
    localStorage.setItem('nordvik-muted', m ? '1' : '0');
  } catch {
    /* ignore */
  }
}
export function isMuted() {
  return muted;
}

export function unlockAudio() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    } catch {
      ctx = null;
    }
  }
  if (ctx && !buses) {
    const mk = () => ctx!.createGain();
    buses = { master: mk(), sfx: mk(), music: mk(), ambient: mk() };
    buses.master.connect(ctx.destination);
    for (const b of [buses.sfx, buses.music, buses.ambient]) b.connect(buses.master);
    world = mk();
    world.connect(buses.sfx);
    applyVolumes();
    loadPack(ctx);
  }
  if (ctx && buses && !player) makePlayer(ctx);
  if (ctx?.state === 'suspended') void ctx.resume();
}

function applyVolumes() {
  if (!buses) return;
  buses.master.gain.value = muted ? 0 : 1;
  buses.sfx.gain.value = settings.sfx;
  buses.music.gain.value = settings.music;
  buses.ambient.gain.value = settings.ambient;
}
onSettings(() => applyVolumes());

/** The audio context and a bus to play into (null until the first tap unlocks sound). */
export function audio(bus: 'sfx' | 'music' | 'ambient'): { ctx: AudioContext; out: GainNode } | null {
  if (!ctx || !buses) return null;
  return { ctx, out: buses[bus] };
}

// ---------------------------------------------------------------- recorded clips

const clips = new Map<string, AudioBuffer>();
let packLoad: Promise<void> | null = null;
/** clips playing now (a cap keeps a burst of gunfire from piling up) */
let voices = 0;
const lastStart = new Map<string, number>();
/** the last clips played, newest last (for debugging: window.__nordvik.sounds.played) */
export const playedLog: string[] = [];

/** How loud each clip sits in the mix, set so each kind of sound comes out about as loud as it
 *  should on a phone speaker (the clips differ in how much of them is deep sound a phone can't play).
 *  A calm, quiet mix: footsteps and handling barely there, fishing a little clearer, and guns,
 *  explosions and animal calls kept well under real life. */
const LEVEL: Record<string, number> = {
  gun_pistol: 0.49, gun_smg: 0.47, gun_rifle: 0.54, gun_shotgun: 0.6, gun_mg: 0.52, gun_sniper: 0.62, crossbow: 0.25,
  explosion: 0.56, hit: 0.41, swing: 0.53, throw: 0.63, ricochet: 0.2, chainsaw: 0.5,
  axe: 0.37, pickaxe: 0.65, tree_fall: 0.57, rock_break: 0.52, dig: 0.3,
  fish_cast: 0.41, fish_plop: 0.47, fish_bite: 0.41, fish_reel: 0.31, fish_drag: 0.2, fish_tension: 0.17, fish_catch: 0.31, fish_escape: 0.3, fish_snap: 0.35,
  jump: 0.15, land: 0.26, water_in: 0.38, boat_board: 0.34, oar: 0.25, mount: 0.22,
  step_grass: 0.17, step_leaves: 0.17, step_dirt: 0.28, step_sand: 0.15, step_snow: 0.19, step_wood: 0.32, step_stone: 0.16, step_water: 0.19, step_swim: 0.28,
  fall_person: 0.32, fall_animal: 0.32, ghost_wail: 0.2, ghost_vanish: 0.2,
  place: 0.34, chest: 0.5, door: 0.25, struct_hit: 0.7, struct_break: 0.3, plant: 0.25, equip: 0.6, drop: 0.39,
  eat: 0.27, sizzle: 0.2, pickup: 0.42, coin: 0.47, done: 0.59, ach: 0.77, ui_click: 0.42, ui_bad: 0.39,
  travel: 0.4, fly: 0.4, respawn: 0.4, airdrop: 0.5, heli: 0.59, gen_start: 0.25, gen_loop: 0.22,
  an_bear: 0.4, an_boar: 0.35, an_wolf: 0.35, an_lynx: 0.3, an_deer: 0.3, an_goat: 0.3, an_duck: 0.3, an_seal: 0.3,
  an_hare: 0.25, an_grouse: 0.28, an_peacock: 0.28, an_fox: 0.28,
  frog: 0.22,
};
/** Sounds of the game's screens rather than of the world (clicks, notices): they never echo. */
const SCREEN = /^(ui_|done$|ach$|coin$)/;
/** The synth's old names for the sounds the clips replace. */
const ALIAS: Record<string, string> = {
  shot: 'gun_rifle', rifle: 'gun_rifle', pistol: 'gun_pistol', smg: 'gun_smg', shotgun: 'gun_shotgun', mg: 'gun_mg', sniper: 'gun_sniper', bow: 'crossbow',
  chop: 'axe', mine: 'pickaxe', saw: 'chainsaw', boom: 'explosion', cast: 'fish_cast', snap: 'fish_snap', bite: 'fish_bite', splash: 'fish_catch',
  ding: 'done', pick: 'pickup', click: 'ui_click', bad: 'ui_bad',
};
/** Sounds that come over and over get a slightly different pitch each time. */
const VARY = /^(gun_|step_|axe|pickaxe|hit|swing|struct_hit|ricochet|oar|dig|an_)/;

function loadPack(c: AudioContext) {
  packLoad ??= (async () => {
    try {
      const res = await fetch('assets/sfx/pack.json');
      if (!res.ok) return;
      const pack = (await res.json()) as { clips?: Record<string, string> };
      await Promise.all(
        Object.entries(pack.clips ?? {}).map(async ([name, b64]) => {
          try {
            clips.set(name, await decode(c, b64));
          } catch {
            /* that clip keeps its synth stand-in */
          }
        }),
      );
    } catch {
      /* no pack: the synth plays everything */
    }
  })();
}

function decode(c: AudioContext, b64: string): Promise<AudioBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // the callback form works on older Safari too; newer browsers also return a promise
  return new Promise((ok, fail) => {
    const p = c.decodeAudioData(bytes.buffer, ok, fail) as Promise<AudioBuffer> | undefined;
    p?.catch?.(() => undefined);
  });
}

/** Is this recorded clip loaded? */
export function hasClip(name: string): boolean {
  return clips.has(name);
}

/** Every clip name in the pack (for the sound check page). */
export function clipNames(): string[] {
  return [...clips.keys()].sort();
}

/** Play a recorded clip. False if it isn't loaded (yet), so the caller can fall back. */
export function playClip(name: string, vol = 1, o: { rate?: number; delay?: number; bus?: 'sfx' | 'ambient' } = {}): boolean {
  const buf = clips.get(name);
  if (!ctx || !buses || !buf) return false;
  // paused (another app took the sound, the tab is hidden): nothing to pile up and burst out later
  if (muted || vol <= 0.01 || ctx.state !== 'running') return true;
  const now = ctx.currentTime;
  // two events at once play one sound; and only so many at a time
  if (now - (lastStart.get(name) ?? -1) < 0.03 || voices >= 24) return true;
  lastStart.set(name, now);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const base = name.replace(/_\d$/, '');
  src.playbackRate.value = o.rate ?? (VARY.test(name) ? 0.94 + Math.random() * 0.12 : 1);
  const g = ctx.createGain();
  g.gain.value = Math.min(1.5, vol * (LEVEL[name] ?? LEVEL[base] ?? 0.35));
  src.connect(g).connect(o.bus === 'ambient' ? buses.ambient : SCREEN.test(name) || !world ? buses.sfx : world);
  voices++;
  src.onended = () => {
    voices--;
    src.disconnect();
    g.disconnect();
  };
  src.start(now + (o.delay ?? 0));
  playedLog.push(name);
  if (playedLog.length > 60) playedLog.shift();
  return true;
}

/** Where a looping clip really starts and ends (an mp3 decoder may pad the ends with silence). */
const bounds = new WeakMap<AudioBuffer, [number, number]>();
function loopBounds(buf: AudioBuffer): [number, number] {
  let r = bounds.get(buf);
  if (!r) {
    const d = buf.getChannelData(0);
    const lim = Math.min(d.length >> 2, 8192);
    let a = 0;
    while (a < lim && Math.abs(d[a]) < 1e-3) a++;
    let b = d.length - 1;
    while (b > d.length - 1 - lim && Math.abs(d[b]) < 1e-3) b--;
    r = [a / buf.sampleRate, (b + 1) / buf.sampleRate];
    bounds.set(buf, r);
  }
  return r;
}

export interface ClipLoop {
  /** set the loop's volume (0..1 before the clip's mix level), easing over `ease` seconds */
  vol(v: number, ease?: number): void;
  stop(): void;
}

/** A recorded clip playing round and round (engines, ambience). Null if it isn't loaded (yet). */
export function startLoop(name: string, bus: 'sfx' | 'ambient' = 'sfx', rate = 1): ClipLoop | null {
  const buf = clips.get(name);
  if (!ctx || !buses || !buf) return null;
  const c = ctx;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const [a, b] = loopBounds(buf);
  src.loopStart = a;
  src.loopEnd = b;
  src.playbackRate.value = rate;
  const g = c.createGain();
  g.gain.value = 0;
  src.connect(g).connect(bus === 'sfx' && world ? world : buses[bus]);
  // start somewhere in the loop so two of the same don't line up
  src.start(c.currentTime, a + Math.random() * (b - a));
  const level = LEVEL[name] ?? 1;
  let stopped = false;
  playedLog.push('loop:' + name);
  if (playedLog.length > 60) playedLog.shift();
  return {
    vol(v: number, ease = 0.3) {
      if (!stopped) g.gain.setTargetAtTime(Math.max(0, v) * level, c.currentTime, ease);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      g.gain.setTargetAtTime(0, c.currentTime, 0.06);
      src.stop(c.currentTime + 0.3);
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
    },
  };
}

// ---------------------------------------------------------------- the cave echo

/** How strong the echo is: each side of its impulse has unit energy, which leaves a walk with a
 *  pickaxe ringing out about 7 dB under the sound itself (the pick on the listening page). */
const ECHO_WET = 0.19;
let echo: { conv: ConvolverNode; wet: GainNode; on: boolean; fed: boolean } | null = null;

/** A cave's echo: noise dying away over 1.5 s (by 60 dB), its top rolled off above 2 kHz, a
 *  little different in each ear; 12 ms before it starts. */
function caveImpulse(c: BaseAudioContext): AudioBuffer {
  const sec = 1.5;
  const sr = c.sampleRate;
  const n = Math.floor(sr * sec);
  const pre = Math.floor(sr * 0.012);
  const buf = c.createBuffer(2, n, sr);
  const a = 1 - Math.exp((-2 * Math.PI * 2000) / sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y1 = 0;
    let y2 = 0;
    let e = 0;
    for (let i = 0; i < n; i++) {
      const x = i < pre ? 0 : (Math.random() * 2 - 1) * Math.exp((-6.9 * i) / n);
      // two gentle low-pass steps: the echo is darker than the sound
      y1 += a * (x - y1);
      y2 += a * (y1 - y2);
      d[i] = y2;
      e += y2 * y2;
    }
    const k = 1 / Math.sqrt(e || 1);
    for (let i = 0; i < n; i++) d[i] *= k;
  }
  return buf;
}

/** Underground every sound of the world rings out (a big cave's echo); outside it stops, and
 *  once its tail has died away nothing feeds it (an echo costs a phone some work). */
export function setCaveEcho(on: boolean) {
  if (!ctx || !buses || !world) return;
  const c = ctx;
  const w = world;
  if (on) {
    if (echo?.on) return;
    if (!echo) {
      try {
        const conv = c.createConvolver();
        conv.normalize = false;
        conv.buffer = caveImpulse(c);
        const wet = c.createGain();
        wet.gain.value = 0;
        conv.connect(wet).connect(buses.sfx);
        echo = { conv, wet, on: false, fed: false };
      } catch {
        return;
      }
    }
    if (!echo.fed) w.connect(echo.conv);
    echo.fed = true;
    echo.on = true;
    echo.wet.gain.setTargetAtTime(ECHO_WET, c.currentTime, 0.3);
  } else if (echo?.on) {
    const e = echo;
    e.on = false;
    e.wet.gain.setTargetAtTime(0, c.currentTime, 0.4);
    setTimeout(() => {
      if (e.on || !e.fed) return;
      e.fed = false;
      try {
        w.disconnect(e.conv);
      } catch {
        /* already apart */
      }
    }, 3000);
  }
}

// ---------------------------------------------------------------- music tracks

/** A moment of silence: played on a tap to unlock the music player for later. */
const SILENCE = 'assets/music/silence.mp3';
let player: { el: HTMLAudioElement; gain: GainNode } | null = null;

/** One audio element streaming a track at a time into the music bus (a whole track decoded at
 *  once would take a phone too much memory). Made, and played for a moment silently, on a tap,
 *  so a phone lets it start a track later without one. */
function makePlayer(c: AudioContext) {
  if (player || !buses || typeof Audio === 'undefined') return;
  try {
    const el = new Audio();
    el.preload = 'none';
    const gain = c.createGain();
    gain.gain.value = 0;
    c.createMediaElementSource(el).connect(gain).connect(buses.music);
    el.src = SILENCE;
    el.play().then(
      () => {
        if (el.src.endsWith(SILENCE)) el.pause();
      },
      () => undefined,
    );
    player = { el, gain };
  } catch {
    player = null;
  }
}

/** The music player: null until a tap has unlocked sound, or where the browser can't stream into the mix. */
export function musicPlayer(): { el: HTMLAudioElement; gain: GainNode } | null {
  return player;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0) {
  if (!ctx || muted || vol <= 0.01) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol * 0.25, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(buses?.sfx ?? ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

function noise(dur: number, vol: number, hp = 800) {
  if (!ctx || muted || vol <= 0.01) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = vol * 0.3;
  src.connect(f).connect(g).connect(buses?.sfx ?? ctx.destination);
  src.start();
}

/** Play a sound by name: the recorded clip if it's loaded (old synth names work too), else the synth. */
export function sfx(name: string, vol = 1) {
  if (playClip(ALIAS[name] ?? name, vol)) return;
  switch (name) {
    case 'shot':
    case 'rifle': noise(0.12, vol, 400); tone(140, 0.08, 'square', vol * 0.6, -80); break;
    case 'pistol': noise(0.07, vol * 0.8, 1000); tone(240, 0.05, 'square', vol * 0.45, -140); break;
    case 'smg': noise(0.06, vol * 0.7, 1300); tone(280, 0.04, 'square', vol * 0.35, -120); break;
    case 'shotgun': noise(0.3, vol * 1.25, 140); tone(85, 0.2, 'sawtooth', vol * 0.7, -45); break;
    case 'mg': noise(0.1, vol * 1.05, 260); tone(110, 0.08, 'square', vol * 0.65, -55); break;
    case 'sniper': noise(0.32, vol * 1.3, 110); tone(65, 0.32, 'sine', vol, -28); setTimeout(() => noise(0.45, vol * 0.3, 260), 190); break;
    case 'bow': tone(500, 0.08, 'triangle', vol * 0.5, -300); break;
    case 'hit': tone(220, 0.08, 'square', vol * 0.5, -120); break;
    case 'chop': noise(0.06, vol * 0.8, 1500); tone(180, 0.05, 'triangle', vol * 0.4); break;
    case 'mine': tone(900, 0.06, 'square', vol * 0.4, -400); break;
    case 'swing': noise(0.08, vol * 0.4, 3000); break;
    case 'saw': noise(0.15, vol * 0.5, 600); tone(110, 0.15, 'sawtooth', vol * 0.25); break;
    case 'boom': noise(0.5, vol * 1.2, 80); tone(60, 0.4, 'sine', vol, -30); break;
    case 'cast': tone(700, 0.15, 'sine', vol * 0.4, -500); break;
    case 'snap': tone(1400, 0.12, 'triangle', vol * 0.5, -1100); noise(0.08, vol * 0.4, 2500); break;
    case 'bite': tone(880, 0.08, 'square', 0.6); setTimeout(() => tone(1100, 0.1, 'square', 0.6), 90); break;
    case 'splash': noise(0.25, vol * 0.6, 1200); break;
    case 'coin': tone(988, 0.07, 'square', 0.35); setTimeout(() => tone(1319, 0.12, 'square', 0.35), 70); break;
    case 'ding': tone(1046, 0.18, 'triangle', 0.5); setTimeout(() => tone(1568, 0.22, 'triangle', 0.4), 90); break;
    case 'eat': noise(0.05, vol * 0.4, 2000); setTimeout(() => noise(0.05, vol * 0.4, 2000), 120); break;
    case 'pick': tone(660, 0.06, 'triangle', vol * 0.4, 200); break;
    case 'click': tone(600, 0.03, 'square', 0.15); break;
    case 'bad': tone(200, 0.15, 'sawtooth', 0.25, -60); break;
    case 'ach': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.15, 'triangle', 0.45), i * 90)); break;
  }
}

// Tiny WebAudio synth for game sounds (no audio files needed).

let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem('nordvik-muted') === '1';
} catch {
  /* ignore */
}

export function setMuted(m: boolean) {
  muted = m;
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
  if (ctx?.state === 'suspended') void ctx.resume();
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
  o.connect(g).connect(ctx.destination);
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
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}

export function sfx(name: string, vol = 1) {
  switch (name) {
    case 'shot': noise(0.12, vol, 400); tone(140, 0.08, 'square', vol * 0.6, -80); break;
    case 'bow': tone(500, 0.08, 'triangle', vol * 0.5, -300); break;
    case 'hit': tone(220, 0.08, 'square', vol * 0.5, -120); break;
    case 'chop': noise(0.06, vol * 0.8, 1500); tone(180, 0.05, 'triangle', vol * 0.4); break;
    case 'mine': tone(900, 0.06, 'square', vol * 0.4, -400); break;
    case 'swing': noise(0.08, vol * 0.4, 3000); break;
    case 'saw': noise(0.15, vol * 0.5, 600); tone(110, 0.15, 'sawtooth', vol * 0.25); break;
    case 'boom': noise(0.5, vol * 1.2, 80); tone(60, 0.4, 'sine', vol, -30); break;
    case 'cast': tone(700, 0.15, 'sine', vol * 0.4, -500); break;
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

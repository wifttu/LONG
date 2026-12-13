// Background music, the sound of the place, and footsteps. Music plays into
// the music bus, the rest into the ambience bus, so the settings' sliders
// control them.
//
// Music: by day and by night, free (CC0) recorded tracks take turns, streamed
// one at a time (public/assets/music, credits in tools/music/SOURCES.md), and a
// track of its own in caves. Wherever the tracks can't play, a slow generative
// tune made on the fly — a soft pad on a four-chord loop, a little bell melody
// wandering over a pentatonic scale, and a bass note per bar; low drones and
// dripping plucks in caves.
//
// Ambience: waves near the shore, wind (stronger on the cold island and in
// snow), birds by day and crickets at night, rain, drips in caves, a fire
// burning near a campfire or fireplace, and frogs in the swamp — the recorded
// loops once they've loaded, filtered noise and chirps until then.
// Footsteps are recorded steps for each ground (synth stand-ins until loaded).

import { audio, hasClip, musicPlayer, playClip, setCaveEcho, startLoop, type ClipLoop } from './sound';
import { settings } from './settings';

export interface Place {
  /** 0 night .. 1 day */
  day: number;
  cave: boolean;
  indoors: boolean;
  cold: boolean;
  /** 0..1: how close the sea or a lake is */
  water: number;
  /** 0..1 rain (or snow) falling where I am */
  rain: number;
  snow: boolean;
  /** 0..1: how close a burning fire is (a campfire, or the fireplace in my room) */
  fire: number;
  /** on the swamp island */
  swamp: boolean;
}

type Mood = 'day' | 'night' | 'cave';

// scales as semitones above the root; chords as scale steps
const SCALES: Record<Mood, number[]> = {
  day: [0, 2, 4, 7, 9, 12, 14, 16],
  night: [0, 3, 5, 7, 10, 12, 15, 17],
  cave: [0, 3, 5, 7, 10, 12],
};
const ROOT: Record<Mood, number> = { day: 60, night: 57, cave: 45 };
// chord roots in semitones from ROOT, four bars
const CHORDS: Record<Mood, number[][]> = {
  day: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
  night: [[0, 3, 7], [-4, 0, 3], [-9, -5, -2], [-5, -2, 2]],
  cave: [[0, 7], [0, 7], [-2, 5], [0, 7]],
};
const TEMPO: Record<Mood, number> = { day: 76, night: 58, cave: 48 };

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

class Music {
  private mood: Mood | null = null;
  private bar = 0;
  private beat = 0;
  private next = 0;
  private melodyStep = 3;
  private out: GainNode | null = null;
  private echo: DelayNode | null = null;

  constructor(private ctx: AudioContext, bus: GainNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.22;
    // a soft echo for the bells
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    delay.connect(lp).connect(fb).connect(delay);
    lp.connect(this.out);
    this.echo = delay;
    this.out.connect(bus);
  }

  private note(freq: number, t: number, dur: number, type: OscillatorType, vol: number, attack = 0.01, toEcho = false) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    if (toEcho && this.echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Schedule what falls in the next moments (called often while it plays). */
  tick(mood: Mood) {
    const ctx = this.ctx;
    // back after the tracks played a while: carry on from now, not from where it stopped
    if (this.next < ctx.currentTime - 1) this.next = ctx.currentTime + 0.3;
    if (mood !== this.mood) {
      this.mood = mood;
      this.bar = 0;
      this.beat = 0;
      this.next = Math.max(this.next, ctx.currentTime + 0.3);
    }
    const spb = 60 / TEMPO[mood];
    while (this.next < ctx.currentTime + 0.25) {
      const t = this.next;
      const chord = CHORDS[mood][this.bar % 4];
      const root = ROOT[mood];
      if (this.beat === 0) {
        // pad and bass at the start of each bar
        for (const n of chord) {
          this.note(hz(root + n), t, spb * 4.2, 'triangle', mood === 'cave' ? 0.05 : 0.035, spb * 1.2);
          this.note(hz(root + n) * 1.003, t, spb * 4.2, 'sine', 0.03, spb * 1.4);
        }
        this.note(hz(root + chord[0] - 12), t, spb * 3.5, 'sine', mood === 'cave' ? 0.09 : 0.07, 0.05);
      }
      // the bell melody: a gentle random walk, with rests (sparser at night and in caves)
      const play = Math.random() < (mood === 'day' ? 0.62 : mood === 'night' ? 0.4 : 0.22);
      if (play) {
        const sc = SCALES[mood];
        this.melodyStep = Math.max(0, Math.min(sc.length - 1, this.melodyStep + Math.round((Math.random() - 0.5) * 3)));
        const midi = root + 12 + sc[this.melodyStep] + (mood === 'cave' ? -12 : 0);
        this.note(hz(midi), t, spb * (mood === 'day' ? 1.6 : 2.4), 'sine', 0.05, 0.008, true);
        this.note(hz(midi) * 2, t, spb * 0.8, 'sine', 0.012, 0.008);
      }
      this.beat = (this.beat + 1) % 4;
      if (this.beat === 0) this.bar++;
      this.next += spb;
    }
  }
}

/** The recorded tracks for day and night, taking turns, and the cave's (all made the same loudness). */
const TRACKS: Record<Mood, string[]> = {
  day: ['town', 'meadow', 'cider'],
  night: ['november', 'lost_meadows'],
  cave: ['cave'],
};
/** How loud they play: a little over the generated tune they replace, still soft under the game. */
const TRACK_VOL = 0.08;

/**
 * The day, night and cave tracks, streamed one at a time through the music player: each mood's
 * tracks in a shuffled turn (never the same one twice running), a few seconds' quiet between them.
 * When the time of day turns, or I go underground or come back up, the track fades out. If they
 * can't be played at all (`failed`), the generated tune plays instead.
 */
class Tracks {
  failed = false;
  /** what plays now ('' none), for which mood, and when its fade-out ends (ctx seconds) */
  private name = '';
  private mood: Mood | null = null;
  private stopAt = 0;
  /** the earliest the next track may start (ctx seconds) */
  private next = 0;
  private turn: Record<Mood, string[]> = { day: [], night: [], cave: [] };
  private last = '';
  /** paused while the game is out of sight */
  private hidden = false;
  /** tracks that wouldn't load or play (a few in a row and the generated tune takes over) */
  private errors = 0;

  constructor(private ctx: AudioContext, private p: { el: HTMLAudioElement; gain: GainNode }) {
    p.el.addEventListener('ended', () => {
      if (!this.name) return;
      this.name = '';
      this.errors = 0;
      this.next = this.ctx.currentTime + 6 + Math.random() * 6;
    });
    // a track that won't load or play: another in a while; if none will, the generated tune
    p.el.addEventListener('error', () => {
      if (!this.name) return;
      this.name = '';
      if (++this.errors >= 3) this.failed = true;
      this.next = this.ctx.currentTime + 20;
    });
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      if (document.hidden) p.el.pause();
      else if (this.name) void p.el.play().catch(() => undefined);
    });
  }

  private pick(mood: Mood): string {
    if (!this.turn[mood].length) {
      const all = TRACKS[mood].slice();
      for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [all[i], all[j]] = [all[j], all[i]];
      }
      if (all.length > 1 && all[0] === this.last) all.push(all.shift()!);
      this.turn[mood] = all;
    }
    return this.turn[mood].shift()!;
  }

  /** Called often: `want` is the mood to play (null: none, e.g. with the music turned off). */
  update(want: Mood | null) {
    const now = this.ctx.currentTime;
    const g = this.p.gain.gain;
    if (this.name) {
      if (want === this.mood) {
        // back before the fade-out ended: up again
        if (this.stopAt) g.setTargetAtTime(TRACK_VOL, now, 0.6);
        this.stopAt = 0;
        return;
      }
      // the time of day turned, or I went underground or came back up: fade out, then stop
      if (!this.stopAt) {
        this.stopAt = now + 3;
        g.setTargetAtTime(0, now, 0.8);
      } else if (now >= this.stopAt) {
        this.p.el.pause();
        this.name = '';
        this.stopAt = 0;
        this.next = now + 1.5;
      }
      return;
    }
    if (!want || this.hidden || now < this.next) return;
    const name = this.pick(want);
    this.last = name;
    this.name = name;
    this.mood = want;
    this.stopAt = 0;
    const el = this.p.el;
    el.src = `assets/music/${name}.mp3`;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0, now);
    g.setTargetAtTime(TRACK_VOL, now + 0.1, 0.6);
    el.play().catch(() => {
      // not allowed to start yet (no tap since): try again in a while
      if (this.name !== name) return;
      this.name = '';
      this.next = this.ctx.currentTime + 5;
    });
  }
}

/** A looping noise source through a filter and its own gain. */
function noiseLoop(ctx: AudioContext, out: AudioNode, type: BiquadFilterType, freq: number, q = 0.7) {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  // pinkish noise
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099;
    b1 = 0.963 * b1 + white * 0.2965;
    b2 = 0.57 * b2 + white * 1.0526;
    d[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = 0;
  src.connect(f).connect(g).connect(out);
  src.start();
  return { f, g };
}

/** The recorded ambience loops and how loud each plays for the same setting as its noise stand-in
 *  (kept soft, in the background under the game sounds; the cave is mostly quiet between drips).
 *  The fire has no stand-in. */
const AMB_LOOPS = { wind: ['amb_wind', 0.45], waves: ['amb_waves', 1.3], rain: ['amb_rain', 1.4], rumble: ['amb_cave', 1.2], birds: ['amb_birds', 0.43], night: ['amb_night', 0.5], fire: ['amb_fire', 1] } as const;
/** Rain on the ground, and on the roof from inside (quieter than it used to be, both). */
const RAIN_OUT = 0.18;
const RAIN_IN = 0.045;
/** A fire right beside me (it fades out over ten tiles): quieter than a footstep. */
const FIRE_VOL = 0.1;
type AmbKey = keyof typeof AMB_LOOPS;

class Ambience {
  private wind;
  private waves;
  private rain;
  private rumble;
  private nextChirp = 0;
  private nextDrip = 0;
  private nextFrog = 0;
  private lastFrog = 0;
  /** the recorded loops, started once the sound pack has loaded */
  private rec: Partial<Record<AmbKey, ClipLoop>> | null = null;

  constructor(private ctx: AudioContext, private out: GainNode) {
    this.wind = noiseLoop(ctx, out, 'bandpass', 500, 0.6);
    this.waves = noiseLoop(ctx, out, 'lowpass', 420);
    this.rain = noiseLoop(ctx, out, 'highpass', 1400);
    this.rumble = noiseLoop(ctx, out, 'lowpass', 120);
  }

  private set(g: GainNode, v: number) {
    g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.8);
  }

  /** A channel's level: the recorded loop if there is one (its noise stand-in goes quiet), else the noise. */
  private level(key: AmbKey, v: number, noise?: GainNode) {
    const r = this.rec?.[key];
    if (r) {
      r.vol(v * AMB_LOOPS[key][1], 0.8);
      if (noise) this.set(noise, 0);
    } else if (noise) this.set(noise, v);
  }

  private chirp(t: number, f0: number, f1: number, dur: number, vol: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  update(pl: Place) {
    const now = this.ctx.currentTime;
    const t = now;
    const inside = pl.indoors;
    // once the sound pack is in, start the recorded loops (silent until their level comes up)
    if (!this.rec && hasClip('amb_wind')) {
      this.rec = {};
      for (const k of Object.keys(AMB_LOOPS) as AmbKey[]) this.rec[k] = startLoop(AMB_LOOPS[k][0], 'ambient') ?? undefined;
    }
    const swell = 0.6 + 0.4 * Math.sin(t * 0.9) * Math.sin(t * 0.37);
    // wind: always a little outdoors, more on the cold island and in snow; a swirl in its pitch
    const wind = inside ? 0.02 : pl.cave ? 0.05 : (pl.cold ? 0.32 : 0.12) + (pl.snow ? 0.15 : 0);
    this.level('wind', wind * (0.7 + 0.3 * swell), this.wind.g);
    this.wind.f.frequency.setTargetAtTime(380 + 260 * swell, now, 1.5);
    // waves rise and fall near water (the recording already rises and falls)
    const waves = inside || pl.cave ? 0 : pl.water * (0.28 + 0.22 * Math.max(0, Math.sin(t * 1.05)));
    this.level('waves', this.rec?.waves ? (inside || pl.cave ? 0 : pl.water * 0.39) : waves, this.waves.g);
    // rain (not snow) on the roof or the ground
    this.level('rain', pl.snow ? 0 : pl.rain * (inside ? RAIN_IN : RAIN_OUT), this.rain.g);
    // a fire burning nearby: a campfire, or the fireplace in my room
    this.level('fire', pl.fire * FIRE_VOL);
    // frogs in the swamp, day and night: a call every second or so, some near, some further off
    if (pl.swamp && !inside && !pl.cave && hasClip('frog_1') && now > this.nextFrog) {
      let k = 1 + Math.floor(Math.random() * 7);
      if (k === this.lastFrog) k = (k % 7) + 1;
      this.lastFrog = k;
      const far = Math.random() < 0.4;
      playClip(`frog_${k}`, (far ? 0.35 : 1) * (0.8 + Math.random() * 0.2), { rate: 0.92 + Math.random() * 0.16, bus: 'ambient' });
      this.nextFrog = now + 0.5 + Math.random();
    }
    // underground: a low hum (the recording: drips and a cave's hush)
    this.level('rumble', pl.cave ? 0.22 : 0, this.rumble.g);
    // birds by day, crickets at night (outdoors, not in the rain, not on the cold island)
    const open = !inside && !pl.cave && pl.rain < 0.3 && !pl.cold;
    this.level('birds', open && pl.day > 0.5 ? 0.22 : 0);
    this.level('night', open && pl.day < 0.3 ? 0.2 : 0);
    if (this.rec) return;
    if (!inside && !pl.cave && pl.rain < 0.3 && now > this.nextChirp) {
      if (pl.day > 0.5 && !pl.cold) {
        const f = 2200 + Math.random() * 1600;
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.chirp(now + i * 0.13, f, f * (1.2 + Math.random() * 0.3), 0.09, 0.025);
        this.nextChirp = now + 1.8 + Math.random() * 4.5;
      } else if (pl.day < 0.3 && !pl.cold) {
        for (let i = 0; i < 3; i++) this.chirp(now + i * 0.07, 4300, 4200, 0.04, 0.012);
        this.nextChirp = now + 0.6 + Math.random() * 1.4;
      } else this.nextChirp = now + 2;
    }
    // drips in caves: a plink and its echo
    if (pl.cave && now > this.nextDrip) {
      const f = 900 + Math.random() * 900;
      this.chirp(now, f, f * 0.55, 0.12, 0.05);
      this.chirp(now + 0.28, f, f * 0.55, 0.12, 0.015);
      this.nextDrip = now + 1.2 + Math.random() * 3.5;
    }
  }
}

let music: Music | null = null;
let tracks: Tracks | null = null;
let amb: Ambience | null = null;

/** Called every frame or so with where I am. Starts once sound is unlocked. */
export function updateSoundscape(pl: Place) {
  const m = audio('music');
  const a = audio('ambient');
  if (!m || !a) return;
  music ??= new Music(m.ctx, m.out);
  amb ??= new Ambience(a.ctx, a.out);
  const p = musicPlayer();
  if (p && !tracks) tracks = new Tracks(m.ctx, p);
  const mood: Mood = pl.cave ? 'cave' : pl.day < 0.35 ? 'night' : 'day';
  const recorded = !!tracks && !tracks.failed;
  // the tracks by day, by night and underground (none streamed with the music turned off); the
  // generated tune only if they can't play
  tracks?.update(recorded && settings.music > 0.01 ? mood : null);
  if (!recorded) music.tick(mood);
  setCaveEcho(pl.cave);
  amb.update(pl);
}

let lastStep = '';

/** A footstep on the given ground ('grass', 'leaves', 'dirt', 'sand', 'snow', 'wood', 'stone', 'water'), or 'swim': an arm stroke. */
export function footstep(ground: string, vol = 1) {
  if (ground === 'swim' && !hasClip('step_swim_1')) ground = 'water'; // no strokes recorded: a splashy step
  if (ground === 'leaves' && !hasClip('step_leaves_1')) ground = 'grass';
  // a recorded step for that ground, not the same one twice in a row, each a touch louder or softer
  const steps = [1, 2, 3, 4, 5, 6].map((i) => `step_${ground}_${i}`).filter((n) => hasClip(n));
  if (steps.length) {
    const pick = steps.filter((n) => n !== lastStep);
    lastStep = (pick.length ? pick : steps)[Math.floor(Math.random() * (pick.length || steps.length))];
    playClip(lastStep, vol * (0.85 + Math.random() * 0.15));
    return;
  }
  const a = audio('sfx');
  if (!a) return;
  const { ctx, out } = a;
  const t = ctx.currentTime;
  const dur = ground === 'dirt' ? 0.1 : 0.08;
  const len = Math.floor(ctx.sampleRate * dur);
  const atk = Math.floor(ctx.sampleRate * 0.004); // a few ms fade in: no click at the start
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const fall = ground === 'snow' ? 1.2 : ground === 'dirt' ? 2 : 2.6;
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, fall) * Math.min(1, i / atk);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  // dirt: a soft, low, muffled pat; stone: a short dull tap rather than a hiss
  const set = { grass: ['lowpass', 900, 0.1], dirt: ['lowpass', 420, 0.13], sand: ['bandpass', 1800, 0.08], snow: ['highpass', 2400, 0.12], wood: ['bandpass', 500, 0.16], stone: ['bandpass', 750, 0.06], water: ['bandpass', 1200, 0.12] }[ground] ?? ['lowpass', 600, 0.08];
  f.type = set[0] as BiquadFilterType;
  f.frequency.value = (set[1] as number) * (0.9 + Math.random() * 0.2);
  if (ground === 'dirt' || ground === 'stone') f.Q.value = 0.5;
  g.gain.value = (set[2] as number) * vol;
  src.connect(f).connect(g).connect(out);
  src.start(t);
  if (ground === 'wood') {
    // a hollow knock on planks and floors
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.value = 160 + Math.random() * 30;
    og.gain.setValueAtTime(0.08 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(og).connect(out);
    o.start(t);
    o.stop(t + 0.08);
  }
}

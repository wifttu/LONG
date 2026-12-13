# Turn the sound takes into game-ready clips:
#  one-shots: cut to the part that matters, fade the edges, even out the loudness;
#  footsteps: single steps, a few takes per ground (older generated takes: one walking clip cut into steps);
#  loops: crossfade the end into the start so it repeats seamlessly.
# Every clip is also softened so it sits quietly in a calm, cozy mix: the harsh top is taken off,
# ringing tails are shortened, cracks and clicks are tamed, and small handling sounds are pitched a
# little higher and lighter (see GROUPS). How loud each clip plays is set in src/client/sound.ts (LEVEL).
# cc0/ holds takes cut from free CC0 recordings (gather.py, credits in SOURCES.md) and takes made from
# scratch in code (synth.py); a clip found there is made from it (FREE, STEP_FREE, FREE_LOOPS). raw/ holds
# the older generated takes (prompts in list.tsv), still used for the sounds no free take fit (ONE, LOOPS).
# Rebuild the game's pack:
#   python3 -I tools/sfx/process.py tools/sfx/cc0 tools/sfx/raw <out-dir>
#   python3 -I tools/sfx/pack.py <out-dir> public/assets/sfx/pack.json
import json, os, subprocess, sys
import numpy as np

SR = 44100
FREE_DIR, RAW, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)

# How each kind of sound is softened.
# lp: low-pass Hz (takes the harsh top off); shelf: (dB, Hz) treble cut above Hz;
# st: pitch shift in semitones; tight: (dB below the peak, ratio) - quieter parts are pushed down
# further, which shortens ringing tails and echoes; crest: how many dB the peak may stand above
# the loudest 50 ms (tames cracks and clicks).
GROUPS = {
    'gun':    dict(lp=4500, shelf=(-4, 2500), tight=(20, 3.0), crest=8),    # dull crack, short dry tail
    'blast':  dict(lp=3000, shelf=(-3, 1500), tight=(20, 2.5), crest=8),
    'heavy':  dict(lp=5000, shelf=(-4, 3000), tight=(22, 2.5), crest=9),    # trees, rocks, breaking, bodies, tools
    'animal': dict(lp=6000, shelf=(-3, 3500), tight=(22, 2.0), crest=10),   # no snarling hiss, shorter calls
    'small':  dict(lp=7000, shelf=(-4, 4000), st=2, tight=(24, 2.0), crest=9),  # handling: light, a little higher
    'fish':   dict(lp=6500, shelf=(-3, 4000), tight=(24, 2.0), crest=9),
    'ui':     dict(lp=8000, shelf=(-3, 5000), crest=9),
    'step':   dict(lp=6500, shelf=(-4, 3500), st=2, crest=8),
    'frog':   dict(lp=6000, crest=30),                                     # left as croaked: only the top taken off
}

# name: options. g=group above (any of its settings can be overridden here); cut=[t0, t1] seconds;
# peak=(pre, post) around the loudest moment; max=longest length; segs=[[t0,t1],...] joined with
# short crossfades; hp=high-pass Hz; rev=play backwards; decay=seconds - die away from the loudest
# moment on (a lingering splash becomes a short plop); verb=(seconds, dB) - a soft, dark tail of that
# length that much under the peak (a dry shot rings out like it does outdoors); fout=fade-out seconds;
# src=made from another clip's take (raw/<src>.mp3).
# Free recordings in cc0/ (already cut by gather.py, so mostly just how long and how soft):
FREE = {
    'fish_cast': {'g': 'fish', 'max': 0.5, 'hp': 200}, 'fish_plop': {'g': 'fish', 'max': 0.3, 'lp': 4000},
    'fish_bite': {'g': 'fish', 'max': 0.3}, 'fish_reel': {'g': 'small', 'max': 0.35, 'st': 3},
    'fish_drag': {'g': 'fish', 'max': 0.7, 'st': -2, 'lp': 4000}, 'fish_tension': {'g': 'fish', 'max': 0.32},
    'fish_catch': {'g': 'fish', 'max': 0.8}, 'fish_escape': {'g': 'fish', 'max': 0.7},
    'jump': {'g': 'small', 'max': 0.25}, 'land': {'g': 'small', 'max': 0.25, 'st': 0, 'lp': 3500},
    'water_in': {'g': 'fish', 'max': 0.8, 'lp': 4500, 'hp': 150}, 'boat_board': {'g': 'heavy', 'max': 0.6},
    'oar': {'g': 'fish', 'max': 0.7, 'lp': 3500}, 'mount': {'g': 'small', 'max': 0.5},
    'axe': {'g': 'heavy', 'max': 0.25}, 'pickaxe': {'g': 'heavy', 'max': 0.3, 'hp': 120},
    'dig': {'g': 'small', 'max': 0.42, 'st': 0, 'lp': 4000}, 'tree_fall': {'g': 'heavy', 'max': 1.25, 'hp': 80},
    'rock_break': {'g': 'heavy', 'max': 0.85}, 'struct_hit': {'g': 'heavy', 'max': 0.22, 'hp': 120}, 'struct_break': {'g': 'heavy', 'max': 0.75},
    'place': {'g': 'small', 'max': 0.3}, 'chest': {'g': 'small', 'max': 0.36, 'st': 0}, 'door': {'g': 'small', 'max': 0.9, 'st': 0},
    'gen_start': {'g': 'heavy', 'max': 1.6},
    # real shots: just the bang (their far echo comes a beat later, a separate puff), then a soft tail
    'gun_pistol': {'g': 'gun', 'max': 0.12, 'verb': (0.4, -14)}, 'gun_smg': {'g': 'gun', 'max': 0.1, 'verb': (0.3, -15)},
    'gun_rifle': {'g': 'gun', 'max': 0.12, 'verb': (0.5, -13)}, 'gun_mg': {'g': 'gun', 'max': 0.11, 'verb': (0.4, -14)},
    'gun_shotgun': {'g': 'gun', 'max': 0.14, 'verb': (0.6, -12)}, 'gun_sniper': {'g': 'gun', 'max': 0.14, 'verb': (0.9, -11)},
    'crossbow': {'g': 'small', 'max': 0.42, 'hp': 150, 'st': 0}, 'swing': {'g': 'small', 'max': 0.14, 'st': 0, 'hp': 200},
    'throw': {'g': 'small', 'max': 0.17, 'st': 0, 'hp': 200}, 'hit': {'g': 'heavy', 'max': 0.3}, 'explosion': {'g': 'blast', 'max': 1.2},
    'ghost_wail': {'g': 'animal', 'max': 1.35}, 'ghost_vanish': {'g': 'animal', 'rev': True, 'max': 0.6},
    'eat': {'g': 'small', 'max': 0.55, 'st': 0}, 'equip': {'g': 'small', 'max': 0.27}, 'drop': {'g': 'small', 'max': 0.35, 'st': 0},
    'pickup': {'g': 'small', 'max': 0.3}, 'coin': {'g': 'ui', 'max': 0.55, 'lp': 6000}, 'done': {'g': 'ui', 'max': 0.46},
    'ach': {'g': 'ui', 'max': 0.8}, 'ui_click': {'g': 'ui', 'max': 0.09}, 'ui_bad': {'g': 'ui', 'max': 0.57},
    'heli': {'g': 'heavy', 'max': 2.2},
    'travel': {'g': 'ui', 'lp': None, 'shelf': None},  # the ferry: already softened when gather.py mixed it
    'fall_person': {'g': 'ui', 'lp': None, 'shelf': None},  # '퐁' and a puff of smoke, made and softened in synth.py
    'an_bear': {'g': 'animal', 'max': 1.1, 'hp': 80}, 'an_boar': {'g': 'animal', 'max': 0.6, 'hp': 80},
    'an_wolf': {'g': 'animal', 'max': 0.8, 'hp': 80, 'st': -1},
    **{f'frog_{k}': {'g': 'frog', 'max': 1.2, 'hp': 120, 'fout': 0.08} for k in range(1, 8)},
}
# Older generated takes in raw/, for the sounds not in FREE.
ONE = {
    'fish_cast': {'g': 'fish', 'max': 0.7}, 'fish_plop': {'g': 'fish', 'peak': (0.03, 0.3), 'lp': 2500, 'shelf': (-3, 1200), 'decay': 0.07},
    'fish_bite': {'g': 'fish', 'max': 0.7}, 'fish_reel': {'g': 'fish', 'cut': [0.1, 0.45], 'lp': 3000, 'shelf': (-3, 1500)},
    'fish_drag': {'g': 'fish', 'cut': [0.5, 1.0]}, 'fish_tension': {'g': 'fish', 'max': 0.9},
    'fish_catch': {'g': 'fish', 'cut': [1.26, 2.0], 'max': 0.6}, 'fish_escape': {'g': 'fish', 'max': 0.9},
    'fish_snap': {'g': 'fish', 'cut': [0, 0.5], 'lp': 5000, 'max': 0.35},
    'jump': {'g': 'small', 'cut': [0, 0.35]}, 'land': {'g': 'small', 'cut': [0, 0.35]},
    'water_in': {'g': 'small', 'cut': [0, 0.75], 'max': 0.5, 'lp': 5000}, 'boat_board': {'g': 'heavy', 'cut': [0, 0.6]},
    'oar': {'g': 'small', 'cut': [0.55, 1.6]}, 'mount': {'g': 'animal', 'max': 0.8},
    'axe': {'g': 'heavy', 'cut': [0, 0.45]}, 'pickaxe': {'g': 'heavy', 'peak': (0.03, 0.3)},
    'tree_fall': {'g': 'heavy', 'cut': [0, 2.6], 'max': 1.8}, 'rock_break': {'g': 'heavy', 'cut': [0, 2.0], 'max': 1.1},
    'pickup': {'g': 'small', 'cut': [0.05, 0.45]},
    'ricochet': {'g': 'gun', 'peak': (0.04, 0.32), 'lp': 5000, 'max': 0.25},
    'fall_person': {'g': 'heavy', 'cut': [0, 0.7], 'max': 0.5}, 'fall_animal': {'g': 'heavy', 'cut': [0.24, 1.0], 'max': 0.6},
    'an_bear': {'g': 'animal', 'max': 0.9}, 'an_boar': {'g': 'animal', 'cut': [0.36, 1.45], 'max': 0.8},
    'an_wolf': {'g': 'animal', 'cut': [0.4, 1.5], 'max': 0.8}, 'an_fox': {'g': 'animal', 'cut': [0, 0.45]},
    'an_lynx': {'g': 'animal', 'max': 0.8, 'lp': 5000}, 'an_deer': {'g': 'animal', 'max': 0.9},
    'an_goat': {'g': 'animal', 'cut': [0.74, 1.5]}, 'an_hare': {'g': 'small', 'cut': [0.5, 1.25], 'st': 0},
    'an_duck': {'g': 'animal', 'cut': [0, 1.0], 'max': 0.8}, 'an_seal': {'g': 'animal', 'max': 0.9},
    'an_grouse': {'g': 'animal', 'max': 1.0}, 'an_peacock': {'g': 'animal', 'cut': [0, 0.65]},
    'place': {'g': 'small', 'cut': [0, 0.35]}, 'chest': {'g': 'small', 'max': 0.8}, 'door': {'g': 'small', 'cut': [0, 0.7]},
    # fly: landing by plane keeps this old whoosh (the ferry's own sound is in FREE)
    'travel': {'g': 'ui'}, 'fly': {'g': 'ui', 'src': 'travel'}, 'respawn': {'g': 'ui'}, 'airdrop': {'g': 'heavy', 'cut': [0, 0.9], 'max': 0.8},
    'heli': {'g': 'heavy', 'segs': [[0, 0.8], [2.95, 4.0]]},
    'gun_pistol': {'g': 'gun', 'cut': [0, 0.6], 'max': 0.3}, 'gun_smg': {'g': 'gun', 'cut': [0, 0.3], 'max': 0.2},
    'gun_rifle': {'g': 'gun', 'cut': [0, 0.5], 'max': 0.3}, 'gun_shotgun': {'g': 'gun', 'cut': [0, 0.9], 'max': 0.45},
    'gun_mg': {'g': 'gun', 'cut': [0, 0.7], 'max': 0.35}, 'gun_sniper': {'g': 'gun', 'cut': [0, 1.8], 'max': 0.7},
    'crossbow': {'g': 'small', 'cut': [0, 0.5], 'hp': 150, 'st': 0, 'lp': 6000},
    'swing': {'g': 'small', 'peak': (0.12, 0.26)}, 'hit': {'g': 'heavy', 'cut': [0, 0.35]},
    'explosion': {'g': 'blast', 'cut': [0, 2.0], 'max': 1.1},
    'throw': {'g': 'small', 'cut': [0, 0.35]}, 'eat': {'g': 'small', 'cut': [0, 0.5]},
    'coin': {'g': 'ui', 'cut': [0, 0.5], 'lp': 5000, 'shelf': (-4, 3000)}, 'done': {'g': 'ui', 'cut': [0, 0.8]},
    'ui_click': {'g': 'ui', 'peak': (0.02, 0.1), 'st': 3}, 'ui_bad': {'g': 'ui', 'cut': [0, 0.3]},
    'ghost_wail': {'g': 'animal', 'max': 1.2}, 'ghost_vanish': {'g': 'animal', 'rev': True, 'max': 0.8},
    'struct_hit': {'g': 'heavy', 'peak': (0.03, 0.3)}, 'struct_break': {'g': 'heavy', 'cut': [0.39, 1.3], 'max': 0.8},
    'dig': {'g': 'small', 'cut': [0, 0.45], 'lp': 3500, 'shelf': (-4, 2000), 'st': 0}, 'sizzle': {'g': 'small', 'st': 0, 'lp': 6000},
    'plant': {'g': 'small', 'cut': [0, 0.4], 'lp': 6000}, 'equip': {'g': 'small', 'cut': [0.62, 0.95]},
    'drop': {'g': 'small', 'cut': [0, 0.4]}, 'gen_start': {'g': 'heavy', 'cut': [0.3, 1.4]},
}
# [start, end, crossfade] seconds, and how the loop is softened
LOOPS = {
    'amb_wind': ([0.5, 8.0, 1.0], dict(lp=3000)),
    'amb_waves': ([0.3, 8.0, 1.0], dict(lp=4500, shelf=(-3, 2500))),
    'amb_rain': ([3.0, 8.0, 0.8], dict(lp=5000, shelf=(-4, 3000))),
    'amb_birds': ([1.0, 10.0, 1.0], dict(lp=10000)),
    'amb_night': ([0.3, 10.0, 1.0], dict(lp=7000, shelf=(-3, 4000))),
    'amb_cave': ([0.3, 8.0, 1.0], dict(lp=4000)),
    'gen_loop': ([0.3, 4.0, 0.4], dict(lp=3500, shelf=(-3, 2000))),
    'chainsaw': ([0.35, 2.0, 0.25], dict(lp=3500, shelf=(-4, 2000))),
}
# free loops (the whole take): crossfade seconds, and how the loop is softened
FREE_LOOPS = {
    'amb_wind': (1.5, dict(lp=3000)),
    'amb_waves': (1.0, dict(lp=5000, shelf=(-3, 2500))),
    'amb_rain': (1.0, dict(lp=6000, shelf=(-4, 3000))),
    'amb_birds': (1.5, dict(lp=10000)),
    'amb_night': (0.3, dict(lp=8000)),
    'amb_cave': (1.0, dict(lp=6000)),
    'gen_loop': (0.3, dict(lp=3500, shelf=(-3, 2000))),
    'amb_fire': (0.5, dict(hp=60, lp=7000, shelf=(-3, 3500))),
}
STEPS = ['grass', 'dirt', 'sand', 'snow', 'wood', 'stone', 'water', 'swim']
# free single steps per ground: hp/lp/shelf as above, max=longest step, decay as above (a steady crunch
# becomes a step that lands and dies away)
STEP_FREE = {
    'grass': dict(hp=100, lp=6000, shelf=(-4, 3500), max=0.24, decay=0.07),
    'sand': dict(hp=120, lp=6000, shelf=(-4, 3000), max=0.26, decay=0.08),
    'dirt': dict(hp=90, lp=3200, shelf=(-3, 1800), max=0.26),
    'wood': dict(hp=120, lp=4500, max=0.25),
    'stone': dict(hp=120, lp=5500, shelf=(-4, 3000), max=0.22, decay=0.06),
    'snow': dict(hp=150, lp=7000, max=0.28, decay=0.09),
    'water': dict(hp=100, lp=5000, max=0.3, decay=0.09),
    'swim': dict(hp=100, lp=4000, shelf=(-3, 2000), max=0.5, decay=0.15),
}


def load(path, hp=40, lp=None, shelf=None):
    af = [f'highpass=f={hp}']
    if lp: af.append(f'lowpass=f={lp}:p=2')
    if shelf: af.append(f'highshelf=g={shelf[0]}:f={shelf[1]}')
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-af', ','.join(af), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def free(name):
    """The free take for this clip, if there is one."""
    p = f'{FREE_DIR}/{name}.mp3'
    return p if os.path.exists(p) else None


def decay(x, sec):
    """Die away from the loudest moment on."""
    k = int(np.argmax(env(x)[0])) * int(SR * 0.01)
    return (x * np.exp(-np.maximum(0, np.arange(len(x)) - k) / (SR * sec))).astype(np.float32)


def env(x, win=0.01):
    w = int(SR * win)
    if len(x) < w: x = np.pad(x, (0, w - len(x)))  # a click shorter than the window
    n = max(1, len(x) // w)
    return 20 * np.log10(np.sqrt((x[: n * w].reshape(n, w) ** 2).mean(axis=1) + 1e-12)), w


def fade(x, fin=0.004, fout=None):
    x = x.copy()
    a = min(len(x), int(SR * fin))
    if a: x[:a] *= np.linspace(0, 1, a)
    if fout is None: fout = min(0.15, max(0.02, 0.15 * len(x) / SR))
    b = min(len(x), int(SR * fout))
    if b: x[-b:] *= np.linspace(1, 0, b) ** 1.5
    return x


def loudest(x, win=0.05):
    e, _ = env(x, win)
    return float(e.max())


def level(x, target=-16.0, ceil=-3.0):
    g = 10 ** ((target - loudest(x)) / 20)
    y = x * g
    pk = np.abs(y).max() + 1e-9
    lim = 10 ** (ceil / 20)
    if pk > lim: y *= lim / pk
    return y


def pitch(x, st):
    """Shift up (or down) by st semitones; it gets shorter (or longer) the same way."""
    if not st: return x
    idx = np.arange(0, len(x) - 1, 2 ** (st / 12))
    return np.interp(idx, np.arange(len(x)), x).astype(np.float32)


def tighten(x, below, ratio):
    """Push the parts more than `below` dB under the peak further down (ratio:1), so tails and echoes die sooner."""
    w = int(SR * 0.005)
    n = len(x) // w
    if n < 3: return x
    e = 20 * np.log10(np.sqrt((x[: n * w].reshape(n, w) ** 2).mean(axis=1)) + 1e-9)
    g = np.maximum(-36.0, np.minimum(0.0, (e - (e.max() - below)) * (ratio - 1)))
    # open at once when the sound comes back up, close over about 60 ms
    a = 1 - np.exp(-5 / 60)
    s = np.empty_like(g)
    cur = g[0]
    for i, v in enumerate(g):
        cur = v if v > cur else cur + (v - cur) * a
        s[i] = cur
    gs = np.interp(np.arange(len(x)), (np.arange(n) + 0.5) * w, 10 ** (s / 20))
    return (x * gs).astype(np.float32)


def tame(x, crest):
    """Keep the peaks within `crest` dB of the loudest 50 ms (a gentle limiter, so cracks and clicks don't spike)."""
    thr = 10 ** ((loudest(x) + crest) / 20)
    a = np.abs(x)
    if a.max() <= thr: return x
    g = np.minimum(1.0, thr / (a + 1e-12))
    blk = 64
    nb = (len(g) + blk - 1) // blk
    gb = np.array([g[i * blk:(i + 1) * blk].min() for i in range(nb)])
    rel = 1 - np.exp(-blk / (SR * 0.03))
    out = np.empty(nb)
    cur = 1.0
    for i, v in enumerate(gb):
        cur = v if v < cur else cur + (v - cur) * rel
        out[i] = cur
    out = np.minimum(out, np.concatenate([out[1:], out[-1:]]))  # already down when the next block's peak arrives
    gs = np.interp(np.arange(len(x)), (np.arange(nb) + 0.5) * blk, out)
    return (x * gs).astype(np.float32)


def auto_cut(x, mx):
    e, w = env(x)
    pk = e.max()
    on = np.where(e > pk - 24)[0]
    s = max(0, on[0] * w - int(SR * 0.015))
    tail = np.where(e > pk - 40)[0]
    t = min(len(x), tail[-1] * w + w + int(SR * 0.03))
    if mx: t = min(t, s + int(SR * mx))
    return x[s:t]


def peak_cut(x, pre, post):
    e, w = env(x)
    k = int(np.argmax(e)) * w
    return x[max(0, k - int(SR * pre)): min(len(x), k + int(SR * post))]


def verb(x, sec, db):
    """Add a soft, dark tail: the sound rings out for `sec` seconds, `db` under its peak."""
    n = int(SR * sec)
    ir = np.random.default_rng(7).standard_normal(n) * np.exp(-np.arange(n) / SR * 6.9 / sec)
    L = 1 << int(np.ceil(np.log2(len(x) + 2 * n)))
    f = np.fft.rfftfreq(L, 1 / SR)
    wet = np.fft.irfft(np.fft.rfft(x, L) * np.fft.rfft(ir, L) / (1 + (f / 2500) ** 2), L)[: len(x) + n]
    wet *= 10 ** (db / 20) * np.abs(x).max() / (np.abs(wet).max() + 1e-9)
    wet[: len(x)] += x
    return wet.astype(np.float32)


def xfade_join(parts, xf=0.05):
    n = int(SR * xf)
    out = parts[0]
    for p in parts[1:]:
        r = np.linspace(0, 1, n)
        mid = out[-n:] * np.cos(r * np.pi / 2) + p[:n] * np.sin(r * np.pi / 2)
        out = np.concatenate([out[:-n], mid, p[n:]])
    return out


def save(name, x, q=6, sr=SR):
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-ar', str(sr), '-c:a', 'libmp3lame',
                    '-q:a', str(q), f'{OUT}/{name}.mp3'], input=pcm, check=True)
    return len(x) / SR


def one_shot(path, o):
    s = {**GROUPS[o['g']], **{k: v for k, v in o.items() if k in ('lp', 'shelf', 'st', 'tight', 'crest')}}
    x = load(path, o.get('hp', 40), s.get('lp'), s.get('shelf'))
    if 'segs' in o:
        x = xfade_join([x[int(SR * a): int(SR * b)] for a, b in o['segs']])
    elif 'cut' in o:
        a, b = o['cut']
        x = x[int(SR * a): int(SR * b)]
    elif 'peak' in o:
        x = peak_cut(x, *o['peak'])
    else:
        x = auto_cut(x, o.get('max'))
    if o.get('rev'): x = x[::-1].copy()
    if o.get('max'): x = x[: int(SR * o['max'])]
    if o.get('decay'): x = decay(x, o['decay'])
    if s.get('tight'): x = tighten(x, *s['tight'])
    x = pitch(x, s.get('st', 0))
    if o.get('verb'): x = verb(x, *o['verb'])
    return level(tame(fade(x, 0.004, o.get('fout')), s['crest']))


def make_loop(x, xf):
    n = int(SR * xf)
    r = np.linspace(0, 1, n)
    head = x[-n:] * np.cos(r * np.pi / 2) + x[:n] * np.sin(r * np.pi / 2)
    loop = np.concatenate([head, x[n:-n]])
    rms = 20 * np.log10(np.sqrt((loop ** 2).mean()) + 1e-12)
    loop = loop * 10 ** ((-20 - rms) / 20)
    pk = np.abs(loop).max()
    return loop * (0.89 / pk) if pk > 0.89 else loop


report = {}
for name in {**ONE, **FREE}:
    if name in FREE and free(name):
        x = one_shot(free(name), FREE[name])
    elif name in ONE and os.path.exists(f'{RAW}/{ONE[name].get("src", name)}.mp3'):
        x = one_shot(f'{RAW}/{ONE[name].get("src", name)}.mp3', ONE[name])
    else:
        print('missing', name); continue
    report[name] = round(save(name, x), 2)

st = GROUPS['step']
made = {}  # the steps just made, by name (the leaf steps are laid on the grass ones)
for g in STEPS:
    name = f'step_{g}'
    takes = [free(f'{name}_{k}') for k in range(1, 7) if free(f'{name}_{k}')]
    if takes:
        o = STEP_FREE[g]
        for k, path in enumerate(takes):
            x = auto_cut(load(path, o['hp'], o.get('lp'), o.get('shelf')), o['max'])
            if o.get('decay'): x = decay(x, o['decay'])
            x = level(tame(fade(x, 0.002, 0.06), st['crest']))
            made[f'{name}_{k + 1}'] = x
            report[f'{name}_{k + 1}'] = round(save(f'{name}_{k + 1}', x), 2)
        continue
    if not os.path.exists(f'{RAW}/{name}.mp3'):
        print('missing', name); continue
    x = load(f'{RAW}/{name}.mp3', 60, st['lp'], st['shelf'])
    e, w = env(x, 0.005)
    pk = e.max()
    sm = np.convolve(e, np.ones(3) / 3, mode='same')
    cands = []
    for i in range(6, len(sm)):
        if sm[i] - sm[i - 6] > 7 and sm[i] > pk - 18 and (not cands or i - cands[-1] > int(0.25 / 0.005)):
            cands.append(i)
    if len(cands) < 2:  # no clear steps (e.g. swimming): even slices
        cands = [int(i / 0.005) for i in np.arange(0.05, len(x) / SR - 0.45, 0.45)]
    slices = []
    for j, i in enumerate(cands):
        s0 = max(0, i * w - int(SR * 0.012))
        nxt = cands[j + 1] * w - int(SR * 0.02) if j + 1 < len(cands) else len(x)
        t = min(nxt, s0 + int(SR * (0.45 if g == 'water' else 0.32)))
        if t - s0 > int(SR * 0.2): slices.append(x[s0:t])  # a step cut short by the clip's end sounds clipped
    slices.sort(key=loudest, reverse=True)
    for k, sl in enumerate(slices[:3]):
        y = level(tame(fade(pitch(sl, st['st']), 0.002, 0.06), st['crest']))
        report[f'{name}_{k + 1}'] = round(save(f'{name}_{k + 1}', y), 2)

# leaves underfoot (round the autumn trees): each grass step with a dry-leaf crunch laid on it at half
# its loudness, 12 ms after the foot lands
LEAF = dict(hp=300, lp=6500, shelf=(-5, 3500), max=0.2, decay=0.05)
grass = [made[n] for n in sorted(made) if n.startswith('step_grass_')]
for k, path in enumerate(p for p in (free(f'leaf_{i}') for i in range(1, 7)) if p):
    if not grass: break
    c = auto_cut(load(path, LEAF['hp'], LEAF['lp'], LEAF['shelf']), LEAF['max'])
    c = level(tame(fade(decay(c, LEAF['decay']), 0.003, 0.05), st['crest']))
    g = grass[k % len(grass)]
    d = int(SR * 0.012)
    y = np.zeros(max(len(g), d + len(c)), dtype=np.float32)
    y[: len(g)] += g
    y[d: d + len(c)] += 0.5 * c
    report[f'step_leaves_{k + 1}'] = round(save(f'step_leaves_{k + 1}', level(y)), 2)

# loops are kept at 32 kHz: nothing in them is that high, and the pack stays small
for name in {**LOOPS, **FREE_LOOPS}:
    if name in FREE_LOOPS and free(name):
        xf, s = FREE_LOOPS[name]
        x = load(free(name), s.get('hp', 30), s.get('lp'), s.get('shelf'))
    elif name in LOOPS and os.path.exists(f'{RAW}/{name}.mp3'):
        (a, b, xf), s = LOOPS[name]
        x = load(f'{RAW}/{name}.mp3', 30, s.get('lp'), s.get('shelf'))
        x = x[int(SR * a): int(SR * min(b, len(x) / SR))]
    else:
        print('missing', name); continue
    report[name] = round(save(name, make_loop(x, xf), 5, 32000), 2)

json.dump(report, open(f'{OUT}/lengths.json', 'w'), indent=0)
print(len(report), 'clips,', round(sum(report.values()), 1), 's total')

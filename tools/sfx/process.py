# Turn the raw generated sounds into game-ready clips:
#  one-shots: cut to the part that matters, fade the edges, even out the loudness;
#  footsteps: cut each walking clip into single steps;
#  loops: cut a steady stretch and crossfade its end into its start so it repeats seamlessly.
# raw/ holds the chosen generated takes (prompts in list.tsv). Rebuild the game's pack:
#   python3 -I tools/sfx/process.py tools/sfx/raw /tmp/sfx-out
#   python3 -I tools/sfx/pack.py /tmp/sfx-out public/assets/sfx/pack.json
import json, os, subprocess, sys
import numpy as np

SR = 44100
RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

# name: options. cut=[t0, t1] seconds; peak=(pre, post) around the loudest moment;
# max=longest length when cut automatically; segs=[[t0,t1],...] joined with short crossfades;
# hp=high-pass Hz; level=target loudness (dBFS of the loudest 50 ms) for one-shots.
ONE = {
    'fish_cast': {}, 'fish_plop': {'peak': (0.06, 0.4)}, 'fish_bite': {'max': 0.7}, 'fish_reel': {'cut': [0.1, 0.45]},
    'fish_drag': {'cut': [0.5, 1.0]}, 'fish_tension': {'max': 0.9}, 'fish_catch': {'cut': [1.26, 2.0]}, 'fish_escape': {'max': 0.9},
    'fish_snap': {'cut': [0, 0.5]},
    'jump': {'cut': [0, 0.35]}, 'land': {'cut': [0, 0.35]}, 'water_in': {'cut': [0, 0.75]}, 'boat_board': {'cut': [0, 0.6]},
    'oar': {'cut': [0.55, 1.6]}, 'mount': {'max': 0.8},
    'axe': {'cut': [0, 0.45]}, 'pickaxe': {'peak': (0.03, 0.3)}, 'tree_fall': {'cut': [0, 2.6]}, 'rock_break': {'cut': [0, 2.0]},
    'pickup': {'cut': [0.05, 0.45]},
    'ricochet': {'peak': (0.04, 0.32)}, 'fall_person': {'cut': [0, 0.7]}, 'fall_animal': {'cut': [0.24, 1.0]},
    'an_bear': {}, 'an_boar': {'cut': [0.36, 1.45]}, 'an_wolf': {'cut': [0.4, 1.5]}, 'an_fox': {'cut': [0, 0.45]},
    'an_lynx': {}, 'an_deer': {}, 'an_goat': {'cut': [0.74, 1.5]}, 'an_hare': {'cut': [0.5, 1.25]}, 'an_duck': {'cut': [0, 1.0]},
    'an_seal': {}, 'an_grouse': {}, 'an_peacock': {'cut': [0, 0.65]},
    'place': {'cut': [0, 0.35]}, 'chest': {}, 'door': {'cut': [0, 0.7]},
    'travel': {}, 'respawn': {}, 'airdrop': {'cut': [0, 0.9]}, 'heli': {'segs': [[0, 0.8], [2.95, 4.0]]},
    'gun_pistol': {'cut': [0, 0.6]}, 'gun_smg': {'cut': [0, 0.3]}, 'gun_rifle': {'cut': [0, 0.5]}, 'gun_shotgun': {'cut': [0, 0.9]},
    'gun_mg': {'cut': [0, 0.7]}, 'gun_sniper': {'cut': [0, 1.8]}, 'crossbow': {'cut': [0, 0.5], 'hp': 150},
    'swing': {'peak': (0.12, 0.26)}, 'hit': {'cut': [0, 0.35]}, 'explosion': {'cut': [0, 2.0]},
    'throw': {'cut': [0, 0.35]}, 'eat': {'cut': [0, 0.5]}, 'coin': {'cut': [0, 0.5]}, 'done': {'cut': [0, 0.8]},
    'ui_click': {'peak': (0.02, 0.1)}, 'ui_bad': {'cut': [0, 0.3]}, 'ach': {'cut': [0, 0.9]},
    'ghost_wail': {}, 'ghost_vanish': {'rev': True}, 'struct_hit': {'peak': (0.03, 0.3)}, 'struct_break': {'cut': [0.39, 1.3]},
    'dig': {'cut': [0, 0.45]}, 'sizzle': {}, 'plant': {'cut': [0, 0.4]}, 'equip': {'cut': [0.62, 0.95]}, 'drop': {'cut': [0, 0.4]},
    'gen_start': {'cut': [0.3, 1.4]},
}
LOOPS = {
    'amb_wind': [0.5, 8.0, 1.0], 'amb_waves': [0.3, 8.0, 1.0], 'amb_rain': [3.0, 8.0, 0.8], 'amb_birds': [1.0, 10.0, 1.0],
    'amb_night': [0.3, 10.0, 1.0], 'amb_cave': [0.3, 8.0, 1.0], 'gen_loop': [0.3, 4.0, 0.4], 'chainsaw': [0.35, 2.0, 0.25],
}
STEPS = ['grass', 'dirt', 'sand', 'snow', 'wood', 'stone', 'water']


def load(name, hp=40):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{RAW}/{name}.mp3', '-af', f'highpass=f={hp}', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def env(x, win=0.01):
    w = int(SR * win)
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


def level(x, target=-14.0, ceil=-1.0):
    g = 10 ** ((target - loudest(x)) / 20)
    y = x * g
    pk = np.abs(y).max() + 1e-9
    lim = 10 ** (ceil / 20)
    if pk > lim: y *= lim / pk
    return y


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


def xfade_join(parts, xf=0.05):
    n = int(SR * xf)
    out = parts[0]
    for p in parts[1:]:
        r = np.linspace(0, 1, n)
        mid = out[-n:] * np.cos(r * np.pi / 2) + p[:n] * np.sin(r * np.pi / 2)
        out = np.concatenate([out[:-n], mid, p[n:]])
    return out


def save(name, x, q=6):
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', str(q), f'{OUT}/{name}.mp3'],
                   input=pcm, check=True)
    return len(x) / SR


report = {}
for name, o in ONE.items():
    if not os.path.exists(f'{RAW}/{name}.mp3'):
        print('missing', name); continue
    x = load(name, o.get('hp', 40))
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
    x = level(fade(x), o.get('level', -14.0))
    report[name] = round(save(name, x), 2)

for g in STEPS:
    name = f'step_{g}'
    if not os.path.exists(f'{RAW}/{name}.mp3'):
        print('missing', name); continue
    x = load(name, 60)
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
        s = max(0, i * w - int(SR * 0.012))
        nxt = cands[j + 1] * w - int(SR * 0.02) if j + 1 < len(cands) else len(x)
        t = min(nxt, s + int(SR * (0.45 if g == 'water' else 0.32)))
        if t - s > int(SR * 0.08): slices.append(x[s:t])
    slices.sort(key=loudest, reverse=True)
    for k, sl in enumerate(slices[:3]):
        report[f'{name}_{k + 1}'] = round(save(f'{name}_{k + 1}', level(fade(sl, 0.002, 0.06), -16.0)), 2)

for name, (a, b, xf) in LOOPS.items():
    if not os.path.exists(f'{RAW}/{name}.mp3'):
        print('missing', name); continue
    x = load(name, 30)
    x = x[int(SR * a): int(SR * min(b, len(x) / SR))]
    n = int(SR * xf)
    r = np.linspace(0, 1, n)
    head = x[-n:] * np.cos(r * np.pi / 2) + x[:n] * np.sin(r * np.pi / 2)
    loop = np.concatenate([head, x[n:-n]])
    rms = 20 * np.log10(np.sqrt((loop ** 2).mean()) + 1e-12)
    loop = loop * 10 ** ((-20 - rms) / 20)
    pk = np.abs(loop).max()
    if pk > 0.89: loop *= 0.89 / pk
    report[name] = round(save(name, loop, 5), 2)

json.dump(report, open(f'{OUT}/lengths.json', 'w'), indent=0)
print(len(report), 'clips,', round(sum(report.values()), 1), 's total')

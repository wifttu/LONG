# Sounds made from scratch, with no recording at all: sine tones and noise shaped in code.
# The takes go into tools/sfx/cc0/ next to the ones gather.py cuts from free recordings, and process.py
# treats them the same way (FREE). The noise comes from fixed seeds, so the same files come out every time.
#   python3 -I tools/sfx/synth.py tools/sfx/cc0
import os, subprocess, sys
import numpy as np

SR = 44100
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)


def tl(sec):
    return np.arange(int(SR * sec)) / SR


def osc(freq, harm=((1, 1.0),)):
    """A tone whose pitch may move every sample; harm = (harmonic, loudness) pairs."""
    ph = 2 * np.pi * np.cumsum(freq) / SR
    return sum(a * np.sin(h * ph) for h, a in harm).astype(np.float32)


def svf_bp(x, fc, q):
    """Band-pass with a centre that can move every sample (a state-variable filter)."""
    fc = np.broadcast_to(np.asarray(fc, dtype=np.float64), x.shape)
    g = np.tan(np.pi * np.clip(fc, 20, SR * 0.45) / SR)
    k = 1.0 / q
    a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2
    y = np.empty(len(x))
    s1 = s2 = 0.0
    for i in range(len(x)):
        v3 = x[i] - s2
        v1 = a1[i] * s1 + a2[i] * v3
        v2 = s2 + a2[i] * s1 + a3[i] * v3
        s1 = 2 * v1 - s1
        s2 = 2 * v2 - s2
        y[i] = v1
    return y.astype(np.float32)


def filt(x, af):
    """Run a mono float signal through an ffmpeg filter chain."""
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', af, '-f', 'f32le', '-'],
                       input=np.ascontiguousarray(x, dtype=np.float32).tobytes(), capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.float32).copy()


def stack(items):
    """Lay (start seconds, signal, gain) on one timeline, with 50 ms to spare at the end."""
    n = max(int(SR * at) + len(x) for at, x, g in items) + int(SR * 0.05)
    out = np.zeros(n, dtype=np.float32)
    for at, x, g in items:
        s = int(SR * at)
        out[s: s + len(x)] += x * g
    return out


# fade, level and tame as in process.py
def fade(x, fin, fout):
    x = x.copy()
    a, b = min(len(x), int(SR * fin)), min(len(x), int(SR * fout))
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b) ** 1.5
    return x


def loudest(x, win=0.05):
    w = int(SR * win)
    n = max(1, len(x) // w)
    return float((20 * np.log10(np.sqrt((x[: n * w].reshape(n, w) ** 2).mean(axis=1) + 1e-12))).max())


def level(x, target=-16.0, ceil=-3.0):
    y = x * 10 ** ((target - loudest(x)) / 20)
    pk = np.abs(y).max() + 1e-9
    lim = 10 ** (ceil / 20)
    return y * (lim / pk) if pk > lim else y


def tame(x, crest):
    """Keep the peaks within `crest` dB of the loudest 50 ms."""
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
    out = np.minimum(out, np.concatenate([out[1:], out[-1:]]))
    gs = np.interp(np.arange(len(x)), (np.arange(nb) + 0.5) * blk, out)
    return (x * gs).astype(np.float32)


def soft(x):
    """No harsh top, as the game's small effect sounds."""
    return filt(x, 'highpass=f=60,lowpass=f=8000:p=2,highshelf=g=-3:f=5000')


# ---------------------------------------------------------------- the sounds
def pop():
    """'퐁': a round pop that drops a little in pitch."""
    t = tl(0.18)
    f = 560 + 380 * np.exp(-t / 0.022)
    env = (1 - np.exp(-t / 0.0025)) * np.exp(-t / 0.055)
    return osc(f, ((1, 1.0), (2, 0.18), (3, 0.04))) * env


def puff(rng):
    """A puff of smoke: breathy noise whose colour falls from bright to soft."""
    t = tl(0.55)
    env = (1 - np.exp(-t / 0.007)) * np.exp(-t / 0.13)
    hi = svf_bp(rng.standard_normal(len(t)).astype(np.float32), 520 + 1700 * np.exp(-t / 0.075), 1.1) * env
    env2 = (1 - np.exp(-t / 0.015)) * np.exp(-t / 0.13)
    lo = svf_bp(rng.standard_normal(len(t)).astype(np.float32), 260 + 120 * np.exp(-t / 0.1), 0.9) * env2
    return hi + 0.7 * lo


def fall_person():
    """A person going down (enemies, players): '퐁' and a puff of smoke, like a cartoon - no voice."""
    x = stack([(0, level(pop(), -16), 1.0), (0.008, level(puff(np.random.default_rng(3)), -16), 1.0)])
    return level(tame(fade(soft(x), 0.002, 0.06), 9))


def save(name, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '2',
                    os.path.join(OUT, name + '.mp3')], input=pcm, check=True)


SOUNDS = {'fall_person': fall_person}
for name, make in SOUNDS.items():
    save(name, make())
print(len(SOUNDS), 'made ->', OUT)

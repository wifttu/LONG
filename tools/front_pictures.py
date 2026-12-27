"""Turns bags that were painted a little from the side into straight front views, for tools/fit_wear.mjs (`flat.picture`):
the front is spread evenly about its middle line, the bag's side is left out, and the handle goes back on top of the middle.

  python3 tools/front_pictures.py <pictures' folder>      reads pack_<name>.png there, writes pack_<name>_front.png
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

N = 768


def curve(points, y):
    ys, vs = zip(*points)
    # (smooth between the measured places)
    k = np.interp(y, ys, vs)
    for _ in range(3):
        k = np.convolve(np.pad(k, 6, mode="edge"), np.ones(13) / 13, "valid")
    return k


def sample(px, x, y):
    x, y = np.clip(x, 0, N - 1.001), np.clip(y, 0, N - 1.001)
    a, b = x.astype(int), y.astype(int)
    u, v = (x - a)[..., None], (y - b)[..., None]
    return (px[b, a] * (1 - u) + px[b, a + 1] * u) * (1 - v) + (px[b + 1, a] * (1 - u) + px[b + 1, a + 1] * u) * v


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def anchor(px):
    """its left half, for both sides, with the rope as it was painted; upright and as wide as a bag"""
    X, Y = np.meshgrid(np.arange(N) / N * 100, np.arange(N) / N * 100)
    dx, wide = X - 50, 1.3
    d = dx / wide
    axis = 46.7 - (Y - 34) * 0.048
    left = sample(px, (axis - np.abs(d)) * N / 100, (Y - 0.05 * np.abs(d)) * N / 100)
    own = sample(px, (axis + d) * N / 100, (Y + 0.05 * d) * N / 100)
    # the rope: in the middle, from the ring down to its ends
    rope = (1 - step(11.5, 13.5, np.abs(d))) * step(31, 33, Y) * (1 - step(73.5, 75, Y))
    out = left * (1 - rope[..., None]) + own * rope[..., None]
    # the handle
    hd = dx / 1.12
    hand = sample(px, (56.6 + hd) * N / 100, (Y - 1.7) * N / 100)
    on = (np.abs(hd) < 11.5) & (Y < 21.4 + 0.022 * d * d)
    out[on] = hand[on]
    return out


def surfboard(px):
    """the board's own face, even on both sides of its seam"""
    y = np.arange(N) / N * 100
    L = curve([(19, 56), (21, 54.5), (25, 51), (30, 47.6), (35, 45.6), (40, 44.2), (50, 42.6), (60, 42.2), (70, 42.6), (80, 45.2), (85, 47.6), (88, 50.5), (90, 53)], y)
    A = curve([(19, 56.6), (30, 57.8), (50, 58.8), (70, 58.6), (90, 56)], y)
    R = curve([(19, 58), (22, 62), (25, 64.3), (30, 67.2), (40, 70.2), (50, 71.6), (60, 71.6), (70, 70.6), (80, 68), (85, 65.6), (88, 61), (90, 57)], y)
    W = 17.5 * np.sqrt(np.clip(1 - np.abs((y - 54.2) / 33.6) ** 2.3, 0, 1))
    X = np.arange(N)[None] / N * 100 - 50
    t = X / np.maximum(W, 0.01)[:, None]
    sx = np.where(t < 0, A[:, None] + t * (A - L)[:, None], A[:, None] + t * (R - A)[:, None])
    out = sample(px, sx * N / 100, np.repeat(np.arange(N)[:, None], N, 1).astype(float))
    out[np.abs(t) > 1] = px[4, 4]
    # its line all round
    edge = np.abs(t) > 1 - 0.9 / np.maximum(W, 0.9)[:, None]
    out[edge & (np.abs(t) <= 1)] = (38, 92, 104)
    return out


def handle_to(shift, top):
    """the handle moved over the middle, behind the bag; top: the bag's upper edge there"""

    def make(px):
        X, Y = np.meshgrid(np.arange(N) / N * 100, np.arange(N) / N * 100)
        ground, line = px[4, 4], np.interp(X[0], *zip(*top))[None]
        bag, d = Y >= line, int(round(shift * N / 100))
        handle = np.where((bag | (X > 53))[..., None], ground, px)
        # (its legs go on down behind the bag)
        for k in range(1, 40):
            row = np.clip((np.arange(N)[:, None] - k), 0, N - 1)
            fill = (X < 52.3 - shift / 3) & (Y >= line) & (Y - k * 100 / N < line) & (Y - (k - 1) * 100 / N >= line)
            handle[fill] = px[np.broadcast_to(row, (N, N))[fill], np.broadcast_to(np.arange(N), (N, N))[fill]]
        out = np.roll(handle, d, 1)
        out[bag] = px[bag]
        # what of the bag's rows is ground shows the handle
        bare = bag & (np.abs(px - ground).max(-1) < 14) & (Y < 32)
        out[bare] = np.roll(handle, d, 1)[bare]
        return out

    return make


PICTURES = {
    "anchor": anchor,
    "surfboard": surfboard,
    "melonslice": handle_to(6.5, [(0, 26), (34, 26), (38, 22.2), (42, 19.3), (46, 17.9), (50, 17.7), (56, 18.6), (100, 19)]),
    "icebar": handle_to(6, [(0, 24), (35, 23), (38, 20.8), (42, 18.8), (46, 17.6), (50, 17), (56, 17.6), (100, 18)]),
}


def main(folder):
    for name, make in PICTURES.items():
        px = np.asarray(Image.open(folder / f"pack_{name}.png").convert("RGB").resize((N, N)), float)
        Image.fromarray(np.clip(make(px), 0, 255).astype(np.uint8)).save(folder / f"pack_{name}_front.png")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

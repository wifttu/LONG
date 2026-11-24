"""Cut a generated character sheet into transparent sprites.

Usage: python3 -I tools/slice_sheet.py <sheet.png> <out_dir> <name1,name2,...> [rows cols]

The sheet is a grid of characters on a light background that may contain soft
gradients or shadows. The background is removed with a flood fill that starts
at the image border and spreads into neighbouring pixels whose colour changes
only slightly (so smooth gradients are followed but character outlines stop
it). Each grid cell is then cropped to its largest opaque blob, trimmed and
padded to a square, and saved as <name>.png at 256x256.
"""
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageFilter

LOCAL_TOL = 7.0     # max colour step between neighbouring background pixels
LIGHT_MIN = 150     # background pixels are at least this light (luma)
MAX_SAT = 14        # background is neutral grey/white: max(R,G,B)-min(R,G,B)
OUT_SIZE = 256


def background_mask(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    img = rgb.astype(np.int16)
    luma = (0.299 * img[..., 0] + 0.587 * img[..., 1] + 0.114 * img[..., 2])
    sat = img.max(axis=2) - img.min(axis=2)
    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if luma[y, x] >= LIGHT_MIN * 0.4 and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if luma[y, x] >= LIGHT_MIN * 0.4 and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        c = img[y, x]
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx]:
                d = np.abs(img[ny, nx] - c).max()
                if d <= LOCAL_TOL and sat[ny, nx] <= MAX_SAT:
                    bg[ny, nx] = True
                    q.append((ny, nx))
    return bg


def largest_component(mask: np.ndarray) -> np.ndarray:
    """Keep only the largest 4-connected True region of mask."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    best = None
    best_n = 0
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if mask[y, x] and not seen[y, x]:
                comp = []
                q = deque([(y, x)])
                seen[y, x] = True
                while q:
                    cy, cx = q.popleft()
                    comp.append((cy, cx))
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
                if len(comp) > best_n:
                    best_n = len(comp)
                    best = comp
    out = np.zeros_like(mask)
    if best:
        ys, xs = zip(*best)
        out[list(ys), list(xs)] = True
    return out


def main() -> None:
    src, out_dir, names = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
    rows = int(sys.argv[4]) if len(sys.argv) > 4 else 4
    cols = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    im = Image.open(src).convert('RGB')
    # Work at 1024 for speed; the final sprites are 256px anyway.
    work = im.resize((1024, 1024), Image.LANCZOS) if im.width > 1024 else im
    rgb = np.asarray(work)
    bg = background_mask(rgb)
    fg = ~bg
    # Close tiny pin-holes along soft edges.
    fg_img = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    fg = np.asarray(fg_img) > 127
    blobs = find_blobs(fg)
    # Keep the N biggest blobs, then order them in reading order (rows by y).
    blobs = sorted(blobs, key=lambda b: -b[0])[: rows * cols]
    blobs.sort(key=lambda b: b[1][0])
    ordered = []
    for r in range(rows):
        row = blobs[r * cols:(r + 1) * cols]
        row.sort(key=lambda b: b[1][2])
        ordered.extend(row)
    for i, name in enumerate(names):
        if not name or name == '-' or i >= len(ordered):
            continue
        n, (top, bottom, left, right), mask = ordered[i]
        alpha = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
        rgba = Image.fromarray(rgb).convert('RGBA')
        rgba.putalpha(alpha)
        rgba = rgba.crop((left, top, right, bottom))
        side = max(rgba.width, rgba.height) + 8
        canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        # Feet at the bottom centre so sprites share a ground line.
        canvas.paste(rgba, ((side - rgba.width) // 2, side - rgba.height - 4), rgba)
        canvas = canvas.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS)
        canvas.save(f'{out_dir}/{name}.png', optimize=True)
        print('saved', name, rgba.size)


def find_blobs(fg: np.ndarray):
    """Return [(pixel_count, (top, bottom, left, right), full_size_mask)] per 8-connected blob."""
    h, w = fg.shape
    seen = np.zeros_like(fg)
    out = []
    for y in range(h):
        row = fg[y]
        for x in np.nonzero(row & ~seen[y])[0]:
            if seen[y, x]:
                continue
            q = deque([(y, x)])
            seen[y, x] = True
            pts = []
            while q:
                cy, cx = q.popleft()
                pts.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and fg[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
            if len(pts) < 400:
                continue
            ys = np.fromiter((p[0] for p in pts), int)
            xs = np.fromiter((p[1] for p in pts), int)
            mask = np.zeros((h, w), dtype=bool)
            mask[ys, xs] = True
            out.append((len(pts), (ys.min(), ys.max() + 1, xs.min(), xs.max() + 1), mask))
    return out


if __name__ == '__main__':
    main()

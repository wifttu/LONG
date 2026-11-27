"""Crop one character from a generated sheet at full resolution on white.

Usage: python3 -I tools/crop_hires.py <sheet.png> <blob_index> <out.png> [size]

Blob indices match tools/dump_blobs.py's numbering (reading order). The crop
is padded to a square and placed on a plain white background, which is what
image-to-3D models expect.
"""
import sys
import importlib.util
import numpy as np
from PIL import Image, ImageFilter

spec = importlib.util.spec_from_file_location('slice_sheet', __file__.replace('crop_hires.py', 'slice_sheet.py'))
ss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ss)

src, idx, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
size = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 768
full = Image.open(src).convert('RGB')
scale = full.width / 1024
work = full.resize((1024, 1024), Image.LANCZOS)
rgb = np.asarray(work)
fg = ~ss.background_mask(rgb)
fg = np.asarray(Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))) > 127
blobs = [b for b in ss.find_blobs(fg) if b[0] > 1500]
blobs.sort(key=lambda b: (((b[1][0] + b[1][1]) // 2) // 128, b[1][2]))
n, (top, bottom, left, right), mask = blobs[idx]
# full-resolution mask
m = Image.fromarray((mask * 255).astype(np.uint8)).resize(full.size, Image.NEAREST).filter(ImageFilter.GaussianBlur(1.2))
box = (int(left * scale), int(top * scale), int(right * scale), int(bottom * scale))
crop = full.crop(box)
alpha = m.crop(box)
side = int(max(crop.width, crop.height) * 1.15)
canvas = Image.new('RGB', (side, side), (255, 255, 255))
if '--nomask' in sys.argv:
    # keep the original (already white) background so white parts such as snow survive
    pad = int(max(crop.width, crop.height) * 0.06)
    crop = full.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(full.width, box[2] + pad), min(full.height, box[3] + pad)))
    canvas.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
else:
    canvas.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2), alpha)
canvas = canvas.resize((size, size), Image.LANCZOS)
canvas.save(out)
print('saved', out, crop.size)

"""Save every character blob of a sheet as numbered sprites plus a labelled preview.

Usage: python3 -I tools/dump_blobs.py <sheet.png> <out_dir> <preview.png>
"""
import sys
import importlib.util
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

spec = importlib.util.spec_from_file_location('slice_sheet', __file__.replace('dump_blobs.py', 'slice_sheet.py'))
ss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ss)

src, out_dir, preview = sys.argv[1:4]
im = Image.open(src).convert('RGB')
work = im.resize((1024, 1024), Image.LANCZOS) if im.width > 1024 else im
rgb = np.asarray(work)
fg = ~ss.background_mask(rgb)
fg = np.asarray(Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))) > 127
blobs = [b for b in ss.find_blobs(fg) if b[0] > 1500]
# reading order: by row (centre y bucketed to 1/8 of height), then x
blobs.sort(key=lambda b: (((b[1][0] + b[1][1]) // 2) // 128, b[1][2]))
W = 128
cols = 8
sheet = Image.new('RGBA', (W * cols, W * ((len(blobs) + cols - 1) // cols)), (70, 130, 70, 255))
d = ImageDraw.Draw(sheet)
for i, (n, (top, bottom, left, right), mask) in enumerate(blobs):
    alpha = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    rgba = Image.fromarray(rgb).convert('RGBA')
    rgba.putalpha(alpha)
    rgba = rgba.crop((left, top, right, bottom))
    side = max(rgba.width, rgba.height) + 8
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.paste(rgba, ((side - rgba.width) // 2, side - rgba.height - 4), rgba)
    canvas = canvas.resize((ss.OUT_SIZE, ss.OUT_SIZE), Image.LANCZOS)
    canvas.save(f'{out_dir}/blob_{i:02d}.png')
    t = canvas.resize((W, W))
    sheet.paste(t, ((i % cols) * W, (i // cols) * W), t)
    d.text(((i % cols) * W + 4, (i // cols) * W + 2), str(i), fill=(255, 255, 0, 255))
sheet.save(preview)
print(len(blobs), 'blobs')

# Cut the generated 4x4 icon sheets into one atlas (public/assets/icons.webp)
# plus a JSON index id -> cell. Each icon is trimmed to its alpha bounds and
# centred in a 128px cell.
import json, os, sys
from PIL import Image, ImageOps, ImageEnhance
ROOT = os.path.dirname(os.path.abspath(__file__))
sheets = json.load(open(os.path.join(ROOT, 'sheets.json')))
RAW = os.path.join(ROOT, '..', 'raw', 'icons')
OUT = os.path.join(ROOT, '..', '..', 'public', 'assets')
C = 128
icons = {}
def put(iid, cell):
    a = cell.split()[3].point(lambda v: 255 if v > 24 else 0)
    bb = a.getbbox()
    if not bb:
        print('empty cell', iid); return
    cell = cell.crop(bb)
    s = max(cell.size)
    sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(cell, ((s - cell.size[0]) // 2, (s - cell.size[1]) // 2))
    icons[iid] = sq.resize((C - 8, C - 8), Image.LANCZOS)

for k, sh in enumerate(sheets):
    if sh.get('render'):
        # weapons: rendered from the game's own 3D models (muzzle to the right)
        for iid in sh['ids']:
            im = ImageOps.mirror(Image.open(os.path.join(RAW, f'render_{iid}.png')).convert('RGBA'))
            rgb = ImageEnhance.Brightness(im.convert('RGB')).enhance(1.35)
            rgb = ImageEnhance.Color(rgb).enhance(1.2)
            im = Image.merge('RGBA', (*rgb.split(), im.split()[3]))
            put(iid, im)
        continue
    p = os.path.join(RAW, f'sheet{k:02d}.png')
    if not os.path.exists(p):
        print('missing sheet', k); continue
    im = Image.open(p).convert('RGBA')
    W, H = im.size
    gx, gy = sh.get('grid', [4, 4])
    cw, chh = W // gx, H // gy
    for i, iid in enumerate(sh['ids']):
        cx, cy = (i % gx) * cw, (i // gx) * chh
        put(iid, im.crop((cx, cy, cx + cw, cy + chh)))
# placeables: rendered from the same models they use in the world
for iid in ['tent', 'workbench', 'adv_workbench', 'container', 'cabinet', 'lamp_post', 'village_lamp', 'sign', 'mini_turret', 'auto_defender',
            'marksman', 'planter', 'slab_planter', 'bench', 'table', 'boat', 'fence', 'fence_mint', 'fence_blush', 'gate', 'lock_door',
            'stone_wall', 'shooting_plate', 'vending', 'hatchet', 'machete', 'chainsaw', 'pickaxe', 'e_pickaxe', 'rod', 'rod_tele',
            'rod_bait', 'rod_fortune', 'grenade', 'dynamite', 'big_grenade', 'c4', 'rug_grey', 'rug_blue', 'garden_tile', 'garden_tile2']:
    f = os.path.join(RAW, f'render_{iid}.png')
    if os.path.exists(f):
        put(iid, Image.open(f).convert('RGBA'))
# matches: keep only the matchbox from the wood-and-matches picture
from PIL import ImageDraw
m = Image.open(os.path.join(RAW, 'sheet18.png')).convert('RGBA').crop((0, 0, 256, 256))
mask = Image.new('L', m.size, 0)
ImageDraw.Draw(mask).polygon([(110, 199), (138, 177), (182, 140), (239, 159), (236, 203), (191, 222), (188, 234), (109, 217)], fill=255)
m.putalpha(Image.composite(m.split()[3], Image.new('L', m.size, 0), mask))
put('matches', m)
ids = sorted(icons)
cols = 18
rows = (len(ids) + cols - 1) // cols
atlas = Image.new('RGBA', (cols * C, rows * C), (0, 0, 0, 0))
index = {}
for n, iid in enumerate(ids):
    x, y = (n % cols) * C, (n // cols) * C
    atlas.paste(icons[iid], (x + 4, y + 4))
    index[iid] = n
atlas.save(os.path.join(OUT, 'icons.webp'), 'WEBP', quality=88, method=6)
json.dump({'cols': cols, 'rows': rows, 'cell': C, 'ids': index}, open(os.path.join(ROOT, '..', '..', 'src', 'client', 'icon-atlas.json'), 'w'))
print('icons', len(ids), 'atlas', atlas.size, os.path.getsize(os.path.join(OUT, 'icons.webp')) // 1024, 'KB')

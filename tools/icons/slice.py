# Cut the generated 4x4 icon sheets into one atlas (public/assets/icons.webp)
# plus a JSON index id -> cell. Each icon is trimmed to its alpha bounds and
# centred in a 128px cell.
#
# The committed atlas is the source of truth: some cells were fixed by hand
# after the sheets were cut, and tools/raw (the sheets) is not in git. So the
# usual way to change icons is to replace only those cells:
#   python3 tools/icons/slice.py --only hatchet,pickaxe
# which cuts just those ids from their sources and pastes them into the
# existing atlas (same layout). New items are appended with
#   python3 tools/icons/slice.py --add coal,quartz
# and
#   python3 tools/icons/slice.py --clean milk,vase
# takes cut-off bits of the neighbour picture out of cells of the atlas (alone or
# together with --add/--only, so that the atlas is saved once). A full rebuild from
# the sheets needs --all and will undo any hand fixes.
import json, os, sys
from PIL import Image, ImageOps, ImageEnhance
ROOT = os.path.dirname(os.path.abspath(__file__))
sheets = json.load(open(os.path.join(ROOT, 'sheets.json')))
RAW = os.path.join(ROOT, '..', 'raw', 'icons')
OUT = os.path.join(ROOT, '..', '..', 'public', 'assets')
C = 128
icons = {}
# icons whose generated picture has a stray speck beside the object
CLEAN_SPECKS = {'metal_block', 'milk', 'vase', 'stool', 'sugar_beet', 'seasoned_fish', 'crab_shrooms', 'paint_mint', 'ui_leaf'}

def drop_specks(cell):
    """Clear detached bits much smaller than the main object."""
    al = cell.split()[3]
    w, h = al.size
    px = al.load()
    seen = set()
    comps = []
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or px[x, y] <= 24: continue
            stack = [(x, y)]; seen.add((x, y)); pts = []
            while stack:
                cx, cy = stack.pop(); pts.append((cx, cy))
                for nx, ny in ((cx+1,cy),(cx-1,cy),(cx,cy+1),(cx,cy-1)):
                    if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and px[nx, ny] > 24:
                        seen.add((nx, ny)); stack.append((nx, ny))
            comps.append(pts)
    big = max((len(c) for c in comps), default=0)
    out = cell.copy()
    o = out.load()
    for c in comps:
        if len(c) < big * 0.04:
            for (x, y) in c:
                # a speck's soft edge too
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        if 0 <= x + dx < w and 0 <= y + dy < h:
                            r, g, b, _ = o[x + dx, y + dy]
                            o[x + dx, y + dy] = (r, g, b, 0)
    return out

def put(iid, cell):
    if iid in CLEAN_SPECKS:
        cell = drop_specks(cell)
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
    if sh.get('haze'):
        # some sheets come with a faint see-through haze over the background:
        # take that much alpha off everywhere, keeping the soft edges
        t = sh['haze']
        im.putalpha(im.split()[3].point(lambda v: 0 if v <= t else round((v - t) * 255 / (255 - t))))
    W, H = im.size
    gx, gy = sh.get('grid', [4, 4])
    cw, chh = W // gx, H // gy
    for i, iid in enumerate(sh['ids']):
        if iid is None: continue  # an alternate picture nobody uses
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
# any other icon named in --add/--only: its own picture, tools/raw/icons/render_<id>.png
for flag in ('--add', '--only'):
    if flag in sys.argv:
        for iid in sys.argv[sys.argv.index(flag) + 1].split(','):
            f = os.path.join(RAW, f'render_{iid}.png')
            if iid not in icons and os.path.exists(f):
                put(iid, Image.open(f).convert('RGBA'))
def clean_cells(atlas, meta):
    """--clean id,id: drop the detached bits from those cells of the committed atlas and centre what is left."""
    if '--clean' not in sys.argv:
        return
    for iid in sys.argv[sys.argv.index('--clean') + 1].split(','):
        x, y = (meta['ids'][iid] % meta['cols']) * C, (meta['ids'][iid] // meta['cols']) * C
        CLEAN_SPECKS.add(iid)
        put(iid, atlas.crop((x, y, x + C, y + C)))
        atlas.paste(Image.new('RGBA', (C, C), (0, 0, 0, 0)), (x, y))
        atlas.paste(icons[iid], (x + 4, y + 4))
        print('cleaned', iid)

if '--add' in sys.argv:
    # new icons go after the last cell of the committed atlas (a row more when it is full)
    index_path = os.path.join(ROOT, '..', '..', 'src', 'client', 'icon-atlas.json')
    meta = json.load(open(index_path))
    atlas = Image.open(os.path.join(OUT, 'icons.webp')).convert('RGBA')
    clean_cells(atlas, meta)
    add = sys.argv[sys.argv.index('--add') + 1].split(',')
    for iid in add:
        if iid in meta['ids'] or iid not in icons:
            sys.exit(f'already in the atlas or uncut: {iid}')
    nxt = max(meta['ids'].values()) + 1
    rows = max(meta['rows'], (nxt + len(add) + meta['cols'] - 1) // meta['cols'])
    if rows > meta['rows']:
        grown = Image.new('RGBA', (meta['cols'] * C, rows * C), (0, 0, 0, 0))
        grown.paste(atlas, (0, 0))
        atlas = grown
        meta['rows'] = rows
    for iid in add:
        x, y = (nxt % meta['cols']) * C, (nxt // meta['cols']) * C
        atlas.paste(icons[iid], (x + 4, y + 4))
        meta['ids'][iid] = nxt
        nxt += 1
    atlas.save(os.path.join(OUT, 'icons.webp'), 'WEBP', quality=88, method=6)
    json.dump(meta, open(index_path, 'w'))
    print('added', len(add), 'icons; atlas', atlas.size)
    sys.exit(0)
ONLY = None
if '--only' in sys.argv:
    ONLY = sys.argv[sys.argv.index('--only') + 1].split(',')
elif '--clean' in sys.argv:
    ONLY = []
elif '--all' not in sys.argv:
    sys.exit('Use --only id,id to replace just those icons in the committed atlas, or --all to rebuild everything from the sheets (undoes hand fixes).')
if ONLY is not None:
    index_path = os.path.join(ROOT, '..', '..', 'src', 'client', 'icon-atlas.json')
    meta = json.load(open(index_path))
    atlas = Image.open(os.path.join(OUT, 'icons.webp')).convert('RGBA')
    clean_cells(atlas, meta)
    for iid in ONLY:
        if iid not in meta['ids'] or iid not in icons:
            sys.exit(f'unknown or uncut icon: {iid}')
        n = meta['ids'][iid]
        x, y = (n % meta['cols']) * C, (n // meta['cols']) * C
        atlas.paste(Image.new('RGBA', (C, C), (0, 0, 0, 0)), (x, y))
        atlas.paste(icons[iid], (x + 4, y + 4))
    atlas.save(os.path.join(OUT, 'icons.webp'), 'WEBP', quality=88, method=6)
    print('replaced', len(ONLY), 'icons in the atlas')
    sys.exit(0)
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

# Stand-in icons for regional items that have no painted picture yet, made for free
# from the painted icons already in the atlas (recoloured), plus three drawn here
# (the pearl, the frost sorbet and the rain cloud of the clock). The furniture, the oyster dishes, the obsidian
# pickaxe and the polar bear hat are rendered from their 3D models instead
# (tools/preview/regionicons.html).
#   python3 tools/icons/standins.py [ids]      -> tools/raw/icons/render_<id>.png
#   python3 tools/icons/slice.py --add <ids>   (or --only <ids> to redo them)
import colorsys, json, math, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, '..', 'raw', 'icons')
META = json.load(open(os.path.join(ROOT, '..', '..', 'src', 'client', 'icon-atlas.json')))
ATLAS = Image.open(os.path.join(ROOT, '..', '..', 'public', 'assets', 'icons.webp')).convert('RGBA')


def cell(iid):
    n, c, cols = META['ids'][iid], META['cell'], META['cols']
    x, y = (n % cols) * c, (n // cols) * c
    return ATLAS.crop((x, y, x + c, y + c)).resize((256, 256), Image.LANCZOS)


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def per_pixel(im, f):
    out = im.copy()
    px = out.load()
    for y in range(out.size[1]):
        for x in range(out.size[0]):
            r, g, b, a = px[x, y]
            if a:
                px[x, y] = (*f(r / 255, g / 255, b / 255), a)
    return out


def hsv(im, shift=0.0, sat=1.0, val=1.0, hue_from=None, hue_to=None):
    """Turn the hue by `shift` degrees (only hues between hue_from and hue_to when given)."""
    def f(r, g, b):
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        deg = h * 360
        if hue_from is not None and not (hue_from <= deg <= hue_to and s > 0.12):
            return (round(r * 255), round(g * 255), round(b * 255))
        h = ((deg + shift) % 360) / 360
        r, g, b = colorsys.hsv_to_rgb(h, min(1, s * sat), min(1, v * val))
        return (round(r * 255), round(g * 255), round(b * 255))
    return per_pixel(im, f)


def gradient(im, stops):
    """Recolour by brightness: stops are (brightness 0..1, '#colour')."""
    stops = [(t, hexrgb(c)) for t, c in stops]

    def f(r, g, b):
        l = 0.299 * r + 0.587 * g + 0.114 * b
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if l <= t1 or (t1 == stops[-1][0]):
                k = 0 if t1 == t0 else max(0, min(1, (l - t0) / (t1 - t0)))
                return tuple(round(c0[i] + (c1[i] - c0[i]) * k) for i in range(3))
        return stops[-1][1]
    return per_pixel(im, f)


def sphere(size, cx, cy, rad, base, shade, rim=None, spec=0.9):
    """A shaded ball (light from the upper left) drawn into a size x size RGBA image."""
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    px = im.load()
    base, shade = hexrgb(base), hexrgb(shade)
    rim = hexrgb(rim) if rim else None
    L = (-0.45, -0.6, 0.66)
    for y in range(max(0, int(cy - rad - 2)), min(size, int(cy + rad + 2))):
        for x in range(max(0, int(cx - rad - 2)), min(size, int(cx + rad + 2))):
            dx, dy = (x - cx) / rad, (y - cy) / rad
            d2 = dx * dx + dy * dy
            if d2 > 1:
                continue
            nz = math.sqrt(1 - d2)
            lam = max(0, dx * L[0] + dy * L[1] + nz * L[2])
            k = 0.35 + 0.65 * lam
            col = [shade[i] + (base[i] - shade[i]) * k for i in range(3)]
            if rim:
                e = (1 - nz) ** 2.2
                col = [col[i] + (rim[i] - col[i]) * e * 0.75 for i in range(3)]
            # a soft highlight
            hx, hy = dx + 0.38, dy + 0.42
            hl = math.exp(-(hx * hx + hy * hy) * 14) * spec
            col = [c + (255 - c) * hl for c in col]
            px[x, y] = (*[max(0, min(255, round(c))) for c in col], 255)
    return im


def outline(im, color='#4a3b30', width=3):
    """A thin darker edge round the whole picture, like the painted icons have."""
    a = im.split()[3]
    grown = a.filter(ImageFilter.MaxFilter(width * 2 + 1))
    edge = Image.new('RGBA', im.size, (*hexrgb(color), 255))
    edge.putalpha(grown)
    edge.alpha_composite(im)
    return edge


def pearl():
    S = 512
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    im.alpha_composite(sphere(S, 360, 350, 95, '#f3ece2', '#b9a6a0', '#e7b9c8', 0.85))
    im.alpha_composite(sphere(S, 215, 245, 165, '#f6efe5', '#b8a59d', '#e9bccb', 0.95))
    return outline(im, '#6f5d58', 4).resize((256, 256), Image.LANCZOS)


def sorbet():
    """Three scoops of icy sorbet in a pale blue bowl, with a mint leaf."""
    S = 512
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    for cx, cy, r, base, shade in [(160, 262, 96, '#b8e6fa', '#4f93c0'), (352, 262, 96, '#c8f0dd', '#5aa784'), (256, 178, 104, '#f2fbff', '#86b3cf')]:
        im.alpha_composite(outline(sphere(S, cx, cy, r, base, shade, None, 0.75), '#3d5f78', 3))
    # the bowl: a half ellipse with a lighter rim
    bowl = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    bp = bowl.load()
    top, deep, cx, half = 300, 150, 256, 215
    for y in range(top - 18, top + deep):
        for x in range(cx - half - 4, cx + half + 4):
            u = (x - cx) / half
            if y < top:  # the rim band
                v = (y - (top - 9)) / 9
                if u * u + v * v <= 1:
                    bp[x, y] = (*hexrgb('#e9f6fb'), 255)
                continue
            v = (y - top) / deep
            if u * u + v * v <= 1:
                k = 0.55 + 0.45 * (1 - abs(u)) * (1 - v * 0.6)
                c0, c1 = hexrgb('#4f8fb8'), hexrgb('#a9d8ef')
                bp[x, y] = (*[round(c0[i] + (c1[i] - c0[i]) * k) for i in range(3)], 255)
    im.alpha_composite(bowl)
    # a mint leaf on top
    leaf = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    lp = leaf.load()
    for y in range(40, 120):
        for x in range(250, 360):
            u, v = (x - 305) / 52, (y - 80) / 22
            ca, sa = math.cos(-0.5), math.sin(-0.5)
            ru, rv = u * ca - v * sa, u * sa + v * ca
            if ru * ru + rv * rv * 4 <= 1:
                k = 0.6 + 0.4 * (1 - abs(rv) * 2)
                c0, c1 = hexrgb('#2f7d3a'), hexrgb('#7cc96a')
                lp[x, y] = (*[round(c0[i] + (c1[i] - c0[i]) * k) for i in range(3)], 255)
    im.alpha_composite(leaf)
    return outline(im, '#3d5566', 4).resize((256, 256), Image.LANCZOS)


def rain():
    """A soft grey cloud with three drops, in the colours of the fog and snow icons."""
    S = 512
    cloud = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(cloud)
    for cx, cy, r in [(150, 218, 92), (262, 158, 122), (376, 212, 94)]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    d.rounded_rectangle((60, 214, 468, 318), 52, fill=255)
    # (blurred and cut again: no notches where the puffs meet)
    cloud = cloud.filter(ImageFilter.GaussianBlur(9)).point(lambda v: 255 if v > 127 else 0)
    # light from the upper left: each puff is a pale ball, darker at the bottom
    body = Image.new('RGBA', (S, S))
    bp = body.load()
    lo, hi = hexrgb('#9aa0bf'), hexrgb('#eceef8')
    for y in range(S):
        k = max(0, min(1, 1 - (y - 60) / 255))
        for x in range(S):
            bp[x, y] = (*[round(lo[i] + (hi[i] - lo[i]) * (0.12 + 0.88 * k)) for i in range(3)], 255)
    for cx, cy, r in [(118, 186, 46), (226, 102, 62), (350, 176, 42)]:
        glow = Image.new('L', (S, S), 0)
        ImageDraw.Draw(glow).ellipse((cx - r, cy - r * 0.62, cx + r, cy + r * 0.62), fill=190)
        glow = glow.filter(ImageFilter.GaussianBlur(20))
        body = Image.composite(Image.new('RGBA', (S, S), (255, 255, 255, 255)), body, glow)
    body.putalpha(cloud.filter(ImageFilter.GaussianBlur(1)))
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    for cx, top, s in [(150, 344, 1.0), (262, 372, 1.12), (372, 344, 1.0)]:
        drop = Image.new('L', (S, S), 0)
        g = ImageDraw.Draw(drop)
        r = 32 * s
        by = top + 78 * s
        g.ellipse((cx - r, by - r, cx + r, by + r), fill=255)
        g.polygon([(cx, top), (cx - r * 0.93, by - r * 0.38), (cx + r * 0.93, by - r * 0.38)], fill=255)
        col = Image.new('RGBA', (S, S))
        cp = col.load()
        c0, c1 = hexrgb('#8fdcff'), hexrgb('#2f8fd6')
        for y in range(int(top) - 4, min(S, int(by + r) + 5)):
            t = max(0, min(1, (y - top) / (by + r - top)))
            for x in range(int(cx - r) - 4, int(cx + r) + 5):
                cp[x, y] = (*[round(c0[i] + (c1[i] - c0[i]) * t) for i in range(3)], 255)
        shine = Image.new('L', (S, S), 0)
        ImageDraw.Draw(shine).ellipse((cx - r * 0.58, by - r * 0.5, cx - r * 0.1, by + r * 0.42), fill=210)
        col = Image.composite(Image.new('RGBA', (S, S), (235, 250, 255, 255)), col, shine.filter(ImageFilter.GaussianBlur(4)))
        col.putalpha(drop)
        im.alpha_composite(outline(col, '#1f5f9a', 7))
    im.alpha_composite(outline(body, '#666b8e', 8))
    return im.resize((256, 256), Image.LANCZOS)


ICONS = {
    # minerals and materials
    'frost_crystal': lambda: gradient(cell('quartz'), [(0, '#1f5b86'), (0.45, '#6cc3ee'), (0.8, '#cdeffc'), (1, '#ffffff')]),
    'old_wood': lambda: hsv(cell('wood'), -6, 0.45, 0.82),
    'sulfur': lambda: gradient(cell('stone'), [(0, '#5a4400'), (0.35, '#b99a10'), (0.7, '#ecd43a'), (1, '#fff7b0')]),
    'obsidian': lambda: gradient(cell('coal'), [(0, '#0b0910'), (0.3, '#241d33'), (0.6, '#54457a'), (1, '#c9bdf0')]),
    'polar_pelt': lambda: gradient(cell('wolf_pelt'), [(0, '#7b766c'), (0.4, '#d9d3c4'), (0.75, '#f5f1e6'), (1, '#fffdf8')]),
    'deer_hide': lambda: hsv(cell('fox_pelt'), 4, 0.62, 0.86),
    'pearl': pearl,
    # food
    'crab_meat': lambda: gradient(cell('cave_crab'), [(0, '#4a140a'), (0.35, '#b8401f'), (0.7, '#f08a5a'), (1, '#ffe2cf')]),
    'cooked_crab': lambda: hsv(ImageOps.mirror(cell('cooked_cave_crab')), 12, 1.05, 1.02),
    'poison_mushroom': lambda: hsv(cell('chanterelle'), 245, 0.85, 0.9),
    'seafood_soup': lambda: hsv(cell('fish_soup'), -22, 1.5, 0.98),
    'frost_sorbet': sorbet,
    'swamp_stew': lambda: hsv(cell('chanterelle_soup'), 42, 0.8, 0.8),
    # gear
    'deer_pack': lambda: hsv(cell('backpack_hike'), -16, 1.15, 1.0, 34, 120),
    'sulfur_pack': lambda: hsv(cell('hot_pack'), 18, 1.0, 1.06),
    # the clock in the rain
    'ui_rain': rain,
}

if __name__ == '__main__':
    os.makedirs(RAW, exist_ok=True)
    only = sys.argv[1].split(',') if len(sys.argv) > 1 else list(ICONS)
    for iid in only:
        make = ICONS[iid]
        make().save(os.path.join(RAW, f'render_{iid}.png'))
        print('made', iid)

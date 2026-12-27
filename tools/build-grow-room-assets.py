"""Build grow-room assets from the hand-inked sprite sheet.

Usage: python tools/build-grow-room-assets.py [sheet.jpg] [root]
  sheet.jpg  defaults to assets/source/grow-room-sheet.jpg
  root       defaults to the repo root (parent of tools/)

Outputs:
  assets/basement_empty.png              800x500 empty isometric basement
  assets/front_street_corner.png         800x500 street-corner storefront (bonus art)
  assets/plants/<strain>/stage_1..4.png  transparent potted plant sprites for all
      12 cannabis strains of src/grow-content.js (bud, haze, skunk, kush, diesel,
      gelato, widow, runtz, hash, wax, rosin, moonrock). `bud` is the original
      green ink art; every other strain is a hue/saturation/value-shifted tint.
"""
import sys, os
from collections import deque
from PIL import Image
import numpy as np

ROOT = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHEET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'source', 'grow-room-sheet.jpg')
os.makedirs(os.path.join(ROOT, 'assets'), exist_ok=True)

im = Image.open(SHEET).convert('RGB')
a = np.asarray(im).astype(np.float32)

# ---------- base panels ----------
def panel(box):
    out = np.asarray(im.crop(box).resize((800, 500), Image.LANCZOS)).copy()
    # Snap near-black JPEG noise to a clean solid #000000 background.
    out[out.max(axis=2) <= 6] = 0
    return Image.fromarray(out, 'RGB')

panel((4, 8, 496, 318)).save(os.path.join(ROOT, 'assets', 'basement_empty.png'))
panel((512, 8, 1004, 318)).save(os.path.join(ROOT, 'assets', 'front_street_corner.png'))

# ---------- potted plant sprites (bottom row) ----------
SEGMENTS = [(176, 268), (357, 452), (536, 643), (712, 838)]
Y0, Y1 = 338, 560

def extract_stage(x0, x1):
    crop = a[Y0:Y1, x0:x1]
    lum = crop.max(axis=2)
    h, w = lum.shape
    bg_candidate = lum < 26
    exterior = np.zeros((h, w), dtype=bool)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_candidate[y, x] and not exterior[y, x]:
                exterior[y, x] = True; dq.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_candidate[y, x] and not exterior[y, x]:
                exterior[y, x] = True; dq.append((y, x))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not exterior[ny, nx] and bg_candidate[ny, nx]:
                exterior[ny, nx] = True; dq.append((ny, nx))
    alpha = np.where(exterior, np.clip((lum - 5.0) / 26.0, 0.0, 1.0), 1.0)
    rgba = np.zeros((h, w, 4), dtype=np.float32)
    rgba[..., :3] = crop
    rgba[..., 3] = alpha * 255.0
    ys, xs = np.nonzero(alpha > 0.06)
    bx0, bx1, by0, by1 = xs.min(), xs.max(), ys.min(), ys.max()
    pot_rows = slice(max(by0, by1 - 34), by1 + 1)
    cols = np.where((alpha[pot_rows] > 0.5).any(axis=0))[0]
    pot_cx = int(round((cols.min() + cols.max()) / 2.0))
    half = int(np.ceil(max(pot_cx - bx0, bx1 - pot_cx)))
    W = 2 * half + 1
    H = int(by1 - by0 + 1)
    out = np.zeros((H, W, 4), dtype=np.float32)
    for sy in range(by0, by1 + 1):
        for sx in range(pot_cx - half, pot_cx + half + 1):
            if 0 <= sx < w:
                out[sy - by0, sx - (pot_cx - half)] = rgba[sy, sx]
    return out

stages = [extract_stage(*seg) for seg in SEGMENTS]

# ---------- strain colour variants (hue-shift foliage only) ----------
def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0] / 255.0, rgb[..., 1] / 255.0, rgb[..., 2] / 255.0
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    df = mx - mn
    v = mx
    s = np.where(mx > 0, df / np.maximum(mx, 1e-6), 0.0)
    h = np.zeros_like(mx)
    m = df > 1e-6
    rm = m & (mx == r); gm = m & (mx == g) & ~rm; bm = m & (mx == b) & ~rm & ~gm
    h[rm] = (((g - b) / np.maximum(df, 1e-6))[rm]) % 6.0
    h[gm] = (((b - r) / np.maximum(df, 1e-6))[gm]) + 2.0
    h[bm] = (((r - g) / np.maximum(df, 1e-6))[bm]) + 4.0
    h *= 60.0
    return h, s, v

def hsv_to_rgb(h, s, v):
    c = v * s
    hp = (h / 60.0) % 6.0
    x = c * (1.0 - np.abs(hp % 2.0 - 1.0))
    m = v - c
    r = np.zeros_like(c); g = np.zeros_like(c); b = np.zeros_like(c)
    for i, (rr, gg, bb) in enumerate([(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)]):
        sel = (hp >= i) & (hp < i + 1)
        r[sel] = rr[sel] if isinstance(rr, np.ndarray) else rr
        g[sel] = gg[sel] if isinstance(gg, np.ndarray) else gg
        b[sel] = bb[sel] if isinstance(bb, np.ndarray) else bb
    return np.stack([(r + m) * 255.0, (g + m) * 255.0, (b + m) * 255.0], axis=-1)

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)

# One tint per cannabis strain, in catalogue order (src/grow-content.js).
VARIANTS = {
    'bud':      None,                                        # classic green ink art
    'haze':     {'hue': -34.0, 'sat': 1.20, 'val': 1.30},    # lemon-yellow haze
    'skunk':    {'hue': 40.0,  'sat': 1.25, 'val': 0.92},    # deep teal skunk
    'kush':     {'hue': 95.0,  'sat': 1.10, 'val': 1.00},    # blue-green kush
    'diesel':   {'hue': -70.0, 'sat': 1.25, 'val': 1.10},    # amber-orange diesel
    'gelato':   {'hue': 150.0, 'sat': 1.10, 'val': 1.15},    # violet gelato
    'widow':    {'hue': 70.0,  'sat': 0.55, 'val': 1.45},    # frosty white widow
    'runtz':    {'hue': 165.0, 'sat': 1.10, 'val': 1.25},    # pink runtz
    'hash':     {'hue': -75.0, 'sat': 0.85, 'val': 0.80},    # earthy brown hash
    'wax':      {'hue': -48.0, 'sat': 1.35, 'val': 1.45},    # golden shatter
    'rosin':    {'hue': -62.0, 'sat': 1.30, 'val': 1.20},    # honey rosin
    'moonrock': {'hue': 120.0, 'sat': 0.95, 'val': 0.72},    # dark purple moonrock
}

def tint(sprite, cfg):
    if cfg is None:
        return sprite
    out = sprite.copy()
    rgb = sprite[..., :3]
    h, s, v = rgb_to_hsv(rgb)
    w = (smoothstep(52, 72, h) * (1.0 - smoothstep(168, 188, h))
         * smoothstep(0.12, 0.30, s) * smoothstep(0.05, 0.15, v))
    h2 = (h + cfg['hue'] * w) % 360.0
    s2 = np.clip(s * (1.0 + (cfg['sat'] - 1.0) * w), 0.0, 1.0)
    v2 = np.clip(v * (1.0 + (cfg['val'] - 1.0) * w), 0.0, 1.0)
    out[..., :3] = hsv_to_rgb(h2, s2, v2)
    return out

for strain_id, cfg in VARIANTS.items():
    d = os.path.join(ROOT, 'assets', 'plants', strain_id)
    os.makedirs(d, exist_ok=True)
    for i, st in enumerate(stages):
        img = Image.fromarray(tint(st, cfg).clip(0, 255).round().astype(np.uint8), 'RGBA')
        img.save(os.path.join(d, 'stage_%d.png' % (i + 1)))
        print(strain_id, 'stage', i + 1, img.size)
print('done')

#!/usr/bin/env python3
"""The user's nine bow sheets (Gemini, flat magenta) -> effects/bows/<name>.webp: background keyed out, and the patch of earth
painted under many of the pictures taken away (they lie on every kind of floor). `python3 tools/bow-sheets.py <folder with <name>.jpg>`,
then `python3 tools/cut-sprites.py bows`. Names: arrows bomb trap cage ice_lava magic lion dragon breath."""
import os, sys, subprocess, tempfile
import numpy as np
from PIL import Image
from scipy import ndimage
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# cell -> from how far down its picture the earth may be looked for
EARTH = {'arrows': {18: .6, 19: .75}, 'bomb': {**{i: .45 for i in (1, 2, 3, 4, 11)}, **{i: .75 for i in (6, 7, 8, 9, 10)}},
         'trap': {i: .4 for i in (1, 2, 3, 4, 5, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)}, 'cage': {i: .8 for i in (1, 2, 3, 6, 7, 8, 12)}}
PINK = {'arrows': (19,), 'cage': tuple(range(1, 19))} # left over from the magenta, where nothing is meant to be pink

def earth(a):
    r, g, b = [a[..., i].astype(float) for i in range(3)]
    mx = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b); d = mx - mn + 1e-6; s = d / (mx + 1e-6); v = mx / 255
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return ((hue < 32) | (hue > 345)) & (s > 0.18) & (s < 0.52) & (v > 0.44) & (v < 0.86)

def strip(cell, frm):
    a = np.array(cell); al = a[..., 3]; ys = np.where(al > 40)[0]
    if not len(ys): return cell
    top, bot = ys.min(), ys.max(); low = np.zeros(al.shape, bool); low[int(top + (bot - top) * frm):] = True
    m = ndimage.binary_opening(earth(a) & low & (al > 0), iterations=1)
    lab, k = ndimage.label(m)
    if k: # only broad patches and what touches the open: flecks of the same colour inside a root or a stone stay
        open_ = ndimage.binary_dilation(al < 25, iterations=3); sz = ndimage.sum(m, lab, range(1, k + 1)); touch = ndimage.sum(open_ & m, lab, range(1, k + 1))
        ok = np.array([sz[i] > 1500 or (touch[i] > 0 and sz[i] > 60) for i in range(k)]); m = m & ok[np.maximum(lab, 1) - 1]
    keep = (al > 25) & ~m
    lab, n = ndimage.label(keep) # crumbs left over
    if n:
        size = ndimage.sum(keep, lab, range(1, n + 1)); big = size.max(); cy = ndimage.center_of_mass(keep, lab, range(1, n + 1))
        for i in range(n):
            if size[i] < max(260, big * 0.004) and cy[i][0] > top + (bot - top) * 0.6: keep[lab == i + 1] = False
    keep = ndimage.binary_dilation(keep, iterations=1) & ~m
    a[..., 3] = np.minimum(al, (np.clip(ndimage.uniform_filter(keep.astype(float), 3) * 1.5, 0, 1) * 255).astype(np.uint8))
    return Image.fromarray(a)

def unpink(cell):
    a = np.array(cell).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = (np.minimum(r, b) - g > 8) & (r - b < 70)
    a[..., 0] = np.where(m, np.minimum(r, g + 12), r); a[..., 2] = np.where(m, np.minimum(b, g), b)
    return Image.fromarray(a.astype(np.uint8))

def grid(name): return (4, 4) if name in ('lion', 'dragon') else (2, 3) if name == 'breath' else (5, 4)

def main(src):
    for name in 'arrows bomb trap cage ice_lava magic lion dragon breath'.split():
        jpg = f'{src}/{name}.jpg'
        if not os.path.exists(jpg): continue
        tmp = tempfile.mktemp(suffix='.webp'); subprocess.run([sys.executable, f'{ROOT}/tools/key-magenta.py', jpg, tmp], check=True, stdout=subprocess.DEVNULL)
        im = Image.open(tmp).convert('RGBA'); os.remove(tmp); cols, rows = grid(name); w, h = im.width / cols, im.height / rows
        for n in range(1, cols * rows + 1):
            box = (round((n - 1) % cols * w), round((n - 1) // cols * h), round((n - 1) % cols * w + w), round((n - 1) // cols * h + h)); c = im.crop(box)
            if n in EARTH.get(name, {}): c = strip(c, EARTH[name][n])
            if n in PINK.get(name, ()): c = unpink(c)
            im.paste(c, box[:2])
        im.save(f'{ROOT}/effects/bows/{name}.webp', 'WEBP', quality=94, alpha_quality=100, method=6); print(name, im.size)

if __name__ == '__main__': main(sys.argv[1])

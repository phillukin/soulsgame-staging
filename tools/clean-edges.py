#!/usr/bin/env python3
"""The tree house's boughs and trunk had a ragged outline (the user noticed it looked choppy). This smooths their edge and draws an even dark line along it, in
background/forest/treehouse-smooth.webp, inside BOX only: leaves, vines and the house keep their shapes. Run it again after tools/smooth-house.py, then `python3 tools/cut-sprites.py forest`."""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'background/forest/treehouse-smooth.webp')
BOX, SOFT, LINE, INK = (700, 1000, 2450, 2029), 3.5, 5.0, np.array([30, 17, 13.])  # x0, y0, x1, y1; blur of the edge; width of the line; its color
im = np.asarray(Image.open(PATH).convert('RGBA')).astype(float); x0, y0, x1, y1 = BOX; a = im[y0:y1, x0:x1]
solid = a[..., 3] > 127
r = 11; yy, xx = np.mgrid[-r:r + 1, -r:r + 1]; disk = xx * xx + yy * yy <= r * r
thick = nd.binary_opening(solid, disk)
# what sticks out far from the wood is a vine or a twig: it stays as painted, all of it, down to where it joins. Short bumps are the ragged edge
part, n = nd.label(solid & ~thick, np.ones((3, 3))); far = nd.maximum(nd.distance_transform_edt(~thick), part, np.arange(1, n + 1))
thin = np.isin(part, np.nonzero(far > 10)[0] + 1)
soft = nd.gaussian_filter(thick.astype(float), SOFT); alpha = np.clip((soft - 0.5) * SOFT * 2.5 + 0.5, 0, 1)
alpha = np.where(thin, a[..., 3] / 255, alpha)
at = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True); rgb = a[..., :3][at[0], at[1]]  # where the edge grows, the color runs on
inside = nd.distance_transform_edt(alpha > 0.5); ink = np.clip(LINE + 0.5 - inside, 0, 1) * ~thin * (alpha > 0)
rgb = rgb * (1 - ink[..., None]) + INK * ink[..., None]
new = np.dstack([rgb, alpha * 255])
# fades in from the box's own sides, so that nothing steps where it ends
h, w = solid.shape; ramp = lambda n, lo, hi: np.minimum(np.clip(np.arange(n) / 40, 0, 1) if lo else 1, np.clip(np.arange(n)[::-1] / 40, 0, 1) if hi else 1) * np.ones(n)
k = (ramp(h, True, False)[:, None] * ramp(w, True, True)[None, :])[..., None]
im[y0:y1, x0:x1] = a * (1 - k) + new * k
Image.fromarray((im + .5).clip(0, 255).astype('u1'), 'RGBA').save(PATH, quality=93, alpha_quality=95, method=6)

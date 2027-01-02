#!/usr/bin/env python3
"""Cut the big art sheets into small ready-made sprite packs. Run after changing any sheet in character/, background/, effects/ or creatures/.

    python3 tools/cut-sprites.py creatures [bear ...]   only the creature sheets, using the frame boxes in js/creatures.js. Leaves every other pack alone
    python3 tools/cut-sprites.py guard        only effects/guard.webp (block ward and parry burst, 4 x 4 frames)
    python3 tools/cut-sprites.py forest       only background/forest (the hub), using the boxes in FOREST below
    python3 tools/cut-sprites.py flesh        only background/flesh (the Bleeding Dark), using the boxes in FLESH below
    python3 tools/cut-sprites.py arts         only the greatswords' Q moves (effects/greatsword-arts.webp, effects/dragon-form.webp)
    python3 tools/cut-sprites.py maces        only the maces' Q moves (effects/mace-arts.webp, effects/dragonling.webp)
    python3 tools/cut-sprites.py weapons      only the greatswords, bows, maces and spears (character/<kind>.webp), as sword_16 to sword_75
    python3 tools/cut-sprites.py armor        only armor sets 31 to 42 and every chest (ARMOR below), white cut out first with tools/key-white.py
    python3 tools/cut-sprites.py armor chest  only the chests of all sets
    python3 tools/cut-sprites.py              everything (needs: pip install playwright pillow, and a Chromium for playwright)

It opens the game with the packs blocked, so the game slices the original sheets itself, then saves exactly those sprites:
    character/parts, background/parts, effects/parts   one lossless WebP per piece of gear, skill effect or cave set
    data/sprite-packs.json                             where each sprite sits in its pack, plus a hash so browsers notice changes
"""
import base64, functools, hashlib, http.server, io, json, os, re, shutil, sys, threading
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
THUMB = 112
GRAB = '''() => {
  const seen = new Map(), out = { names: {}, pixels: [], cave: CAVE_SHEET_DEFS.map(d => d.keys) };
  for (const [kind, set] of [['s', spriteParts], ['c', caveParts]]) for (const name in set) {
    const c = set[name]; if (!c || !c.width) continue;
    if (kind === 's' && CREATURES[name.split('_')[0]]) continue; // cut_creatures() does these
    if (!seen.has(c)) { seen.set(c, out.pixels.length); out.pixels.push(c.toDataURL('image/png')); }
    out.names[kind + ':' + name] = seen.get(c);
  }
  return out;
}'''

def page_on(use):
    """Serve the game, open it with the packs blocked, and return use(page)"""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    Quiet.extensions_map['.webp'] = 'image/webp'
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
    srv.handle_error = lambda *a: None   # the page is closed while it is still loading other art
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        pg.route('**/sprite-packs.json*', lambda r: r.abort())
        pg.goto(f'http://127.0.0.1:{srv.server_port}/index.html', wait_until='commit')
        r = use(pg); b.close()
    srv.shutdown()
    return r

def grab():
    def use(pg):
        pg.wait_for_function('typeof initialLoadDone !== "undefined" && initialLoadDone', timeout=300000, polling=250)
        assert pg.evaluate('Object.keys(sourceSheetImgs).length === Object.keys(SHEET_FILES).length'), 'a sheet is missing'
        return pg.evaluate(GRAB)
    r = page_on(use)
    r['pixels'] = [Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGBA') for u in r['pixels']]
    return r

def pack_of(name, cave):
    kind, n = name.split(':', 1)
    if kind == 'c':
        return next((f'background/parts/cave_{i + 1}' for i, keys in enumerate(cave) if n in keys), None)
    if n.startswith('blood_'): return 'effects/parts/blood'
    m = re.match(r'vfx_q(\d+)_', n)
    if m: return f'effects/parts/vfx_{m[1]}'
    m = re.match(r'(arms|legs)_(\d+)_', n)
    if m: return f'character/parts/{m[1]}_{m[2]}'
    m = re.match(r'chest_(\d+)$', n)
    if m: return f'character/parts/chest_{m[1]}'
    m = re.match(r'(?:sprint)?head_(.+?)(?:_dead)?$', n)
    if m: return f'character/parts/head_{m[1]}'
    if re.match(r'(sword|helmet)_\d+$|shield_s\d+$', n): return 'character/parts/' + n
    return None

def atlas(sprites, wide=2048):
    """Shelf-pack {key: image}; returns the sheet and {key: [x, y, w, h]}"""
    order = sorted(sprites, key=lambda k: (-sprites[k].height, k))
    limit = max(max(i.width for i in sprites.values()), min(wide, int(sum((i.width + 1) * (i.height + 1) for i in sprites.values()) ** 0.5 * 1.15)))
    x = y = row = 0; at = {}
    for k in order:
        i = sprites[k]
        if x and x + i.width > limit: x, y, row = 0, y + row + 1, 0
        at[k] = [x, y, i.width, i.height]; x += i.width + 1; row = max(row, i.height)
    sheet = Image.new('RGBA', (max(a[0] + a[2] for a in at.values()), max(a[1] + a[3] for a in at.values())))
    for k, a in at.items(): sheet.paste(sprites[k], (a[0], a[1]))
    return sheet, at

def cut_creatures(only=()):
    """The sheets named in js/creatures.js -> creatures/parts/creature_<kind>.webp, one picture per frame named <kind>_<pose>_<n>"""
    def use(pg):
        pg.wait_for_function('typeof CREATURES !== "undefined"', timeout=60000)
        pg.wait_for_function('typeof BORROWED !== "undefined"', timeout=60000) # js/beasts.js is in as well
        return pg.evaluate('JSON.parse(JSON.stringify(CREATURES))')
    built = {}
    if not only: shutil.rmtree(f'{ROOT}/creatures/parts', ignore_errors=True)
    os.makedirs(f'{ROOT}/creatures/parts', exist_ok=True)
    for kind, d in page_on(use).items():
        if not d['frames'] or (only and kind not in only): continue # drawn from other art (js/crimson.js), or not asked for
        path = f'creatures/parts/creature_{kind}'; art = {}; cut = {}
        for pose, frames in d['frames'].items():
            k = d.get('cutBy', {}).get(pose, d.get('cutTo', 1))
            file = d.get('sheets', {}).get(pose) or d['sheet']
            if file not in art: art[file] = Image.open(f'{ROOT}/{file}').convert('RGBA')
            for i, (x, y, w, h, *_) in enumerate(frames):
                c = art[file].crop((x, y, x + w, y + h))
                cut[f'{kind}_{pose}_{i}'] = c if k == 1 or w < 200 else c.convert('RGBa').resize((round(w * k), round(h * k)), Image.LANCZOS).convert('RGBA')
        for n, c in cut.items(): assert c.getbbox(), n + ' is empty: check its box in js/creatures.js'
        sheet, at = atlas(cut); buf = io.BytesIO(); sheet.save(buf, 'WEBP', **(dict(quality=d['lossy'], alpha_quality=98, method=6) if d.get('lossy') else dict(lossless=True, quality=90, method=5))); data = buf.getvalue() # `lossy`: art that came as a JPEG
        open(f'{ROOT}/{path}.webp', 'wb').write(data)
        built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in cut]}
    return built

def cut_guard():
    """effects/guard.webp, 4 x 4 equal frames -> effects/parts/guard.webp as guard_<row>_<column>. Whole frames, so they all share one centre"""
    im = Image.open(f'{ROOT}/effects/guard.webp').convert('RGBa'); c = im.width // 4
    sheet, at = atlas({f'guard_{r}_{i}': im.crop((i * c, r * c, i * c + c, r * c + c)).resize((384, 384), Image.LANCZOS).convert('RGBA') for r in range(4) for i in range(4)})
    buf = io.BytesIO(); sheet.save(buf, 'WEBP', lossless=True, quality=90, method=5); data = buf.getvalue()
    open(f'{ROOT}/effects/parts/guard.webp', 'wb').write(data)
    return {'effects/parts/guard': {'file': 'effects/parts/guard.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in sorted(at)]}}

# The greatswords' Q moves (js/greatsword-arts.js): 20 effects in 5 x 4 cells, and the dragon form, by the boxes in DRAKE_ART there
DRAKE_CUT, DREAD_CUT, SMALL_CUT = 1, 1.4, .88 # cut from the sheet at twice the size (tools/dragon-sharp.py). Sangrath is shown 1.19 times as big as his art, so he needs more of it. SMALL_CUT: both again for phones, in `small`
def drake_frames():
    Image.MAX_IMAGE_PIXELS = None
    im = Image.open(f'{ROOT}/effects/dragon-form-2x.webp').convert('RGBA'); boxes = json.loads(re.search(r'^const DRAKE_ART = (.*);$', open(f'{ROOT}/js/greatsword-arts.js').read(), re.M).group(1))
    return lambda k, skip='-': {n: im.crop(tuple(v * 2 for v in (b[0], b[1], b[0] + b[2], b[1] + b[3]))).convert('RGBa').resize((round(b[2] * k), round(b[3] * k)), Image.LANCZOS).convert('RGBA') for n, b in boxes.items() if not re.match(skip, n)}
def cut_arts():
    """effects/greatsword-arts.webp -> effects/parts/arts.webp as art_1 to art_20 (whole cells), effects/dragon-form.webp -> effects/parts/drake.webp as drk_<frame>"""
    built = {}
    def save(name, pics, quality=90):
        img, at = atlas(pics, 4096); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=quality, alpha_quality=95, method=6); data = buf.getvalue(); path = f'effects/parts/{name}' # slightly lossy: these came from JPEGs
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    im = Image.open(f'{ROOT}/effects/greatsword-arts.webp').convert('RGBA'); c = im.width // 5
    save('arts', {f'art_{i + 1}': im.crop((i % 5 * c, i // 5 * c, i % 5 * c + c, i // 5 * c + c)) for i in range(20)})
    frames = drake_frames()
    for name, k in (('drake', DRAKE_CUT), ('drake_s', SMALL_CUT)): save(name, {f'drk_{n}': c for n, c in frames(k).items()}, 84)
    built['effects/parts/drake']['small'] = built.pop('effects/parts/drake_s')
    return built

# The maces' Q moves (js/mace-arts.js): 20 effects in 5 x 4 cells, and the dragonling in 4 x 4. New sheets: cut the blue out with tools/key-blue.py first.
LEG_CUT = [(385, 415), (470, 372), (530, 338), (640, 358), (655, 420), (745, 420), (712, 478), (748, 585), (738, 655), (690, 690), (585, 652), (565, 765), (450, 755), (436, 610), (380, 560)] # in 900ths of its cell: only the wound, so it fits any armor
def cut_mace_arts():
    """effects/mace-arts.webp -> effects/parts/maces.webp as mart_1 to mart_20, effects/dragonling.webp -> effects/parts/whelp.webp as whelp_1 to whelp_16. Whole cells, so nothing jumps"""
    built = {}
    def save(name, pics, quality=90):
        img, at = atlas(pics, 4096); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=quality, alpha_quality=95, method=6); data = buf.getvalue(); path = f'effects/parts/{name}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    def small(im, side): return im.convert('RGBa').resize((side, side), Image.LANCZOS).convert('RGBA')
    im = Image.open(f'{ROOT}/effects/mace-arts.webp').convert('RGBA'); w, h = im.width / 5, im.height / 4; pics = {}
    for i in range(20):
        c = im.crop((round(i % 5 * w), round(i // 5 * h), round(i % 5 * w + w), round(i // 5 * h + h))); n = i + 1; r, g, b, a = c.split()
        if n in (1, 2, 3): b = ImageChops.darker(b, g.point(lambda v: round(v * .62)))                    # acid: no blue left from the background
        elif n not in (16, 19, 20): b = ImageChops.darker(b, ImageChops.lighter(g.point(lambda v: round(v * .95)), r.point(lambda v: round(v * .20)))) # warm art: no violet in glows and dust
        c = Image.merge('RGBA', (r, g, b, a))
        if n == 4: mask = Image.new('L', c.size); ImageDraw.Draw(mask).polygon([(x * c.width / 900, y * c.height / 900) for x, y in LEG_CUT], fill=255); c.putalpha(ImageChops.multiply(c.getchannel('A'), mask.filter(ImageFilter.GaussianBlur(3))))
        pics[f'mart_{n}'] = small(c, 420)
    save('maces', pics)
    im = Image.open(f'{ROOT}/effects/dragonling.webp').convert('RGBA'); w = im.width // 4
    r, g, b, a = im.split(); im = Image.merge('RGBA', (r, ImageChops.darker(g, r.point(lambda v: round(v * 1.05))), ImageChops.darker(b, r.point(lambda v: round(v * 1.06))), a)) # charcoal, not blue
    save('whelp', {f'whelp_{i + 1}': small(im.crop((i % 4 * w, i // 4 * w, i % 4 * w + w, i // 4 * w + w)), 400) for i in range(16)})
    return built

# The bows' Q moves (js/bow-arts.js): the user's sheets in effects/bows/ (tools/bow-sheets.py). One pack a bow, so that only the one in hand is loaded
BOW_ART = {1: {'arrows': (16, 19)}, 2: {'bomb': range(1, 12)}, 3: {'bomb': range(12, 21)}, 4: {'magic': range(1, 8)}, 5: {}, 6: {'trap': range(1, 7)}, 7: {'trap': range(7, 11)},
           8: {'magic': (20,), 'lion': range(1, 17)}, 9: {'magic': range(8, 12)}, 10: {'dragon': range(1, 17)}, 11: {'magic': range(12, 20)}, 12: {'trap': range(12, 21)},
           13: {'cage': range(1, 16)}, 14: {'ice_lava': (1, 2, 3, 4, 5, 11, 12, 13)}, 15: {'ice_lava': (6, 7, 8, 9, 10, 16, 17)}}
# The mount's flapping and gliding pictures 1, 2, 5 and 6 came without front arms (the user noticed): they get those of picture 4. In parts of the 512 px cell
ARM_NEAR = [(303,276),(318,267),(332,272),(340,290),(330,305),(322,318),(313,326),(320,346),(337,362),(345,372),(352,384),(350,392),(345,394),(335,404),(328,402),(328,392),(312,394),(311,390),(318,385),(321,379),(319,366),(312,354),(300,349),(290,343),(284,337),(276,333),(276,326),(284,322),(292,326),(290,318),(294,305),(297,290)]
ARM_FAR = [(322,322),(348,314),(360,330),(366,340),(377,354),(383,368),(384,388),(377,395),(367,402),(364,398),(369,390),(357,387),(356,381),(369,378),(364,369),(357,376),(353,374),(358,362),(356,357),(346,350),(336,343)]
def mount_arms(im):
    s = im.width // 4; k = s / 512; src = im.crop((3 * s, 0, 4 * s, s))
    def piece(poly):
        m = Image.new('L', src.size, 0); ImageDraw.Draw(m).polygon([(x * k, y * k) for x, y in poly], fill=255)
        p = src.copy(); p.putalpha(ImageChops.multiply(src.getchannel('A'), m.filter(ImageFilter.GaussianBlur(1.2)))); return p
    near, far = piece(ARM_NEAR), piece(ARM_FAR)
    # where the saddle lies, which says how far the body is from picture 4's
    box = tuple(round(v * k) for v in (255, 258, 302, 322)); tpl = np.array(src.crop(box).convert('RGB'), float)
    for n in (1, 2, 5, 6):
        at = ((n - 1) % 4 * s, (n - 1) // 4 * s); cell = im.crop((*at, at[0] + s, at[1] + s)); rgb = np.array(cell.convert('RGB'), float)
        def miss(d): x, y = box[0] + d[0], box[1] + d[1]; return np.abs(rgb[y:y + tpl.shape[0], x:x + tpl.shape[1]] - tpl).mean()
        dx, dy = min(((x, y) for x in range(-round(30 * k), round(30 * k) + 1, 2) for y in range(-round(60 * k), round(60 * k) + 1, 2)), key=miss)
        out = Image.new('RGBA', cell.size); out.alpha_composite(far.transform(far.size, Image.AFFINE, (1, 0, -dx, 0, 1, -dy), Image.BICUBIC)); out.alpha_composite(cell)
        out.alpha_composite(near.transform(near.size, Image.AFFINE, (1, 0, -dx, 0, 1, -dy), Image.BICUBIC)); im.paste(out, at)
        print('mount arms', n, dx, dy)
    return im
# The impaled arrow (trap 7) came with an orange patch of flesh and splashes at its tip: only the arrow stays, its head in the armor (user's wish)
ARROW_IN = [(0,0),(.49,0),(.49,.41),(.672,.500),(.655,.545),(.47,.49),(.38,.515),(0,.515)] # parts of the cell
# The bone cage's front bars alone (cells 5 to 8), which are drawn over whoever sits in it: the ribs and spine painted behind them are cut away
def cage_front(c, five):
    bars = five.getchannel('A').point(lambda v: 255 if v > 60 else 0); w, h = c.size
    row = [bars.getpixel((x, round(h * 0.70))) for x in range(w)] # between the bars, the far side of the floor ring goes too
    d = ImageDraw.Draw(bars)
    for x in range(w):
        if not row[x]: d.line([(x, round(h * 0.73)), (x, round(h * 0.835))], fill=0)
    c.putalpha(ImageChops.multiply(c.getchannel('A'), bars.filter(ImageFilter.GaussianBlur(0.7)))); return c
# The delayed star stuck in somebody (bomb 12 to 14) came with a burst at its tip: cut off there, so that the shaft ends in the armor (user's wish)
STAR_IN = [(0,0),(.47,0),(.47,.39),(.665,.497),(.632,.560),(.45,.49),(.41,.53),(0,.53)] # parts of the cell
def trimmed(c, shape, soft=0.7):
    m = Image.new('L', c.size, 0); ImageDraw.Draw(m).polygon([(x * c.width, y * c.height) for x, y in shape], fill=255)
    c.putalpha(ImageChops.multiply(c.getchannel('A'), m.filter(ImageFilter.GaussianBlur(soft)))); return c
def cut_bows():
    built = {}
    grids = {'lion': (4, 4), 'dragon': (4, 4), 'breath': (2, 3)}; sheets = {}
    for bow, want in BOW_ART.items():
        pics = {}
        for sheet, cells in [('arrows', (bow,)), *want.items()]:
            if sheet not in sheets: im = Image.open(f'{ROOT}/effects/bows/{sheet}.webp').convert('RGBA'); sheets[sheet] = mount_arms(im) if sheet == 'dragon' else im
            im = sheets[sheet]; cols, rows = grids.get(sheet, (5, 4)); w, h = im.width / cols, im.height / rows
            for n in cells:
                c = im.crop((round((n - 1) % cols * w), round((n - 1) // cols * h), round((n - 1) % cols * w + w), round((n - 1) // cols * h + h)))
                if sheet == 'trap' and n == 7: c = trimmed(c, ARROW_IN)
                if sheet == 'bomb' and n in (12, 13, 14): c = trimmed(c, STAR_IN)
                if sheet == 'cage' and n in (5, 6, 7, 8):
                    five = im.crop((round(4 * w), 0, round(5 * w), round(h))).resize(c.size); f = cage_front(c.copy(), five)
                    pics[f'b_cagefront_{n}'] = f.convert('RGBa').resize((380, round(380 * f.height / f.width)), Image.LANCZOS).convert('RGBA')
                side = 512 if sheet == 'dragon' else 300 if sheet in ('arrows', 'trap') else 380
                pics[f'b_{sheet}_{n}'] = c.convert('RGBa').resize((side, round(side * c.height / c.width)), Image.LANCZOS).convert('RGBA')
        img, at = atlas(pics, 4096); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=90, alpha_quality=95, method=6); data = buf.getvalue(); path = f'effects/parts/bowfx_{bow}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    return built

# The Bleeding Dark (js/crimson.js): the dragon form and the dragonling again, in blood red. No art of their own: `python3 tools/cut-sprites.py crimson` after either sheet changes
def cut_crimson():
    """effects/dragon-form.webp -> effects/parts/dread.webp as drd_<frame> (Sangrath), effects/dragonling.webp -> effects/parts/redwhelp.webp as rwh_1 to rwh_16"""
    import numpy as np
    built = {}
    def bloody(im, dark, amount): # hide and wings to the colour of old blood, whatever glows stays as it was
        a = np.asarray(im.convert('RGBA')).astype('f4'); c, al = a[..., :3], a[..., 3:]; hi, lo = c.max(-1, keepdims=True), c.min(-1, keepdims=True); L = (c * [.3, .59, .11]).sum(-1, keepdims=True)
        glow = np.clip((hi - 170) / 50, 0, 1) * np.clip((hi - lo - 90) / 50, 0, 1); warm = np.clip((c[..., :1] - c[..., 2:3]) / 70, 0, 1) # wings and belly take more of it than the back
        red = np.concatenate([L * (1.30 + .55 * warm) * dark + 9, L * (.42 + .10 * warm) * dark, L * (.40 + .04 * warm) * dark], -1); k = amount * (.50 + .50 * warm) * (1 - glow) # the back stays nearly black, or he is lost in the red mist
        return Image.fromarray(np.concatenate([np.clip(c * (1 - k) + red * k, 0, 255), al], -1).astype('u1'), 'RGBA')
    def save(name, pics):
        img, at = atlas(pics, 4096); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=84, alpha_quality=95, method=6); data = buf.getvalue(); path = f'effects/parts/{name}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    frames = drake_frames(); dead = Image.open(f'{ROOT}/effects/dread-dead.webp').convert('RGBa') # Sangrath lying: the dragonling's pose, laid flat by tools/dragon-sharp.py. 690 wide in art px
    for name, k in (('dread', DREAD_CUT), ('dread_s', SMALL_CUT)):
        pics = {f'drd_{n}': bloody(c, .92, .86) for n, c in frames(k, 'morph|grab|run').items()}
        pics['drd_dead'] = bloody(dead.resize((round(690 * k), round(690 * k * dead.height / dead.width)), Image.LANCZOS).convert('RGBA'), .92, .86); save(name, pics)
    built['effects/parts/dread']['small'] = built.pop('effects/parts/dread_s')
    im = Image.open(f'{ROOT}/effects/dragonling.webp').convert('RGBA'); w = im.width // 4
    save('redwhelp', {f'rwh_{i + 1}': bloody(im.crop((i % 4 * w, i // 4 * w, i % 4 * w + w, i // 4 * w + w)).convert('RGBa').resize((400, 400), Image.LANCZOS).convert('RGBA'), 1.08, .84) for i in range(16)})
    return built

# The hub's art. New sheets come on flat blue: cut that out first with tools/key-blue.py.
# sheet: { name: [left, top, right, bottom, size] }. Rough boxes: empty margins are trimmed off. `size` shrinks what is only ever shown small.
FOREST = {
    'trees': {'oak': [40, 240, 1040, 1270, 1], 'maple': [1045, 240, 1758, 1270, 1], 'bare_tree': [1762, 240, 2530, 1270, 1]},
    'giant': {'giant_base': [20, 130, 1072, 1400, 1], 'giant_crown': [1488, 110, 2560, 1320, 1]},
    'boughs': {'bough_long': [40, 70, 820, 450, .85], 'bough_mid': [975, 110, 1610, 400, .85], 'bough_short': [1915, 110, 2390, 420, .85], 'bough_moss': [920, 560, 1660, 945, .85],
               'bough_dead': [1800, 560, 2480, 900, .85], 'bough_full': [40, 1050, 820, 1385, .85], 'bough_plank': [990, 1030, 1600, 1415, .85], 'clump': [1910, 1040, 2390, 1390, .85]},
    'ground': {'ground_l': [90, 150, 770, 436, .7], 'ground_mid': [950, 150, 1625, 436, .7], 'ground_r': [1805, 150, 2485, 436, .7], 'ground_flag': [1805, 665, 2485, 920, .7],
               'ground_ledge': [1020, 1065, 1550, 1400, .7], 'mound': [1755, 1175, 2540, 1405, .7]},
    'leaves': {'leaf_0': [100, 80, 540, 430, .12], 'leaf_1': [750, 60, 1190, 445, .12], 'leaf_2': [1385, 90, 1840, 415, .12], 'leaf_3': [2050, 80, 2460, 420, .12],
               'leaf_pile': [40, 620, 610, 925, .55], 'litter': [680, 710, 1260, 905, .5], 'fern': [1335, 560, 1890, 920, .55], 'thorn': [1960, 570, 2520, 910, .6],
               'dry_grass': [40, 1030, 612, 1375, .5], 'mushrooms': [695, 1160, 1240, 1385, .5], 'log': [1325, 1095, 1900, 1390, .6], 'stump': [1970, 1080, 2530, 1395, .5]},
    'ruins': {'arch': [110, 25, 755, 470, 1], 'column': [1110, 30, 1465, 475, 1], 'column_stub': [1940, 170, 2350, 475, .7], 'window_wall': [110, 505, 745, 950, 1], 'low_wall': [920, 655, 1655, 950, .8],
              'steps': [1860, 570, 2430, 950, .8], 'statue': [255, 995, 605, 1420, 1], 'graves': [955, 1085, 1625, 1415, .7], 'rubble': [1800, 1115, 2480, 1415, .7]},
    'camp': {'tent': [60, 25, 805, 465, .9], 'tent_small': [970, 85, 1610, 455, .8], 'bedroll': [1870, 140, 2420, 435, .4], 'fire_pit': [170, 690, 675, 930, .6], 'campfire': [1030, 510, 1535, 930, .6],
             'bench': [1850, 590, 2445, 930, .5], 'pot': [215, 985, 640, 1415, .5], 'lantern': [1165, 990, 1460, 1425, .7], 'chest': [1910, 1050, 2385, 1415, .35]},
    'merchant': {'wagon': [65, 105, 830, 645, 1], 'stall': [950, 105, 1630, 640, .8], 'crates': [1820, 195, 2460, 635, .6], 'board': [125, 810, 735, 1395, .6], 'sign': [1085, 800, 1500, 1395, .6],
                 'cave_mouth': [1740, 810, 2535, 1395, 1.25]},
}
def level_house(im, box, corner, left, right):
    import numpy as np
    a = np.asarray(im.crop(box)).astype(float); h, w = a.shape[:2]; x = np.arange(w) + box[0]; a[..., :3] *= a[..., 3:] / 255
    drop = np.where(x < corner, (corner - x) * left, (x - corner) * right); out = np.zeros((h + int(drop.max()) + 2, w, 4))
    for i, d in enumerate(drop):
        n, t = int(d), d - int(d); out[n:n + h, i] += a[:, i] * (1 - t); out[n + 1:n + 1 + h, i] += a[:, i] * t
    out[..., :3] = np.where(out[..., 3:] > 0, out[..., :3] * 255 / np.maximum(out[..., 3:], 1e-3), 0)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')
def close_doorway(im):
    """The manor's inside wall has an open doorway painted in it, yet the wall is solid: planks like the wall's own fill it, held by two boards nailed across"""
    import numpy as np
    from PIL import ImageDraw
    a = np.asarray(im).copy(); x0, x1 = 548, 588; X0, X1 = 606, 652 # the doorway, and the piece of wall beside it that is copied
    top = lambda x: 280 + (x - 540) * .30; foot = lambda x: 403 + (x - 540) * .43; TOP = lambda x: 284 + (x - 597) * .02; FOOT = lambda x: 420 + (x - 597) * .43
    src = np.asarray(im).astype(float)
    for x in range(x0, x1):
        X = X0 + (x - x0) / (x1 - x0) * (X1 - X0); i = int(X); t0, f0 = top(x), foot(x)
        for y in range(int(t0), int(f0) + 1):
            Y = TOP(X) + 6 + (y - t0) / (f0 - t0) * (FOOT(X) - TOP(X) - 10); c = src[int(Y), i, :3] * (.66 + .16 * (x - x0) / (x1 - x0)); a[y, x, :3] = np.clip(c, 0, 255); a[y, x, 3] = 255
    out = Image.fromarray(a, 'RGBA'); K = 4; big = Image.new('RGBA', (120 * K, 160 * K)); d = ImageDraw.Draw(big); ox, oy = 520, 280
    def board(p, q, w, tone):
        import math
        an = math.atan2(q[1] - p[1], q[0] - p[0]); nx, ny = -math.sin(an) * w / 2, math.cos(an) * w / 2; P = lambda x, y: ((x - ox) * K, (y - oy) * K)
        d.polygon([P(p[0] - nx, p[1] - ny), P(q[0] - nx, q[1] - ny), P(q[0] + nx, q[1] + ny), P(p[0] + nx, p[1] + ny)], fill=tone + (255,), outline=(26, 18, 13, 255), width=6)
        for s, k in ((-.22, .82), (.16, .86), (.3, 1.13)): d.line([P(p[0] + nx * s * 2 + 3, p[1] + ny * s * 2), P(q[0] + nx * s * 2 - 3, q[1] + ny * s * 2)], fill=tuple(min(255, int(c * k)) for c in tone) + (255,), width=3)
        for e, f in ((p, 6), (q, -6)):
            cx, cy = e[0] + math.cos(an) * f, e[1] + math.sin(an) * f; d.ellipse([*P(cx - 1.3, cy - 1.3), *P(cx + 1.3, cy + 1.3)], fill=(20, 16, 15, 255))
    board((541, 318), (597, 334), 11, (104, 80, 58)); board((541, 377), (597, 366), 11, (96, 73, 53))
    out.alpha_composite(big.resize((120, 160), Image.LANCZOS), (ox, oy)); return out
def cut_ladder(hut):
    """The ladder off the hermit's hut, to stand by itself: only its two rails and the rungs"""
    from PIL import ImageDraw
    x0, y0, x1, y1 = 588, 395, 678, 645; m = Image.new('L', (x1 - x0, y1 - y0)); d = ImageDraw.Draw(m); P = lambda pts: [(x - x0, y - y0) for x, y in pts]
    d.polygon(P([(594, 396), (607, 396), (609, 643), (593, 643)]), fill=255); d.polygon(P([(644, 402), (657, 402), (660, 633), (645, 633)]), fill=255)
    for l, r in ((480, 473), (524, 514), (565, 554), (607, 598)): d.polygon(P([(589, l - 8), (612, l - 9), (642, r - 8), (674, r - 8), (674, r + 8), (642, r + 9), (612, l + 9), (589, l + 9)]), fill=255)
    c = hut.crop((x0, y0, x1, y1)); from PIL import ImageChops; c.putalpha(ImageChops.multiply(c.getchannel('A'), m)); return c
def warm_up(im):
    """Take the last blue and violet out of a sheet whose art is all warm: thin edges, and the hazy parts that let the blue background through"""
    import numpy as np
    a = np.asarray(im).astype(float).copy(); r, g, b = a[..., 0], a[..., 1], a[..., 2]; cold = b > g * .86
    a[..., 0] = np.where(cold, np.maximum(r, g * 1.12), r); a[..., 2] = np.where(cold, g * .80, b); return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')
def cut_bridges():
    """The caves' rope bridge (background/2-3.webp) for the hub: its deck pulled straight, so it meets the floors at both ends, and a broken half with its ropes snapped and hanging"""
    import numpy as np, math
    from PIL import ImageDraw
    MID, HALF, SAG = 449, 269, 32
    lift = lambda x: SAG * max(0, 1 - ((x - MID) / HALF) ** 2)
    src = Image.open(f'{ROOT}/background/2-3.webp').convert('RGBA').crop((0, 100, 896, 504)); Y = 100
    def straight(im):
        a = np.asarray(im).astype(float); a[..., :3] *= a[..., 3:] / 255; o = np.zeros_like(a); h = a.shape[0]
        for x in range(a.shape[1]):
            d = lift(x); n, t = int(d), d - int(d); o[:h - n, x] += a[n:, x] * (1 - t); o[:h - n - 1, x] += a[n + 1:, x] * t
        o[..., :3] = np.where(o[..., 3:] > 0, o[..., :3] * 255 / np.maximum(o[..., 3:], 1e-3), 0); return Image.fromarray(np.clip(o, 0, 255).astype(np.uint8), 'RGBA')
    whole = straight(src); half = src.copy(); clear = Image.new('RGBA', half.size)
    for x0, x1, y0, y1 in ((357, 363, 236, 298), (379, 449, 142, 298)): half.paste(clear.crop((0, 0, x1 - x0, y1 - y0)), (x0, y0 - Y))
    half.paste(half.crop((363, 270 - Y, 379, 290 - Y)), (363, 246 - Y)); half = straight(half); half.paste(clear.crop((0, 0, 460, 404)), (449, 0))
    K = 4; big = Image.new('RGBA', (half.width * K, 520 * K)); d = ImageDraw.Draw(big)
    def rope(pts, w, pale):
        p = []; (x0, y0), (x1, y1), (x2, y2), (x3, y3) = pts
        for i in range(90): t = i / 89; u = 1 - t; p.append((u**3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t**3 * x3, u**3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t**3 * y3))
        dark, mid, lit = ((44, 34, 26, 235), (128, 118, 104, 235), (160, 150, 134, 235)) if pale else ((30, 22, 15, 255), (150, 120, 78, 255), (196, 164, 112, 255))
        for col, ww in ((dark, w + 3), (mid, w)):
            for x, y in p: d.ellipse([(x - ww / 2) * K, (y - Y - ww / 2) * K, (x + ww / 2) * K, (y - Y + ww / 2) * K], fill=col)
        for i in range(2, 88, 5): # the twist
            (ax, ay), (bx, by) = p[i], p[i + 1]; a = math.atan2(by - ay, bx - ax) + .9; c, s = math.cos(a) * w * .5, math.sin(a) * w * .5; d.line([((ax - c) * K, (ay - s - Y) * K), ((ax + c) * K, (ay + s - Y) * K)], fill=dark, width=5); d.line([((ax - c + 1.2) * K, (ay - s - Y) * K), ((ax + c + 1.2) * K, (ay + s - Y) * K)], fill=lit, width=4)
        ex, ey = p[-1]; a = math.atan2(ey - p[-6][1], ex - p[-6][0])
        for k in (-.6, -.25, .1, .45): d.line([(ex * K, (ey - Y) * K), ((ex + math.cos(a + k) * 13) * K, (ey - Y + math.sin(a + k) * 13) * K)], fill=mid, width=6) # frayed
    rope([(371, 197), (392, 214), (398, 262), (391, 292)], 5, True)
    ropes_back = big.resize((half.width, 520), Image.LANCZOS); big.paste((0, 0, 0, 0), (0, 0, *big.size))
    rope([(347, 229), (372, 246), (394, 300), (386, 356)], 6.5, False); rope([(440, 318), (452, 330), (455, 352), (449, 384)], 4.5, False); front = big.resize((half.width, 520), Image.LANCZOS)
    out = Image.new('RGBA', (half.width, 520)); out.alpha_composite(ropes_back); out.alpha_composite(half)
    out.alpha_composite(front)
    x0, y0, x1, y1 = whole.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox()
    return {'f_bridge': whole.crop((x0, y0, x1, y1)), 'f_bridge_broken': out.crop((x0, y0, 470, y0 + 330))}
TREE = 1.4 # treehouse-smooth.webp is this much bigger than the painting, SIZE in tools/smooth-house.py
def cut_treehouse(phone=False):
    """The user's tree with a house in it, two layers on one canvas: everything (inside open), and the front wall that hides it from outside. Keyed with tools/key-magenta.py, redrawn with clean lines by tools/smooth-house.py.
    All numbers are pixels of the painting. phone: at the painting's own size"""
    import numpy as np
    def sheet(name, box): im = Image.open(f'{ROOT}/background/forest/{name}-smooth.webp').convert('RGBA').crop([round(v * TREE) for v in box]); return im.convert('RGBa').resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS).convert('RGBA') if phone else im
    k = 1 if phone else TREE; a = np.array(sheet('treehouse', (50, 0, 2522, 1449))).astype(float)
    a[..., 3] *= np.clip(np.arange(a.shape[0]) / (110 * k), 0, 1)[:, None]   # the leaves end flat on the top edge: they thin out instead
    glass = a[round(515 * k):round(575 * k), round(1415 * k):round(1465 * k)]; hot = (glass[..., 0] > 190) & (glass[..., 1] > 110); glass[hot, :3] = (92, 48, 18)   # the painted flame of the lantern: a live one burns there (js/forest.js)
    front = sheet('treehouse_front', (810, 244, 1824, 828))
    front.putalpha(front.getchannel('A').point(lambda v: 0 if v < 40 else v))   # the glow round it on the magenta sheet
    return {'f_treehouse': Image.fromarray(a.astype(np.uint8), 'RGBA'), 'f_treehouse_front': front}
def cut_shack():
    """The user's broken house on stilts, the bandits' hideout: everything (inside open) and the same house with its front wall. Keyed with tools/key-magenta.py, its thick outlines thinned by tools/thin-lines.py"""
    pics = {}
    for name, file in (('f_shack', 'ruinhouse-thin'), ('f_shack_front', 'ruinhouse_front-thin')):
        im = Image.open(f'{ROOT}/background/forest/{file}.webp').convert('RGBA').crop((195, 125, 2300, 1405))
        im.putalpha(im.getchannel('A').point(lambda v: 0 if v < 110 else v)); pics[name] = im
    return pics
def cut_forest():
    """background/forest/*.webp -> background/parts/forest_<sheet>.webp, pictures named f_<name>, and the repeating tree line. Slightly lossy: these came from JPEGs, and they load first in a new game"""
    from PIL import ImageDraw, ImageChops
    built = {}
    def save(sheet, pics):
        img, at = atlas(pics); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=90, alpha_quality=100, method=6); data = buf.getvalue(); path = f'background/parts/forest_{sheet}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    for sheet, boxes in FOREST.items():
        im = Image.open(f'{ROOT}/background/forest/{sheet}.webp').convert('RGBA'); pics = {}
        if sheet in ('trees', 'giant', 'boughs', 'leaves'): im = warm_up(im)
        for n, (*box, k) in boxes.items():
            c = im.crop(box); c = c.crop(c.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox())
            pics['f_' + n] = c if k == 1 else c.convert('RGBa').resize((round(c.width * k), round(c.height * k)), Image.LANCZOS).convert('RGBA')
        if sheet == 'camp': # the flame alone, which the game moves over the unlit fire
            r, g, b, a = im.crop((1165, 510, 1400, 860)).split(); hot = ImageChops.multiply(r.point(lambda v: max(0, min(255, (v - 185) * 6))), ImageChops.subtract(r, b).point(lambda v: max(0, min(255, (v - 85) * 6)))); hot = ImageChops.multiply(hot, a.point(lambda v: max(0, min(255, (v - 110) * 2))))
            c = Image.merge('RGBA', (r, g, b, hot)); pics['f_flame'] = c.convert('RGBa').resize((round(c.width * .6), round(c.height * .6)), Image.LANCZOS).convert('RGBA')
        if sheet == 'trees': # phones keep these; everybody else gets the trees redrawn 1.5 times as big (trees-sharp.webp: the same sheet, same places, already warm)
            save('trees_s', pics); im = Image.open(f'{ROOT}/background/forest/trees-sharp.webp').convert('RGBA'); pics = {}
            for n, (*box, k) in boxes.items():
                c = im.crop([round(v * 1.5) for v in box]); pics['f_' + n] = c.crop(c.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox())
        save(sheet, pics)
    built['background/parts/forest_trees']['small'] = built.pop('background/parts/forest_trees_s')
    save('bridge', cut_bridges()); save('treehouse', cut_treehouse()); save('treehouse_s', cut_treehouse(True)); built['background/parts/forest_treehouse']['small'] = built.pop('background/parts/forest_treehouse_s'); save('shack', cut_shack())
    im = warm_up(Image.open(f'{ROOT}/background/forest/treeline.webp').convert('RGBA')); w, soft = 2520, 56; line = im.crop((0, 440, w, im.height)) # its two ends melt into each other
    ramp = Image.new('L', (soft, line.height)); [ramp.paste(255 - round(255 * i / soft), (i, 0, i + 1, line.height)) for i in range(soft)]
    line.paste(Image.composite(im.crop((w, 440, w + soft, im.height)), line.crop((0, 0, soft, line.height)), ramp), (0, 0)); line.convert('RGBa').resize((1890, round(line.height * .75)), Image.LANCZOS).convert('RGBA').save(f'{ROOT}/background/parts/forest_line.webp', 'WEBP', quality=88, method=6)
    return built

# The Bleeding Dark's art, as in FOREST: sheet: { name: [left, top, right, bottom, size] }. Pictures are named c_<name>. Never used so far: the two slopes and the pillar on the floors sheet
FLESH = {
    'floors': {'cap_l': [130, 110, 830, 500, .75], 'floor_1': [940, 110, 1640, 510, .75], 'cap_r': [1750, 110, 2445, 500, .75], 'floor_2': [1750, 560, 2450, 955, .75], 'ledge_1': [250, 1070, 710, 1395, .8], 'ledge_2': [930, 1050, 1650, 1410, .6]},
    'growths': {'hang_1': [80, 45, 860, 485, .7], 'hang_2': [1020, 45, 1555, 512, .7], 'hang_3': [1710, 48, 2490, 482, .7], 'wound': [155, 505, 795, 995, .9], 'ribs': [965, 505, 1605, 995, .9], 'veins': [1780, 500, 2428, 995, .9],
                'spikes': [80, 1020, 866, 1425, .7], 'gore': [892, 1122, 1684, 1425, .6], 'sac': [1712, 1020, 2500, 1425, .7]},
    'hall': {'arch': [186, 30, 768, 540, .9], 'door': [1108, 80, 1470, 520, .9], 'seal': [128, 597, 826, 897, .8], 'seal_open': [940, 597, 1638, 900, .8], 'brazier': [1925, 561, 2282, 955, .8], 'throne': [147, 932, 809, 1430, 1], 'pillar': [1155, 932, 1420, 1430, 1], 'knight': [1824, 963, 2370, 1428, .8]},
}
def cut_flesh():
    """background/flesh/*.webp -> background/parts/flesh_<sheet>.webp, plus the wall texture and the Dragon Heart in packs of their own (the bag shows the heart anywhere)"""
    import numpy as np
    built = {}
    def save(sheet, pics):
        img, at = atlas(pics); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=90, alpha_quality=100, method=6); data = buf.getvalue(); path = f'background/parts/flesh_{sheet}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    def sheet_of(name): # the last violet out of it; steel and stone stay grey
        a = np.asarray(Image.open(f'{ROOT}/background/flesh/{name}.webp').convert('RGBA')).copy(); a[..., 2] = np.minimum(a[..., 2], a[..., 1] * 1.03 + 2); return Image.fromarray(a, 'RGBA')
    def piece(im, box, k=1):
        c = im.crop(box); c = c.crop(c.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox()); return c if k == 1 else c.convert('RGBa').resize((round(c.width * k), round(c.height * k)), Image.LANCZOS).convert('RGBA')
    def melt(c, deep, where=None): # its outline fades into the wall it grows from. where: only in this part, [left, top, right, bottom]
        a = c.getchannel('A'); pad = Image.new('L', (c.width + 160, c.height + 160)); pad.paste(a.point(lambda v: 255 if v > 128 else 0), (80, 80)); m = pad.filter(ImageFilter.GaussianBlur(deep)).crop((80, 80, 80 + c.width, 80 + c.height)).point(lambda v: max(0, min(255, round((v - 135) * 2.3))))
        if where: q = Image.new('L', c.size, 255); q.paste(0, where); q = q.filter(ImageFilter.GaussianBlur(9)); m = ImageChops.lighter(m, q)
        c.putalpha(ImageChops.multiply(a, m)); return c
    for name, boxes in FLESH.items():
        im = sheet_of(name); pics = {}
        for n, (*box, k) in boxes.items():
            c = piece(im, box, k)
            if n in ('wound', 'ribs', 'veins'): c = melt(c, 44)
            if n == 'knight': # the flesh behind him is as dark as the cave's wall
                q = np.asarray(c).astype(float).copy(); red = np.clip((q[..., 0] / np.maximum(q[..., 1], 1) - 1.12) / .3, 0, 1); q[..., :3] *= 1 - .52 * red[..., None]; c = Image.fromarray(q.astype(np.uint8), 'RGBA')
                c = melt(melt(c, 22, (round(c.width * .84), 0, c.width, c.height)), 22, (0, 0, c.width, round(c.height * .20)))
            pics['c_' + n] = c
        save(name, pics)
        if name == 'hall': save('heart', {'c_heart': piece(im, [1934, 48, 2275, 521], .7)})
    save('wall', {'c_wall': Image.open(f'{ROOT}/background/flesh/wall.webp').convert('RGB').resize((1024, 1024), Image.LANCZOS).convert('RGBA')})
    cut_depths(); return built

# The pillars are shown thin and very tall (user's wish: wide ones looked blurry), so their trunks are repeated: rows MID_TOP to MID_END of the painting are one storey, whose end melts into its own beginning.
# blood_pillars.webp holds, one under the other: the head and one storey (MID_END rows), then the last storey and the foot, untouched. js/depths.js (DEPTHS.mid) puts as many storeys between them as the cave is high
MID_TOP, MID_END, MID_SOFT, MID_WIDE = 592, 972, 70, 1720
def stack_pillars():
    import numpy as np
    a = np.asarray(Image.open(f'{ROOT}/background/flesh/pillars.webp').convert('RGBa')).astype(np.float32); h, w = a.shape[:2]; storey = MID_END - MID_TOP; first = a[:MID_END].copy(); xs = np.arange(w, dtype=np.float32)
    cols = [(150, 520), (640, 1200), (1400, 1960), (2060, 2430)] # one column each: its outline is led over from the one row to the other, so nothing jumps sideways
    def edges(row, lo, hi): on = np.flatnonzero(row[lo:hi, 3] > 128); runs = np.split(on, np.flatnonzero(np.diff(on) > 6) + 1); big = [r for r in runs if len(r) > 90]; return lo + big[0][0], lo + big[-1][-1]
    for i in range(MID_SOFT):
        y = MID_END - MID_SOFT + i; u = (i + 1) / MID_SOFT; u = u * u * (3 - 2 * u); here, there = a[y], a[y - storey]; new = np.zeros_like(here)
        for lo, hi in cols:
            (l0, r0), (l1, r1) = edges(here, lo, hi), edges(there, lo, hi); l, r = l0 + (l1 - l0) * u, r0 + (r1 - r0) * u; x = xs[lo:hi]
            def bent(row, L, R): q = np.where(x < l, x + L - l, np.where(x > r, x + R - r, L + (x - l) * (R - L) / (r - l))); return np.stack([np.interp(q, xs, row[:, c]) for c in range(4)], 1)
            new[lo:hi] = bent(here, l0, r0) * (1 - u) + bent(there, l1, r1) * u
        first[y] = new
    k = MID_WIDE / w; to = lambda q, n: Image.fromarray(np.clip(q + .5, 0, 255).astype(np.uint8), 'RGBa').resize((MID_WIDE, n), Image.LANCZOS).convert('RGBA')
    top, low = to(first, round(MID_END * k)), to(a[MID_TOP:], round((h - MID_TOP) * k)); im = Image.new('RGBA', (MID_WIDE, top.height + low.height)); im.paste(top, (0, 0)); im.paste(low, (0, top.height)); return im

def cut_depths():
    """The Bleeding Dark's view (js/depths.js), in three layers: background/flesh/{cavern,pillars,fangs}.webp -> background/parts/blood_{far,pillars,top,low}.webp"""
    import numpy as np
    out = lambda im, name, q: im.save(f'{ROOT}/background/parts/blood_{name}.webp', 'WEBP', quality=q, alpha_quality=92, method=6)
    def lit(im, k, gamma=1): a = np.asarray(im).astype(np.float32).copy(); a[..., :3] = np.clip(255 * (a[..., :3] / 255) ** gamma * k, 0, 255); return Image.fromarray(a.astype(np.uint8), im.mode)
    size = lambda im, w: im.convert('RGBa').resize((w, round(im.height * w / im.width)), Image.LANCZOS).convert('RGBA')
    im = Image.open(f'{ROOT}/background/flesh/cavern.webp').convert('RGB'); w, h = im.size; shore = 1078 # under the lake the painting ends in a black bar: the water runs on instead, into the dark
    lake = np.asarray(im.crop((0, 985, w, shore)).transpose(Image.FLIP_TOP_BOTTOM).resize((w, h - shore), Image.BICUBIC).filter(ImageFilter.GaussianBlur(5))).astype(np.float32); u = np.linspace(0, 1, h - shore)[:, None, None]
    a = np.asarray(im).astype(np.float32).copy(); a[shore:] = lake * (1 - u) ** 1.1 * .92 + np.array([14, 4, 5]) * u; n = 14; k = np.linspace(0, 1, n)[:, None, None]; a[shore - n:shore] = a[shore - n:shore] * (1 - k) + a[shore] * k
    out(lit(Image.fromarray(a.astype(np.uint8)), 1.32, .94).resize((2048, 1152), Image.LANCZOS), 'far', 86)
    out(lit(stack_pillars(), .80), 'pillars', 88)
    im = lit(size(Image.open(f'{ROOT}/background/flesh/fangs.webp').convert('RGBA'), 2048), .80); out(im.crop((0, 0, 2048, 360)), 'top', 86); out(im.crop((0, 872, 2048, im.height)), 'low', 86)

# The ways you walk through, seen from the side (js/ways.js): a door in four pictures and the mouth of the Undead Caves, each with a layer that passes in front of you.
# Both layers of one thing are cut at the same corner and size, so they fall on each other exactly. Cut out first with tools/key-magenta.py
WAY_DOOR, WAY_MOUTH = .64, .8 # size of the pictures; the door is drawn at half of it
def cut_ways():
    """background/forest/{doors,doors_front,mouth,mouth_front}.webp -> background/parts/way_{door,mouth}.webp"""
    import numpy as np
    from scipy import ndimage
    built = {}; sheet = lambda n: Image.open(f'{ROOT}/background/forest/{n}.webp').convert('RGBA'); size = lambda c, k: c.convert('RGBa').resize((round(c.width * k), round(c.height * k)), Image.LANCZOS).convert('RGBA')
    def save(name, pics, q):
        img, at = atlas(pics); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=q, alpha_quality=100, method=6); data = buf.getvalue(); path = f'background/parts/way_{name}'
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    art = sheet('door-art') # the user's six doors, for every door from now on (ROCK_DOORS in js/crimson.js): a pack for each, at full size
    for n, box in {'blood': (194, 41, 776, 734), 'gothic': (1080, 40, 1624, 764), 'bars': (1890, 50, 2470, 742), 'tomb': (190, 788, 756, 1482), 'maw': (1072, 789, 1667, 1479), 'moss': (1956, 792, 2526, 1479)}.items(): save('art_' + n, {'d_' + n: art.crop(box)}, 92)
    doors, near = sheet('doors'), sheet('doors_front'); left = [41, 684, 1328, 1971] # where the threshold begins in each of the four
    pics = {f'w_door_{i}': size(doors.crop((x - 41, 60, x + 603, 1050)), WAY_DOOR) for i, x in enumerate(left)}
    front = np.asarray(near.crop((0, 60, 644, 1050))).copy(); front[936:] = 0; front[870:, :289] = 0; front[870:, 352:] = 0 # the lintel and the near post, without the floor
    lintel = front.copy(); lintel[216:] = 0; lintel[150:, 284:356] = 0 # while the door is shut there is no post: its edge stands there
    pics['w_door_front'], pics['w_door_lintel'] = size(Image.fromarray(front), WAY_DOOR), size(Image.fromarray(lintel), WAY_DOOR)
    save('door', pics, 92)
    def sunk(a): # the earth under the path goes to the black that lies under all the ground
        y = np.clip((np.arange(a.shape[0]) - 1190) / 200, 0, 1)[:, None, None]; y = y * y * (3 - 2 * y); a[..., :3] = a[..., :3] * (1 - y) + np.array([5, 6, 10]) * y; return a
    back = sunk(np.asarray(sheet('mouth')).astype(np.float32).copy()); h, w = back.shape[:2]; x, y = np.arange(w), np.arange(h)[:, None]
    soft = lambda v: np.clip(v, 0, 1) ** 2 * (3 - 2 * np.clip(v, 0, 1)); ground = soft((y - 900) / 60); back[..., 3] *= 1 - ground * (1 - soft(x / 330)); back[..., 3] *= 1 - soft((x - 2150) / 390)
    front = sunk(np.asarray(sheet('mouth_front')).astype(np.float32).copy()); label, n = ndimage.label(front[..., 3] > 40); boxes = ndimage.find_objects(label)
    for i, b in enumerate(boxes): # the tree and the boulder stand BEHIND the path: in front of you they would leave your feet showing under them
        y0, y1, x0, x1 = b[0].start, b[0].stop, b[1].start, b[1].stop
        if y1 < 1150 and y0 > 400: front[ndimage.binary_dilation(label[b] == i + 1, iterations=1).nonzero()[0] + y0, ndimage.binary_dilation(label[b] == i + 1, iterations=1).nonzero()[1] + x0, 3] = 0
    front[(label == 0) & (y < 1150) & (y > 800), 3] = 0; front[..., 3] *= 1 - soft((y - 1150) / 60) * (1 - soft(x / 330))
    pic = lambda a: size(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA'), WAY_MOUTH); f = pic(front); cut = f.crop((0, 0, round(1900 * WAY_MOUTH), f.height))
    save('mouth', {'w_mouth': pic(back), 'w_mouth_front': cut}, 88); return built

# New weapon sheets come on flat blue: cut that out first with tools/key-blue.py. 15 equal cells each, read left to right, top to bottom.
# They are numbered on from the swords (sword_1 to sword_15), so saves, loot and online play need nothing new: see js/weapons.js
WEAPONS = {'greatswords': (3, 5, 16), 'bows': (5, 3, 31), 'maces': (3, 5, 46), 'spears': (3, 5, 61)} # columns, rows, first number
def cut_weapons():
    """character/<kind>.webp -> character/parts/sword_<n>.webp, and small pictures of all of them for the bag"""
    built = {}; small = {}
    def save(name, pics):
        img, at = atlas(pics); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=92, alpha_quality=100, method=6); data = buf.getvalue(); path = f'character/parts/{name}' # slightly lossy: these came from JPEGs
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    for sheet, (cols, rows, first) in WEAPONS.items():
        im = Image.open(f'{ROOT}/character/{sheet}.webp').convert('RGBA'); w, h = im.width / cols, im.height / rows; solid = im.getchannel('A').point(lambda v: 255 if v > 60 else 0)
        def gap(c, r): # a spike may reach past the middle between two rows: cut through the empty strip nearest to it
            y = round(r * h); x0, x1 = round(c * w), round(c * w + w)
            return y if r in (0, rows) else min((q for q in range(y - round(h * .3), y + round(h * .3)) if not solid.crop((x0, q, x1, q + 1)).getbbox()), key=lambda q: abs(q - y))
        for i in range(cols * rows):
            c, r = i % cols, i // cols; cell = im.crop((round(c * w), gap(c, r), round(c * w + w), gap(c, r + 1))); box = cell.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox()
            assert box and box[0] > 0 and box[2] < cell.width, f'{sheet}: weapon {i + 1} leaves its cell'
            pic = cell.crop(box); save(f'sword_{first + i}', {f'sword_{first + i}': pic}); t = pic.copy(); t.thumbnail((THUMB, THUMB), Image.LANCZOS); small[f'sword_{first + i}'] = t
    save('thumbs_weapons', small)
    return built

# Armor sets 31 and up, and the chests of all sets. Arms and legs: six sets to a sheet, by the numbers the user printed on them. Chests: a grid in the order of the sets. Helmets: which set each one belongs to, in sheet order.
ARMOR = {'arms': {'arms6': 31, 'arms7': 37}, 'legs': {'legs6': 31, 'legs7': 37}, 'chest': {'chest1': range(1, 31), 'chest4': range(31, 43)}, 'helmet': {'helmets2': [31, 38, 40, 41, 37, 39, 34, 42, 32, 36, 35, 33]}}
# The user's chests without shoulder pads. Each sits in the frame its padded one had (width, height, left, top), so that the rig's 60 x 68 torso box still fits and nothing gets wider
CHEST_FRAME = {1: (220, 257, 0, 0), 2: (258, 256, 23, 1), 3: (247, 270, 15, 3), 4: (256, 268, 14, 6), 5: (269, 273, 31, 3), 6: (251, 267, 26, 2), 7: (260, 274, 23, 1), 8: (259, 266, 4, 1), 9: (261, 272, 21, 1), 10: (268, 276, 24, 2), 11: (265, 272, 40, 3), 12: (267, 262, 41, 1), 13: (267, 262, 35, 0), 14: (268, 273, 40, 3), 15: (260, 278, 36, 0), 16: (217, 256, 0, 0), 17: (274, 275, 36, 1), 18: (271, 267, 41, 0), 19: (274, 276, 45, 0), 20: (271, 277, 43, 0), 21: (292, 270, 64, 0), 22: (283, 275, 39, 1), 23: (274, 278, 43, 0), 24: (274, 264, 35, 0), 25: (278, 276, 43, 8), 26: (277, 284, 41, 18), 27: (285, 263, 46, 0), 28: (283, 263, 42, 0), 29: (280, 270, 49, 5), 30: (280, 298, 39, 26), 31: (381, 412, 59, 0), 32: (368, 383, 60, 1), 33: (375, 397, 69, 31), 34: (407, 413, 41, 0), 35: (369, 346, 71, 1), 36: (389, 349, 70, 1), 37: (396, 381, 77, 13), 38: (403, 390, 85, 3), 39: (389, 378, 36, 20), 40: (373, 388, 74, 0), 41: (394, 347, 92, 0), 42: (355, 405, 56, 15)}
# The user's new far forearms: full gloves that match the near arm, as on set 38 (v4.52). One sheet of 3 x 3, in this order
PALMS = {'arms8': [29, 31, 32, 33, 35, 36, 37, 39, 41]}
PALM_CUT, PALM_WIDE, PALM_PX = 60, 637, 320 # they were painted longer than the rig's forearm: so much plain sleeve goes at the elbow; then the width that fills the picture, and what it is shipped at
def cut_palms():
    """-> {set: picture}. The elbow lies where PART_FIT.forearm_block_palm (js/combat-ik.js) has it: 0.16 from the left, 0.56 from the top"""
    import numpy as np
    out = {}
    for sheet, sets in PALMS.items():
        a = np.asarray(Image.open(f'{ROOT}/character/{sheet}.webp').convert('RGBA')); ch, cw = a.shape[0] // 3, a.shape[1] // 3
        for i, s in enumerate(sets):
            c = a[i // 3 * ch:(i // 3 + 1) * ch, i % 3 * cw:(i % 3 + 1) * cw].copy(); on = c[..., 3] > 100; x0 = np.where(on.any(0))[0].min()
            ys = np.where(on[:, x0 + 36:x0 + 62])[0]; mid, half = (ys.min() + ys.max()) / 2, (ys.max() - ys.min()) / 2 + 12
            yy, xx = np.mgrid[:ch, :cw]; into = xx - (x0 + PALM_CUT + 46 * (np.abs(yy - mid) / half) ** 2.2) # a round end, with the outline everything has
            sleeve = xx < x0 + PALM_CUT + 90; c[..., 3] = np.where(sleeve, c[..., 3] * np.clip(into, 0, 1), c[..., 3])
            line = (np.clip((8 - into) / 3, 0, 1) * sleeve)[..., None]; c[..., :3] = c[..., :3] * (1 - line) + np.array([14, 11, 11]) * line
            ys = np.where(c[..., 3] > 25)[0]; pivot = mid + 7; tall = int(max((pivot - ys.min() + 2) / .56, (ys.max() + 3 - pivot) / .44) + 1)
            box = Image.new('RGBA', (PALM_WIDE, tall)); box.paste(Image.fromarray(c, 'RGBA'), (-(x0 + PALM_CUT), round(tall * .56 - pivot)))
            out[s] = box.convert('RGBa').resize((PALM_PX, round(tall * PALM_PX / PALM_WIDE)), Image.LANCZOS).convert('RGBA')
    return out
def swap_palms(built):
    """Sets below 31 come from the old lossless sheets: their picture is changed in the finished pack"""
    for s, pic in cut_palms().items():
        if s > 30: continue
        path = f'character/parts/arms_{s}'; old = built.get(path) or json.load(open(f'{ROOT}/data/sprite-packs.json'))[f'arms_{s}']; img = Image.open(f'{ROOT}/{path}.webp').convert('RGBA')
        pics = {tuple(n): img.crop((x, y, x + w, y + h)) for x, y, w, h, *n in old['parts']}; pics[(f'arms_{s}_forearm_block_palm',)] = pic
        sheet, at = atlas(pics); buf = io.BytesIO(); sheet.save(buf, 'WEBP', lossless=True, quality=90, method=5); data = buf.getvalue(); open(f'{ROOT}/{path}.webp', 'wb').write(data)
        built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], *n] for n in pics]}

def cut_armor(only=None):
    """-> character/parts/<arms|legs|chest|helmet>_<set>.webp with the same part names as sets 1 to 30, and small pictures of them for the bag"""
    import numpy as np
    from scipy import ndimage as nd
    built = {}; small = {}; first = {}
    def save(name, pics, quality=92):
        img, at = atlas(pics); buf = io.BytesIO(); img.save(buf, 'WEBP', quality=quality, alpha_quality=100, method=6); data = buf.getvalue(); path = f'character/parts/{name}' # slightly lossy: these came from JPEGs
        open(f'{ROOT}/{path}.webp', 'wb').write(data); built[path] = {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[n], n] for n in pics]}
    def pieces(sheet, count, left=0):
        """The `count` biggest shapes right of `left`, each without its neighbours: (centre x, centre y, picture). A loose leaf or spark goes to the nearest one"""
        a = np.asarray(Image.open(f'{ROOT}/character/{sheet}.webp').convert('RGBA')).copy(); a[:, :round(left * a.shape[1])] = 0
        lab, n = nd.label(a[..., 3] > 40, np.ones((3, 3))); size = np.bincount(lab.ravel()); size[0] = 0; big = np.argsort(-size)[:count]
        assert size[big[-1]] > 1500, f'{sheet}: found fewer than {count} pieces'
        far, at = nd.distance_transform_edt(~np.isin(lab, big), return_indices=True); own = np.where(far < 14, lab[at[0], at[1]], 0); out = []
        for i in big:
            m = own == i; c = a.copy(); c[~m] = 0; ys, xs = np.where(m & (a[..., 3] > 25)); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            out.append(((x0 + x1) / 2, (y0 + y1) / 2, Image.fromarray(c[y0:y1, x0:x1], 'RGBA')))
        return out
    def rows(found, n): found = sorted(found, key=lambda p: p[1]); return [sorted(found[i:i + n], key=lambda p: p[0]) for i in range(0, len(found), n)]
    def thumb(name, pic): t = pic.copy(); t.thumbnail((THUMB, THUMB), Image.LANCZOS); small[name] = t
    names = {'arms': ('upper_arm', 'forearm', 'hand_{}_fist', 'hand_{}_open', 'hand_{}_grip', 'forearm_block_palm'), 'legs': ('hips', 'thigh', 'shin', 'boot')}
    palms = cut_palms()
    for kind, per in (('arms', 9), ('legs', 7)):
        if only and kind != only: continue
        for sheet, start in ARMOR[kind].items():
            high = Image.open(f'{ROOT}/character/{sheet}.webp').height / 6; found = pieces(sheet, per * 6, .155)
            for r in range(6):
                row = [p for p in found if int(p[1] / high) == r]; s = start + r; pics = {}; assert len(row) == per, f'{sheet}: set {s} has {len(row)} pieces'
                row.sort(key=lambda p: p[0])
                if kind == 'arms': cols = [row[0:1], row[1:2], row[2:4], row[4:6], row[6:8], row[8:9]]
                else: top, low = [sorted(q, key=lambda p: p[0]) for q in (sorted(row[1:], key=lambda p: p[1])[:3], sorted(row[1:], key=lambda p: p[1])[3:])]; cols = [row[:1]] + [list(q) for q in zip(top, low)]
                for name, col in zip(names[kind], cols):
                    col.sort(key=lambda p: p[1])
                    if name in ('hips', 'forearm_block_palm'): pics[f'{kind}_{s}_{name}'] = col[0][2]; continue
                    for side, p in zip(('fg', 'bg'), (col[0], col[-1])): pics[f'{kind}_{s}_' + (name.format(side) if '{}' in name else f'{name}_{side}')] = p[2]
                if kind == 'arms' and s in palms: pics[f'arms_{s}_forearm_block_palm'] = palms[s]
                save(f'{kind}_{s}', pics)
                for k in (('upper_arm_fg', 'forearm_fg') if kind == 'arms' else ('hips', 'shin_fg')): thumb(f'{kind}_{s}_{k}', pics[f'{kind}_{s}_{k}'])
    for kind in ('chest', 'helmet'):
        if only and kind != only: continue
        for sheet, sets in ARMOR[kind].items():
            for s, (_, _, c) in zip(sets, [p for row in rows(pieces(sheet, len(sets)), 6) for p in row]):
                if kind == 'helmet': # the frame every head and helmet sits in: normalizeHeadCanvas() in js/assets.js
                    k = min(152 / c.width, 158 / c.height); c = c.convert('RGBa').resize((round(c.width * k), round(c.height * k)), Image.LANCZOS).convert('RGBA')
                    box = Image.new('RGBA', (180, 180)); box.paste(c, ((180 - c.width) // 2, 164 - c.height)); c = box
                if kind == 'helmet' or s > 30: thumb(f'{kind}_{s}', c)
                else: t = c.copy(); t.thumbnail((THUMB, THUMB), Image.LANCZOS); first[f'{kind}_{s}'] = t # those of sets 1 to 30 lie in thumbs.webp
                if kind == 'chest':
                    w, h, x, y = CHEST_FRAME[s]; box = Image.new('RGBA', (w, h)); box.paste(c, (x, y)); c = box
                save(f'{kind}_{s}', {f'{kind}_{s}': c})
    if only: # the small pictures of everything else stay as they are
        def kept(pack): old = Image.open(f'{ROOT}/character/parts/{pack}.webp').convert('RGBA'); return {n: old.crop((x, y, x + w, y + h)) for x, y, w, h, n in json.load(open(f'{ROOT}/data/sprite-packs.json'))[pack]['parts']}
        small = {**kept('thumbs_armor'), **small}
        if first: save('thumbs', {**kept('thumbs'), **first})
    save('thumbs_armor', small)
    return built

def write_manifest(manifest):
    with open(f'{ROOT}/data/sprite-packs.json', 'w') as f:
        f.write('{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in sorted(manifest.items(), key=lambda kv: kv[1]['file'][:-5])) + '\n}\n')

def main():
    if 'creatures' in sys.argv[1:]:
        only = [a for a in sys.argv[1:] if a != 'creatures']; old = {k: v for k, v in json.load(open(f'{ROOT}/data/sprite-packs.json')).items() if only or not k.startswith('creature_')}
        new = {p.split('/')[-1]: v for p, v in cut_creatures(only).items()}; write_manifest({**old, **new})
        print(', '.join(f"{k}: {len(v['parts'])} frames, {v['bytes'] / 1e6:.1f} MB" for k, v in new.items())); return
    if 'crimson' in sys.argv[1:]:
        old = json.load(open(f'{ROOT}/data/sprite-packs.json')); new = {p.split('/')[-1]: v for p, v in cut_crimson().items()}; write_manifest({**old, **new})
        print(', '.join(f"{k}: {len(v['parts'])}, {v['bytes'] / 1e6:.2f} MB" for k, v in new.items())); return
    if 'forest' in sys.argv[1:]:
        old = {k: v for k, v in json.load(open(f'{ROOT}/data/sprite-packs.json')).items() if not k.startswith('forest_')}
        new = {p.split('/')[-1]: v for p, v in cut_forest().items()}; write_manifest({**old, **new})
        print(', '.join(f"{k}: {len(v['parts'])}, {v['bytes'] / 1e6:.2f} MB" for k, v in new.items())); return
    if 'flesh' in sys.argv[1:]:
        old = {k: v for k, v in json.load(open(f'{ROOT}/data/sprite-packs.json')).items() if not k.startswith('flesh_')}
        new = {p.split('/')[-1]: v for p, v in cut_flesh().items()}; write_manifest({**old, **new})
        print(', '.join(f"{k}: {len(v['parts'])}, {v['bytes'] / 1e6:.2f} MB" for k, v in new.items())); return
    if 'ways' in sys.argv[1:]:
        new = {p.split('/')[-1]: v for p, v in cut_ways().items()}; write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **new})
        print(', '.join(f"{k}: {len(v['parts'])}, {v['bytes'] / 1e6:.2f} MB" for k, v in new.items())); return
    if 'weapons' in sys.argv[1:]:
        new = {p.split('/')[-1]: v for p, v in cut_weapons().items()}; write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **new})
        print(len(new), 'packs,', round(sum(v['bytes'] for v in new.values()) / 1e6, 2), 'MB'); return
    if 'armor' in sys.argv[1:]:
        only = next((k for k in ('arms', 'chest', 'helmet') if k in sys.argv[1:]), None); done = cut_armor(only)
        if only in (None, 'arms'): swap_palms(done)
        new = {p.split('/')[-1]: v for p, v in done.items()}; write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **new})
        print(len(new), 'packs,', round(sum(v['bytes'] for v in new.values()) / 1e6, 2), 'MB'); return
    if 'guard' in sys.argv[1:]:
        write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), 'guard': cut_guard()['effects/parts/guard']}); return
    if 'bows' in sys.argv[1:]:
        write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **{p.split('/')[-1]: v for p, v in cut_bows().items()}}); return
    if 'maces' in sys.argv[1:]:
        write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **{p.split('/')[-1]: v for p, v in cut_mace_arts().items()}}); return
    if 'arts' in sys.argv[1:]:
        write_manifest({**json.load(open(f'{ROOT}/data/sprite-packs.json')), **{p.split('/')[-1]: v for p, v in cut_arts().items()}}); return
    r = grab(); names, px, cave = r['names'], r['pixels'], r['cave']
    home = {}                                   # picture -> the pack that owns it
    for n, i in sorted(names.items()):
        p = pack_of(n, cave)
        if p and (i not in home or p.endswith('/sword_1')): home[i] = p
    packs = {}
    for n, i in names.items():
        assert i in home, 'no pack for ' + n
        packs.setdefault(home[i], {}).setdefault(i, []).append(n.split(':', 1)[1])
    for d in ('character', 'background', 'effects'):
        shutil.rmtree(f'{ROOT}/{d}/parts', ignore_errors=True); os.makedirs(f'{ROOT}/{d}/parts')
    def build(item):
        path, pics = item
        sheet, at = atlas({i: px[i] for i in pics}); buf = io.BytesIO()
        sheet.save(buf, 'WEBP', lossless=True, quality=90, method=5); data = buf.getvalue()
        open(f'{ROOT}/{path}.webp', 'wb').write(data)
        return path, {'file': path + '.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data),
                      'parts': [[*at[i], *sorted(pics[i])] for i in sorted(at)]}
    with ThreadPoolExecutor(4) as ex: built = dict(ex.map(build, sorted(packs.items())))
    # Small pictures for the inventory and character creation, so the menus never need the full art
    small = {}
    for n in names:
        k = n[2:]
        if n[0] == 's' and re.match(r'(sword|helmet|chest)_\d+$|shield_s\d+$|head_(?!.*_dead$)|arms_\d+_(upper_arm|forearm)_fg$|legs_\d+_(hips|shin_fg)$', k):
            i = px[names[n]].copy(); i.thumbnail((THUMB, THUMB), Image.LANCZOS); small[k] = i
    sheet, at = atlas(small); buf = io.BytesIO(); sheet.save(buf, 'WEBP', quality=90, method=6); data = buf.getvalue()
    open(f'{ROOT}/character/parts/thumbs.webp', 'wb').write(data)
    built['character/parts/thumbs'] = {'file': 'character/parts/thumbs.webp', 'hash': hashlib.sha1(data).hexdigest()[:8], 'bytes': len(data), 'parts': [[*at[k], k] for k in sorted(at)]}
    built.update(cut_creatures()); built.update(cut_guard()); built.update(cut_arts()); built.update(cut_mace_arts()); built.update(cut_bows()); built.update(cut_forest()); built.update(cut_flesh()); built.update(cut_weapons()); built.update(cut_armor()); swap_palms(built); built.update(cut_crimson())
    manifest = {p.split('/')[-1]: v for p, v in sorted(built.items())}
    assert len(manifest) == len(built)
    write_manifest(manifest)
    print(len(manifest), 'packs,', len(names), 'sprites,', round(sum(v['bytes'] for v in manifest.values()) / 1e6, 1), 'MB')

if __name__ == '__main__': main()

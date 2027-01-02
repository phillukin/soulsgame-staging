'use strict';

// FOREST: paints a region that has a `forest` (the hub, js/regions/hub.js).
//   drawForestFar()    tree line and woods behind everything, in screen space
//   drawForestBack()   giant trees, tree houses, props and the ground, behind the characters
//   drawForestFront()  what passes in front of them: house fronts, grass, falling leaves
// Its pictures are the f_... parts, cut from background/forest/ by `python3 tools/cut-sprites.py forest`.

// How far down the screen you stand: low on the forest floor, so there is sky above and hardly any black below; higher up in the trees, to see where you would land. Phones show less height
const storySeat = y => activeRegion.forest && !mobileGfx ? 0.68 + 0.11 * smoothstep((y - 1900) / 260) * (1 - smoothstep((y - 2360) / 120)) * (1 - smoothstep((player.x - 23600) / 1300)) : 0.68;
const FOREST_GROUND = 0.88, FOREST_DARK = '#05060a'; // size of the ground art on screen; what lies under it
const HOUSES = { // measured in the levelled pictures: size, and how far down the floor is
  // The bandits' broken house on stilts
  shack: { w: 2105, h: 1280, floor: 1005, cx: 1055, drop: 0, front: [0, 0, 2105, 1280], door: [[[300, 664], [568, 628], [574, 676], [300, 700]], [[512, 672], [564, 668], [567, 1058], [515, 1058]]] },
  // The tree house painted whole: cx the trunk, front: where its front wall's picture lies in it, and its size
  tree: { w: 2472, h: 1449, floor: 765, cx: 1280, drop: 0, front: [760, 244, 1014, 584], door: [[[872, 510], [999, 538], [999, 562], [872, 534]], [[975, 470], [1052, 470], [1076, 512], [1076, 797], [1048, 798], [975, 766]]] }
};
const BOUGH_TOP = { long: 0.37, mid: 0.33, short: 0.32, moss: 0.31, dead: 0.37, plank: 0.33 }; // where the walkable top is, as a share of the height
const SINK = { // how much of a picture lies below the line it stands on: its base is seen a little from above
  oak: 0.04, maple: 0.025, bare_tree: 0.03, arch: 0.06, column: 0.055, column_stub: 0.09, window_wall: 0.07, low_wall: 0.12, steps: 0.07, statue: 0.055, graves: 0.11, rubble: 0.14, tent: 0.07, tent_small: 0.09, bedroll: 0.06,
  fire_pit: 0.36, bench: 0.12, pot: 0.05, lantern: 0.05, chest: 0.12, wagon: 0.1, stall: 0.03, crates: 0.1, board: 0.03, sign: 0.05, cave_mouth: 0.085, leaf_pile: 0.12, litter: 0.45, fern: 0.08, thorn: 0.06, dry_grass: 0.09, mushrooms: 0.12, log: 0.14, stump: 0.14
};
const forestTint = {}; // copies of pictures sunk into the evening haze
function hazed(k, color, foot = 0, size = 1) { // size: painted smaller when it is only ever seen small, which is cheaper to draw
  const id = k + color + foot + size, img = caveParts['f_' + k]; if (!img) return null; if (forestTint[id]) return forestTint[id];
  const c = makeCanvas(img.width * size, img.height * size), x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height); x.globalCompositeOperation = 'source-atop'; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  if (foot) { const g = x.createLinearGradient(0, c.height * (1 - foot), 0, c.height); g.addColorStop(0, 'rgba(18,8,10,0)'); g.addColorStop(1, 'rgba(18,8,10,0.62)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); }
  x.globalCompositeOperation = 'source-over'; return (forestTint[id] = c);
}
const seeded = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const forestFloor = x => { // the ground line on the surface, or null over a hole
  const s = getSlopeYAt(activeRegion, x, false); if (s !== null) return s;
  const p = activeRegion.platforms.find(q => q.style === 'forest' && x >= q.x && x <= q.x + q.w); return p ? p.y : null;
};
const inSight = (x, half) => x + half > cameraX - 40 && x - half < cameraX + viewW + 40;

// ---- Far away ----------------------------------------------------------------------------------------------
function drawForestFar() {
  const F = activeRegion.forest; if (!F) return;
  const low = 2300 - VIRTUAL_H * 0.68 - cameraY, line = arenaLayers.forestLine, fade = 1 - passageDeep; if (fade <= 0 || cameraX > MOUTH_ART.x + 900) return; // low: how far the camera has risen above the ground
  ctx.save(); ctx.globalAlpha = fade;
  if (line) {
    if (!forestTint.line) { const c = makeCanvas(line.width, line.height), x = c.getContext('2d'); x.drawImage(line, 0, 0); x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(214,130,74,0.46)'); g.addColorStop(0.75, 'rgba(120,62,48,0.42)'); g.addColorStop(1, 'rgba(40,20,22,0.7)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); forestTint.line = c; }
    const h = 660, w = h * line.width / line.height, y = 862 + low * 0.72 - h;
    if (y < VIRTUAL_H) for (let x = -(((cameraX * 0.3) % w) + w) % w; x < viewW; x += w - 1) ctx.drawImage(forestTint.line, x, y, w, h);
  }
  const base = 800 + low * 0.86; // a second row of trees, nearer
  if (base - 900 < VIRTUAL_H && !mobileLowFx()) {
    const p = 0.58, step = 560; for (let i = Math.floor((cameraX * p - 700) / step); i * step < cameraX * p + viewW + 700; i++) {
      const r = seeded(i), img = hazed(r < 0.42 ? 'oak' : r < 0.8 ? 'maple' : 'bare_tree', 'rgba(120,60,44,0.50)', 0.4, 0.66); if (!img) continue;
      const h = 520 + seeded(i + 0.5) * 260, w = h * img.width / img.height, x = i * step + seeded(i + 0.3) * 260 - cameraX * p; drawCaveSprite(img, x - w / 2, base - h * 0.965, w, h, seeded(i + 0.7) < 0.5, false, 1);
    }
  }
  const g = ctx.createLinearGradient(0, base - 70, 0, base + 60); g.addColorStop(0, 'rgba(24,12,14,0)'); g.addColorStop(1, 'rgba(12,8,12,1)'); ctx.fillStyle = g; if (base - 70 < VIRTUAL_H) ctx.fillRect(-60, base - 70, viewW + 120, VIRTUAL_H - base + 200);
  ctx.restore();
}

// ---- The ground: one long texture bent along the ground line, painted once into strips -----------------------------
const GROUND_W = 640, groundTiles = {}; let groundStrips = {}, groundOf = null;
function groundTexture(kind) { // tiles melting into each other, sinking into the dark below. `line`: how far down the walking line is
  if (groundTiles[kind]) return groundTiles[kind];
  const img = caveParts[kind === 'flag' ? 'f_ground_flag' : 'f_ground_mid']; if (!img) return null; const S = FOREST_GROUND, x0 = img.width * 0.14, w = img.width * 0.72, soft = 0.24, step = Math.round(w * S * (1 - soft)), n = 4, c = makeCanvas(step * n, img.height * S), x = c.getContext('2d');
  const lay = (i, at) => { const t = makeCanvas(w * S, img.height * S), q = t.getContext('2d'); if (((i % 2) + 2) % 2 && kind !== 'flag') { q.translate(t.width, 0); q.scale(-1, 1); } q.drawImage(img, x0, 0, w, img.height, 0, 0, t.width, t.height); fadeEdges(t, { l: soft }); x.drawImage(t, at * step, 0); };
  for (let i = -1; i < n; i++) lay(i, i); // the piece before the first is the last one (n is even), so the repeat melts together like every other join
  x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, c.height * 0.42, 0, c.height * 0.97); g.addColorStop(0, 'rgba(5,6,10,0)'); g.addColorStop(0.55, 'rgba(5,6,10,0.62)'); g.addColorStop(1, 'rgba(5,6,10,1)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  const wrap = makeCanvas(c.width + 4, c.height), q = wrap.getContext('2d'); q.drawImage(c, 0, 0); q.drawImage(c, c.width, 0); // a little of its start again at its end, so reading across the repeat finds no gap
  return (groundTiles[kind] = { c: wrap, period: c.width, line: c.height * (kind === 'flag' ? 0.235 : 0.30) });
}
function bakeGround(i) {
  const soil = groundTexture('soil'), flag = groundTexture('flag'); if (!soil || !flag) return null;
  const X0 = i * GROUND_W, F = activeRegion.forest, step = 2; let top = Infinity, low = -Infinity;
  for (let x = X0; x <= X0 + GROUND_W; x += 16) { const y = forestFloor(x); if (y !== null) { top = Math.min(top, y); low = Math.max(low, y); } }
  if (top === Infinity) return { empty: true };
  const y0 = Math.floor(top - 70), c = makeCanvas(GROUND_W + 4, low + 190 - y0), d = c.getContext('2d');
  for (let u = 0; u < GROUND_W + 4; u += step) { // two px over on each side, so no crack shows between strips
    const x = X0 - 2 + u + step / 2, y = forestFloor(x); if (y === null) continue;
    const edge = Math.min(...activeRegion.floorGaps.map(g => x <= g.x1 ? g.x1 - x : x >= g.x2 ? x - g.x2 : 0), ...(activeRegion.mouths || []).filter(m => (x - m.x) * m.dir > 0).map(m => (x - m.x) * m.dir)), lip = (activeRegion.mouths || []).find(q => (x - q.x) * q.dir > 0 && Math.abs(x - q.x) < LIP_SOFT), solid = lip ? smoothstep(edge / LIP_SOFT) : clamp(edge / 145, 0, 1), show = clamp((edge - 150) / 130, 0, 1); // the cliff ends have pictures of their own
    if (solid > 0) { d.globalAlpha = solid; d.fillStyle = FOREST_DARK; d.fillRect(u, y - y0 + 24, step, c.height); }
    if (lip) { d.globalAlpha = 1; d.fillStyle = FOREST_DARK; d.fillRect(u, lip.y - y0 + 20, step, c.height); } // under the road it is black, under the open end of a bank it is not
    const stone = Math.max(0, ...F.paved.map(([a, b]) => Math.min(1, clamp((x - a) / 90, 0, 1), clamp((b - x) / 90, 0, 1))));
    [[soil, 1], [flag, stone]].forEach(([t, a]) => { if (a * show <= 0) return; d.globalAlpha = a * show; d.drawImage(t.c, ((x % t.period) + t.period) % t.period | 0, 0, step, t.c.height, u, y - y0 - t.line, step, t.c.height); });
  }
  return { c, x: X0, y: y0 };
}
function drawForestGround() {
  if (groundOf !== activeRegion) { groundOf = activeRegion; groundStrips = {}; }
  const i0 = Math.floor((cameraX - 30) / GROUND_W), i1 = Math.floor((cameraX + viewW + 30) / GROUND_W);
  for (let i = i0; i <= i1 + 2; i++) if (groundStrips[i] === undefined || groundStrips[i] === null) { groundStrips[i] = bakeGround(i); if (i > i1) break; }
  for (const k in groundStrips) if (k < i0 - 3 || k > i1 + 5) delete groundStrips[k];
  const bottom = activeRegion.height + 700;
  for (let i = i0; i <= i1; i++) {
    const s = groundStrips[i]; if (!s || s.empty) continue; const y1 = s.y + s.c.height; ctx.drawImage(s.c, s.x - 2, s.y);
    let a = s.x, b = s.x + GROUND_W + 0.5; activeRegion.floorGaps.forEach(g => { if (g.x1 < b && g.x1 > a) b = g.x1; if (g.x2 > a && g.x2 < b) a = g.x2; if (a >= g.x1 && b <= g.x2) a = b; });
    if (b <= a) continue; const L = activeRegion.floorGaps.find(g => Math.abs(g.x2 - a) < 1), R = activeRegion.floorGaps.find(g => Math.abs(g.x1 - b) < 1); ctx.fillStyle = FOREST_DARK; ctx.fillRect(a + (L ? 145 : 0), y1 - 1, b - a - (L ? 145 : 0) - (R ? 145 : 0), bottom - y1);
    if (L) { const g = ctx.createLinearGradient(a, 0, a + 145, 0); g.addColorStop(0, 'rgba(5,6,10,0)'); g.addColorStop(1, FOREST_DARK); ctx.fillStyle = g; ctx.fillRect(a, y1 - 1, 145, bottom - y1); }
    if (R) { const g = ctx.createLinearGradient(b, 0, b - 145, 0); g.addColorStop(0, 'rgba(5,6,10,0)'); g.addColorStop(1, FOREST_DARK); ctx.fillStyle = g; ctx.fillRect(b - 145, y1 - 1, 145, bottom - y1); }
  }
  activeRegion.floorGaps.forEach(g => [[g.x1, 'ground_r', 1], [g.x2, 'ground_l', -1]].forEach(q => drawCliffEnd(...q)));
}
function drawCliffEnd(x, k, side, soft) { // soft: rock hangs behind it (a cave mouth), so it melts into that over a longer way // where the turf breaks off: side 1, the open air is to the right
    if (!inSight(x, 500) || !caveParts['f_' + k]) return; const id = 'cliff_' + k + (soft ? '_lip' : ''); if (!forestTint[id]) { const im = caveParts['f_' + k], c = makeCanvas(im.width, im.height), q = c.getContext('2d'); q.drawImage(im, 0, 0); q.globalCompositeOperation = 'source-atop'; const s = q.createLinearGradient(0, c.height * 0.45, 0, c.height); s.addColorStop(0, 'rgba(5,6,10,0)'); s.addColorStop(1, 'rgba(5,6,10,0.94)'); q.fillStyle = s; q.fillRect(0, 0, c.width, c.height); forestTint[id] = fadeEdges(c, { ...(side > 0 ? { l: 0.34 } : { r: 0.34 }), b: soft ? 0.42 : 0.12 }); }
    const im = forestTint[id], w = im.width * FOREST_GROUND, h = im.height * FOREST_GROUND, y = forestFloor(x - side * 4); ctx.drawImage(im, side > 0 ? x - w + 16 : x - 16, y - h * 0.30, w, h);
}

// ---- Things standing about ------------------------------------------------------------------------------------
function drawStanding(k, x, h, flip, img = caveParts['f_' + k], y = forestFloor(x), extra = 0) {
  if (!img || y === null) return; const w = h * img.width / img.height; if (!inSight(x, w / 2)) return;
  drawCaveSprite(img, x - w / 2, y - h * (1 - (SINK[k] || 0.05)) + extra, w, h, Boolean(flip), false, 1);
}
// Undergrowth, always the same: made once from the ground line, thinner where people walk and never on an altar, a door or a cliff's edge
let growthOf = null, growth = [];
function undergrowth() {
  if (growthOf === activeRegion) return growth; growthOf = activeRegion; growth = []; const R = activeRegion, F = R.forest;
  const size = { dry_grass: [60, 60], fern: [70, 60], litter: [34, 22], leaf_pile: [50, 46], thorn: [90, 60], mushrooms: [38, 16], leaf_heap: [0, 0] };
  for (let i = 0, x = 60; x < R.width - 420; x += 62 + seeded(i + 0.11) * 95, i++) {
    if (R.bonfires.some(b => Math.abs(b.x - x) < 190) || R.floorGaps.some(g => x > g.x1 - 330 && x < g.x2 + 330) || F.houses.some(h => h.y > 2000 && Math.abs(h.x - x) < 480) || waysOf(R).some(d => Math.abs(d.x - x) < 230) || x > MOUTH_ART.x + 40) continue;
    const calm = x > F.calm[0] && x < F.calm[1], r = seeded(i + 0.37); if (calm && r > 0.42) continue;
    const k = r < 0.30 ? 'dry_grass' : r < 0.46 ? 'litter' : r < 0.62 ? 'fern' : r < 0.76 ? 'leaf_pile' : r < 0.90 ? 'dry_grass' : r < 0.96 ? 'mushrooms' : 'thorn', [a, b] = size[k];
    const near = !['thorn', 'mushrooms'].includes(k) && seeded(i + 0.71) < 0.30; growth.push({ k, x, h: (a + b * seeded(i + 0.53)) * (near ? 0.8 : 1), flip: seeded(i + 0.9) < 0.5, near });
  }
  return growth;
}
function rooted(k) { // the foot of a tuft fades into the earth instead of ending on a ruled line
  const img = caveParts['f_' + k]; if (!img || !['dry_grass', 'fern', 'thorn'].includes(k)) return img; const id = 'root_' + k; if (forestTint[id]) return forestTint[id];
  const c = makeCanvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); return (forestTint[id] = fadeEdges(c, { b: 0.20 }));
}
function drawGiant(x) {
  const base = caveParts.f_giant_base, crown = caveParts.f_giant_crown; if (!base || !crown || !inSight(x, 620)) return; const y = (activeRegion.forest.roots || {})[x] ?? forestFloor(x), top = y - 1147;
  if (!forestTint.crown) { const c = makeCanvas(crown.width, crown.height); c.getContext('2d').drawImage(crown, 0, 0); forestTint.crown = fadeEdges(c, { b: 0.05 }); }
  ctx.drawImage(base, x - 508, top, base.width, base.height); ctx.drawImage(forestTint.crown, x - 536, top - crown.height + 58);
}
function drawBough(b) {
  const img = caveParts['f_bough_' + b.k]; if (!img || !inSight(b.x + b.side * b.w / 2, b.w / 2)) return; const h = b.w * img.height / img.width;
  drawCaveSprite(img, b.side > 0 ? b.x - 14 : b.x - b.w + 14, b.y - h * BOUGH_TOP[b.k], b.w, h, b.side < 0, false, 1);
}
// The pictures lie this much lower than the floor people walk on, so that they stand well in on the boards and not on the front edge (the user's marks)
const HOUSE_DROP = 38;
// The near side of a doorway, cut out of the house's picture and laid over whoever walks through it (user's wish). `door`: outlines in the picture's pixels
function drawDoorway(h, spec, img, left, top) {
  if (!img) return; ctx.save(); ctx.beginPath();
  spec.door.forEach(o => { o.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](left + x * h.s, top + y * h.s)); ctx.closePath(); });
  ctx.clip(); ctx.drawImage(img, left, top, spec.w * h.s, spec.h * h.s); ctx.restore();
}
function drawHouse(h, front, now = 0) {
  const spec = HOUSES[h.k], img = caveParts[`f_${h.k === 'tree' ? 'treehouse' : h.k}${front ? '_front' : ''}`], cx = spec.cx || spec.w / 2; if (!img || !inSight(h.x, spec.w * h.s / 2)) return;
  const left = h.x - cx * h.s, top = h.y + (spec.drop ?? HOUSE_DROP) - spec.floor * h.s;
  if (!spec.front) { ctx.drawImage(img, left, top, spec.w * h.s, spec.h * h.s); return; }
  if (front && spec.door) drawDoorway(h, spec, caveParts[`f_${h.k === 'tree' ? 'treehouse' : h.k}`], left, top);
  if (!front) { ctx.drawImage(img, left, top, spec.w * h.s, spec.h * h.s); if (h.k === 'tree') lampFlame(h.x + 158 * h.s, h.y - 205 * h.s, 24 * h.s, 34 * h.s, Math.round(h.x / 90) % 97, now); return; }
  // The front wall is there until one of you steps through the door
  const inside = heroBodies().some(c => c.indoors === h);
  const dt = clamp((now - (h.seen || now)) / 1000, 0, 0.05); h.seen = now; h.veil = clamp((h.veil ?? 1) + (inside ? -dt : dt) * 4, 0, 1); if (h.veil <= 0) return;
  ctx.save(); ctx.globalAlpha *= h.veil; ctx.drawImage(img, left + spec.front[0] * h.s, top + spec.front[1] * h.s, spec.front[2] * h.s, spec.front[3] * h.s); ctx.restore();
}
// The caves' rope bridge with its deck pulled straight (f_bridge). Its posts stand at the edges of what it joins and its end planks lie ON those floors, so it is drawn over them.
// `half`: only its left or right end is left, the ropes snapped and hanging (f_bridge_broken)
function drawRopeBridge([x0, x1, y, half]) {
  const img = caveParts[half ? 'f_bridge_broken' : 'f_bridge']; if (!img || !inSight((x0 + x1) / 2, (x1 - x0) / 2)) return; const s = (x1 - x0) / 779, w = img.width * s; if (!half) y += HOUSE_DROP; // between two tree houses: down with their floors
  drawCaveSprite(img, half === 'r' ? x1 - w : x0, y - 168 * s, w, img.height * s, half === 'r', false, 1);
}
// The Dragon Form is far too big for a tree house: he passes in FRONT of it, whole (user's choice), not cut off at its walls and posts. renderCharacter() leaves him here and drawForestFront() draws him
// So is everybody who is not inside: on the ground under it, on its steps and boughs, in a jump (user's rule)
const overHouses = [], houseBehind = ch => gameMode === 'story' && Boolean(activeRegion.forest) && !ch.exploded && arenaLayers.caveReady && passageDeep < 0.5 && !inPassage(ch) && activeRegion.forest.houses.some(h => {
  const spec = HOUSES[h.k], off = Math.abs(ch.x - h.x), half = (h.k === 'tree' ? 480 : spec.w / 2) * h.s;
  return drakeOn(ch) ? off < half + 330 && ch.y > h.y - 700 && ch.y < h.y + 520 : ch.indoors !== h && off < half + (h.k === 'tree' ? 340 : 60) + (ch.wide || (mounted(ch) ? 240 : 0)) && ch.y > h.y - 500 && ch.y < h.y + 520;
});
function drawForestBack(now) {
  const F = activeRegion.forest; if (!F) return; ctx.save();
  F.trees.forEach(([k, x, h, f]) => drawStanding(k, x, h, f, hazed(k, 'rgba(84,40,32,0.20)', 0.35)));
  F.boughs.forEach(b => { if (!b.under) drawBough(b); });
  F.giants.forEach(drawGiant);
  F.houses.forEach(h => drawHouse(h, false, now));
  F.bridges.forEach(drawRopeBridge);
  F.boughs.forEach(b => { if (b.under) drawBough(b); });
  const clump = caveParts.f_clump; if (clump) F.boughs.forEach(b => { if (b.under && b.side > 0 && inSight(b.x, 260)) ctx.drawImage(clump, b.x - 175, b.y - 34, 350, 249); }); // hides where the two halves meet
  (F.rungs || []).forEach(drawRungs);
  drawForestGround(); drawBanks();
  F.decor.forEach(([k, x, h, f]) => { drawStanding(k, x, h, f); const im = caveParts.f_lantern; if (k === 'lantern' && im && inSight(x, h)) lanternFlame(x - h * im.width / im.height / 2, forestFloor(x) - h * (1 - SINK.lantern), h, now); });
  undergrowth().forEach(g => { if (!g.near) drawStanding(g.k, g.x, g.h, g.flip, rooted(g.k)); });
  activeRegion.loot.forEach(it => { if (it.chest && !inPassage(it)) drawStanding('chest', it.x, 92, false, caveParts.f_chest, it.y); });
  ctx.restore();
}
function drawRungs([x, foot, h]) { const img = caveParts.f_ladder; if (img && inSight(x, 60)) ctx.drawImage(img, x - h * img.width / img.height / 2, foot - h + HOUSE_DROP * 0.6, h * img.width / img.height, h); }
function drawForestFront(now) {
  const F = activeRegion.forest; if (!F || passageDeep >= 1 || cameraX > MOUTH_ART.x + 700) return; ctx.save(); ctx.globalAlpha = 1 - passageDeep; if (cameraX + viewW > MOUTH_ART.x + 420) { ctx.beginPath(); ctx.rect(cameraX - 200, cameraY - 200, MOUTH_ART.x + 620 - cameraX, VIRTUAL_H + 400); ctx.clip(); } // no leaves under the rock
  F.houses.forEach(h => drawHouse(h, true, now)); overHouses.splice(0).forEach(f => f());
  undergrowth().forEach(g => { if (g.near) drawStanding(g.k, g.x, g.h, g.flip, rooted(g.k), forestFloor(g.x), 26); });
  const t = now * 0.001, n = mobileGfx ? 16 : 30; // leaves come down slowly, turning as they go
  for (let i = 0; i < n; i++) {
    const img = caveParts['f_leaf_' + i % 4]; if (!img) break; const fall = 62 + seeded(i) * 60, span = VIRTUAL_H + 160, near = 0.65 + seeded(i + 0.2) * 0.7, wide = viewW + 240;
    const y = (((t * fall + seeded(i + 0.4) * span - cameraY * near) % span) + span) % span - 80, x = (((seeded(i + 0.6) * wide - t * 34 * near + Math.sin(t * 0.9 + i) * 70 - cameraX * near) % wide) + wide) % wide - 120, s = near * 0.62;
    const soil = cameraY + y > 1950 ? forestFloor(cameraX + x) : null; if (soil !== null && cameraY + y > soil + 8) continue; // they lie down on the ground
    ctx.save(); ctx.translate(cameraX + x, cameraY + y); ctx.rotate(t * (0.5 + seeded(i + 0.8)) + i); ctx.scale(s * Math.cos(t * 1.7 + i * 2), s); ctx.globalAlpha = 0.9 * (1 - passageDeep); ctx.drawImage(img, -img.width / 2, -img.height / 2); ctx.restore();
  }
  ctx.globalCompositeOperation = 'lighter'; // low sun between the trunks
  for (let i = 0; i < 4; i++) { const x = cameraX + (((i * 640 - cameraX * 0.5) % (viewW + 700)) + viewW + 700) % (viewW + 700) - 350, a = (0.045 + 0.015 * Math.sin(t * 0.4 + i * 2)) * (1 - passageDeep), g = ctx.createLinearGradient(x, 0, x + 190, 0); g.addColorStop(0, 'rgba(255,170,90,0)'); g.addColorStop(0.5, `rgba(255,176,96,${a})`); g.addColorStop(1, 'rgba(255,170,90,0)'); ctx.save(); ctx.transform(1, 0, -0.42, 1, 0.42 * (cameraY + 540), 0); ctx.fillStyle = g; ctx.fillRect(x, cameraY - 60, 190, VIRTUAL_H + 120); ctx.restore(); }
  ctx.restore();
}
// The camp's fire: rest here as at any altar. The ring of stones is drawn flat enough to lie on the strip of ground there is, and half sunk into it
const FIRE = { w: 214, h: 82, foot: 15 }; let fireRing = null;
function drawCampfire(b, now) {
  const pit = caveParts.f_fire_pit; if (!pit) return;
  if (!fireRing) { // ash and shadow on the ground around it, then the ring with its foot melting into the earth
    fireRing = makeCanvas(640, 240); const x = fireRing.getContext('2d'); x.scale(2, 2); x.save(); x.translate(160, 72); x.scale(1, 0.26); const g = x.createRadialGradient(0, 0, 30, 0, 0, 150); g.addColorStop(0, 'rgba(14,8,6,0.92)'); g.addColorStop(0.62, 'rgba(20,11,8,0.62)'); g.addColorStop(1, 'rgba(30,16,10,0)'); x.fillStyle = g; x.fillRect(-160, -160, 320, 320); x.restore();
    const r = makeCanvas(pit.width * 2, pit.height * 2), q = r.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(pit, 0, 0, r.width, r.height); q.globalCompositeOperation = 'source-atop'; const d = q.createLinearGradient(0, r.height * 0.55, 0, r.height); d.addColorStop(0, 'rgba(20,10,8,0)'); d.addColorStop(1, 'rgba(20,10,8,0.55)'); q.fillStyle = d; q.fillRect(0, 0, r.width, r.height); fadeEdges(r, { b: 0.10 });
    x.imageSmoothingQuality = 'high'; x.drawImage(r, 160 - FIRE.w / 2, 96 - FIRE.h, FIRE.w, FIRE.h);
  }
  ctx.drawImage(fireRing, b.x - 160, b.y + FIRE.foot - 96, 320, 120);
  const litter = caveParts.f_litter; if (litter) [[-122, 26, 0], [126, 22, 1]].forEach(([x, h, f]) => drawCaveSprite(litter, b.x + x - h * 1.6, b.y - 4, h * 3.2, h, Boolean(f), false, 1)); // leaves blown up against the stones
  standingFire(b.x, b.y + FIRE.foot - FIRE.h * 0.42, 104, 0, now, { kind: PYRE, sparks: 9, halo: 0.55 }); // js/fires.js
}

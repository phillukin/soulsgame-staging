'use strict';

// PASSAGES: a hidden area underneath the ordinary ground of a region (region field `passage`, see js/regions.js).
// Ground and enemies marked `deep` belong to it. The two levels share x positions, so each side ignores the other:
// inPassage() says which one the player is on. From outside, only the lip at the mouth shows; stepping in uncovers the rest.
let passageShow = 0; // 0 hidden, 1 uncovered
let passagePaint = null, passageOf = null; // strips painted for the passage of this region
// A passage can lie in several regions at once (js/regions/crimson-hollow.js): a copy moved by dx, dy says so with `of`. The paint is the original's, so no stone
// changes when you cross from one region into the next. Anything drawn or made up from it by chance goes through these two:
const asPainted = P => [P.of || P, P.dx || 0, P.dy || 0];
const flesh = (P, x) => P.flesh && (!P.turn || (x > (P.turn[0] + P.turn[1]) / 2) === Boolean(P.fleshRight)); // is it flesh here, or ordinary rock?
function passageAt(x, r = activeRegion) { // the passage at x, or the nearest one
  const all = r.passages || (r.passage ? [r.passage] : []), away = p => Math.max(p.x0 - x, x - p.mouth, 0);
  return all.reduce((m, p) => !m || away(p) < away(m) ? p : m, null);
}
// Floors above one another: `isles` are slabs of rock inside a passage, each { line: its top, left to right, thick }. `walk` stays the lowest floor.
const islesAt = (P, x, m = 0) => (P.isles || []).filter(s => x > s.line[0][0] - m && x < s.line[s.line.length - 1][0] + m);
// The rock floor at x, the first one at or below y. Without y: the lowest
const passageFloor = (P, x, y = Infinity) => islesAt(P, x).map(s => lineAt(s.line, x)).filter(q => q >= y - 40).reduce((m, q) => Math.min(m, q), lineAt(P.walk, x));
// At a mouth the roof jumps, from deep in the rock outside to high over the doorway, over 4 px. Between the two there is no height that makes sense: a jump on just that
// spot was pressed down through the floor (the user fell through). So the step is taken whole, at the mouth's own x
const roofOf = (P, x) => { const m = (P.mouths || []).find(q => Math.abs(x - q.x) < 5); return lineAt(P.ceil, m ? m.x + ((x - m.x) * m.dir >= 0 ? 5 : -5) * m.dir : x); };
const passageRoof = x => roofOf(passageAt(x), x);
function inPassage(c = player) {
  const p = gameMode === 'story' && passageAt(c.x);
  return Boolean(p) && c.x > p.x0 - 60 && c.x < p.mouth && c.y > passageRoof(c.x) + 40;
}
// Firelight on a floor stops where the floor does
const glowEnds = (P, l) => { const y = passageFloor(P, l.x, l.y), s = islesAt(P, l.x).find(q => lineAt(q.line, l.x) === y); return s ? [s.line[0][0], s.line[s.line.length - 1][0]] : null; };
const passageLights = () => (activeRegion.passages || (activeRegion.passage ? [activeRegion.passage] : [])).flatMap(P => P.lights.map(l => ({ ...l, deep: true, full: l.a, a: 0, g: l.f ? passageFloor(P, l.x, l.y) : 0, ends: l.f && glowEnds(P, l) })));

function updatePassage(dt) {
  const p = activeRegion.passage; if (!p) { passageShow = passageDeep = 0; return; }
  const here = inPassage() || Boolean(atDoorway(player)); // the mouth of a cave, or an open door, shows what is behind it
  passageShow = clamp(passageShow + (here ? dt / 0.45 : -dt / 0.35), 0, 1);
  updateDeep(); allLights().forEach(l => { if (l.deep) l.a = l.full * passageShow; });
}
// Straight after the step sideways (updatePlayer()), before anything asks which level he is on
function holdInRock(dt = 0.016) {
  const p = player.deepAt; if (!p) (activeRegion.mouths || []).forEach(m => { const over = (player.x - m.x) * m.dir + 20; if (over > 0 && over < 75 && player.y < m.y - 75 && player.y > m.y - 288) { player.x -= m.dir * Math.min(over, 500 * dt); if (player.vx * m.dir > 0) player.vx = 0; } }); // jumping up in front of a mouth: the lip over it is rock
  if (p && p.closed && passageAt(player.x) === p) { // the rock at both ends, and under the sill of a mouth, is solid too. Through it you came out below the world
    const x0 = p.x0 + 70, x1 = p.mouth - 70; if (player.x < x0 && player.x > x0 - 160) player.x = x0; if (player.x > x1 && player.x < x1 + 160) player.x = x1;
    (p.mouths || []).forEach(m => { const out = (m.x - player.x) * m.dir; if (out > -2 && out < 120 && player.y > m.y + 40 && player.y < lineAt(p.ceil, m.x - m.dir * 5) + 176) { player.x = m.x + m.dir * 2; if (player.vx * m.dir < 0) player.vx = 0; } });
  }
}
function holdInPassage() {
  const p = activeRegion.passage; if (!p) return; holdInRock();
  player.deepAt = inPassage() ? p : null; if (!player.deepAt) return;
  player.x = Math.max(player.x, p.x0 + 70); if (p.closed) player.x = Math.min(player.x, p.mouth - 70);
  const top = passageRoof(player.x) + 176; // rock overhead is solid
  if (player.y < top && !player.onGround) { player.y = top; player.vy = Math.max(player.vy, 60); }
  const low = lineAt(p.walk, player.x); if (p.closed && player.y > low + 45) Object.assign(player, { y: low, vy: 0, onGround: true, jumpsRemaining: 2 }); // never lost below the world
  if (!player.onGround) islesAt(p, player.x, 14).forEach(s => { // so is the underside of a floor above you
    const under = lineAt(s.line, player.x) + s.thick; if (player.y > under && player.y < under + 150) { player.y = under + 150; player.vy = Math.max(player.vy, 60); }
  });
}

let leaving = false; // on the way into another region
// ---- Seams: where one region goes over into the next, in the middle of a passage or tunnel they share --------------------------------------------
// Both have the same cave there, so only the numbers change: everybody and everything in the air moves by dx, dy, camera and all.
function updateSeams() {
  if (leaving || scene || caveIn.on) return; const below = inPassage();
  for (const s of activeRegion.seams || []) {
    if (Boolean(s.surface) === below || (s.open && !s.open()) || (below && passageAt(player.x) !== passageAt(s.x))) continue; // `surface`: in the open, not in a passage; and never from another cave that happens to lie beyond it
    if (Math.abs(player.x - s.x) < (s.surface ? 6000 : 3000) && Math.abs(player.y - s.y) < 1200) preloadRegion(s.to); // long before you get there
    const up = heroBodies().filter(upright); if (!up.length || !up.every(c => inPassage(c) === below && Math.abs(c.y - s.y) < 420) || (up.reduce((n, c) => n + c.x, 0) / up.length - s.x) * s.side < 40) continue; // two on one screen: the middle between them decides, or they would go back and forth
    const r = REGIONS[s.to];
    if (visiting()) { const h = party.others.get('h'); if (invading() || !h || h.room !== r.roomId) { const over = (player.x - s.x) * s.side; s.far = Math.max(38, Math.min(s.far ?? over, over)); player.x = s.x + s.side * s.far; if (player.vx * s.side > 0) { player.vx = 0; showWorldToast('ONLY THE HOST CAN LEAD THE WAY'); } return; } } // never pulled along, only held
    leaving = true; whenArtReady(regionPacks(r), r.art.layers, () => { leaving = false; if (gameMode === 'story' && activeRegion.seams && activeRegion.seams.includes(s)) crossSeam(s); }); return;
  }
}
function crossSeam({ to, dx, dy }) {
  const cam = [cameraX + dx, cameraY + dy], was = lastZoneName, toast = document.getElementById('worldToast'), shown = toast && [...toast.childNodes], zoom = camZoom, up = toast && toast.classList.contains('show');
  const bodies = heroBodies().map(c => [c, { ...c, x: c.x + dx, y: c.y + dy }]), roof = passageShow; // whatever they are doing, they go on doing it
  enterDungeonRoom(REGIONS[to].roomId, player.x + dx, false, player.y + dy);
  bodies.forEach(([c, q]) => { Object.assign(c, q); if (c.wallAt) c.wallAt = null; if (c.pet) { c.pet.x += dx; c.pet.y += dy; } });
  [particles, gibs, bloodDecals].forEach(l => l.forEach(q => { q.x += dx; q.y += dy; if (typeof q.floor === 'number' && q.floor < 1e8) q.floor += dy; }));
  [cameraX, cameraY] = cam; camZoom = zoom; (activeRegion.seams || []).forEach(q => { q.far = undefined; }); roomFadeAlpha = 0; passageShow = roof; allLights().forEach(l => { if (l.deep) l.a = l.full * passageShow; });
  if (lastZoneName === was && toast) { toast.replaceChildren(...shown); toast.classList.toggle('show', Boolean(up)); }
}

// ---- Painting: in tiles, so a deep cave costs no more than a flat one; otherwise the same way as the Buried Hollow ------------------------------------------
const passageTop = P => P.top ?? 860, PASSAGE_W = 700, PASSAGE_H = 700, PASSAGE_SCALE = 0.75;
function preparePassage(P) {
  const home = f => (...a) => { const keep = activeRegion; if (P.home) activeRegion = P.home; try { return f(...a); } finally { activeRegion = keep; } }; // floors and rocks are looked up where it was written
  if (!P.turn) return home(paintPassage)(P);
  // Flesh on one side, rock on the other (`fleshRight` says which): two paintings of the same cave, one melting into the other
  const [t0, t1] = P.turn, right = Boolean(P.fleshRight), mid = (t0 + t1) / 2, soft = x => (x > mid) === right, part = (keep, more) => ({ ...P, dressing: P.dressing.filter(q => keep(q[1])), braziers: P.braziers.filter(q => keep([q].flat()[0])), columns: P.columns.filter(q => keep(q[0])), webs: P.webs.filter(q => keep(q[0])), ...more });
  const inFlesh = home(paintPassage), inRock = home(paintPassage); let A = null, B = null;
  const a = () => A || (A = caveParts.c_wall && caveParts.c_floor_1 && caveParts.c_hang_1 && spriteParts.blood_puddle ? inFlesh(part(soft)) : null), b = () => B || (B = inRock(part(x => !soft(x), { flesh: false, gore: 0, stone: null, growths: [] })));
  if (!caveParts.fill_rock_earth) return null;
  return home((i, j) => { // undefined: its art is not here yet
    const X0 = i * PASSAGE_W, X1 = X0 + PASSAGE_W, top = passageTop(P) + j * PASSAGE_H; if ([0, 1, 2, 3, 4, 5, 6, 7].map(q => X0 + q * PASSAGE_W / 7).every(x => lineAt(P.cover, x) > top + PASSAGE_H + 60)) return null; // nothing but what lies over it
    const isF = right ? X1 > t0 : X0 < t1, isR = right ? X0 < t1 : X1 > t0, l = isF ? a() : null, r = isR ? b() : null; if ((isF && !l) || (isR && !r)) return undefined;
    if (!l || !r) return (l || r)(i, j);
    const c = r(i, j), over = l(i, j), x = over.getContext('2d'); x.setTransform(PASSAGE_SCALE, 0, 0, PASSAGE_SCALE, -X0 * PASSAGE_SCALE, 0); x.globalCompositeOperation = 'destination-in';
    const g = x.createLinearGradient(t0, 0, t1, 0); g.addColorStop(right ? 1 : 0, '#000'); g.addColorStop(right ? 0 : 1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(X0 - 2, -2, PASSAGE_W + 6, PASSAGE_H + 6);
    const o = c.getContext('2d'); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.drawImage(over, 0, 0); return c;
  });
}
function paintPassage(P) {
  const wallImg = caveParts.fill_rock_earth; if (!wallImg || !caveParts.center_floor || !caveParts.stalactite_cluster || !caveParts.rock_cluster_low) return null;
  const F = Boolean(P.flesh && caveParts.c_wall && caveParts.c_floor_1 && caveParts.c_hang_1); // made of the Bleeding Dark's own art (packs flesh_*) instead of the caves'
  const S = PASSAGE_SCALE, cw = PASSAGE_W, th = PASSAGE_H; let top = 0, bottom = 0; let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const Q = P.stone || { color: '#39434d', back: '#6d7680', rock: '#98a0a6' }, cool = tint => { const art = F ? caveParts.c_wall : wallImg, c = makeCanvas(art.width, art.height), x = c.getContext('2d'); x.drawImage(art, 0, 0); if (!F) { x.globalCompositeOperation = 'color'; x.fillStyle = Q.color; x.globalAlpha = 0.85; x.fillRect(0, 0, c.width, c.height); } x.globalAlpha = 1; x.globalCompositeOperation = 'multiply'; x.fillStyle = tint; x.fillRect(0, 0, c.width, c.height); return c; };
  const back = cool(Q.back), rock = cool(Q.rock);
  const tile = (x, img, size, X0, X1) => { if (F) { size *= 2; for (let i = Math.floor(X0 / size); i * size < X1; i++) for (let j = Math.floor(top / size); j * size < bottom; j++) x.drawImage(img, i * size, j * size, size + 0.6, size + 0.6); return; } for (let i = Math.floor(X0 / size); i * size < X1; i++) for (let j = Math.floor(top / size); j * size < bottom; j++) { x.save(); x.translate((i + (i & 1)) * size, (j + (j & 1)) * size); x.scale(i & 1 ? -1 : 1, j & 1 ? -1 : 1); x.drawImage(img, img.width * 0.02, img.height * 0.02, img.width * 0.96, img.height * 0.96, 0, 0, size + 0.6, size + 0.6); x.restore(); } };
  const roof = []; // the painted roof is broken rock, never a ruled line; the solid one stays as listed
  const steep = (out, [x, y], n) => { const dy = n[1] - y, k = Math.floor(Math.abs(dy) / 70); if (k < 2 || Math.abs(dy) < Math.abs(n[0] - x) * 1.5) return false; for (let q = 1; q < k; q++) out.push([lerp(x, n[0], q / k) - 20 + rnd() * 40, y + dy * (q - 0.3 + rnd() * 0.6) / k]); return true; }; // a tall wall is no ruled line either
  P.ceil.forEach(([x, y], i) => { roof.push([x, y]); const n = P.ceil[i + 1]; if (n && steep(roof, [x, y], n)) return; if (n && n[0] - x > 60) for (let q = x + 24; q < n[0] - 14; q += 24 + rnd() * 26) roof.push([q, lerp(y, n[1], (q - x) / (n[0] - x)) - 16 + rnd() * 30]); });
  const slabs = (P.isles || []).map(({ line, thick, join = '' }) => {
    const [xa, ya] = line[0], [xb, yb] = line[line.length - 1], onR = join.includes('r'), onL = join.includes('l'), pts = onR ? [...line, [xb, yb + thick]] : F ? [...line, [xb + 2, yb + thick * 0.16], [xb - 34, yb + thick * 0.45], [xb - 62, yb + thick * 0.86]] : [...line, [xb + 12, yb + thick * 0.22], [xb - 4, yb + thick * 0.55], [xb - 24, yb + thick * 0.86]];
    for (let x = xb - 64; x > xa + 50; x -= 30 + rnd() * 34) pts.push([x, lineAt(line, x) + thick - 10 + rnd() * 34]);
    if (onL) pts.push([xa, ya + thick]); else if (F) pts.push([xa + 62, ya + thick * 0.86], [xa + 34, ya + thick * 0.45], [xa - 2, ya + thick * 0.16]); else pts.push([xa + 24, ya + thick * 0.86], [xa + 4, ya + thick * 0.55], [xa - 12, ya + thick * 0.22]); return pts;
  });
  const isles = x => { x.beginPath(); slabs.forEach(p => { p.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath(); }); };
  const opening = x => { x.beginPath(); roof.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); [...P.walk].reverse().forEach(([a, b]) => x.lineTo(a, b)); x.closePath(); };
  const hang = []; for (let x = P.x0 + 90; x < P.mouth - 190; x += 80 + rnd() * 105) hang.push({ x, k: ['stalactite_cluster', 'stalactite_needle', 'stalactite_cluster', 'stalactite_crystal'][(rnd() * 4) | 0], h: 0.6 + rnd() * 0.75, f: rnd() < 0.5 });
  (P.isles || []).forEach(s => { const a = Math.max(P.x0 + 60, s.line[0][0]) + 90, b = Math.min(P.mouth - 60, s.line[s.line.length - 1][0]) - 90; for (let x = a; x < b; x += 110 + rnd() * 150) hang.push({ x, y: lineAt(s.line, x) + s.thick, k: ['stalactite_cluster', 'stalactite_needle', 'stalactite_crystal'][(rnd() * 3) | 0], h: 0.5 + rnd() * 0.6, f: rnd() < 0.5 }); });
  const air = pathOf([...roof, ...[...P.walk].reverse()]), floors = slabs.map(pathOf), solid = (x, y) => !pathTest.isPointInPath(air, x, y) || floors.some(p => pathTest.isPointInPath(p, x, y));
  if (F) hang.forEach(o => { o.k = { stalactite_cluster: 'c_hang_1', stalactite_needle: 'c_hang_2', stalactite_crystal: 'c_hang_3' }[o.k]; });
  const props = (P.columns || []).map(([x, w, y]) => { // [x, width, y]: rock behind you that carries the floor above y
    const s = islesAt(P, x).filter(q => lineAt(q.line, x) < y - 60).sort((a, b) => lineAt(b.line, x) - lineAt(a.line, x))[0], y0 = s ? lineAt(s.line, x) + s.thick - 30 : lineAt(P.ceil, x) - 20, y1 = y + 20, L = [], R = [];
    for (let i = 0; i <= 14; i++) { const u = i / 14, half = w / 2 * (0.62 + 0.75 * Math.pow(Math.abs(u - 0.5) * 2, 2.4)); L.push([x - half + (rnd() - 0.5) * 26, lerp(y0, y1, u)]); R.push([x + half + (rnd() - 0.5) * 26, lerp(y0, y1, u)]); }
    return { x, w, y0, y1, pts: [...L, ...R.reverse()] };
  });
  const view = F && P.depths ? (() => { let q = 41; return wallLumps(P, roof, () => (q = (q * 16807) % 2147483647) / 2147483647); })() : null; // where the wall is torn open (js/depths.js)
  const stone = new Map(); // floor pieces lie across several tiles
  const web = (x, [cx, cy, r, a0, a1]) => { // an old web across a corner: spokes and sagging threads
    const n = 6, at = (i, q) => { const w = lerp(a0, a1, i / n); return [cx + Math.cos(w) * r * q * (0.86 + 0.14 * Math.sin(i * 2.3)), cy + Math.sin(w) * r * q]; };
    x.lineCap = 'round'; for (let i = 0; i <= n; i++) { x.strokeStyle = 'rgba(196,210,218,0.30)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(cx, cy); x.lineTo(...at(i, 1)); x.stroke(); }
    for (let k = 1; k <= 7; k++) for (let i = 0; i < n; i++) { const [ax, ay] = at(i, k / 7.6), [bx, by] = at(i + 1, k / 7.6); x.strokeStyle = `rgba(196,210,218,${0.12 + (i * 7 + k * 3) % 5 * 0.035})`; x.lineWidth = 1.1; x.beginPath(); x.moveTo(ax, ay); x.quadraticCurveTo(lerp((ax + bx) / 2, cx, 0.10), lerp((ay + by) / 2, cy, 0.10), bx, by); x.stroke(); }
  };
  return (i, j) => {
    top = passageTop(P) + j * th; bottom = top + th;
    const level = (y, h) => y > top - h && y - h < bottom + 60; // anything h tall, standing at y
    const X0 = i * cw, X1 = X0 + cw, near = (x, m) => x > X0 - m && x < X1 + m;
    const mk = () => { const c = makeCanvas(cw * S + 1, th * S + 1), x = c.getContext('2d'); x.scale(S, S); x.translate(-X0, -top); return [c, x]; };
    // what is seen through the opening: back wall, rocks, webs, fires
    const [bc, b] = mk(); b.save(); opening(b); b.clip(); tile(b, back, 430, X0, X1);
    b.fillStyle = 'rgba(4,7,12,0.45)'; b.fillRect(X0 - 4, top, cw + 10, bottom - top);
    b.strokeStyle = 'rgba(2,3,6,0.24)'; b.lineJoin = 'round'; [150, 110, 78, 50, 28].forEach(w => { b.lineWidth = w; opening(b); b.stroke(); isles(b); b.stroke(); });
    if (F) wallGrowths(P).forEach(([k, x, y, h, f]) => { const img = dressed(k, 'wall'); if (!img || !level(y + h / 2, h + 20)) return; const w = h * img.width / img.height; if (!near(x, w)) return; b.save(); b.translate(x, y); b.scale(f ? -1 : 1, 1); b.drawImage(img, -w / 2, -h / 2, w, h); b.restore(); }); // grown out of the back wall
    if (P.gore) goreBack(b, P, near, level); // js/crimson.js
    if (view) tearWall(b, X0, top, S, P, view, opening, isles);
    props.forEach(q => {
      if (!near(q.x, q.w + 80) || q.y1 < top || q.y0 > bottom) return; b.save(); b.beginPath(); q.pts.forEach(([a, c], i) => i ? b.lineTo(a, c) : b.moveTo(a, c)); b.closePath(); b.save(); b.shadowColor = 'rgba(2,3,6,0.9)'; b.shadowBlur = 34; b.fillStyle = '#05060a'; b.fill(); b.restore(); b.clip(); tile(b, rock, 300, X0, X1);
      const g = b.createLinearGradient(q.x - q.w * 0.7, 0, q.x + q.w * 0.7, 0); [[0, 0.80], [0.3, 0.16], [0.5, 0.04], [0.72, 0.26], [1, 0.86]].forEach(([u, a]) => g.addColorStop(u, `rgba(4,6,10,${a})`)); b.fillStyle = g; b.fillRect(q.x - q.w * 1.2, q.y0 - 20, q.w * 2.4, q.y1 - q.y0 + 40); b.restore();
    });
    P.dressing.forEach(([k, x, h, f, y]) => { if (noBlood && k === 'c_gore') return; const img = dressed(k, F ? 'flesh' : 'bg'), base = passageFloor(P, x, y); if (!img || !level(base + 60, h + 120)) return; const w = h * img.width / img.height; if (!near(x, w + 200)) return; const st = seatRock(k, x, base, w, h, Boolean(f)); b.save(); b.translate(st.x, st.bottom); b.scale(f ? -1 : 1, 1); if (F) { b.shadowColor = 'rgba(6,1,2,0.9)'; b.shadowBlur = 24; } /* stands out from the cave behind it */ b.drawImage(img, -w / 2, -h, w, h); b.restore(); });
    P.webs.forEach(w => { if (near(w[0], w[2] + 40)) web(b, w); });
    P.braziers.forEach(q => { const [x, y] = [q].flat(), im = F && caveParts.c_brazier || coldBrazier(), h = 125; if (im && near(x, 100)) b.drawImage(im, x - h * im.width / im.height / 2, passageFloor(P, x, y) - h + 10, h * im.width / im.height, h); });
    b.restore();
    // surrounding rock, swallowed by black further in
    const [tc, t] = mk(); tile(t, rock, 360, X0, X1);
    const [mc, m] = mk(); m.lineJoin = 'round'; for (let k = 0; k < 24; k++) { const w = 330 - k * 12; m.strokeStyle = `rgba(255,255,255,${0.004 + 0.085 * smoothstep(k / 9)})`; m.lineWidth = w; opening(m); m.stroke(); if (slabs.length) { isles(m); m.stroke(); } }
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'destination-in'; t.drawImage(mc, 0, 0);
    const [fc, f] = mk(); f.fillStyle = '#05060a'; f.fillRect(X0 - 2, top, cw + 4, bottom - top + 2); /* +2: a hair of what lies behind showed between one row of tiles and the next */ f.setTransform(1, 0, 0, 1, 0, 0); f.drawImage(tc, 0, 0); f.setTransform(S, 0, 0, S, -X0 * S, -top * S);
    const [hc, o0] = mk(); opening(o0); o0.fill(); if (slabs.length) { o0.globalCompositeOperation = 'destination-out'; isles(o0); o0.fill(); } // everything open, less the floors in it
    f.setTransform(1, 0, 0, 1, 0, 0); f.globalCompositeOperation = 'destination-out'; f.drawImage(hc, 0, 0); f.setTransform(S, 0, 0, S, -X0 * S, -top * S); f.globalCompositeOperation = 'source-over';
    hang.forEach(o => {
      const src = caveParts[o.k]; if (!src || !near(o.x, 260)) return; const roof = o.y || lineAt(P.ceil, o.x), room = passageFloor(P, o.x, roof + 60) - roof; if (!level(roof + 200, 320)) return; if (o.seat === undefined) o.seat = seatHang(o.x, roof, clamp(room * 0.28, 62, 170) * o.h, src.width / src.height, solid); if (!o.seat) return; const id = 'hang_' + o.k + (P.stone ? P.stone.color : '');
      if (!softCache[id]) { const c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, 0, 0, c.height); [[0, 'rgba(5,6,10,0.92)', 'rgba(10,3,5,0.80)'], [0.55, 'rgba(10,14,20,0.46)', 'rgba(14,4,6,0.30)'], [1, 'rgba(10,14,20,0.30)', 'rgba(14,4,6,0.12)']].forEach(([u, a, q]) => g.addColorStop(u, F ? q : a)); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); if (P.stone && !F) { x.fillStyle = P.stone.color; x.globalAlpha = 0.55; x.fillRect(0, 0, c.width, c.height); x.globalAlpha = 1; } softCache[id] = fadeEdges(c, { t: 0.30, l: 0.12, r: 0.12 }); }
      f.save(); f.translate(o.x, o.seat.y); f.scale(o.f ? -1 : 1, 1); f.drawImage(softCache[id], -o.seat.w / 2, 0, o.seat.w, o.seat.h); f.restore();
    });
    if (F) blackUnder(f, P, X0, top, S);
    // walkable stone
    const pieces = [...activeRegion.platforms.filter(p => p.style === 'passage').map(p => [p.x, p.y, p.x + p.w, p.y]), ...activeRegion.slopes.filter(s => s.style === 'passage').map(s => [s.x1, s.y1, s.x2, s.y2])];
    pieces.forEach(([x1, y1, x2, y2]) => {
      if (x1 > X1 + 60 || x2 < X0 - 60 || !level(Math.max(y1, y2) + 170, Math.abs(y2 - y1) + 220)) return; const w = x2 - x1 + 40, y0 = Math.min(y1, y2) - 50, hh = Math.abs(y2 - y1) + 220, id = x1 + ',' + y1, had = stone.get(id); if (had) { f.drawImage(had, x1 - 20, y0, w, hh); return; } const c = makeCanvas(w * S, hh * S), x = c.getContext('2d'), a = Math.atan2(y2 - y1, x2 - x1); x.scale(S, S); x.translate(-(x1 - 20), -y0);
      layFloor(x, F ? ['c_floor_1', 'c_floor_1', 'c_floor_2'] : 'center_floor', x1 - 20, y1 - 20 * Math.tan(a), x2 + 20, y2 + 20 * Math.tan(a), 330, 18);
      if (P.stone && !F) { const own = makeCanvas(c.width, c.height); own.getContext('2d').drawImage(c, 0, 0); x.globalCompositeOperation = 'color'; x.globalAlpha = 0.72; x.fillStyle = P.stone.color; x.fillRect(x1 - 30, y0, w + 20, hh); x.globalAlpha = 1; x.globalCompositeOperation = 'destination-in'; x.drawImage(own, x1 - 20, y0, c.width / S, c.height / S); } x.globalCompositeOperation = 'destination-in'; const lg = x.createLinearGradient(x1 - Math.sin(a) * 20, y1 + Math.cos(a) * 20, x1 - Math.sin(a) * 125, y1 + Math.cos(a) * 125); lg.addColorStop(F ? 0.3 : 0, '#000'); lg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = lg; x.fillRect(x1 - 30, y0, w + 20, hh);
      fadeEdges(c, { l: 36 / w, r: 36 / w }); f.drawImage(c, x1 - 20, y0, w, hh); stone.set(id, c); if (stone.size > 10) stone.delete(stone.keys().next().value);
    });
    if (F) (P.isles || []).forEach(({ line, join = '' }) => [['c_cap_l', line[0], 1], ['c_cap_r', line[line.length - 1], -1]].forEach(([k, [x, y], d]) => { if (join.includes(k.slice(-1))) return; // the torn ends of a floor
      const im = caveParts[k], w = 331; if (!im || x < P.x0 + 60 || x > P.mouth - 60 || !near(x, w + 40) || !level(y + 200, 260)) return; const id = 'end_' + k; if (!softCache[id]) { const c = makeCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); softCache[id] = fadeEdges(c, d > 0 ? { r: 0.42 } : { l: 0.42 }); }
      f.drawImage(softCache[id], d > 0 ? x - 26 : x + 26 - w, y - 18, w, w * im.height / im.width);
    }));
    // The same for rock: every end of a floor that hangs free gets the broken end of a cliff, solid underneath (user's rule: never a fade towards the play space). An end rooted in a wall or by a mouth needs none
    if (!F) (P.isles || []).forEach(({ line, thick, join = '' }) => [['cap_cliff_l', line[0], -1, 'l'], ['cap_cliff_r', line[line.length - 1], 1, 'r']].forEach(([k, [x, y], d, side]) => {
      const im = caveParts[k], w = 300; if (!im || join.includes(side) || x < P.x0 + 60 || x > P.mouth - 60 || (P.mouths || []).some(m => Math.abs(m.x - x) < 120) || solid(x + d * 40, y + thick * 0.5) || !near(x, w + 40) || !level(y + 200, 260)) return;
      const id = 'end_' + k; if (!softCache[id]) { const c = makeCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); softCache[id] = fadeEdges(c, d > 0 ? { l: 0.30 } : { r: 0.30 }); }
      f.drawImage(softCache[id], d > 0 ? x + 30 - w : x - 30, y - 22, w, w * im.height / im.width);
    }));
    if (P.gore) goreFloor(f, P, near, level);
    if (P.roots && !F) drawRoots(f, P, near, level);
    // one picture, melting into the ground above it and into the open air at the mouth
    const [oc, o] = mk(); o.setTransform(1, 0, 0, 1, 0, 0); o.drawImage(bc, 0, 0); o.drawImage(fc, 0, 0); o.setTransform(S, 0, 0, S, -X0 * S, -top * S); o.globalCompositeOperation = 'destination-out';
    o.setTransform(1, 0, 0, 1, 0, 0); // in whole pixels of the tile: strips that end between two pixels leave a dark hair at every seam (the user saw the forest behind black lines)
    for (let u = 0; u < oc.width; u += 4) { const y = (lineAt(P.cover, X0 + (u + 2) / S) - top) * S; if (y + 46 * S <= 0) continue; const g = o.createLinearGradient(0, y - 40 * S, 0, y + 45 * S); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = g; o.fillRect(u, 0, 4, Math.ceil(y + 46 * S)); }
    o.setTransform(S, 0, 0, S, -X0 * S, -top * S);
    const open = P.ravine || P.mouth, low = P.ravine ? 1850 : 1e9; // `ravine`: where the upper floor alone comes out into the open
    if (!P.closed && X1 > open - 200 && (!P.ravine || X0 < open + 1200) && top < low) { const g = o.createLinearGradient(open - 190, 0, open - 15, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.5)'); g.addColorStop(1, '#000'); o.fillStyle = g; o.fillRect(open - 190, top, P.ravine ? 700 : 1200, Math.min(bottom, low) - top); }
    (P.mouths || []).forEach(m => { // no edge where a cave opens: the evening outside runs over into the dark, the road into the rock
      if (m.x < X0 - 200 || m.x > X1 + 200) return; const ramp = (w, y0, y1) => { const a = m.dir > 0 ? m.x : m.x - w, g = o.createLinearGradient(m.x, 0, m.x + m.dir * w, 0); g.addColorStop(0, '#000'); g.addColorStop(0.25, 'rgba(0,0,0,0.86)'); g.addColorStop(0.55, 'rgba(0,0,0,0.48)'); g.addColorStop(0.8, 'rgba(0,0,0,0.14)'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = g; o.fillRect(m.dir > 0 ? a - 60 : a, y0, w + 60, y1 - y0); };
      ramp(LIP_SOFT, m.y - 340, m.y - 16); ramp(210, m.y + 26, m.y + 330);
    });
    if (P.end && X1 > P.end - 200 && top < 1330) { const g = o.createLinearGradient(P.end - 170, 0, P.end - 15, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); o.fillStyle = g; o.fillRect(P.end - 170, top, 1200, Math.min(th, 1400 - top)); } // into the Violet Grave
    return oc;
  };
}
// The flesh floor sinks into plain black, never into the rock of the wall: the two lay over one another and the floor looked see-through (the user noticed).
// Cliff faces keep their rock: at the free end of a floor the black begins further in. In whole pixels of the tile, like every mask in strips
function blackUnder(f, P, X0, top, S) {
  const runs = [[]], W = f.canvas.width, H = f.canvas.height; P.walk.forEach((q, i) => { const a = P.walk[i - 1]; if (a && q[0] - a[0] < 10) runs.push([]); runs[runs.length - 1].push(q); });
  const all = [...runs.map((line, i) => ({ line, l: i > 0 && P.walk[P.walk.indexOf(line[0]) - 1][1] > line[0][1] && !(P.isles || []).some(q => (q.join || '').includes('r') && Math.abs(q.line[q.line.length - 1][0] - line[0][0]) < 120) /* a floor runs on into this one */, r: i < runs.length - 1 && runs[i + 1][0][1] > line[line.length - 1][1] })), ...(P.isles || []).map(({ line, join = '' }) => ({ line, l: !join.includes('l'), r: !join.includes('r') }))];
  f.save(); f.setTransform(1, 0, 0, 1, 0, 0);
  all.forEach(({ line, l, r }) => { const a = line[0][0], b = line[line.length - 1][0]; if (b < X0 || a > X0 + W / S) return;
    for (let u = 0; u < W; u += 4) { const x = X0 + (u + 2) / S; if (x < a || x > b) continue; const y = (lineAt(line, x) - top) * S, y1 = y + 205 * S; if (y > H || y1 < 0) continue; const k = (l ? smoothstep((x - a - 30) / 110) : 1) * (r ? smoothstep((b - x - 30) / 110) : 1); if (k <= 0) continue;
      const g = f.createLinearGradient(0, y, 0, y1); g.addColorStop(0, '#05060a'); g.addColorStop(0.64, '#05060a'); g.addColorStop(1, 'rgba(5,6,10,0)'); f.globalAlpha = k; f.fillStyle = g; f.fillRect(u, Math.floor(y), 4, Math.ceil(y1 - y)); } });
  f.restore();
}
// Roots of the trees above, through the roof
function drawRoots(x, P, near, level) {
  const [a, b] = P.roots; let sd = 77; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647; x.save(); x.lineCap = 'round';
  for (let q = a; q < b; q += 70 + rnd() * 190) {
    const y = lineAt(P.ceil, q) - 14, len = 60 + rnd() * rnd() * 230, w = 5 + rnd() * 9, twigs = []; let px = q, py = y, dir = (rnd() - 0.5) * 0.9; const line = [[px, py]];
    for (let i = 0; i < 9; i++) { dir = dir * 0.8 + (rnd() - 0.5) * 0.7; px += Math.sin(dir) * len / 9; py += Math.cos(dir) * len / 9; line.push([px, py]); if (rnd() < 0.42 && i > 1) twigs.push([i, px, py, (rnd() - 0.5) * 60, 18 + rnd() * 46]); }
    if (!near(q, 260) || !level(y + len, len + 60)) continue;
    for (const [color, k, off] of [['#0a0706', 1.5, 0], ['#3b2a1e', 1, 0], ['rgba(140,104,70,0.55)', 0.35, -0.22]]) { x.strokeStyle = color; for (let i = 1; i < line.length; i++) { const u = w * k * (1 - i / line.length * 0.86); x.lineWidth = Math.max(0.8, u); x.beginPath(); x.moveTo(line[i - 1][0] + off * w, line[i - 1][1]); x.lineTo(line[i][0] + off * w, line[i][1]); x.stroke(); }
      if (k > 0.5) twigs.forEach(([i, tx, ty, ex, ey]) => { x.lineWidth = Math.max(0.8, w * k * 0.34 * (1 - i / 10)); x.beginPath(); x.moveTo(tx, ty); x.quadraticCurveTo(tx + ex * 0.6, ty + ey * 0.2, tx + ex, ty + ey); x.stroke(); }); }
  }
  x.restore();
}
// Drawn after the ground above it has gone to black, before the ordinary floors
function drawPassage() {
  const P = activeRegion.passage; if (!P || cameraX > P.mouth + 100 || cameraY + VIRTUAL_H < passageTop(P)) return; const [O, dx, dy] = asPainted(P), camX = cameraX - dx, camY = cameraY - dy; // tiles are counted where it was written
  if (passageOf !== O) { passageOf = O; passagePaint = null; }
  // Far off and out of sight: let the paint go BEFORE preparing any, or it is made and thrown away again every frame
  if (passageShow <= 0 && (P.closed ? player.x < P.x0 - 2500 || player.x > P.mouth + 2500 : Math.abs(player.x - P.mouth) > 2500)) { passagePaint = null; return; }
  if (!passagePaint) { const bake = preparePassage(O); if (!bake) return; passagePaint = { bake, strips: {} }; }
  const st = passagePaint.strips, cw = PASSAGE_W, th = PASSAGE_H, top = passageTop(O), end = Math.floor((P.mouth - dx) / cw) + (P.closed ? 1 : 0), rows = Math.ceil((O.height + 40 - top) / th), first = Math.floor((O.x0 - 1400) / cw);
  const bake = (i, j) => { const k = i + ',' + j; if (k in st || i < first || i > end || j < 0 || j >= rows) return false; const c = passagePaint.bake(i, j); if (c === undefined) return false; st[k] = c; return Boolean(c); };
  if (mobileGfx && passageShow <= 0 && motionFrame % 6 && Math.abs(player.x - (P.x0 + P.mouth) / 2) < (P.mouth - P.x0) / 2 + 2500) return; // phones: a tile is a heavy frame, so never several in a row while nobody sees them
  if (passageShow <= 0 && P.closed) { // have the tiles behind a door ready before it is opened
    const d = waysOf(activeRegion).find(q => Math.abs(q.x - player.x) < 1500 && passageAt(q.x) === P); if (!d) { if (player.x < P.x0 - 2500 || player.x > P.mouth + 2500) passagePaint = null; return; }
    const m = Math.floor((d.x + d.dir * 60) / cw), r = Math.floor((d.y - 100 - top) / th); for (const i of [m, m + d.dir, m - d.dir, m + d.dir * 2]) for (const j of [r, r + 1, r - 1]) if (bake(i, j)) return;
    return;
  }
  if (passageShow <= 0) { // have the first ones ready before anybody steps in, one a frame
    if (Math.abs(player.x - P.mouth) < 900) for (let i = end; i > end - 4; i--) for (let j = 0; j < rows; j++) if (Math.abs(top + (j + 0.5) * th - (passageFloor(P, P.mouth, passageRoof(P.mouth) + 60) - dy)) < 900 && bake(i, j)) return;
    if (Math.abs(player.x - P.mouth) > 2500) passagePaint = null;
    return;
  }
  const i0 = Math.floor((camX - 60) / cw), i1 = Math.min(end, Math.floor((camX + viewW + 60) / cw)), j0 = Math.max(0, Math.floor((camY - 60 - top) / th)), j1 = Math.min(rows - 1, Math.floor((camY + VIRTUAL_H + 60 - top) / th));
  ctx.save(); ctx.globalAlpha = passageShow; if (P.lip) { ctx.beginPath(); ctx.rect(cameraX - 100, cameraY - 100, P.mouth - cameraX + 100, VIRTUAL_H + 200); ctx.clip(); }
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) bake(i, j);
  if (O.depths) { const holes = []; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (st[i + ',' + j]) holes.push([i * cw, top + j * th, cw, th]); drawDepths(O, dx, dy, holes); } // js/depths.js
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = st[i + ',' + j]; if (c) ctx.drawImage(c, i * cw + dx, top + j * th + dy, c.width / PASSAGE_SCALE, c.height / PASSAGE_SCALE); }
  drawPassageFires(P, performance.now()); if (activeRegion.forest) activeRegion.loot.forEach(it => { if (it.chest && it.y > passageTop(P) && passageAt(it.x) === P) drawStanding('chest', it.x, 92, false, caveParts.f_chest, it.y - 2); });
  ctx.restore();
  ahead: for (const j of [j1 + 1, j0 - 1]) for (let i = i0; i <= i1; i++) if (bake(i, j)) break ahead; // paint ahead, one a frame each way: a fall is faster than a run
  sides: for (const i of [i0 - 1, i1 + 1]) for (let j = j0; j <= j1; j++) if (bake(i, j)) break sides;
  for (const k in st) { const [i, j] = k.split(',').map(Number); if (i < i0 - 2 || i > i1 + 2 || j < j0 - 1 || j > j1 + 1) delete st[k]; }
}
// While hidden, the inner end of the lip stays in shadow
function drawPassageCover() {
  const P = activeRegion.passage; if (!P || P.closed || passageShow >= 1 || cameraX > P.mouth || cameraX + viewW < P.mouth - 900) return;
  if (P.lip) return; // only a door in a wall of rock: the dark behind it is painted there (paintGrave() in js/ledge-scene.js)
  const x0 = P.mouth - 480, x1 = P.mouth - 40, y = passageRoof(P.mouth), h = passageFloor(P, P.mouth, y + 60) + 210 - y; ctx.save(); ctx.globalAlpha = 1 - passageShow;
  const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, '#05060a'); g.addColorStop(0.5, '#05060a'); g.addColorStop(1, 'rgba(5,6,10,0)'); ctx.fillStyle = g; ctx.fillRect(x0, y, x1 - x0, h); ctx.restore();
}
function drawPassageFog(t) {
  if (!activeRegion.passage || passageShow <= 0) return; const [P, dx, dy] = asPainted(activeRegion.passage), camX = cameraX - dx, camY = cameraY - dy; ctx.save(); ctx.translate(dx, dy);
  [{ line: P.walk, n: P.home ? 0 : 9 }, ...(P.isles || [])].forEach(({ line, n }) => {
    const x0 = Math.max(P.x0, line[0][0]), x1 = Math.min(P.mouth, P.end && line !== P.walk ? P.end : 1e9, line[line.length - 1][0]), span = x1 - x0 - 300, puffs = n || Math.ceil(span / 420);
    for (let i = 0; i < puffs; i++) {
      const w = 560 + (i % 3) * 130, x = x0 - 200 + (i * span / puffs + t * 15) % span, y = lineAt(line, x + w / 2); if (x + w < camX || x > camX + viewW || y < camY - 100 || y > camY + VIRTUAL_H + 140) continue;
      if (P.gore && flesh(P, x + w / 2)) continue; // no haze over the flesh floor or what stands on it (user's rule)
      const cliff = P.home ? 1 - smoothstep((Math.abs(lineAt(line, x + w * 0.2) - lineAt(line, x + w * 0.8)) - 130) / 100) : 1;
      ctx.globalAlpha = (0.34 + Math.sin(t * 0.5 + i) * 0.10) * cliff * passageShow * smoothstep((x - x0 + 200) / 260) * smoothstep((x1 - 300 - x) / 260); ctx.drawImage(fogSprite(i), x, y - 116 + Math.sin(t * 0.4 + i * 2) * 10, w, 190);
    }
  });
  ctx.restore();
}

function drawOn(x, im, cx, foot, h, flip) { if (!im) return; const w = h * im.width / im.height; x.save(); x.translate(cx, foot); x.scale(flip ? -1 : 1, 1); x.drawImage(im, -w / 2, -h, w, h); x.restore(); }

'use strict';

// LIGHTING: character compositing and shadows, cave darkness, lights, the altar.

// ---- Darkness, light, fog and foreground --------------------------------------------------------------
let darkCv = null, caveGlowCv = null; // caveGlowCv: phones only
function drawCaveAtmosphere(now) {
  const t = now * 0.001, vw = viewW, vh = VIRTUAL_H, left = cameraX, topY = cameraY;
  {
    const q = 0.25, W2 = Math.ceil(vw * q), H2 = Math.ceil(vh * q); if (!darkCv || darkCv.width !== W2 || darkCv.height !== H2) darkCv = makeCanvas(W2, H2);
    const d = darkCv.getContext('2d'); d.setTransform(1, 0, 0, 1, 0, 0); d.globalCompositeOperation = 'source-over'; d.clearRect(0, 0, W2, H2); d.setTransform(q, 0, 0, q, -left * q, -topY * q);
    if (activeRegion.tunnel) { const g = d.createLinearGradient(3350 + LONGER, 0, 4330 + LONGER, 0); g.addColorStop(0, 'rgba(2,3,6,0.90)'); g.addColorStop(0.45, 'rgba(2,3,6,0.62)'); g.addColorStop(0.8, 'rgba(2,3,6,0.32)'); g.addColorStop(1, 'rgba(2,3,8,0.27)'); d.fillStyle = g; } else if (activeRegion.tunnelCopy && left + vw > 22900 && passageShow <= 0) { const g = d.createLinearGradient(23050, 0, 24480, 0); g.addColorStop(0, activeRegion.gloom); g.addColorStop(0.35, 'rgba(12,8,10,0.38)'); g.addColorStop(0.7, 'rgba(5,5,8,0.70)'); g.addColorStop(1, 'rgba(2,3,6,0.90)'); d.fillStyle = g; } else d.fillStyle = activeRegion.gloom || 'rgba(2,3,8,0.27)'; d.globalAlpha = 1 - passageDeep * 0.999; d.fillRect(left - 10, topY - 10, vw + 20, vh + 20);
    if (passageShow > 0) {
      const P = activeRegion.passage, end = P.closed ? P.mouth + 1e5 : P.mouth, rock = P.rockDark || ['rgba(2,3,6,0.80)', 'rgba(2,3,8,0.27)'], T = P.turn && end > P.turn[1] ? P.turn : null; // T: flesh to the right of it, rock to the left (js/regions/crimson-hollow.js)
      const x0 = T ? T[0] : end - 500, x1 = T ? T[1] : end + 60, [a, b] = T ? [rock[0], P.dark[0]] : !P.turn && P.dark || rock, g = d.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, a); g.addColorStop(1, b); d.globalAlpha = passageDeep; d.fillStyle = g; d.fillRect(left - 10, topY - 10, vw + 20, vh + 20);
    } d.globalAlpha = 1;
    d.globalCompositeOperation = 'destination-out';
    const flick = (l, i) => l.f ? 0.90 + Math.sin(t * 11 + i * 3) * 0.05 + Math.sin(t * 23.7 + i) * 0.05 : 0.95 + Math.sin(t * 1.3 + i * 2) * 0.05;
    const hole = (x, y, r, a) => { const h = d.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, `rgba(0,0,0,${a})`); h.addColorStop(0.4, `rgba(0,0,0,${a * 0.68})`); h.addColorStop(1, 'rgba(0,0,0,0)'); d.fillStyle = h; d.fillRect(x - r, y - r, r * 2, r * 2); };
    heroBodies().forEach(c => hole(c.x + c.facing * 26, c.y - 95, 285, 0.74));
    partyHere().forEach(a => hole(a.x, a.y - 95, a.role === 'foe' ? 170 : 250, 0.7));
    if (activeRegion.crimson) embered().forEach(q => hole(...q)); // js/crimson.js
    const offView = l => l.y < topY - l.r * 1.4 || l.y > topY + vh + l.r * 1.4;
    allLights().forEach((l, i) => { if (buried(l) || offView(l)) return; const k = flick(l, i); if (l.x > left - l.r && l.x < left + vw + l.r) hole(l.x, l.y, l.r * 1.25 * k, l.a); });
    ctx.imageSmoothingEnabled = true; ctx.drawImage(darkCv, left, topY, W2 / q, H2 / q);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    // Glows and beams are soft, so phones add them up on a small layer and lay it over the picture once. Desktop draws straight to the screen.
    let L = ctx;
    if (mobileGfx) { if (!caveGlowCv || caveGlowCv.width !== W2 || caveGlowCv.height !== H2) caveGlowCv = makeCanvas(W2, H2); L = caveGlowCv.getContext('2d'); L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, W2, H2); L.globalCompositeOperation = 'lighter'; L.setTransform(q, 0, 0, q, -left * q, -topY * q); }
    allLights().forEach((l, i) => { if (buried(l) || offView(l) || l.x < left - l.r || l.x > left + vw + l.r) return; const r = l.r * 0.8 * flick(l, i), h = L.createRadialGradient(l.x, l.y, 0, l.x, l.y, r); h.addColorStop(0, `rgba(${l.c},${0.20 * l.a})`); h.addColorStop(0.5, `rgba(${l.c},${0.06 * l.a})`); h.addColorStop(1, `rgba(${l.c},0)`); L.fillStyle = h; L.fillRect(l.x - r, l.y - r, r * 2, r * 2);
      if (l.g) { L.save(); if (l.ends) { L.beginPath(); L.rect(l.ends[0], l.g - 90, l.ends[1] - l.ends[0], 180); L.clip(); } L.translate(l.x, l.g - 6); L.scale(1, 0.12); const q = l.r * 0.78 * flick(l, i), e = L.createRadialGradient(0, 0, 0, 0, 0, q); e.addColorStop(0, `rgba(${l.c},${0.34 * l.a})`); e.addColorStop(0.45, `rgba(${l.c},${0.13 * l.a})`); e.addColorStop(1, `rgba(${l.c},0)`); L.fillStyle = e; L.beginPath(); L.arc(0, 0, q, 0, 7); L.fill(); L.restore(); } });
    const T = passageShow < 0.5 && tunnelHere(), airOf = f => T && inTunnel(T, () => { if (L !== ctx) { L.save(); L.translate(T.dx, T.dy); } try { f(cameraX); } finally { if (L !== ctx) L.restore(); } }); // in the tunnel's own coordinates, in the caves and in the hub's copy of it alike
    airOf(left => { if (left > TUNNEL_LEN + 700) return;
    // cold daylight pouring in through the mouth
    for (let i = 0; i < 4; i++) { const a = 0.016 + Math.sin(t * 0.6 + i * 1.9) * 0.005, x = 4290 + LONGER + i * 30, len = 560 + i * 70, y = 330 + i * 70; for (let q = 1; q <= 5; q++) { const e = q * 13, h = L.createLinearGradient(x, y, x - len, y + len * 0.62); h.addColorStop(0, 'rgba(150,196,222,0)'); h.addColorStop(0.2, `rgba(150,196,222,${a})`); h.addColorStop(1, 'rgba(150,196,222,0)'); L.fillStyle = h; L.beginPath(); L.moveTo(x, y - e * 0.5); L.lineTo(x, y + e * 0.5); L.lineTo(x - len, y + len * 0.62 + e * 1.3); L.lineTo(x - len, y + len * 0.62 - e * 1.3); L.closePath(); L.fill(); } }
    // motes and drips
    for (let i = 0; i < 34; i++) { const mx = left + (((i * 197.3 + t * (6 + i % 5) - left * 0.9) % vw) + vw) % vw; if (mx > TUNNEL_LEN + 100) continue; const c = lineAt(CAVE.ceil, mx), f = Math.min(1040, lineAt(CAVE.walk, mx)), my = lerp(c + 20, f - 10, (Math.sin(i * 7.7 + t * 0.21) + 1) / 2); ctx.fillStyle = `rgba(170,200,215,${0.10 + 0.10 * Math.sin(t * 1.7 + i)})`; ctx.fillRect(mx, my, 2, 2); }
    [620, 1350, 1700, 2230, 2470, 3080].forEach((x, i) => { if (x < left || x > left + vw) return; const p = (t * 0.55 + i * 0.37) % 1, c = lineAt(CAVE.ceil, x) + 34, f = caveFloor(x), y = p < 0.55 ? c : c + (f - c) * Math.pow((p - 0.55) / 0.45, 2); ctx.fillStyle = 'rgba(170,215,235,0.55)'; ctx.fillRect(x, y, 1.6, p < 0.55 ? 3 : 9); });
    });
    if (mobileGfx) ctx.drawImage(caveGlowCv, left, topY, W2 / q, H2 / q);
    ctx.restore();
    // ground fog rolling along the tunnel
    airOf(left => { for (let i = 0; i < 17; i++) { const w = 560 + (i % 3) * 130, x = ((i * (TUNNEL_LEN + 1700) / 17 + t * 17) % (TUNNEL_LEN + 1700)) - 1300; if (x + w < left || x > left + vw) continue; if (introEscaped && T !== NO_SHIFT && x + w > -300) continue; const room = smoothstep((x + 1060) / 260); if (room <= 0) continue; const f = Math.min(1040, lineAt(CAVE.walk, x + w / 2)); ctx.globalAlpha = (0.46 + Math.sin(t * 0.5 + i) * 0.14) * (PITS.some(p => p[2] > x - 40 && p[0] < x + w + 40) ? 0.22 : 1) * room; ctx.drawImage(fogSprite(i), x, f - 118 + Math.sin(t * 0.4 + i * 2) * 10, w, 190); } ctx.globalAlpha = 1; });
    drawPassageFog(t);
  }
  // Large dark rocks between the camera and the action, moving faster than the world for depth
  const mid = left + vw / 2, zoomPad = (1 - 1 / camZoom) * vh * 0.34;
  if (passageShow < 1) (activeRegion.nearRocks || []).forEach(r => {
    if (r.rest === undefined) { let low = 0; for (let d = -360; d <= 360; d += 60) activeRegion.platforms.forEach(q => { if (q.solid && !q.deep && r.x + d >= q.x && r.x + d <= q.x + q.w) low = Math.max(low, q.y); }); r.rest = clamp((low || 820) - vh * 0.68, 0, activeRegion.height - vh); } // where the camera rests when you stand near this rock
    const x = mid + (r.x - mid) * 1.12, img = dressed(r.k, 'near'); if (!img) return; const w = r.h * img.width / img.height; if (x + w < left - 60 || x - w > left + vw + 60) return;
    const dy = Math.max((r.rest - topY) * 0.10, -r.h * 0.2) + Math.max(0, r.rest - topY), y = topY + vh - zoomPad - r.h * 0.74 + dy; if (y > topY + vh) return;
    drawCaveSprite(img, x - w / 2, y, w, r.h, r.flipX, false, 0.97 * (1 - passageShow)); });
}

// ---- Light and shadow on characters ----------------------------------------------------------------------
// First ground at or below a height, with its slope
function groundUnder(x, y, not) { // not(platform): what does not count
  if (gameMode !== 'story') return { y: groundY, slope: 0 };
  let best = null;
  activeRegion.slopes.forEach(q => { if (x < q.x1 || x > q.x2) return; const m = (q.y2 - q.y1) / (q.x2 - q.x1), gy = q.y1 + (x - q.x1) * m; if (gy >= y - 14 && (!best || gy < best.y)) best = { y: gy, slope: m }; });
  activeRegion.platforms.forEach(q => { if (x >= q.x - 14 && x <= q.x + q.w + 14 && q.y >= y - 14 && (!best || q.y < best.y - 0.5) && !(not && not(q))) best = { y: q.y, slope: 0 }; });
  return best;
}
// Enemies walk, land and fall on the real terrain, slopes included
// The top of the solid ground these feet are sunk in, or null. A jump cut short over a bank left them there, and groundUnder() only looks downward
function rockTop(x, y) {
  if (gameMode !== 'story' || passageOver(x, y - 60)) return null; let top = null; const inside = (t, h) => { if (y > t + 28 && y < t + h && (top === null || t < top)) top = t; };
  activeRegion.slopes.forEach(q => { if (!q.deep && x > q.x1 + 2 && x < q.x2 - 2) inside(lerp(q.y1, q.y2, (x - q.x1) / (q.x2 - q.x1)), 600); });
  activeRegion.platforms.forEach(q => { if (q.solid && q.fillH > 0 && !q.deep && x > q.x + 2 && x < q.x + q.w - 2) inside(q.y, q.fillH); });
  return top;
}
function mobFloor(e) { const t = !e.deep && typeof e.baseY === 'number' ? rockTop(e.x, e.baseY) : null; if (t !== null) { e.baseY = t; if (e.y > t) e.y = t; } const base = typeof e.baseY === 'number' ? e.baseY : groundY, houses = housesHere().length > 0;
  // A house's steps carry only who came onto them by a jump, and lead up only towards the door; the rest walk by in front (js/collision.js)
  const on = houses && activeRegion.platforms.some(q => q.step && e.x >= q.x - 14 && e.x <= q.x + q.w + 14 && Math.abs(q.y - base) < 3), g = groundUnder(e.x, base - 32, houses ? q => (q.step && (!on || (q.y < base - 3 && !(e.vx > 5)))) || !footing(q, e) : null);
  if (g && Math.abs(g.y - base) < 90) { if (on && Math.abs(g.y - base) > 3) e.lag = { by: base - g.y, at: performance.now() }; e.baseY = g.y; }
  if (e.lag) { const left = Math.abs(e.lag.by) - (performance.now() - e.lag.at) * 0.32; if (left > 0) return e.baseY + Math.sign(e.lag.by) * left; e.lag = null; } // no jerk from step to step
  return e.baseY ?? base; }
const buried = l => !l.deep && (caveIn.on || caveIn.sealed) && l.x < caveIn.x + 120;
let lightList = null;
function allLights() {
  if (!lightList) {
    { const T = tunnelHere(); lightList = (!T ? [] : T === NO_SHIFT ? CAVE.lights : CAVE.lights.filter(l => l.x < (introEscaped ? -600 : 2600))).map(l => ({ ...l, x: l.x + T.dx, y: l.y + T.dy, g: l.f && l.y > 740 ? lineAt(CAVE.walk, l.x) + T.dy : 0 })); }
    activeRegion.props.forEach(p => { if (p.k === 'prop_brazier') lightList.push({ x: p.x, y: p.bottomY - 100, r: 360, c: '255,150,70', a: 0.85, f: 1, g: p.bottomY - 10 }); if (p.k === 'prop_cage_hang') lightList.push({ x: p.x, y: p.y + 95, r: 250, c: '255,170,90', a: 0.5, f: 1 }); });
    lightList.push(...passageLights(), altar.light);
    activeRegion.bonfires.forEach(b => { if (b.x > CAVE_LEN) lightList.push({ x: b.x, y: b.y - 75, r: 380, c: '255,185,95', a: 0.9, f: 1, g: b.y }); });
    lightList.push(...(activeRegion.lights || []));
    regionBosses.forEach(b => { if (b.gate) lightList.push(b.gate.light); if (b.light) lightList.push(b.light, b.fireLight); }); // updateGates() moves its strength; last, so no other flame changes its flicker
  }
  return lightList;
}
function lightsOn(ch) {
  if (gameMode !== 'story') return [];
  return allLights().map(l => { const d = Math.hypot(l.x - ch.x, (l.y - (ch.y - 85)) * 1.2); return { l, d, k: l.a * Math.pow(clamp(1 - d / (l.r * 1.35), 0, 1), 0.8) }; }).filter(o => o.k > 0.04 && !buried(o.l)).sort((a, b) => b.k - a.k).slice(0, 2);
}
const bodyCv = document.createElement('canvas'), rimCv = document.createElement('canvas'), castCv = document.createElement('canvas');
const BOX_SWORD = { l: 290, r: 290, t: 310, b: 80 }, BOX_LONG = { l: 340, r: 350, t: 410, b: 90 }; let BOX = BOX_SWORD; // the long weapons reach further out
// Every blow and rock zooms the camera a touch, so these layers grow a little. Phones take some room to spare: a new size in mid-fight is a hitch there
function sized(c, w, h) { if (c.width < w || c.height < h) { const k = mobileGfx ? 1.15 : 1; c.width = Math.max(c.width, Math.ceil(w * k)); c.height = Math.max(c.height, Math.ceil(h * k)); } const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, c.width, c.height); return x; }
// Beside a house wall nothing of him, weapon included, shows on its other side
function renderCharacter(ch, pose, debugMode, floorY, isSprinting = false) {
  // The caves' floor art lies a little higher than the line they walk on: everybody there is drawn that much up (user's wish)
  const lift = gameMode === 'story' && activeRegion ? CAVE_LIFT * caveShare() : 0;
  if (!lift) { standCharacter(ch, pose, debugMode, floorY, isSprinting); return; }
  ctx.save(); ctx.translate(0, -lift); try { standCharacter(ch, pose, debugMode, floorY, isSprinting); } finally { ctx.restore(); }
}
const CAVE_LIFT = 10;
function standCharacter(ch, pose, debugMode, floorY, isSprinting) {
  if (houseBehind(ch)) { const T = ctx.getTransform(); overHouses.push(() => { ctx.save(); ctx.setTransform(T); try { paintCharacter(ch, pose, debugMode, floorY, isSprinting); } finally { ctx.restore(); } }); return; } // js/forest.js. T: the bigger ones are scaled
  const w = gameMode === 'story' && !ch.exploded && !inPassage(ch) ? wallsNear(ch.x, 190).find(q => q.h > 120 && ch.y > q.y - q.h && ch.y <= q.y + 6) : null;
  if (!w) { paintCharacter(ch, pose, debugMode, floorY, isSprinting); return; }
  const mid = (w.x1 + w.x2) / 2, right = ch.x > mid; ctx.save(); ctx.beginPath(); ctx.rect(right ? mid : mid - 2000, ch.y - 1200, 2000, 2400); ctx.clip();
  try { paintCharacter(ch, pose, debugMode, floorY, isSprinting); } finally { ctx.restore(); }
}
function paintCharacter(ch, pose, debugMode, floorY, isSprinting) {
  if (ch.exploded || veiled(ch)) return; BOX = ch.kind && CREATURES[ch.kind].box || drakeOn(ch) || mounted(ch) ? (ch.kind ? CREATURES[ch.kind].box : BOX_DRAKE) : ch.gear && holds(ch) !== 'sword' ? BOX_LONG : BOX_SWORD; if (pieceDesk) BOX = pieceDesk.box(BOX, ch); // js/piece-editor.js: room for a piece moved far off
  if (mobileGfx) { const pad = 700 + viewW * Math.max(0, 1 / camZoom - 1); if (ch.x < cameraX - pad || ch.x > cameraX + viewW + pad) return; } // body and shadow are both well out of sight
  const main = ctx, M = main.getTransform(), dead = pose.deadLevel || 0, unseen = ch.buffs && ch.buffs.invisible > 0 ? (ch === player ? 0.25 : 0.06) : 1;
  const g = groundUnder(ch.x, ch.y), air = g ? Math.max(0, g.y - ch.y) : 999;
  // 1) Draw the whole figure on its own layer
  const S = Math.abs(M.a), W2 = Math.ceil((BOX.l + BOX.r) * S) + 2, H2 = Math.ceil((BOX.t + BOX.b) * S) + 2, ox = Math.floor(M.a * (ch.x - BOX.l) + M.c * (ch.y - BOX.t) + M.e), oy = Math.floor(M.b * (ch.x - BOX.l) + M.d * (ch.y - BOX.t) + M.f);
  const off = sized(bodyCv, W2, H2); off.imageSmoothingEnabled = true; off.imageSmoothingQuality = main.imageSmoothingQuality;
  off.setTransform(M.a, M.b, M.c, M.d, M.e - ox, M.f - oy);
  if (dead > 0.05 && g && air < 4) { // bodies settle onto whatever they are lying across
    const near = (x) => { const n = groundUnder(x, g.y - 60); return n && Math.abs(n.y - g.y) < 60 ? n.y : g.y; }, ya = near(ch.x - 62), yb = near(ch.x + 62), tilt = Math.atan2(yb - ya, 124);
    if (Math.abs(tilt) > 0.004) { off.translate(ch.x, ch.y + ((ya + yb) / 2 - g.y) * 0.5 * dead); off.rotate(tilt * dead); off.translate(-ch.x, -ch.y); }
  }
  if (ch.spin) { off.translate(ch.x, ch.y - 92); off.rotate(ch.spin); off.translate(-ch.x, 92 - ch.y); } // tumbling through the air
  if (pieceDesk) pieceDesk.layer = [ox, oy];
  ctx = off; try { drawFigure(ch, pose, debugMode, isSprinting); } finally { ctx = main; }
  const aura = auraWanted(ch); if (aura) auraWash(ch, off, S); burnWash(ch, off, W2, H2);
  const glow = hitGlow(ch); if (glow > 0) { off.setTransform(1, 0, 0, 1, 0, 0); off.globalAlpha = 1; off.globalCompositeOperation = 'source-atop'; off.fillStyle = `rgba(255,232,206,${glow})`; off.fillRect(0, 0, W2, H2); } // struck this instant
  const lit = mobileLowFx() ? lightsOn(ch).slice(0, 1) : lightsOn(ch), t = performance.now() * 0.001; if (dead > 0) lit.forEach(o => { o.k *= 1 - 0.62 * dead; });
  // 2) Shadows on the ground, thrown away from each light
  if (g && air < 420) {
    const fade = clamp(1.12 - air / 420, 0, 1) * unseen, px = 0.3, cw = Math.ceil((BOX.l + BOX.r) * px), chh = Math.ceil((BOX.t + BOX.b) * px), c = sized(castCv, cw, chh);
    c.imageSmoothingQuality = 'high'; c.drawImage(bodyCv, 0, 0, W2, H2, 0, 0, cw, chh); c.globalCompositeOperation = 'source-in';
    const fall = c.createLinearGradient(0, BOX.t * px, 0, (BOX.t - 190) * px); fall.addColorStop(0, 'rgba(0,0,0,1)'); fall.addColorStop(1, 'rgba(0,0,0,0.45)'); c.fillStyle = fall; c.fillRect(0, 0, cw, chh);
    // stop at the edge of the ground instead of hanging in the air
    const reach = dir => { let d = 0; while (d < 260) { const n = groundUnder(ch.x + dir * (d + 20), g.y + g.slope * dir * (d + 20) - 12); if (!n || Math.abs(n.y - (g.y + g.slope * dir * (d + 20))) > 26) break; d += 20; } return d / (ch.renderScale || 1); }, rl = reach(-1), rr = reach(1);
    ctx.save(); ctx.beginPath(); ctx.rect(ch.x - rl - 6, g.y - 200, rl + rr + 12, 400); ctx.clip();
    const low = ch.kind === 'spider' || ch.kind === 'bear' || ch.kind === 'hound' || mounted(ch) ? 0.35 : 1; // a wide, low body: its shadow stays under it, on the floor
    const cast = (kx, a, flat) => { kx *= low; flat *= low; ctx.save(); ctx.translate(ch.x, g.y + 1); ctx.transform(1, g.slope, -kx, flat - g.slope * kx, 0, 0); ctx.globalAlpha = a * fade; ctx.drawImage(castCv, 0, 0, cw, chh, -BOX.l, -BOX.t - air, BOX.l + BOX.r, BOX.t + BOX.b); ctx.restore(); };
    let own = 0;
    lit.forEach((o, i) => { own += o.k; const dx = ch.x - o.l.x, len = clamp(Math.abs(dx) / Math.max(60, (g.y - o.l.y) * 0.95), 0.3, 1.9), sway = o.l.f ? 1 + Math.sin(t * 11 + i * 3) * 0.03 + Math.sin(t * 23.7 + i) * 0.02 : 1; cast(Math.sign(dx || 1) * len * sway, clamp(o.k * 1.7, 0, 0.92), 0.15); });
    if (own < 0.5) cast(-0.62, (0.5 - own) * 1.25, 0.13); // weak light from the roof when nothing else is near
    const soft = contactSoft(ch, air), cx = ch.x + (pose.hipX || 0) * 0.5 * ch.facing, rw = soft.size * (ch.kind === 'spider' || ch.kind === 'bear' ? 150 : ch.kind === 'hound' ? 100 : ch.kind === 'dread' || mounted(ch) ? 130 : dead > 0.5 ? 110 : 64) * (1 - air / 900); // dark where the body meets the ground
    ctx.translate(cx, g.y + g.slope * (cx - ch.x) + 1); ctx.transform(1, g.slope, 0, 1, 0, 0); ctx.scale(1, 0.2); const k = ctx.createRadialGradient(0, 0, 0, 0, 0, rw); k.addColorStop(0, `rgba(0,0,0,${0.92 * fade * soft.fade})`); k.addColorStop(0.5, `rgba(0,0,0,${0.55 * fade * soft.fade})`); k.addColorStop(1, 'rgba(0,0,0,0)'); if (soft.wide) { const r = rw * soft.wide; ctx.globalAlpha = LUX.shadow.alpha * fade * soft.fade; ctx.drawImage(softShadow(), -r, -r, r * 2, r * 2); ctx.globalAlpha = 1; } // js/lux.js
    ctx.fillStyle = k; ctx.beginPath(); ctx.arc(0, 0, rw, 0, 7); ctx.fill(); ctx.restore();
  }
  if (pose.puddleScale > 0.01 && spriteParts['blood_puddle']) { ctx.save(); ctx.translate(ch.x, ch.y); if (g) ctx.rotate(Math.atan(g.slope)); ctx.scale(ch.facing, 1); drawPartWithFit('blood_puddle', 'blood_puddle', pose.hipX - 18, 2, 0, pose.puddleScale, pose.puddleScale, Math.min(0.95, pose.puddleScale * 1.2)); ctx.restore(); }
  // 3) Light the figure: cool shade overall, warm wash and a bright rim on the side facing each light
  if (gameMode === 'story' && unseen === 1) {
    off.setTransform(1, 0, 0, 1, 0, 0); off.globalAlpha = 1; off.globalCompositeOperation = 'source-atop'; off.fillStyle = 'rgba(9,14,24,0.20)'; off.fillRect(0, 0, W2, H2);
    const half = ch.kind ? 280 : 175, bx = Math.floor((BOX.l - half) * S), by = Math.floor((BOX.t - 255) * S), bw = Math.ceil(half * 2 * S), bh = Math.ceil(300 * S); // rim light only needs the area around the body
    const mx = BOX.l * S, my = (BOX.t - 95) * S;
    lit.forEach((o, i) => {
      const dx = o.l.x - ch.x, dy = o.l.y - (ch.y - 95), side = clamp(dx / 60, -1, 1), n = Math.hypot(dx, dy) || 1;
      const wash = off.createLinearGradient(mx + side * 62 * S, my, mx - side * 48 * S - (Math.abs(side) < 0.1 ? 1 : 0), my + 20 * S); wash.addColorStop(0, `rgba(${o.l.c},${0.30 * o.k * (0.35 + 0.65 * Math.abs(side))})`); wash.addColorStop(0.55, `rgba(${o.l.c},${0.07 * o.k})`); wash.addColorStop(1, `rgba(4,6,12,${0.30 * o.k})`);
      off.globalCompositeOperation = 'source-atop'; off.fillStyle = wash; off.fillRect(0, 0, W2, H2); if (i || mobileLowFx()) return;
      const rim = sized(rimCv, bw, bh); rim.drawImage(bodyCv, bx, by, bw, bh, 0, 0, bw, bh); rim.globalCompositeOperation = 'destination-out'; rim.drawImage(bodyCv, bx, by, bw, bh, -dx / n * 1.9 * S, -dy / n * 1.9 * S, bw, bh); rim.globalCompositeOperation = 'source-in'; rim.fillStyle = `rgb(${o.l.c})`; rim.fillRect(0, 0, bw, bh);
      off.globalCompositeOperation = 'lighter'; off.globalAlpha = clamp(o.k * 0.42, 0, 0.32); off.drawImage(rimCv, 5, 5, bw - 10, bh - 10, bx + 5, by + 5, bw - 10, bh - 10); off.globalAlpha = 1;
    });
  }
  const stun = stunGlow(ch); // parried: blue through the body and a halo round it
  if (stun > 0) { off.setTransform(1, 0, 0, 1, 0, 0); off.globalAlpha = 1; off.globalCompositeOperation = 'source-atop'; off.fillStyle = `rgba(58,140,255,${0.40 * stun})`; off.fillRect(0, 0, W2, H2); }
  ailWash(ch, off, M, ox, oy); woundWash(ch, off, M, ox, oy); const run = stuckIn(ch); // a sword through him (js/greatsword-arts.js)
  const foe = unseen === 1 ? Math.max(foeGlow(ch) * (1 - dead), openGlow(ch)) : 0; // an invader: red on his body and burning round his outline (user's rule). The same red on a bear who is down and open to every blow
  if (foe > 0) { off.setTransform(1, 0, 0, 1, 0, 0); off.globalAlpha = 1; off.globalCompositeOperation = 'source-atop'; off.fillStyle = `rgba(255,26,16,${0.26 * foe})`; off.fillRect(0, 0, W2, H2); }
  if (aura) { updateAura(ch, M, ox, oy, dead); drawAura(ch, false, unseen); }
  if (run) stuckBlade(run);
  drawLevelSmear(ch, true); // far half of a level swing, under the body
  main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalAlpha = 1;
  if (foe > 0) { main.shadowColor = `rgba(255,30,18,${foe})`; for (const r of mobileGfx ? [16] : [36, 12]) { main.shadowBlur = r * S; main.drawImage(bodyCv, 0, 0, W2, H2, ox, oy, W2, H2); } main.shadowBlur = 0; main.shadowColor = 'transparent'; }
  if (stun > 0) { main.shadowColor = `rgba(70,155,255,${stun})`; for (const r of mobileGfx ? [16] : [34, 14]) { main.shadowBlur = r * S; main.drawImage(bodyCv, 0, 0, W2, H2, ox, oy, W2, H2); } main.shadowBlur = 0; main.shadowColor = 'transparent'; }
  main.drawImage(bodyCv, 0, 0, W2, H2, ox, oy, W2, H2); main.restore(); if (run) stuckBlade(run, true);
  drawGuardGlow(ch); drawBladeTrail(ch); if (aura) drawAura(ch, true, unseen); if (debugMode) drawHitDebug(ch);
}


// ---- Kneeling at an altar ----------------------------------------------------------------------------------
const altar = { t: 99, kneel: 0, x: 0, y: 0, k: 1, light: { x: -1e6, y: 0, r: 1, c: '255,205,120', a: 0, f: 1, g: 0 } };
function altarSound() {
  if (!AUDIO.isSfxOn()) return;
  try {
    const A = altar.ac || (altar.ac = new (window.AudioContext || window.webkitAudioContext)()), t0 = A.currentTime + 0.02, out = A.createGain(); if (A.state === 'suspended') A.resume(); out.gain.value = 0.22; out.connect(A.destination);
    const tone = (f, at, dur, vol, type = 'sine', to = f) => { const o = A.createOscillator(), g = A.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); o.frequency.exponentialRampToValueAtTime(to, t0 + at + dur); g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(vol, t0 + at + Math.min(0.5, dur * 0.04 + 0.008)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); o.connect(g); g.connect(out); o.start(t0 + at); o.stop(t0 + at + dur + 0.05); };
    tone(92, 0, 1.3, 0.9, 'sine', 38); // deep thud as the flame catches
    [[220, 0.10], [277.2, 0.24], [329.6, 0.38], [440, 0.55]].forEach(([f, at], i) => { tone(f, at, 2.9 - i * 0.2, 0.34); tone(f * 2.756, at, 1.3, 0.09); tone(f * 5.4, at, 0.6, 0.035); }); // struck bells
    [110, 164.8, 220].forEach(f => tone(f, 0.15, 3.0, 0.10, 'triangle')); // low choir underneath
  } catch (_) {}
}
function lightAltar(at = null) {
  const b = at || activeRegion.bonfires.reduce((m, q) => Math.hypot(q.x - player.x, q.y - player.y) < Math.hypot(m.x - player.x, m.y - player.y) ? q : m);
  Object.assign(altar, { t: 0, kneel: 1.25, x: b.x, y: b.y, k: (b.h || 186) / 186 }); if (Math.abs(b.x - player.x) > 6) player.facing = b.x > player.x ? 1 : -1; player.vx = 0;
  altarSound(); shake = Math.max(shake, 7); kick.z = Math.max(kick.z, 0.035);
  for (let i = 0; i < 26; i++) particles.push({ kind: 'spark', x: b.x + (Math.random() - 0.5) * 60, y: b.y - 60 * altar.k, vx: (Math.random() - 0.5) * 420, vy: -160 - Math.random() * 420, life: 0.6 + Math.random() * 0.7, maxLife: 1.3, size: 2 + Math.random() * 2, color: Math.random() < 0.5 ? '#ffd98a' : '#ff9a3c', floor: b.y });
  spawnDust(b.x, b.y, 1, 9, 1.8); spawnDust(b.x, b.y, -1, 9, 1.8);
}
function updateAltar(dt) {
  altar.t += dt;
  if (altar.kneel > 0) { altar.kneel -= dt; if (['idle', 'walk', 'run', 'crouch'].includes(player.state)) { player.state = 'crouch'; player.vx = 0; } else altar.kneel = 0; }
  const L = altar.light, p = altar.t < 0.25 ? altar.t / 0.25 : clamp(1 - (altar.t - 0.25) / 3, 0, 1);
  if (altar.t < 3.3) Object.assign(L, { x: altar.x, y: altar.y - 80, r: 330 + 420 * p, a: 0.62 * p, g: altar.y }); else L.x = -1e6;
}
const glow = (x, y, r, stops) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([q, c]) => g.addColorStop(q, c)); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); };
// One ember. Phones stamp a ready-made picture; building dozens of gradients every frame is slow there
const altarEmberCv = {};
function altarEmber(x, y, r, a, stops) {
  if (!mobileGfx) { glow(x, y, r, stops.map(([q, c, k]) => [q, k ? `rgba(${c},${k * a})` : `rgba(${c},0)`])); return; }
  const id = stops[0][1]; let c = altarEmberCv[id];
  if (!c) { c = altarEmberCv[id] = makeCanvas(32, 32); const d = c.getContext('2d'), g = d.createRadialGradient(16, 16, 0, 16, 16, 16); stops.forEach(([q, col, k]) => g.addColorStop(q, `rgba(${col},${k})`)); d.fillStyle = g; d.fillRect(0, 0, 32, 32); }
  const was = ctx.globalAlpha; ctx.globalAlpha = clamp(a, 0, 1); ctx.drawImage(c, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = was;
}
const ALTAR_EMBER_REST = [[0, '255,214,140', 0.9], [1, '255,120,30', 0]], ALTAR_EMBER_RISE = [[0, '255,232,176', 0.85], [0.35, '255,170,74', 0.5], [1, '255,110,20', 0]];
// On the floor, under the characters: a burning sigil and the shock ring
function drawAltarFloor() {
  const t = altar.t; if (t > 3.6) return; const slope = (groundUnder(altar.x, altar.y - 8) || { slope: 0 }).slope;
  ctx.save(); ctx.translate(altar.x, altar.y - 5); ctx.transform(1, slope, 0, 1, 0, 0); ctx.scale(1, 0.15); ctx.globalCompositeOperation = 'lighter';
  if (t < 1.1) { const q = 1 - Math.pow(1 - t / 1.1, 3); ctx.strokeStyle = `rgba(255,205,120,${0.8 * (1 - t / 1.1)})`; ctx.lineWidth = 26 * (1 - q) + 5; ctx.beginPath(); ctx.arc(0, 0, 40 + q * 520, 0, 7); ctx.stroke(); }
  const a = clamp(t / 0.35, 0, 1) * clamp((3.6 - t) / 1.4, 0, 1), R1 = 165; ctx.rotate(t * 0.5); ctx.strokeStyle = `rgba(255,176,84,${0.85 * a})`; ctx.lineCap = 'round';
  ctx.lineWidth = 5; [R1, R1 * 0.80, R1 * 0.42].forEach(r => { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); });
  ctx.lineWidth = 4; for (let i = 0; i < 16; i++) { const w = i * Math.PI / 8, c = Math.cos(w), n = Math.sin(w), k = i % 3; ctx.save(); ctx.translate(c * R1 * 0.90, n * R1 * 0.90); ctx.rotate(w); ctx.beginPath(); if (k === 0) { ctx.moveTo(-9, -8); ctx.lineTo(9, 0); ctx.lineTo(-9, 8); } else if (k === 1) { ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.moveTo(0, -8); ctx.lineTo(0, 8); } else { ctx.moveTo(-8, -8); ctx.lineTo(8, 8); ctx.lineTo(8, -8); } ctx.stroke(); ctx.restore(); }
  ctx.beginPath(); for (let i = 0; i <= 7; i++) { const w = i * Math.PI * 6 / 7; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(w) * R1 * 0.8, Math.sin(w) * R1 * 0.8); } ctx.stroke(); ctx.restore();
}
// Over everything, after the darkness: light column, flare, embers, title
function drawAltarGlow(now) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; const s = now * 0.001;
  // the altar you last knelt at keeps burning
  activeRegion.bonfires.forEach(b => { if (Math.abs(b.x - checkpointX) > 115 || Math.abs(b.y - checkpointY) > 60 || b.x < cameraX - 200 || b.x > cameraX + viewW + 200 || buried(b)) return; const k = (b.h || 186) / 186; for (let i = 0; i < 12; i++) { const q = (s * (0.22 + (i % 4) * 0.05) + i * 0.137) % 1, x = b.x + (Math.sin(i * 12.9) * 46 + Math.sin(s * 1.7 + i) * 12) * k, y = b.y - (40 + q * 210) * k; altarEmber(x, y, 5, Math.sin(q * Math.PI), ALTAR_EMBER_REST); } });
  const t = altar.t; if (t > 3.8) { ctx.restore(); return; }
  const X = altar.x, Y = altar.y, k = altar.k;
  const col = clamp(t / 0.18, 0, 1) * clamp((2.6 - t) / 1.7, 0, 1), top = Math.max(cameraY - 20, Y - 1000), wide = 34 + 60 * clamp(t / 0.5, 0, 1) + Math.sin(s * 23) * 3; // column of light
  if (col > 0) { const c = sized(rimCv, 200, 200), g = c.createLinearGradient(0, 0, 200, 0); [[0, 0], [0.2, 0.05], [0.38, 0.2], [0.46, 0.55], [0.5, 0.8], [0.54, 0.55], [0.62, 0.2], [0.8, 0.05], [1, 0]].forEach(([q, a]) => g.addColorStop(q, `rgba(255,${205 + a * 30},${125 + a * 60},${a})`)); c.fillStyle = g; c.fillRect(0, 0, 200, 200); c.globalCompositeOperation = 'destination-in'; const v = c.createLinearGradient(0, 0, 0, 200); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.55, 'rgba(0,0,0,0.55)'); v.addColorStop(0.95, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0.7)'); c.fillStyle = v; c.fillRect(0, 0, 200, 200); ctx.globalAlpha = col * (0.26 + 0.5 * Math.exp(-t * 4)); ctx.drawImage(rimCv, 0, 0, 200, 200, X - wide * 2, top, wide * 4, Y - top); ctx.globalAlpha = 1; }
  const fl = Math.exp(-t * 5.5) * 0.8; glow(X, Y - 70 * k, 430, [[0, `rgba(255,240,205,${0.95 * fl})`], [0.25, `rgba(255,190,100,${0.5 * fl})`], [1, 'rgba(255,120,30,0)']]);
  for (let i = 0; i < 64; i++) { // embers wind up the column; every third one is drawn into the player
    const at = (i % 16) * 0.085, life = 1.7 + (i % 5) * 0.16, q = (t - at) / life; if (q <= 0 || q >= 1) continue; const w = i * 2.4 + t * (4.2 - q * 1.5), fade = Math.sin(Math.min(1, q * 1.15) * Math.PI);
    let x = X + Math.cos(w) * (120 - 78 * q), y = Y - 14 - q * q * 60 - q * (250 + (i % 7) * 42), z = 0.6 + 0.4 * Math.sin(w);
    if (i % 3 === 0) { const e = smoothstep(q * 1.25); x = lerp(X + Math.cos(w) * 90, player.x + Math.cos(w * 1.6) * 18 * (1 - e), e); y = lerp(Y - 60 - Math.sin(q * 3) * 120, player.y - 84, e); }
    altarEmber(x, y, (5 + (i % 4) * 2.2) * z + 2, fade, ALTAR_EMBER_RISE);
  }
  const heal = clamp((t - 0.7) / 0.3, 0, 1) * clamp((2.2 - t) / 0.9, 0, 1); if (heal > 0) glow(player.x, player.y - 78, 135, [[0, `rgba(255,205,120,${0.34 * heal})`], [1, 'rgba(255,160,60,0)']]);
  ctx.globalCompositeOperation = 'source-over';
  const ta = clamp((t - 0.35) / 0.5, 0, 1) * clamp((3.7 - t) / 0.9, 0, 1); // title card
  if (ta > 0) { const cx = cameraX + viewW / 2, cy = cameraY + VIRTUAL_H * 0.30, g = ctx.createLinearGradient(cx - 620, 0, cx + 620, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, `rgba(0,0,0,${0.62 * ta})`); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(cx - 620, cy - 66, 1240, 122); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = `rgba(255,214,140,${ta})`; ctx.font = '600 54px Cinzel, "Times New Roman", serif'; const word = 'FLAME REKINDLED', gap = 6 + 7 * clamp(t / 3.6, 0, 1), ws = [...word].map(c => ctx.measureText(c).width + gap); let x = cx - ws.reduce((a, b) => a + b, 0) / 2; [...word].forEach((c, i) => { ctx.fillText(c, x + ws[i] / 2, cy - 14); x += ws[i]; }); ctx.font = '20px Inter, system-ui, sans-serif'; ctx.fillStyle = `rgba(226,214,196,${0.9 * ta})`; ctx.fillText('Progress saved  ·  Flasks refilled  ·  The dead rise again', cx, cy + 32); }
  ctx.restore();
}

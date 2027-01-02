'use strict';

// WAYS: walking from one place into another, seen from the side. No teleport, no fade, no loading screen (user's rule).
//   LIPS    `mouths` of a region: { x, y, dir }. The open end of a bank with a cave under it, for good and without a door (user's choice for the forest). Turf and rock
//           break off over the opening; behind it a ramp runs down into a `closed` passage (js/regions/hub.js), whose roof (`ceil`) jumps up at the mouth's x.
//   DOORS   `barriers` of a region with kind 'door' (js/crimson.js keeps them shut, opens them, and shares them in co-op). The same as a lip, with a door in it.
//           None stands anywhere yet; the user's art for it is cut and loads with the pack way_door.
//   MOUTH   the way into the Undead Caves. The hub holds a moved copy of the first stretch of their tunnel (`tunnelCopy`); at the `seam` in it the region changes unseen.
// Every way has two layers of the user's art, cut at the same corner: the back one lies behind everybody, the front one passes before them.
const DOOR_ART = { w: 206, h: 317, x: 102.5, y: 293 }; // size on screen; where the middle of the doorway and the walking line are in it
const MOUTH_ART = { x: 22700, y: 1412, trunk: [758, 128] }; // its corner in the hub; where the tree on top of it leaves the picture
const doorsHere = () => gameMode === 'story' ? (activeRegion.barriers || []).filter(b => b.kind === 'door') : [];
const waysOf = r => [...(r.mouths || []), ...(r.barriers || []).filter(b => b.kind === 'door')]; // every way into a cave under a bank
const openDoors = () => gameMode === 'story' ? waysOf(activeRegion).filter(d => d.kind !== 'door' || barrierOpen(d)) : [];
const atDoorway = (c, reach = 330) => openDoors().find(d => Math.abs(c.x - d.x) < reach && Math.abs(c.y - d.y) < 200) || null;

// ---- Two levels, one doorway: through an open door you see, hear, hit and are hit ----
const onSideOf = (c, deep, d) => Math.abs(c.x - d.x) < 700 && c.y > d.y - (deep ? 60 : 150) && c.y < d.y + 420 && (c.x - d.x) * d.dir * (deep ? 1 : -1) > -60;
function sameLevel(e, c = player) { const a = Boolean(e.deep), b = inPassage(c); return a === b || openDoors().some(d => onSideOf(e, a, d) && onSideOf(c, b, d)); }
// Air behind an open door is no rock to whoever stands outside
function doorAir(x, y) { const d = openDoors().find(q => Math.abs(x - q.x) < 700 && (x - q.x) * q.dir > -14); if (!d) return false; const P = passageAt(x); return Boolean(P) && y > lineAt(P.ceil, x) && y < passageFloor(P, x, y); }
// The bank over the door is solid, the doorway in it is not
const inDoorway = pl => { const d = openDoors().find(q => Math.abs(player.x - q.x) < 80 && player.y > q.y - 70 && player.y < q.y + 60); return Boolean(d) && !pl.deep && pl.y < d.y - 60 && Math.min(Math.abs(pl.x - d.x), Math.abs(pl.x + pl.w - d.x)) < 12; };

// ---- Light. passageShow is the picture of a cave, passageDeep how far you are from the daylight: it goes slowly, step by step (user's rule) ----
let passageDeep = 0;
function updateDeep() {
  if (passageShow <= 0) { passageDeep = 0; return; }
  const P = activeRegion.passage, d = waysOf(activeRegion).filter(q => passageAt(q.x) === P); if (!d.length) { passageDeep = passageShow; return; }
  const near = inPassage() ? Math.min(...d.map(q => Math.hypot(player.x - q.x, player.y - q.y))) : 0; passageDeep = passageShow * smoothstep((near - 50) / 950);
}

// ---- Doors ----
function useDoor(b) { // either of you may open one; the host's world remembers it
  if (visiting()) { (party.bars = party.bars || new Set()).add(b.flag); tellHost({ k: 'door', f: b.flag }); } else { setFlags({ [b.flag]: true }); tellAll({ k: 'bar', f: b.flag }); }
}
function heardDoor(flag) { // host: a guest has opened one
  const b = doorsHere().find(q => q.flag === flag); if (!b || getFlag(flag)) return; setFlags({ [flag]: true }); tellAll({ k: 'bar', f: flag });
}
function doorPic(name, b, half = false) { // half: only as far as the frame, the rest of the threshold is still under the earth
  const im = caveParts[name]; if (!im) return; const A = DOOR_ART; ctx.save(); ctx.translate(b.x, b.y); ctx.scale(b.dir, 1); if (half) { ctx.beginPath(); ctx.rect(-120, -320, 146, 360); ctx.clip(); } ctx.drawImage(im, -A.x, -A.y, A.w, A.h); ctx.restore();
}
const doorFrame = u => u <= 0 ? 0 : Math.min(3, 1 + Math.floor(u * 3));
const drawDoorBack = (b, u) => doorPic('w_door_' + doorFrame(u), b, u <= 0);
const drawDoorFront = b => doorPic(barrierUp(b) > 0 ? 'w_door_front' : 'w_door_lintel', b);

// The earth of the bank a door leads into: rock and soil under the turf, sinking into the black below the road. Painted once per door, hidden by the cave once that shows
const bankArt = new Map();
function drawBanks() {
  waysOf(activeRegion).forEach(b => {
    const W = 760, H = 420, x0 = b.dir > 0 ? b.x : b.x - W, y0 = b.y - 330; if (x0 > cameraX + viewW + 40 || x0 + W < cameraX - 40) return; let c = bankArt.get(b.id);
    if (!c) {
      const tex = caveParts.fill_rock_earth; if (!tex) return; const S = 0.75; c = makeCanvas(W * S, H * S); const x = c.getContext('2d'), m = makeCanvas(W * S, H * S), q = m.getContext('2d'); [x, q].forEach(o => o.scale(S, S));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) x.drawImage(tex, tex.width * 0.02, tex.height * 0.02, tex.width * 0.96, tex.height * 0.96, i * 260, j * 260, 261, 261);
      x.globalCompositeOperation = 'color'; x.fillStyle = 'rgba(92,62,44,0.75)'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'multiply'; x.fillStyle = '#7d6a5e'; x.fillRect(0, 0, W, H);
      for (let u = 0; u < W; u += 4) { const y = (forestFloor(clamp(x0 + u, b.dir > 0 ? b.x + 6 : x0, b.dir > 0 ? x0 + W : b.x - 6)) ?? b.y) - y0, g = q.createLinearGradient(0, y + 34, 0, b.y + 40 - y0); if (y + 60 > b.y + 30 - y0) continue; g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(Math.min(0.4, 46 / (b.y + 6 - y0 - y)), 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = g; q.fillRect(u, y + 34, 4, H); } // 4 px here are 3 whole ones of the picture: no seams
      x.globalCompositeOperation = 'destination-in'; x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(m, 0, 0); if (b.kind !== 'door') { x.scale(S, S); const g = x.createLinearGradient(b.dir > 0 ? 0 : W, 0, b.dir > 0 ? LIP_SOFT + 40 : W - LIP_SOFT - 40, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, W, H); } bankArt.set(b.id, c);
    }
    ctx.drawImage(c, x0, y0, W, H);
  });
  (activeRegion.mouths || []).forEach(drawLipView);
}

// What you see of a cave from outside: the first steps of it, losing themselves in the dark. A picture of its own, put together from the cave's tiles one a frame,
// because only the cave nearest to you keeps its tiles. The cave itself comes up over it once you stand before it (passageShow)
const LIP_SOFT = 260; // how far in the open air reaches
const LIP = { w: 560, up: 300, down: 330 }, lipArt = new Map();
function lipView(m) {
  let L = lipArt.get(m.id); if (L && L.done) return L; if (Math.abs(player.x - m.x) > 2600) return null; const P = passageAt(m.x), S = PASSAGE_SCALE;
  if (!L) { const bake = passageOf === P && passagePaint ? passagePaint.bake : preparePassage(P); if (!bake) return null; const x0 = m.dir > 0 ? m.x : m.x - LIP.w, top = passageTop(P), jobs = []; for (let i = Math.floor(x0 / PASSAGE_W); i * PASSAGE_W < x0 + LIP.w; i++) for (let j = Math.max(0, Math.floor((m.y - LIP.up - top) / PASSAGE_H)); top + j * PASSAGE_H < m.y + LIP.down; j++) jobs.push([i, j]); lipArt.set(m.id, L = { x0, y0: m.y - LIP.up, c: makeCanvas(LIP.w * S, (LIP.up + LIP.down) * S), jobs, bake, top }); return null; }
  const x = L.c.getContext('2d'); if (L.jobs.length) { const [i, j] = L.jobs.pop(), t = L.bake(i, j); if (t) x.drawImage(t, (i * PASSAGE_W - L.x0) * S, (L.top + j * PASSAGE_H - L.y0) * S); return null; }
  x.scale(S, S); x.translate(-L.x0, -L.y0); x.globalCompositeOperation = 'source-atop'; const g = x.createRadialGradient(m.x, m.y - 90, 60, m.x, m.y - 90, 470); g.addColorStop(0, 'rgba(5,6,10,0.10)'); g.addColorStop(0.45, 'rgba(5,6,10,0.62)'); g.addColorStop(0.9, '#05060a'); x.fillStyle = g; x.fillRect(L.x0, L.y0, LIP.w, LIP.up + LIP.down);
  x.globalCompositeOperation = 'destination-out'; const e = x.createLinearGradient(0, m.y + LIP.down - 90, 0, m.y + LIP.down); e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(1, '#000'); x.fillStyle = e; x.fillRect(L.x0, m.y + LIP.down - 90, LIP.w, 92); // into the black under the ground
  const n = x.createLinearGradient(m.x + m.dir * (LIP.w - 200), 0, m.x + m.dir * LIP.w, 0); n.addColorStop(0, 'rgba(0,0,0,0)'); n.addColorStop(1, '#000'); x.fillStyle = n; x.fillRect(m.dir > 0 ? m.x + LIP.w - 200 : m.x - LIP.w, L.y0, 200, LIP.up + LIP.down);
  L.done = true; L.bake = null; return L;
}
function drawLipView(m) { if (Math.abs(m.x - cameraX - viewW / 2) > viewW / 2 + LIP.w + 700) return; const L = lipView(m); if (L && passageShow < 1) ctx.drawImage(L.c, L.x0, L.y0, LIP.w, LIP.up + LIP.down); }
// Over it all: the turf breaking off above the opening, and the forest's soil running out onto the stone
const lipSoil = new Map();
function drawCaveLips() {
  (activeRegion.mouths || []).forEach(m => {
    if (Math.abs(m.x - cameraX - viewW / 2) > viewW / 2 + 500) return; const W = 300, back = 2, x0 = m.dir > 0 ? m.x - back : m.x - W + back; let c = lipSoil.get(m.id);
    if (!c) {
      const soil = groundTexture('soil'), P = passageAt(m.x); if (!soil) return; c = makeCanvas(W, 420); const x = c.getContext('2d');
      for (let u = 0; u < W; u += 2) { const wx = x0 + u, y = passageFloor(P, clamp(wx, Math.min(m.x, m.x + m.dir * 300), Math.max(m.x, m.x + m.dir * 300)), m.y), far = (wx - m.x) * m.dir; x.globalAlpha = 1 - smoothstep((far - 10) / 230); x.drawImage(soil.c, ((wx % soil.period) + soil.period) % soil.period | 0, 0, 2, soil.c.height, u, y - m.y + 60 - soil.line, 2, soil.c.height); x.fillStyle = FOREST_DARK; x.fillRect(u, y - m.y + 58 - soil.line + soil.c.height, 2, 400); } // all of it, down to the black: earth turning into stone, with no line between them
      lipSoil.set(m.id, c);
    }
    ctx.drawImage(c, x0, m.y - 60); drawLipRock(m); drawCliffEnd(m.x + m.dir * 4, m.dir > 0 ? 'ground_l' : 'ground_r', -m.dir, true);
  });
}

// The underside of the bank that juts out over a mouth: your cliff rock, hung behind the turf. Without it the picture of the cliff end faded out in mid-air and the forest showed through (the user noticed).
// Solid everywhere but towards the inside, where it goes over into the cave's own roof
const LIP_ROCK = { w: 330, out: 14, top: 40 }, lipRock = new Map(); // width; how far its tip juts out past the mouth; how far under the bank's surface it starts
function drawLipRock(m) {
  const k = m.dir > 0 ? 'cap_cliff_l' : 'cap_cliff_r', im = caveParts[k], top = forestFloor(m.x + m.dir * 6); if (!im || top === null) return; let c = lipRock.get(k);
  if (!c) {
    c = makeCanvas(im.width, im.height); const q = c.getContext('2d'); q.drawImage(im, 0, 0); q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(30,18,12,0.28)'; q.fillRect(0, 0, c.width, c.height); // in the bank's shade
    q.globalCompositeOperation = 'destination-out'; const g = q.createLinearGradient(m.dir > 0 ? c.width * 0.55 : c.width * 0.45, 0, m.dir > 0 ? c.width : 0, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); q.fillStyle = g; q.fillRect(0, 0, c.width, c.height); lipRock.set(k, c);
  }
  const w = LIP_ROCK.w, h = w * c.height / c.width; ctx.drawImage(c, m.dir > 0 ? m.x - LIP_ROCK.out : m.x + LIP_ROCK.out - w, top + LIP_ROCK.top, w, h);
}

// ---- The mouth of the Undead Caves, and the tunnel behind it ----
const NO_SHIFT = { dx: 0, dy: 0 };
const tunnelHere = () => gameMode !== 'story' ? null : activeRegion.tunnel ? NO_SHIFT : activeRegion.tunnelCopy || null; // where the tunnel lies in this region
const tunnelNear = T => cameraX + viewW > T.dx + T.from;
// Draws or measures something in the tunnel's own coordinates
function inTunnel(T, f, clip = true) {
  if (T === NO_SHIFT) { f(); return; } if (!tunnelNear(T)) return;
  const cam = [cameraX, cameraY]; ctx.save(); if (clip) { ctx.beginPath(); ctx.rect(T.dx + T.from, cameraY - 200, viewW + 4000, VIRTUAL_H + 400); ctx.clip(); }
  ctx.translate(T.dx, T.dy); cameraX -= T.dx; cameraY -= T.dy; try { f(); } finally { [cameraX, cameraY] = cam; ctx.restore(); }
}
const mouthShift = () => activeRegion.tunnelCopy ? [0, 0] : activeRegion.tunnel && !introEscaped ? [-TUNNEL_COPY.dx, -TUNNEL_COPY.dy] : null;
function drawMouthBack() {
  const s = mouthShift(), im = caveParts.w_mouth; if (!s || !im) return; const x = MOUTH_ART.x + s[0], y = MOUTH_ART.y + s[1]; if (x > cameraX + viewW + 60 || x + im.width < cameraX - 60) return;
  if (activeRegion.forest) { const g = ctx.createLinearGradient(x + 930, 0, x + 1330, 0); g.addColorStop(0, 'rgba(5,6,10,0)'); g.addColorStop(1, '#05060a'); ctx.fillStyle = g; ctx.fillRect(x + 930, y - 900, 1450, 902); } // the mountain over it
  ctx.fillStyle = '#05060a'; ctx.fillRect(x + 260, y + im.height - 3, 1300, 600); ctx.drawImage(im, x, y); if (activeRegion.forest) drawStanding('oak', x - 26, 1040, true);
}
function drawMouthFront() {
  const s = mouthShift(), im = caveParts.w_mouth_front; if (!s || !im || !activeRegion.forest) return; const x = MOUTH_ART.x, y = MOUTH_ART.y; if (x > cameraX + viewW + 60 || x + im.width < cameraX - 60) return;
  ctx.drawImage(im, x, y); if (cameraY < y) ctx.drawImage(im, MOUTH_ART.trunk[0], 1, MOUTH_ART.trunk[1], 3, x + MOUTH_ART.trunk[0], y - 700, MOUTH_ART.trunk[1], 702); // a high jump looks over the top of the picture: the tree goes on
}
// The front layers of all ways, after everybody has been drawn. From renderStoryForeground()
function drawWaysFront() { doorsHere().forEach(b => { if (Math.abs(b.x - cameraX - viewW / 2) < viewW / 2 + 260) drawDoorFront(b); }); drawMouthFront(); }
// 0 in the open, 1 where the region changes: darkness, song, camera and mist go by it
const caveShare = () => activeRegion.tunnelCopy ? smoothstep((player.x - 23300) / 2100) : activeRegion.tunnel ? 1 : 0;
// The rock over the mouth is as solid as the tunnel's own
function holdUnderMouth() {
  const T = activeRegion.tunnelCopy; if (!T || player.x < 23380 || inPassage()) return; const top = lineAt(CAVE.ceil, player.x - T.dx) + T.dy + 176;
  if (player.y < top && !player.onGround) { player.y = top; player.vy = Math.max(player.vy, 60); }
}

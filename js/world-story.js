'use strict';

// WORLD-STORY: saves, the cave world, collision, collapse and rockfall, enemies and boss, cave rendering.

function getActiveWorldW() {
  return gameMode === 'story' ? activeRegion.width : W;
}

function getFloorYAt(x, refY) {
  const fallback = typeof refY === 'number' ? refY : groundY;
  if (gameMode !== 'story') return groundY;
  const room = activeRegion;
  let bestY = null;
  const sY = getSlopeYAt(room, x, inPassage(), fallback);
  if (sY !== null && sY >= fallback - 24) bestY = sY;
  (room.platforms || []).forEach(pl => {
    if (x >= pl.x - 18 && x <= pl.x + pl.w + 18 && pl.y >= fallback - 24) {
      if (bestY === null || pl.y < bestY) bestY = pl.y;
    }
  });
  return bestY !== null ? bestY : fallback;
}

function drawBackdrop() {
  const sky = ctx.createLinearGradient(0, 0, 0, groundY); sky.addColorStop(0, '#0d101c'); sky.addColorStop(0.38, '#261e33'); sky.addColorStop(0.74, '#6e322e'); sky.addColorStop(1, '#c95c39');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, groundY);
  const moonX = W * 0.76, moonY = groundY * 0.25, moonGlow = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, 130);
  moonGlow.addColorStop(0, 'rgba(255, 224, 185, 0.42)'); moonGlow.addColorStop(0.45, 'rgba(220, 120, 90, 0.14)'); moonGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = moonGlow; ctx.beginPath(); ctx.arc(moonX, moonY, 130, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#f2dcc0'; ctx.beginPath(); ctx.arc(moonX, moonY, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#181624'; ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(0, groundY - 125); ctx.lineTo(W * 0.18, groundY - 190); ctx.lineTo(W * 0.36, groundY - 135); ctx.lineTo(W * 0.62, groundY - 225); ctx.lineTo(W * 0.85, groundY - 155); ctx.lineTo(W, groundY - 185); ctx.lineTo(W, groundY); ctx.closePath(); ctx.fill();
  const cx = W * 0.52; ctx.fillStyle = '#10121a'; ctx.beginPath(); ctx.moveTo(cx - 310, groundY); ctx.lineTo(cx - 265, groundY - 155); ctx.lineTo(cx - 225, groundY - 155); ctx.lineTo(cx - 225, groundY - 235); ctx.lineTo(cx - 195, groundY - 325); ctx.lineTo(cx - 165, groundY - 235); ctx.lineTo(cx - 165, groundY - 195); ctx.lineTo(cx - 88, groundY - 195); ctx.lineTo(cx - 88, groundY - 340); ctx.lineTo(cx - 56, groundY - 430); ctx.lineTo(cx - 28, groundY - 340); ctx.lineTo(cx - 28, groundY - 390); ctx.lineTo(cx, groundY - 505); ctx.lineTo(cx + 28, groundY - 390); ctx.lineTo(cx + 28, groundY - 340); ctx.lineTo(cx + 56, groundY - 430); ctx.lineTo(cx + 88, groundY - 340); ctx.lineTo(cx + 88, groundY - 220); ctx.lineTo(cx + 165, groundY - 220); ctx.lineTo(cx + 195, groundY - 315); ctx.lineTo(cx + 225, groundY - 220); ctx.lineTo(cx + 265, groundY - 165); ctx.lineTo(cx + 320, groundY); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1a1b24'; ctx.fillRect(0, groundY - 32, W, 32); ctx.fillStyle = '#292a36'; for (let x = 0; x < W; x += 68) ctx.fillRect(x, groundY - 46, 38, 16);
  const floorGrad = ctx.createLinearGradient(0, groundY, 0, H); floorGrad.addColorStop(0, '#36323b'); floorGrad.addColorStop(0.14, '#222028'); floorGrad.addColorStop(1, '#0c0c11');
  ctx.fillStyle = floorGrad; ctx.fillRect(0, groundY, W, H - groundY); ctx.fillStyle = '#6b5e55'; ctx.fillRect(0, groundY - 1, W, 2);
}


// =========================================================================
// 7. STORY MODE: SAVE SYSTEM, CLEAN 25-PIECE CAVE SLICER & DUNGEON
// =========================================================================
const SAVE_STORAGE_KEY = 'ashen_duel_saves_v1';
let gameMode = 'sandbox'; // 'sandbox' | 'story'
let activeSaveSlot = null;
let pendingNewSaveSlot = null;
let ownedInventory = null; // null = unrestricted Sandbox; object = Story progression
const collectedLootIds = new Set();
const defeatedBosses = new Set(); // ids of every boss beaten in the world you are in (as a guest: the host's), in any region
let checkpointRoom = REGIONS.undead_caves.roomId;
let checkpointX = 340;
let roomEnemies = [];
let regionBosses = [], dungeonBoss = null; // dungeonBoss: the one you are fighting, or the nearest
let activeInteractTarget = null;

// Draws a sprite with optional horizontal/vertical flip and optional aspect-ratio lock
function drawCaveSprite(img, x, y, w, h, flipX = false, flipY = false, alpha = 1) {
  if (!img) return;
  ctx.save();
  if (alpha < 1) ctx.globalAlpha = alpha;
  ctx.translate(x + (flipX ? w : 0), y + (flipY ? h : 0));
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}

// Draws ANY cave prop strictly preserving its native aspect ratio (NEVER stretches or squishes!)
function drawCaveProp(p, alpha = 1) {
  const img = caveParts[p.k];
  if (!img) return;
  const natRatio = img.width / Math.max(1, img.height);
  let dw, dh;
  if (p.h && !p.w) { dh = p.h; dw = Math.round(dh * natRatio); }
  else if (p.w && !p.h) { dw = p.w; dh = Math.round(dw / Math.max(0.01, natRatio)); }
  else { dh = p.h || 120; dw = Math.round(dh * natRatio); }
  // Anchor by bottomY if provided (sits cleanly at exact floor depth), else top y
  const drawY = typeof p.bottomY === 'number' ? (p.bottomY - dh) : p.y;
  const drawX = p.centerX ? (p.x - dw * 0.5) : p.x;
  drawCaveSprite(img, drawX, drawY, dw, dh, Boolean(p.flipX), Boolean(p.flipY), alpha);
}

// ---- Altars you have rested at, for good. Two players can only meet at one they have both used (js/net-world.js). ----
const litAltars = new Set();
const altarAt = (room, x, y) => ((room && room.bonfires) || []).find(b => Math.hypot(b.x - x, b.y - y) < 115) || null;
function altarsOf(save) { // the same for a save that is not being played: player 2's, in local co-op
  if (Array.isArray(save.altars)) return save.altars;
  const b = altarAt(findRegion(save.checkpointRoom), migrateSaveX(save.checkpointX || 380, save.worldV || 1), save.checkpointY || 820); return b ? [b.id] : [];
}
function restoreAltars(save) { // saves from before v3.62 never kept a list: the altar they wake up at is the one we know of
  litAltars.clear(); restoreAreas(save); if (Array.isArray(save.altars)) { save.altars.forEach(id => litAltars.add(id)); return; }
  const b = altarAt(findRegion(checkpointRoom), checkpointX, checkpointY); if (b) litAltars.add(b.id);
}

function loadAllSaves() {
  try { return JSON.parse(localStorage.getItem(SAVE_STORAGE_KEY) || '[null,null,null]'); }
  catch (_) { return [null, null, null]; }
}
function persistAllSaves(saves) {
  try { localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(saves)); } catch (_) {}
}
function makeStarterInventory() {
  return { swords: [0], shields: ['s1'], helmets: [], chests: [1], arms: [1], legs: [1] };
}
function createSaveObject(headId) {
  return {
    head: headId || 'nosferatu',
    roomId: newGameRegion().roomId,
    checkpointRoom: newGameRegion().roomId,
    checkpointX: newGameRegion().start.x,
    checkpointY: newGameRegion().start.y,
    worldV: 3,
    introEscaped: false,
    gear: { head: headId || 'nosferatu', helmet: null, chest: 1, arms: 1, legs: 1, sword: 0, shield: 's1', weight: 'light' },
    owned: makeStarterInventory(),
    collectedLoot: [],
    bosses: [],
    bossDefeated: false,
    altars: [],
    flags: {},
    updatedAt: new Date().toLocaleString()
  };
}
// Saves from before v3.38 only had one yes/no, for the Gravewarden
function restoreBosses(save) {
  defeatedBosses.clear();
  if (Array.isArray(save.bosses)) save.bosses.forEach(id => defeatedBosses.add(id));
  if (save.bossDefeated) defeatedBosses.add('gravewarden');
}
function saveCurrentProgress() {
  if (gameMode !== 'story' || activeSaveSlot === null) return;
  if (visiting()) { saveVisit(); return; } // somebody else's world: only what is yours is kept
  const one = bodyOf(0), saves = loadAllSaves(); // local co-op: the save is player 1's
  const cur = saves[activeSaveSlot] || createSaveObject(one.gear.head);
  cur.head = one.gear.head;
  cur.roomId = activeRegion.roomId;
  cur.checkpointRoom = checkpointRoom;
  cur.checkpointX = checkpointX;
  cur.checkpointY = checkpointY;
  cur.worldV = 3; cur.introEscaped = introEscaped;
  cur.gear = { ...one.gear };
  cur.owned = bagOf(0) ? JSON.parse(JSON.stringify(bagOf(0))) : makeStarterInventory();
  cur.collectedLoot = Array.from(collectedLootIds);
  cur.bosses = Array.from(defeatedBosses);
  cur.bossDefeated = defeatedBosses.has('gravewarden'); // older builds only know this one
  cur.altars = Array.from(litAltars); cur.areas = Array.from(visitedAreas);
  cur.flags = { ...storyFlags }; cur.prog = packProgress(one); // levels and cinder (js/stats.js)
  cur.updatedAt = new Date().toLocaleString();
  saves[activeSaveSlot] = cur;
  if (couch.on) { // player 2's own save: only what is his own. Where he is in his own world stays as it was
    const gear = { ...bodyOf(1).gear }, owned = JSON.parse(JSON.stringify(bagOf(1)));
    saves[couch.slot] = Object.assign(saves[couch.slot] || createSaveObject(gear.head), { head: gear.head, gear, owned, collectedLoot: [...couch.loot], bosses: [...couch.bosses], altars: [...couch.altars], bossDefeated: couch.bosses.has('gravewarden'), prog: packProgress(bodyOf(1)), updatedAt: cur.updatedAt }); if (levelsKnown()) saves[couch.slot].flags = { ...saves[couch.slot].flags, learned_cinder: true };
  }
  persistAllSaves(saves);
}

// Area banner: the region in small letters with the area name beneath it
function showZoneToast(area, dur) {
  showWorldToast(area, dur);
  const el = document.getElementById('worldToast'); if (!el) return;
  const box = document.createElement('div'), region = document.createElement('div'), name = document.createElement('div');
  region.textContent = (zoneHere(activeRegion) || {}).of || activeRegion.name; // a stretch that belongs to the region next door says so region.style.cssText = 'font-size:0.62em;opacity:0.75;margin-bottom:2px;';
  name.textContent = area; box.append(region, name); el.replaceChildren(box);
}
function showWorldToast(text, dur = 2400) {
  const el = document.getElementById('worldToast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showWorldToast._t);
  showWorldToast._t = setTimeout(() => el.classList.remove('show'), dur);
}

// =========================================================================
// THE ACTIVE REGION: where the player is. All positions, saves and collision are in its own coordinates.
// =========================================================================
let checkpointY = 820;
let lastZoneName = '';
const START_REGION = REGIONS.undead_caves; // where old saves and anything unknown belong
const newGameRegion = () => artPacks ? REGIONS.hub : START_REGION; // opened straight from disk there are no packs, so no forest art
let activeRegion = START_REGION;
let CAVE_LEN = activeRegion.openFrom || 0; // where the open cavern begins in the active region
const leftBehind = new Map(); // who is dead or alive in the regions you have left, until you rest or load a save
function setRegion(r) {
  AUDIO.hushWyrm();
  if (r === activeRegion) return;
  const from = activeRegion;
  activeRegion = r; CAVE_LEN = r.openFrom || 0;
  party.others.forEach(a => { a.here = false; }); // nobody is here until his own game says so: his old position must not count in the new place (it set off the cave-in)
  leftBehind.set(from, roomEnemies); lightList = null; passageShow = 0; roomEnemies = leftBehind.get(r) || []; dungeonBoss = null; regionBosses = [];
  [slopeCache, flatFloorCache].forEach(c => { for (const k in c) delete c[k]; }); // floors are cached by position in their list
}

// ---- Saves from earlier versions of the caves: same spot, moved along with the level (worldV 1 and 2) ----
const LONGER = 4200, OLD_CUT_X = 9010, OLD_CAUSEWAY = 4020;
const fromOldX = x => x + START_REGION.openFrom + (x >= OLD_CUT_X ? OLD_CAUSEWAY : 0);
function migrateSaveX(x, v) { if (v >= 3) return x; if (v === 2) return x < 3500 ? x : fromOldX(x - 4200); return fromOldX(x); }

const lineAt = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (x - pts[i - 1][0]) / Math.max(1, pts[i][0] - pts[i - 1][0])); return pts[pts.length - 1][1]; };
// The Buried Hollow tunnel. Its shape is in js/regions/undead-caves.js; everything using it checks activeRegion.tunnel first
const CAVE = { ...START_REGION.tunnel, chunks: {}, first: -2, chunkW: 700, scale: 0.75, top: -60, bottom: 1540 };
const PITS = CAVE.pits, TUNNEL_LEN = START_REGION.openFrom;
CAVE.pit = x => PITS.some(p => x > p[0] && x < p[2]);
const caveFloor = x => CAVE.pit(x) ? 1650 : lineAt(CAVE.walk, x);
let introEscaped = false;
const caveIn = { on: false, x: 0, v: 0, t: 0, drop: 0, thud: 0, rocks: [], sealed: false, fill: null };
let camZoom = 1;
const inHollow = x => gameMode === 'story' && Boolean(activeRegion.tunnel) && x < CAVE_LEN + 60;
function resetCaveIn() { Object.assign(caveIn, { on: false, x: 0, v: 0, t: 0, drop: 0, thud: 0, sealed: Boolean(activeRegion.tunnel) && introEscaped }); caveIn.rocks.length = 0; caveIn.fill = null; if (caveIn.sealed) caveIn.x = CAVE_LEN - 170; altar.t = 99; altar.kneel = 0; fallers.length = 0; impacts.length = 0; debris.length = 0; hurtFlash = 0; rockTimer = 1.2; }
// How far the underside of each rock rises above its lowest point, left to right, as a share of its height
const ROCK_UNDERSIDE = {
  crystal_cluster: [0.131, 0.119, 0.109, 0.097, 0.089, 0.052, 0.04, 0.042, 0.05, 0.052, 0.045, 0.022, 0.01, 0.015, 0.022, 0.042, 0.05, 0.047, 0.04, 0.05, 0.064, 0.101, 0.104, 0.119, 0.134],
  rock_cluster_crystal: [0.173, 0.162, 0.144, 0.136, 0.092, 0.079, 0.081, 0.058, 0.045, 0.045, 0.024, 0.008, 0.016, 0.031, 0.047, 0.058, 0.063, 0.055, 0.052, 0.068, 0.086, 0.139, 0.147, 0.165, 0.178],
  rock_cluster_low: [0.246, 0.196, 0.171, 0.16, 0.103, 0.068, 0.046, 0.075, 0.103, 0.025, 0.128, 0.142, 0.128, 0.082, 0.06, 0.068, 0.043, 0.071, 0.096, 0.071, 0.05, 0.181, 0.174, 0.178, 0.199],
  rock_spire_cluster: [0.154, 0.144, 0.126, 0.123, 0.079, 0.063, 0.065, 0.068, 0.068, 0.034, 0.018, 0.005, 0.013, 0.024, 0.045, 0.058, 0.06, 0.045, 0.047, 0.063, 0.084, 0.115, 0.12, 0.144, 0.154],
  rock_cluster_vine: [0.083, 0.089, 0.078, 0.043, 0.089, 0.102, 0.081, 0.065, 0.086, 0.097, 0.067, 0.086, 0.116, 0.118, 0.11, 0.07, 0.056, 0.075, 0.121, 0.129, 0.099, 0.046, 0.091, 0.07, 0.067],
  rock_stalagmite_group: [0.163, 0.145, 0.13, 0.133, 0.078, 0.063, 0.05, 0.058, 0.063, 0.06, 0.038, 0.015, 0.01, 0.018, 0.028, 0.063, 0.07, 0.063, 0.058, 0.068, 0.083, 0.128, 0.135, 0.153, 0.168],
  rock_stepped_outcrop: [0.182, 0.158, 0.122, 0.128, 0.072, 0.054, 0.081, 0.104, 0.09, 0.099, 0.09, 0.06, 0.063, 0.036, 0.033, 0.054, 0.051, 0.015, 0.021, 0.033, 0.075, 0.161, 0.152, 0.167, 0.197],
  ruin_arch_gothic: [0.071, 0.065, 0.056, 0.02, 0.02, 0.027, 0.049, 0.036, 0.056, 0.076, 0.621, 0.619, 0.499, 0.61, 0.621, 0.078, 0.06, 0.049, 0.049, 0.045, 0.022, 0.02, 0.053, 0.062, 0.069],
  ruin_pillar_cap: [0.055, 0.051, 0.047, 0.042, 0.024, 0.035, 0.035, 0.024, 0.007, 0.004, 0.004, 0.002, 0.02, 0.022, 0.022, 0.011, 0.009, 0.007, 0.02, 0.049, 0.053, 0.053, 0.053, 0.887, 0.949]
};
ROCK_UNDERSIDE.gothic_arch = ROCK_UNDERSIDE.ruin_arch_gothic; ROCK_UNDERSIDE.ruined_pillar = ROCK_UNDERSIDE.ruin_pillar_cap;
function terrainY(x, near) {
  let best = null; const take = y => { if (Math.abs(y - near) < 130 && (best === null || y < best)) best = y; };
  activeRegion.slopes.forEach(q => { if (x >= q.x1 && x <= q.x2) take(q.y1 + (x - q.x1) * (q.y2 - q.y1) / (q.x2 - q.x1)); });
  activeRegion.platforms.forEach(q => { if (q.solid && x >= q.x && x <= q.x + q.w) take(q.y); }); return best;
}
// Slide a rock in from any cliff edge, then sink it until no part of its underside shows above the ground, slopes included
function seatRock(k, cx, base, w, h, flip, stay = /^(ruin|gothic)/.test(k)) { // ruins keep their place: cages and altars line up with them
  const u = ROCK_UNDERSIDE[k]; if (!u) return { x: cx, bottom: base + 12 };
  const ground = terrainY(cx, base) ?? base, edge = dir => { let d = 0, y = ground; while (d < w / 2 + 130) { const n = terrainY(cx + dir * (d + 20), y); if (n === null || Math.abs(n - y) > 40) return d; y = n; d += 20; } return Infinity; };
  const L = edge(-1), Rr = edge(1), need = w / 2 + 105; let x = cx; if (stay); else if (Rr < need) x -= Math.min(need - Rr, L === Infinity ? 400 : Math.max(0, L - need)); else if (L < need) x += Math.min(need - L, Rr === Infinity ? 400 : Math.max(0, Rr - need));
  let bottom = base + 12, y = terrainY(x, base) ?? base;
  u.forEach((up, i) => { if (up > 0.3) return; const q = i / (u.length - 1), sx = x + ((flip ? 1 - q : q) - 0.5) * w * 0.98, g = terrainY(sx, y); if (g !== null) bottom = Math.max(bottom, g - 4 + up * h); });
  return { x, bottom: Math.min(bottom, base + h * 0.5) };
}
// Hanging rock needs rock over it, all the way across (the user noticed some that hung in the air). `solid(x, y)`: is there rock here? The picture fades in over its top
// 30%, so that line of it has to lie inside the rock and its lower half in the open. Slides it up into the rock, makes it smaller if that is not enough, or leaves it out (null)
function seatHang(x, roof, h, ratio, solid) {
  for (let k = 0; k < 4; k++, h *= 0.8) { const w = h * ratio; if (h < 40) return null; for (let up = 0; up <= 0.5; up += 0.1) { const y = roof - h * (0.36 + up); if ([-0.38, -0.25, -0.12, 0, 0.12, 0.25, 0.38].every(u => solid(x + u * w, y + h * 0.31)) && !solid(x, y + h * 0.78)) return { x, y, w, h }; } }
  return null;
}
const pathOf = pts => { const p = new Path2D(); pts.forEach(([a, b], i) => i ? p.lineTo(a, b) : p.moveTo(a, b)); p.closePath(); return p; }, pathTest = makeCanvas(1, 1).getContext('2d');
function drawDressed(p, now) {
  const fire = p.k === 'prop_brazier' || p.k === 'prop_cage_hang', img = fire ? caveParts[p.k] : dressed(p.k, p.k.startsWith('ruin_') ? 'ruin' : 'bg'); if (!img) return;
  const h = p.h, w = h * img.width / img.height; let x = p.centerX ? p.x - w / 2 : p.x, y = typeof p.bottomY === 'number' ? p.bottomY - h : p.y;
  if (!fire && typeof p.bottomY === 'number') { if (!p.seat) p.seat = seatRock(p.k, p.centerX ? p.x : p.x + w / 2, (p.k.startsWith('ruin_') ? p.bottomY - 26 : p.bottomY - 14), w, h, Boolean(p.flipX)); x = p.seat.x - w / 2; y = p.seat.bottom - h; }
  if (p.k === 'prop_brazier') { brazierFire(x + w / 2, y, h, now, true); return; } // js/fires.js
  drawCaveSprite(img, x, y, w, h, Boolean(p.flipX), false, 1); if (p.k === 'prop_cage_hang') cageFlame(x + w / 2, y, h, now);
}

// ---- Tunnel, painted once into strips ----------------------------------------------------------------
function prepareCave() {
  const { ceil, chunkW, scale, top, bottom } = CAVE, wallImg = caveParts.fill_bedrock_crystal, rockImg = caveParts.fill_rock_earth;
  if (!wallImg || !caveParts.center_floor || !caveParts.stalactite_cluster || !caveParts.rock_cluster_low) return null;
  let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  // Pit walls are broken and undercut rather than straight
  const wallL = [[0, 0], [-6, 13], [-3, 32], [-18, 54], [-14, 78], [-32, 120], [-27, 180], [-46, 260], [-50, 790]], wallR = [[0, 0], [7, 14], [3, 36], [19, 60], [14, 90], [33, 140], [28, 210], [46, 290], [50, 800]];
  const pitL = p => wallL.map(([a, b]) => [p[0] + a, p[1] + b]), pitR = p => wallR.map(([a, b]) => [p[2] + a, p[3] + b]);
  const bite = (x, pts, out) => { x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.moveTo(out, pts[0][1] - 60); x.lineTo(pts[0][0], pts[0][1] - 60); pts.forEach(q => x.lineTo(q[0], q[1])); x.lineTo(out, 1650); x.closePath(); x.fill(); x.restore(); };
  const ground = []; CAVE.walk.forEach(q => { const p = PITS.find(o => o[2] === q[0]); if (p) ground.push(...pitL(p), ...pitR(p).reverse()); ground.push(q); });
  const opening = x => { x.beginPath(); ceil.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.lineTo(9500, -90); x.lineTo(9500, 834); [...ground].reverse().forEach(([a, b]) => x.lineTo(a, b)); x.closePath(); };
  const air = pathOf([...ceil, [9500, -90], [9500, 834], ...[...ground].reverse()]);
  const tile = (x, img, size, X0, X1, Y0, Y1) => { for (let i = Math.floor(X0 / size); i * size < X1; i++) for (let j = Math.floor(Y0 / size); j * size < Y1; j++) { x.save(); x.translate((i + (i & 1)) * size, (j + (j & 1)) * size); x.scale(i & 1 ? -1 : 1, j & 1 ? -1 : 1); x.drawImage(img, img.width * 0.02, img.height * 0.02, img.width * 0.96, img.height * 0.96, 0, 0, size + 0.6, size + 0.6); x.restore(); } };
  // cold, desaturated copy of the rock textures
  const cool = (img, tint) => { const c = makeCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'color'; x.fillStyle = '#39434d'; x.globalAlpha = 0.85; x.fillRect(0, 0, c.width, c.height); x.globalAlpha = 1; x.globalCompositeOperation = 'multiply'; x.fillStyle = tint; x.fillRect(0, 0, c.width, c.height); return c; };
  const back = cool(rockImg, '#6d7680'), rock = cool(rockImg, '#98a0a6');
  // hanging rock: denser where the roof is low
  const hang = [], hangs = (a, b) => { for (let x = a; x < b; x += 74 + rnd() * 92) hang.push({ x, k: ['stalactite_cluster', 'stalactite_needle', 'stalactite_cluster', 'stalactite_crystal'][(rnd() * 4) | 0], h: 0.6 + rnd() * 0.75, f: rnd() < 0.5 }); }; hangs(190, 4150 + LONGER); hangs(-1080, 170);
  const props = [
    ['rock_spire_cluster', -640, 1000, 210, 0], ['crystal_cluster', -330, 1000, 120, 1], ['rock_cluster_low', -90, 1000, 160, 1], ['rock_cluster_low', 205, 1000, 190, 0], ['wood_scaffold', 440, 1000, 235, 1], ['crystal_cluster', 700, 972, 120, 0], ['rock_cluster_low', 860, 948, 150, 1], ['ruined_pillar', 1060, 930, 238, 0], ['rock_cluster_crystal', 1420, 932, 170, 1],
    ['rock_stalagmite_group', 1830, 1030, 250, 0], ['crystal_cluster', 1935, 1032, 170, 0], ['rock_stepped_outcrop', 2080, 1032, 190, 1], ['crystal_cluster', 2360, 984, 95, 1], ['gothic_arch', 2700, 950, 400, 0], ['rock_spire_cluster', 2900, 942, 170, 1],
    ['crystal_cluster', 3130, 942, 105, 0], ['wood_scaffold', 3265, 942, 195, 0], ['rock_cluster_low', 3700, 882, 170, 0], ['crystal_cluster', 4250, 882, 125, 0], ['wood_scaffold', 4380, 884, 190, 1], ['rock_cluster_crystal', 4800, 962, 170, 1], ['ruined_pillar', 4990, 962, 250, 0], ['crystal_cluster', 5612, 902, 95, 1], ['gothic_arch', 5960, 934, 270, 0], ['rock_spire_cluster', 6130, 932, 190, 1],
    ['rock_stalagmite_group', 6540, 1012, 180, 0], ['crystal_cluster', 6620, 1012, 120, 1], ['wood_scaffold', 7110, 942, 205, 0], ['crystal_cluster', 7420, 982, 130, 0], ['rock_cluster_low', 7930, 882, 160, 0], ['rock_spire_cluster', 8260, 838, 250, 1]
  ];
  return i => {
    const X0 = i * chunkW, X1 = X0 + chunkW, near = (x, m) => x > X0 - m && x < X1 + m, mk = () => { const c = makeCanvas(chunkW * scale + 1, (bottom - top) * scale), x = c.getContext('2d'); x.scale(scale, scale); x.translate(-X0, -top); return [c, x]; };
    // back wall
    const [bc, b] = mk(); b.save(); opening(b); b.clip(); tile(b, back, 430, X0, X1, top, bottom);
    const shade = b.createLinearGradient(0, 560, 0, 1040); shade.addColorStop(0, 'rgba(3,5,9,0.80)'); shade.addColorStop(0.42, 'rgba(6,9,14,0.42)'); shade.addColorStop(1, 'rgba(3,5,9,0.72)'); b.fillStyle = shade; b.fillRect(X0 - 4, top, chunkW + 10, bottom - top);
    // contact shadow all the way round the opening
    [150, 110, 78, 50, 28].forEach(w => { opening(b); b.strokeStyle = 'rgba(2,3,6,0.24)'; b.lineWidth = w; b.lineJoin = 'round'; b.stroke(); });
    props.forEach(([k, x, y, h, f]) => { const img = dressed(k, 'bg'); if (!img) return; const w = h * img.width / img.height; if (!near(x, w + 200)) return; const st = seatRock(k, x, lineAt(CAVE.walk, x), w, h, Boolean(f)); b.save(); b.translate(st.x, st.bottom); b.scale(f ? -1 : 1, 1); b.drawImage(img, -w / 2, -h, w, h); b.restore(); });
    if (near(330, 200) && caveParts.hanging_cage) { const im = caveParts.hanging_cage, h = 150; b.drawImage(im, 330 - h * im.width / im.height / 2, 632, h * im.width / im.height, h); }
    CAVE_BRAZIERS.forEach(([x, y]) => { const im = coldBrazier(), h = 125; if (im && near(x, 100)) b.drawImage(im, x - h * im.width / im.height / 2, y - h + 8, h * im.width / im.height, h); });
    b.restore();
    if (X1 > 3650 + LONGER) { b.globalCompositeOperation = 'destination-out'; const g = b.createLinearGradient(3700 + LONGER, 0, 4180 + LONGER, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,1)'); b.fillStyle = g; b.fillRect(X0 - 4, top, chunkW + 10, bottom - top); b.globalCompositeOperation = 'source-over'; }
    PITS.forEach(p => { if (!near(p[0], 300)) return; const g = b.createLinearGradient(0, p[1] - 30, 0, p[1] + 200); g.addColorStop(0, 'rgba(2,3,6,0)'); g.addColorStop(1, 'rgba(2,3,6,1)'); b.fillStyle = g; b.fillRect(p[0] - 60, p[1] - 30, p[2] - p[0] + 120, 800); });
    // surrounding rock: textured where it meets the air, swallowed by black further in
    const [tc, t] = mk(); tile(t, rock, 360, X0, X1, top, bottom);
    const [mc, m] = mk(); m.lineJoin = 'round'; [300, 235, 175, 125, 84, 50].forEach(w => { opening(m); m.strokeStyle = 'rgba(255,255,255,0.20)'; m.lineWidth = w; m.stroke(); });
    if (X1 > 3900 + LONGER) { m.globalCompositeOperation = 'destination-out'; const g = m.createLinearGradient(3950 + LONGER, 0, 4300 + LONGER, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)'); m.fillStyle = g; m.fillRect(X0 - 4, top, chunkW + 10, bottom - top); }
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'destination-in'; t.drawImage(mc, 0, 0);
    const [fc, f] = mk(); f.fillStyle = '#05060a'; f.fillRect(X0 - 2, top, chunkW + 4, bottom - top); f.setTransform(1, 0, 0, 1, 0, 0); f.drawImage(tc, 0, 0); f.scale(scale, scale); f.translate(-X0, -top);
    f.globalCompositeOperation = 'destination-out'; opening(f); f.fill(); f.globalCompositeOperation = 'source-over';
    if (X1 > 4180 + LONGER) { f.globalCompositeOperation = 'destination-out'; const g = f.createLinearGradient(4430 + LONGER, 0, 4500 + LONGER, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); f.fillStyle = g; f.fillRect(4400 + LONGER, top, 1200, bottom - top); f.globalCompositeOperation = 'source-over'; }
    hang.forEach(o => {
      const src = caveParts[o.k]; if (!src || !near(o.x, 260)) return; const roof = lineAt(ceil, o.x), room = lineAt(CAVE.walk, o.x) - roof; if (o.seat === undefined) o.seat = seatHang(o.x, roof, clamp(room * 0.30, 62, 190) * o.h, src.width / src.height, (x, y) => !pathTest.isPointInPath(air, x, y)); if (!o.seat) return;
      const id = 'hang_' + o.k; if (!softCache[id]) { const c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(5,6,10,0.92)'); g.addColorStop(0.55, 'rgba(10,14,20,0.46)'); g.addColorStop(1, 'rgba(10,14,20,0.30)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); softCache[id] = fadeEdges(c, { t: 0.30, l: 0.12, r: 0.12 }); }
      f.save(); f.translate(o.x, o.seat.y); f.scale(o.f ? -1 : 1, 1); f.drawImage(softCache[id], -o.seat.w / 2, 0, o.seat.w, o.seat.h); f.restore();
    });
    // walkable stone
    activeRegion.platforms.filter(p => p.style === 'tunnel').forEach(p => { if (p.x < X1 + 60 && p.x + p.w > X0 - 60) { const c = makeCanvas(p.w * scale, 170 * scale), x = c.getContext('2d'); x.scale(scale, scale); x.translate(-p.x, -(p.y - 40)); layFloor(x, 'center_floor', p.x, p.y, p.x + p.w, p.y, 330, 18); const gapL = PITS.find(o => o[2] === p.x), gapR = PITS.find(o => o[0] === p.x + p.w); if (gapL) bite(x, pitR(gapL), p.x - 30); if (gapR) bite(x, pitL(gapR), p.x + p.w + 30); fadeEdges(c, { b: 0.62, r: p.x === 8095 ? 0.12 : 0, l: 0 }); f.drawImage(c, p.x, p.y - 40, p.w, 170); } });
    activeRegion.slopes.filter(s => s.style === 'tunnel').forEach(s => { if (s.x1 < X1 + 60 && s.x2 > X0 - 60) { const y0 = Math.min(s.y1, s.y2) - 50, hh = Math.abs(s.y2 - s.y1) + 200, w = s.x2 - s.x1, c = makeCanvas(w * scale, hh * scale), x = c.getContext('2d'); x.scale(scale, scale); x.translate(-s.x1, -y0); layFloor(x, 'center_floor', s.x1, s.y1, s.x2, s.y2, 330, 18);
      x.globalCompositeOperation = 'destination-in'; const g = x.createLinearGradient(0, 0, 0, 1); void g; const a = Math.atan2(s.y2 - s.y1, w), lg = x.createLinearGradient(s.x1 - Math.sin(a) * 20, s.y1 + Math.cos(a) * 20, s.x1 - Math.sin(a) * 125, s.y1 + Math.cos(a) * 125); lg.addColorStop(0, '#000'); lg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = lg; x.fillRect(s.x1, y0, w, hh); fadeEdges(c, { l: 22 / w, r: 22 / w }); f.drawImage(c, s.x1, y0, w, hh); } });
    return { x: X0, bc, fc };
  };
}
function drawTunnel(now) { // in the tunnel's own coordinates: inTunnel() in js/ways.js
  if (cameraX > TUNNEL_LEN + 400) return; const paint = f => { const keep = activeRegion; activeRegion = START_REGION; try { return f(); } finally { activeRegion = keep; } }; if (!CAVE.bake) { const made = paint(prepareCave); if (!made) return; CAVE.bake = i => paint(() => made(i)); } // stones and floors are looked up where the tunnel was written
  const h = CAVE.bottom - CAVE.top, cw = CAVE.chunkW, end = Math.ceil((TUNNEL_LEN + 300) / cw), i0 = clamp(Math.floor((cameraX - 60) / cw), CAVE.first, end), i1 = clamp(Math.floor((cameraX + viewW + 60) / cw), CAVE.first, end - 1);
  for (let i = i0; i <= i1; i++) if (!CAVE.chunks[i]) CAVE.chunks[i] = CAVE.bake(i);
  for (let i = i1 + 1; i < end && i < i1 + 4; i++) if (!CAVE.chunks[i]) { CAVE.chunks[i] = CAVE.bake(i); break; } // paint ahead, one strip a frame
  for (const k in CAVE.chunks) if (k < i0 - 3 || k > i1 + 5) delete CAVE.chunks[k];
  for (const layer of ['bc', 'fc']) { for (let i = i0; i <= i1; i++) ctx.drawImage(CAVE.chunks[i][layer], CAVE.chunks[i].x, CAVE.top, cw + 1 / CAVE.scale, h); if (layer === 'bc') drawTunnelFires(now); }
}

// ---- The cave-in -------------------------------------------------------------------------------------
function caveDust(x, y, n, spread = 60) { for (let i = 0; i < n; i++) particles.push({ kind: 'dust', x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * 40, vx: 40 + Math.random() * 160, vy: -30 + Math.random() * 90, life: 0.5 + Math.random() * 0.6, maxLife: 1.1, size: 22 + Math.random() * 34, color: '#777', floor: 1e9 }); }
function updateHollow(dt) {
  updatePassage(dt); updateBarriers(dt); let pit = false;
  eachHero(() => {
    holdInPassage(); holdUnderMouth(); if (!activeRegion.tunnel || inPassage()) return;
    keepInTunnel(); if (player.state !== 'death' && fellInPit()) { killPlayer(false, 1); pit = true; }
  });
  if (pit && player.state === 'death') return;
  updateRockfall(dt); updateAltar(dt); updateImpacts(dt); updateFill(dt);
  if (activeRegion.tunnel && !introEscaped) updateCaveIn(dt);
  holdInArea(); // js/net-areas.js
}
const fellInPit = () => player.x < CAVE_LEN && player.y > 1190;
function keepInTunnel() { // rock overhead is solid
  const roofed = c => { if (!c || c.x > 4250 + LONGER) return; const top = lineAt(CAVE.ceil, c.x) + 176; if (c.y < top && !c.onGround) { c.y = top; if (c.vy < 0) { c.vy = 60; if (c === player && Math.random() < 0.6) caveDust(c.x, top - 176, 2, 30); } } };
  roofed(player); if (!visiting()) roomEnemies.forEach(e => { if (!e.deep) roofed(e); });
  if (introEscaped) player.x = Math.max(player.x, CAVE_LEN + 30);
}
// `by` set it off: you, or in co-op your partner. Whoever is still behind lands beside them (user's rule), or the rocks would have them at once.
const CAVE_BEHIND = 200;
function startCaveIn(by) {
  Object.assign(caveIn, { on: true, x: 2560, v: 250, t: 0, drop: 0.5 }); shake = 26; AUDIO.playWorld('cave_collapse');
  if (!visiting()) { checkpointRoom = activeRegion.roomId; checkpointX = 2700; checkpointY = 940; saveCurrentProgress(); }
  showWorldToast('THE CAVE IS COMING DOWN. RUN!', 2600);
  eachHero(() => { if (by !== player && player.state !== 'death' && player.x < by.x - CAVE_BEHIND) standBeside(by.x, by.y); });
}
function sealCaveIn() {
  rescueLost(); startFill(caveIn.on ? caveIn.x : CAVE_LEN - 420); introEscaped = true; caveIn.x = CAVE_LEN - 170; caveIn.sealed = true; caveIn.on = false; caveIn.rocks.length = 0;
  if (!visiting()) { checkpointRoom = activeRegion.roomId; checkpointX = CAVE_LEN + 340; checkpointY = 820; }
  shake = 20; AUDIO.playWorld('cave_collapse', 0.92); caveDust(CAVE_LEN - 60, 640, 34, 260); saveCurrentProgress(); showWorldToast('YOU ESCAPED', 2200);
}
function updateCaveIn(dt) {
  if (!caveIn.on && !visiting()) { // a guest hears of it from the host
    const by = caveRunners().find(c => c.x > 3040);
    if (by) { tellAll({ k: 'cave', x: by.x, y: by.y, pid: by.pid || 'h' }); startCaveIn(by); }
  }
  if (!caveIn.on) return;
  const last = caveRunners().reduce((m, c) => Math.min(m, c.x), player.state === 'death' ? 1e9 : player.x), chased = last < 1e9 ? last : player.x; // the rocks keep pace with whoever is furthest back
  caveIn.t += dt; { const want = clamp(255 + (chased - caveIn.x - 300) * 0.4, 255, 440); caveIn.v += clamp(want - caveIn.v, -260 * dt, 120 * dt); } // never lets up, never unfair
  eachHero(() => { if (player.state !== 'death') { player.stamina = Math.max(player.stamina, 45); player.exhausted = false; player.sprintLocked = false; } }); // running for your life
  const stop = CAVE_LEN - 170; if (player.state !== 'death' || caveRunners().length) caveIn.x = Math.min(stop, caveIn.x + caveIn.v * dt);
  const gap = player.x - caveIn.x; shake = Math.max(shake, caveIn.x >= stop ? 0 : clamp(15 - gap * 0.018, 4, 14));
  if (caveIn.x < stop) {
    if (Math.random() < dt * 26) caveDust(caveIn.x + 30, lerp(lineAt(CAVE.ceil, caveIn.x), 900, Math.random()), 2);
    if ((caveIn.thud -= dt) <= 0) { caveIn.thud = 0.32 + Math.random() * 0.2; AUDIO.playWorld('rock_impact', 0.8 + Math.random() * 0.25); }
    if ((caveIn.drop -= dt) <= 0 && player.x < 3990 + LONGER) { caveIn.drop = 0.62 + Math.random() * 0.45; const up = heroesUp(), over = up[Math.floor(Math.random() * up.length)], x = Math.min(4020 + LONGER, over.x + 60 + Math.random() * 430); caveIn.rocks.push({ x, y: lineAt(CAVE.ceil, x) - 20, vy: 0, wait: 0.38, r: 20 + Math.random() * 18, a: Math.random() * 6, va: (Math.random() - 0.5) * 7, k: Math.random() < 0.5 ? 'rock_cluster_low' : 'boulder_cluster', hit: false }); }
  }
  for (let i = caveIn.rocks.length - 1; i >= 0; i--) {
    const r = caveIn.rocks[i];
    if (r.wait > 0) { r.wait -= dt; if (Math.random() < dt * 40) particles.push({ kind: 'chip', x: r.x + (Math.random() - 0.5) * 30, y: r.y + 24, vx: 0, vy: 40, life: 0.5, maxLife: 0.5, size: 2 + Math.random() * 3, color: '#6a6660', floor: 1e9 }); continue; }
    r.vy += 1500 * dt; r.y += r.vy * dt; r.a += r.va * dt;
    eachHero(() => { if (!r.hit && player.invuln <= 0 && player.state !== 'death' && Math.abs(r.x - player.x) < r.r + 16 && r.y > player.y - 170 && r.y < player.y) { r.hit = true; rockHitsPlayer(r, 6, 'chase'); } });
    if (player.state === 'death' && !party.watch) return; if (r.hit) { caveIn.rocks.splice(i, 1); continue; }
    const fl = caveFloor(r.x); if (r.y > Math.min(fl, 1300) - r.r * 0.5) { if (fl < 1200) { spawnDust(r.x, fl, 1, 6, 1.4); for (let j = 0; j < 7; j++) particles.push({ kind: 'chip', x: r.x, y: fl - 6, vx: (Math.random() - 0.5) * 420, vy: -100 - Math.random() * 240, life: 0.6, maxLife: 0.8, size: 3 + Math.random() * 4, color: '#4c4a49', floor: fl }); shake = Math.max(shake, 7); } caveIn.rocks.splice(i, 1); }
  }
  eachHero(() => { if (caveIn.x < stop && caveIn.x > player.x - 34 && player.state !== 'death') { caveDust(player.x, player.y - 90, 16, 140); killPlayer(true, 1); } }); const out = caveRunners(); if (!out.length) return;
  if (!visiting() && out.every(c => c.x > CAVE_LEN + 60)) { tellAll({ k: 'escaped' }); sealCaveIn(); } // out into the open, all of you
}
// The end of the chase (the user liked it better this way): you are out, and the rocks come down one after another into the end of the tunnel until it is full to the roof.
// Every rock has its place in the heap. While it falls it is drawn by itself; the moment it lies still it is painted into one picture and never drawn again, so there are never
// more on the move than the rolling front of the chase draws in every frame, and afterwards the whole heap is a single picture.
const FILL = { x0: 7960, w: 560, top: 280, h: 860, stop: 8090, kinds: ['rock_cluster_low', 'boulder_cluster', 'rock_cluster_vine', 'rock_stepped_outcrop'] };
let fillPlaces = null;
function heapPlaces() { // bottom row first, each row a little further back than the one below it: a slope of rubble that ends under the roof
  if (fillPlaces) return fillPlaces; let sd = 41; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, L = [], put = (x, y, h, row) => L.push({ x, y, h, k: FILL.kinds[(L.length * 3 + row) % 4], a: (rnd() - 0.5) * 0.9, wait: 0.05 + row * 0.19 + rnd() * 0.30, spin: (rnd() - 0.5) * 5 });
  const fl = 850, foot = 8416; let row = 0;
  for (let y = fl + 6; y > 380; y -= 60, row++) { const front = foot - Math.max(0, fl - y) * 0.28 + (rnd() - 0.5) * 26; for (let x = front - 62; x > FILL.x0 + 70; x -= 84 + rnd() * 16) if (y - 34 > lineAt(CAVE.ceil, x)) put(x + (rnd() - 0.5) * 16, y, 116 + rnd() * 50, Math.max(0, row - 2)); }
  [[8030, 950], [8070, 910], [8040, 1010]].forEach(([x, y]) => put(x, y, 130, 0)); // down the last pit
  for (let x = 8060; x < 8330; x += 58) put(x, lineAt(CAVE.ceil, x) + 34, 104 + rnd() * 26, row - 1); // the last ones wedge in under the roof
  return (fillPlaces = L);
}
// Small ready-made pictures: phones never shrink the big ones in mid-fall
function heapRock(k) { const img = dressed(k, 'pile'); return img && stamp('heap_' + k, 250, 250 * img.height / img.width, (x, w, h) => { x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); x.globalCompositeOperation = 'lighter'; x.globalAlpha = 0.5; x.drawImage(img, 0, 0, w, h); }); } // a little brighter, or nobody sees them come down
function layRock(x, q, y = q.y, a = q.a) { const img = heapRock(q.k); if (!img) return false; const w = q.h * img.width / img.height; x.save(); x.translate(q.x, y); x.rotate(a); x.drawImage(img, -w / 2, -q.h / 2, w, q.h); x.restore(); return true; }
// Nothing shows under the floor they lie on, nor above the roof they fall out of
const heapClip = x => { const a = FILL.x0 - 60, b = FILL.x0 + FILL.w + 60; x.beginPath(); for (let q = a; q <= b; q += 40) x[q === a ? 'moveTo' : 'lineTo'](q, lineAt(CAVE.ceil, q) - 6); for (let q = b; q >= a; q -= 10) x.lineTo(q, CAVE.pit(q) ? 1140 : lineAt(CAVE.walk, q) + 15); x.closePath(); x.clip(); };
const heapCanvas = () => { const c = makeCanvas(FILL.w, FILL.h), x = c.getContext('2d'); x.translate(-FILL.x0, -FILL.top); heapClip(x); return [c, x]; };
function shadeHeap(x, a = 1, how = 'source-atop') { // sunk into the dark at the back, a little brighter towards the open
  x.save(); x.globalAlpha = a; x.globalCompositeOperation = how; const g = x.createLinearGradient(FILL.x0 + 20, 0, FILL.x0 + 290, 0); g.addColorStop(0, '#05060a'); g.addColorStop(0.5, 'rgba(5,6,10,0.55)'); g.addColorStop(1, 'rgba(5,6,10,0)'); x.fillStyle = g; x.fillRect(FILL.x0 - 900, FILL.top - 200, FILL.w + 900, FILL.h + 200); x.restore();
}
function startFill(from) { const [c, x] = heapCanvas(); caveIn.fill = { t: 0, x: Math.max(FILL.stop - 700, Math.min(from, FILL.stop)), c, x2: x, left: heapPlaces().map(q => ({ ...q, t: -q.wait, from: lineAt(CAVE.ceil, q.x) - 90 })) }; }
const FILL_G = 2700;
function updateFill(dt) {
  const F = caveIn.fill; if (!F || activeRegion !== START_REGION) return; F.t += dt; F.x = Math.min(FILL.stop, F.x + 620 * dt);
  if (caveIn.sealed && F.x < FILL.stop) shake = Math.max(shake, 6);
  for (let i = 0; i < F.left.length; i++) { const q = F.left[i]; q.t += dt; if (q.t <= 0 || q.from + FILL_G / 2 * q.t * q.t < q.y) continue; // home: a thud, dust and chips, and into the picture with it
    if (!layRock(F.x2, q)) continue; F.left.splice(i--, 1); F.n = (F.n || 0) + 1; shake = Math.max(shake, 7); kickCamera(0, 1.6);
    if (F.n % (mobileGfx ? 5 : 3) === 1) AUDIO.playWorld('rock_impact', 0.76 + Math.random() * 0.3); if (F.n % 2) caveDust(q.x + 20, q.y + 20, mobileGfx ? 1 : 2, 60);
    for (let j = 0; j < (mobileGfx ? 1 : 3); j++) particles.push({ kind: 'chip', x: q.x + 30, y: q.y, vx: 40 + Math.random() * 300, vy: -60 - Math.random() * 240, life: 0.7, maxLife: 0.8, size: 2 + Math.random() * 5, color: '#4c4e52', floor: lineAt(CAVE.walk, Math.max(8330, q.x + 60)) });
  }
  if (!F.left.length && F.x >= FILL.stop) { softCache.heap = null; caveIn.fill = null; AUDIO.playWorld('rock_impact', 0.6); shake = Math.max(shake, 12); caveDust(8330, 700, mobileGfx ? 8 : 18, 240); }
}
function settledHeap() {
  if (softCache.heap) return softCache.heap; if (!FILL.kinds.every(heapRock)) return null; const [c, x] = heapCanvas(); rollingFront(x, FILL.stop, 0); heapPlaces().slice().sort((a, b) => a.wait - b.wait).forEach(q => layRock(x, q)); shadeHeap(x); return (softCache.heap = c);
}
// The wall of rock that comes after you
function rollingFront(x, X, roll) {
  const roof = lineAt(CAVE.ceil, X), fl = Math.min(1040, lineAt(CAVE.walk, X)), ks = FILL.kinds;
  for (let row = 0, y = fl + 30; y > roof - 60; y -= 58, row++) for (let j = 0; j < 3; j++) {
    const img = heapRock(ks[(row + j) % 4]); if (!img) continue; const h = 128 + ((row * 37 + j * 53) % 60), w = h * img.width / img.height, slump = (fl - y) * -0.30 + 70;
    x.save(); x.translate(X - j * 88 + slump - 60 + Math.sin(row * 2.3) * 22, y - 40 + Math.sin(roll + row + j) * 5); x.rotate((roll ? Math.sin(roll * 0.8 + row * 1.7) * 0.35 : 0) + Math.sin(row * 1.9 + j) * 0.5); x.drawImage(img, -w / 2, -h / 2, w, h); x.restore();
  }
}
function drawCaveIn(now) {
  if (!caveIn.on && !caveIn.sealed) return; const F = caveIn.fill, X = F ? F.x : caveIn.sealed ? FILL.stop : caveIn.x;
  if ((F || caveIn.sealed ? FILL.x0 + FILL.w : X) > cameraX - 300) {
    const g = ctx.createLinearGradient(X - 190, 0, X - 30, 0); g.addColorStop(0, '#05060a'); g.addColorStop(1, 'rgba(5,6,10,0)'); ctx.fillStyle = g; ctx.fillRect(Math.min(cameraX, X - 400) - 40, 300, X - 30 - Math.min(cameraX, X - 400) + 40, 1250);
    if (F) {
      rollingFront(ctx, X, F.x < FILL.stop ? now * 0.004 : 0); ctx.drawImage(F.c, FILL.x0, FILL.top, FILL.w, FILL.h);
      ctx.save(); heapClip(ctx);
      F.left.forEach(q => { if (q.t > 0) layRock(ctx, q, q.from + FILL_G / 2 * q.t * q.t, q.a + q.spin * Math.max(0, Math.sqrt(2 * (q.y - q.from) / FILL_G) - q.t)); }); ctx.restore(); shadeHeap(ctx, smoothstep(F.t / 0.9), 'source-over');
    } else if (caveIn.sealed) { const c = settledHeap(); if (c) ctx.drawImage(c, FILL.x0, FILL.top, FILL.w, FILL.h); }
    else rollingFront(ctx, X, now * 0.004);
  }
  caveIn.rocks.forEach(r => { if (r.wait > 0) return; const img = dressed(r.k, 'pile'); if (!img) return; const w = r.r * 2.9; ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.a); ctx.drawImage(img, -w / 2, -w * 0.3, w, w * img.height / img.width); ctx.restore(); });
}
// Tight framing underground, easing out as the cavern opens
function updateCaveCamera(dt) {
  const shot = cutsceneCam(); if (shot) { camZoom = shot.zoom; return; }
  const want = gameMode !== 'story' || introEscaped ? 1 : activeRegion.tunnel ? lerp(1.34, 1, smoothstep((player.x - 3850 - LONGER) / 520)) : activeRegion.tunnelCopy ? lerp(1, 1.34, smoothstep((player.x - 23700) / 1500)) : 1; camZoom = Math.abs(want - camZoom) < 0.001 ? want : lerp(camZoom, want, Math.min(1, dt * 1.7));
}


// ---- Rocks shaken loose from the open cavern's roof -----------------------------------------------------
const fallers = []; let rockTimer = 1.2;
function updateRockfall(dt) {
  const z = player.state !== 'death' && !inPassage() && activeRegion.rockfalls.find(q => player.x > q[0] && player.x < q[1] && (!q[3] || roomEnemies.some(e => e.id === q[3] && e.awake && e.hp > 0))); // q[3]: only while this one is fighting
  if (z && (rockTimer -= dt) <= 0) {
    const add = (x, wait, r, k) => { const g = groundUnder(x, 200); fallers.push({ x, y: Math.min(40, cameraY - 40), g: g ? g.y : 1650, open: !g, ledge: Boolean(z[2]), vy: 0, wait, r, a: Math.random() * 6, va: (Math.random() - 0.5) * 5, k, hit: new Set() }); };
    AUDIO.playAttack('jump_heavy_land');
    if (z[2]) { // platforms: one at the ledge you are on (or nearest), one at the next ledge along, one through a gap for show
      rockTimer = 2.3 + Math.random() * 1.3; shake = Math.max(shake, 4);
      const ledges = activeRegion.platforms.filter(q => q.oneWay && Math.abs(q.x + q.w / 2 - player.x) < 620).sort((a, b) => Math.abs(a.x + a.w / 2 - player.x) - Math.abs(b.x + b.w / 2 - player.x)), here = ledges[0], next = ledges.find(q => (q.x + q.w / 2 - player.x) * player.facing > 150);
      const on = q => q.x + 34 + Math.random() * (q.w - 68);
      if (here) add(player.onGround && player.x > here.x && player.x < here.x + here.w ? clamp(player.x + (Math.random() - 0.5) * 70, here.x + 20, here.x + here.w - 20) : on(here), 0.95, 22 + Math.random() * 8, 'rock_cluster_low');
      if (next && next !== here) add(on(next), 0.35 + Math.random() * 0.3, 22 + Math.random() * 10, 'boulder_cluster');
      for (let tries = 0; tries < 8; tries++) { const x = clamp(player.x + (Math.random() - 0.5) * 1100, z[0], z[1]); if (!groundUnder(x, 200)) { add(x, 0.2 + Math.random() * 0.8, 30 + Math.random() * 18, 'rock_stepped_outcrop'); break; } }
    } else { // open ground: one where you are heading, one behind, one ahead
      rockTimer = (z[3] ? 2.7 : 3.0) + Math.random() * 1.6; shake = Math.max(shake, 6);
      for (let i = 0; i < 3; i++) add(clamp(player.x + [player.vx * 0.55, -150 - Math.random() * 60, 170 + Math.random() * 70][i], z[0] - 30, z[1] + 30), 0.55 + i * 0.28, 27 + Math.random() * 15, ['rock_cluster_low', 'boulder_cluster', 'rock_stepped_outcrop'][i]);
    }
  }
  for (let i = fallers.length - 1; i >= 0; i--) {
    const r = fallers[i];
    if (r.wait > 0) { r.wait -= dt; if (Math.random() < dt * 45) particles.push({ kind: 'chip', x: r.x + (Math.random() - 0.5) * 46, y: Math.max(cameraY, 60) + 20, vx: 0, vy: 160, life: 1.3, maxLife: 1.3, size: 2 + Math.random() * 4, color: '#77726b', floor: r.g }); continue; }
    r.vy = Math.min(1250, r.vy + 1700 * dt); r.y += r.vy * dt; r.a += r.va * dt;
    const strikes = c => c && c.hp > 0 && !r.hit.has(c) && Math.abs(c.x - r.x) < r.r + 17 && r.y + r.r > c.y - 165 && r.y < c.y;
    let landed = false; eachHero(() => { if (!landed && strikes(player) && player.invuln <= 0 && player.state !== 'death') { landed = true; r.hit.add(player); rockHitsPlayer(r, r.ledge ? 13 : 18, r.ledge ? 'ledge' : 'open'); } });
    if (landed) { fallers.splice(i, 1); if (player.state === 'death') return; continue; }
    if (!visiting()) roomEnemies.forEach(e => { if (strikes(e)) { r.hit.add(e); if (e.title) { e.hp = Math.max(0, e.hp - 5); jolt(e, e.x < r.x ? -1 : 1, 1, e.y - 190); AUDIO.playHit('heavy', { ...hitFeel(e), how: 'mace' }); rockImpact(r, e.y - 175 * e.size, e.x < r.x ? -1 : 1, 0.8); return; } /* a champion shrugs it off */ const d = e.x < r.x ? -1 : 1; e.hp = Math.max(0, e.hp - 40); jolt(e, d, 1.8, e.y - 160); AUDIO.playHit('heavy', { ...hitFeel(e), how: 'mace' }); rockImpact(r, e.y - 130, d, 0.8); sprayBlood({ x: e.x, y: e.y - 125, dx: d, dy: -0.4 }, true, e.y); if (e.hp > 0) startAction(e, 'hurt_heavy'); e.vx = d * 380; e.vy = -240; e.onGround = false; } }); // they are not safe either
    if (r.open) { if (r.y > 1640) fallers.splice(i, 1); continue; }
    if (r.y > r.g - r.r * 0.4) {
      spawnDust(r.x, r.g, 1, 9, 1.7); spawnDust(r.x, r.g, -1, 9, 1.7); AUDIO.playWorld('rock_impact', 0.88 + Math.random() * 0.24); shake = Math.max(shake, 9);
      for (let j = 0; j < 12; j++) particles.push({ kind: 'chip', x: r.x, y: r.g - 8, vx: (Math.random() - 0.5) * 560, vy: -120 - Math.random() * 330, life: 0.8, maxLife: 0.9, size: 3 + Math.random() * 7, color: j % 2 ? '#55585c' : '#3e4146', floor: r.g });
      shatter(r.x, r.g - 12, r.r, 0, 4, r.g); fallers.splice(i, 1);
    }
  }
}
// ---- A rock landing on somebody ------------------------------------------------------------------------------
const impacts = [], debris = []; let hurtFlash = 0;
function shatter(x, y, size, dir, n, floor) {
  const ks = ['rock_cluster_low', 'boulder_cluster', 'rock_stepped_outcrop'];
  for (let i = 0; i < n; i++) debris.push({ x: x + (Math.random() - 0.5) * size, y: y + (Math.random() - 0.5) * size, vx: (Math.random() - 0.5) * 620 - dir * 160, vy: -160 - Math.random() * 420, a: Math.random() * 6, va: (Math.random() - 0.5) * 22, w: size * (0.55 + Math.random() * 0.75), k: ks[i % 3], life: 1.3, floor, hops: 0 });
}
function rockImpact(r, y, dir, power) {
  impacts.push({ x: r.x, y, t: 0, p: power, a: Math.random() * 6 }); shatter(r.x, y, r.r, dir, Math.round(9 * power), (groundUnder(r.x, y) || { y: 1700 }).y);
  for (let i = 0; i < 26 * power; i++) particles.push({ kind: 'chip', x: r.x, y, vx: (Math.random() - 0.5) * 900, vy: -520 + Math.random() * 640, life: 0.7, maxLife: 0.9, size: 2 + Math.random() * 6, color: i % 3 ? '#6b6e72' : '#a5a39c', floor: r.g || player.y });
  spawnSparks(r.x, y, dir, -0.6, 12, '#ffe2b0'); for (let i = 0; i < 9; i++) particles.push({ kind: 'dust', x: r.x, y, vx: (Math.random() - 0.5) * 420, vy: (Math.random() - 0.6) * 260, life: 0.6, maxLife: 0.9, size: 20 + Math.random() * 26, color: '#888', floor: 1e9 });
}
// Returns true when the hit kills
function rockHitsPlayer(r, dmg, where) {
  const away = where === 'chase' ? 1 : player.x < r.x ? -1 : 1, blocked = player.state === 'block', y = player.y - 140;
  player.hp = Math.max(0, player.hp - softened(blocked ? Math.ceil(dmg * 0.45) : dmg, false, BLOW.rock)); AUDIO.playHit('heavy', { how: 'mace' }); AUDIO.playWorld('rock_impact', 1.05); if (blocked) { AUDIO.playAttack('block'); wardHit(player); }
  jolt(player, away, 2.6, y); rockImpact(r, y, away, blocked ? 0.7 : 1.15); hitstop = blocked ? 0.07 : 0.13; shake = Math.max(shake, blocked ? 14 : 26); kickCamera(away * 4, 0, 0.06); hurtFlash = blocked ? 0.4 : 1;
  if (player.hp <= 0) { killPlayer(true, away); return true; }
  if (blocked) { player.vx = away * 340; return false; }
  sprayBlood({ x: player.x, y, dx: away, dy: -0.4 }, true, player.y);
  const [vx, vy, state] = { open: [440, -260, 'hurt_heavy'], ledge: [270, -230, 'hurt_light'], chase: [430, -300, 'hurt_light'] }[where]; // on platforms and in the chase you stay loose enough to jump again in mid-air
  let v = vx, up = vy; if (where === 'open') { const air = 2 * -vy / 1380; while (v > 250 && !groundUnder(player.x + away * (v * air + 60), player.y - 200)) v -= 60; } // about as hard as a champion's slam (the user found more too crazy), and not straight off a cliff
  if (where === 'chase') { caveIn.v = Math.min(caveIn.v, 200); const over = PITS.find(q => player.x > q[0] - 45 && player.x < q[2] + 10 && !player.onGround); if (over) { v = clamp((over[2] + 55 - player.x) / 0.55, 120, 430); up = -400; } else if (PITS.some(q => q[0] > player.x - 10 && q[0] - player.x < 300)) v = 170; } // flung on ahead of the collapse, but not into the next pit
  startAction(player, state); player.vx = away * v; player.vy = up; player.onGround = false; player.jumpsRemaining = Math.max(1, player.jumpsRemaining); player.invuln = Math.max(player.invuln, 0.7); return false;
}
function updateImpacts(dt) {
  hurtFlash = Math.max(0, hurtFlash - dt * 1.9);
  for (let i = impacts.length - 1; i >= 0; i--) if ((impacts[i].t += dt) > 0.6) impacts.splice(i, 1);
  for (let i = debris.length - 1; i >= 0; i--) { const d = debris[i]; d.life -= dt; if (d.life <= 0) { debris.splice(i, 1); continue; } d.vy += 1500 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.a += d.va * dt; if (d.y > d.floor - d.w * 0.2 && d.vy > 0) { d.y = d.floor - d.w * 0.2; if (d.hops++ < 2) { d.vy *= -0.36; d.vx *= 0.55; d.va *= 0.5; } else { d.vy = 0; d.vx *= 0.8; d.va = 0; } } }
}
// Phones: a rock already brightened and small, instead of shrinking the big picture twice for every piece in every frame
const ROCK_KINDS = ['rock_cluster_low', 'boulder_cluster', 'rock_stepped_outcrop'];
function litRock(k, lift) {
  const id = 'lit' + lift + k; if (stampCv[id]) return stampCv[id]; const img = dressed(k, 'pile'); if (!img) return null;
  const w = lift > 0.7 ? 192 : 80; return stamp(id, w, w * img.height / img.width, (x, a, b) => { x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, a, b); x.globalCompositeOperation = 'lighter'; x.globalAlpha = lift; x.drawImage(img, 0, 0, a, b); });
}
const splinterStamp = () => stamp('splinter', 64, 4, (x, w, h) => { const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(200,190,176,0)'); g.addColorStop(1, 'rgb(226,216,200)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
const flashStamp = () => { const W2 = viewW + 120, H2 = VIRTUAL_H + 120; return stamp('flash' + Math.round(viewW), W2 / 8, H2 / 8, x => { x.scale(0.125, 0.125); const g = x.createRadialGradient(W2 / 2, H2 / 2, VIRTUAL_H * 0.32, W2 / 2, H2 / 2, viewW * 0.62); g.addColorStop(0, noBlood ? 'rgba(10,9,14,0)' : 'rgba(150,10,8,0)'); g.addColorStop(1, noBlood ? 'rgb(6,6,9)' : 'rgb(110,8,6)'); x.fillStyle = g; x.fillRect(0, 0, W2, H2); }); };
// One thing a frame, for warmHitArt(); false once all is ready
function warmRocks() {
  if (!activeRegion.rockfalls.length && !activeRegion.tunnel) return false;
  for (const lift of [0.6, 0.75]) for (const k of ROCK_KINDS) if (!stampCv['lit' + lift + k] && caveParts[k]) { litRock(k, lift); return true; }
  if (!stampCv.splinter) { splinterStamp(); return true; } if (!stampCv['flash' + Math.round(viewW)]) { flashStamp(); return true; }
  if (!fogArt.length) { fogSprite(0); return true; } return false;
}
function drawImpacts() {
  if (mobileGfx) debris.forEach(d => { const img = litRock(d.k, 0.6); if (!img) return; ctx.save(); ctx.globalAlpha = clamp(d.life / 0.4, 0, 1); ctx.translate(d.x, d.y); ctx.rotate(d.a); const h = d.w * img.height / img.width; ctx.drawImage(img, -d.w / 2, -h / 2, d.w, h); ctx.restore(); });
  else debris.forEach(d => { const img = dressed(d.k, 'pile'); if (!img) return; ctx.save(); ctx.globalAlpha = clamp(d.life / 0.4, 0, 1); ctx.translate(d.x, d.y); ctx.rotate(d.a); const h = d.w * img.height / img.width; ctx.drawImage(img, -d.w / 2, -h / 2, d.w, h); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.6; ctx.drawImage(img, -d.w / 2, -h / 2, d.w, h); ctx.restore(); });
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  impacts.forEach(m => {
    const f = clamp(1 - m.t / 0.10, 0, 1), q = m.t / 0.6, out = 1 - Math.pow(1 - q, 3); ctx.save(); ctx.translate(m.x, m.y);
    if (f > 0) { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 105 * m.p); g.addColorStop(0, `rgba(255,240,214,${0.75 * f})`); g.addColorStop(0.35, `rgba(214,176,136,${0.32 * f})`); g.addColorStop(1, 'rgba(120,90,70,0)'); ctx.fillStyle = g; ctx.fillRect(-110 * m.p, -110 * m.p, 220 * m.p, 220 * m.p); }
    // stone splinters thrown out in an uneven spray, blurred along their path
    for (let i = 0; i < 26; i++) { const n = Math.sin(i * 91.7 + m.a * 13) * 43758.5, rr = n - Math.floor(n), n2 = Math.sin(i * 37.3 + m.a * 5) * 24634.6, r2 = n2 - Math.floor(n2), w = i * 0.2417 + rr * 0.5, r0 = (10 + out * (60 + 170 * rr)) * m.p, len = (14 + 46 * r2) * m.p * (1 - q) * (1 - q), a = (0.25 + 0.55 * r2) * (1 - q); if (len < 2) continue; ctx.save(); ctx.translate(0, 60 * q * q); ctx.rotate(w); if (mobileGfx) { ctx.globalAlpha = a; ctx.drawImage(splinterStamp(), r0, -(0.6 + rr * 1.3), len, 1.2 + rr * 2.6); ctx.restore(); continue; } const g = ctx.createLinearGradient(r0, 0, r0 + len, 0); g.addColorStop(0, 'rgba(200,190,176,0)'); g.addColorStop(1, `rgba(226,216,200,${a})`); ctx.fillStyle = g; ctx.fillRect(r0, -(0.6 + rr * 1.3), len, 1.2 + rr * 2.6); ctx.restore(); }
    ctx.restore();
  });
  ctx.globalCompositeOperation = 'source-over'; // rolling dust from the broken rock
  impacts.forEach((m, n) => { const q = m.t / 0.6; for (let i = 0; i < 4; i++) { const w = (120 + 300 * (1 - Math.pow(1 - q, 2.4))) * m.p, d = i * 1.7 + m.a; ctx.globalAlpha = 0.9 * (1 - q) * Math.min(1, m.t / 0.04); ctx.drawImage(fogSprite(i + n), m.x + Math.cos(d) * w * 0.22 - w / 2, m.y + Math.sin(d) * w * 0.14 - w * 0.25, w, w * 0.5); } });
  ctx.globalAlpha = 1;
  ctx.restore();
  if (mobileGfx && hurtFlash > 0) { ctx.globalAlpha = 0.36 * hurtFlash * hurtFlash; ctx.drawImage(flashStamp(), cameraX - 60, cameraY - 60, viewW + 120, VIRTUAL_H + 120); ctx.globalAlpha = 1; }
  else if (hurtFlash > 0) { const cx = cameraX + viewW / 2, cy = cameraY + VIRTUAL_H / 2, g = ctx.createRadialGradient(cx, cy, VIRTUAL_H * 0.32, cx, cy, viewW * 0.62); g.addColorStop(0, noBlood ? 'rgba(10,9,14,0)' : 'rgba(150,10,8,0)'); g.addColorStop(1, `rgba(${noBlood ? '6,6,9' : '110,8,6'},${0.36 * hurtFlash * hurtFlash})`); ctx.fillStyle = g; ctx.fillRect(cameraX - 60, cameraY - 60, viewW + 120, VIRTUAL_H + 120); }
}
function drawRockfall() {
  fallers.forEach(r => {
    if (!r.open) {
    const near = r.wait > 0 ? 0.18 : 0.25 + 0.75 * clamp((r.y - 40) / Math.max(1, r.g - 40), 0, 1), g = groundUnder(r.x, r.g - 20);
    ctx.save(); ctx.translate(r.x, r.g - 2); if (g) ctx.transform(1, g.slope, 0, 1, 0, 0); ctx.scale(1, 0.17); const w = r.r * (2.5 - near * 0.9), s = ctx.createRadialGradient(0, 0, 0, 0, 0, w); s.addColorStop(0, `rgba(0,0,0,${0.8 * near})`); s.addColorStop(0.6, `rgba(0,0,0,${0.45 * near})`); s.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = s; ctx.beginPath(); ctx.arc(0, 0, w, 0, 7); ctx.fill(); ctx.restore(); }
    if (r.wait > 0) return; const img = mobileGfx ? litRock(r.k, 0.75) : dressed(r.k, 'pile'); if (!img) return; const w2 = r.r * 3; ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.a); const h2 = w2 * img.height / img.width; ctx.drawImage(img, -w2 / 2, -h2 / 2, w2, h2); if (!mobileGfx) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.75; ctx.drawImage(img, -w2 / 2, -h2 / 2, w2, h2); } ctx.restore(); // lifted so it reads against the dark
    if (r.vy > 120) { const tr = ctx.createLinearGradient(0, r.y - 40 - r.vy * 0.13, 0, r.y); tr.addColorStop(0, 'rgba(150,165,178,0)'); tr.addColorStop(1, 'rgba(150,165,178,0.20)'); ctx.fillStyle = tr; ctx.beginPath(); ctx.moveTo(r.x - 4, r.y - 40 - r.vy * 0.13); ctx.lineTo(r.x + 4, r.y - 40 - r.vy * 0.13); ctx.lineTo(r.x + r.r * 0.9, r.y); ctx.lineTo(r.x - r.r * 0.9, r.y); ctx.fill(); }
  });
}

// ---- The painted waterfalls start to run ---------------------------------------------------------------------
// The painting's own brushwork is slid downward inside a soft mask (two overlapping passes, so it never visibly restarts), with fast streaks on top.
// Coordinates are pixels in a 2576 x 1449 copy of background/2-0.jpeg.
const FALLS = [
  { x: 1440, y: 366, w: 230, h: 450, slide: 74, T: 0.95, fast: 1, poly: [[1530, 377], [1640, 368], [1634, 470], [1630, 560], [1622, 600], [1624, 800], [1472, 800], [1484, 660], [1494, 540], [1512, 440]] },
  { x: 1710, y: 326, w: 40, h: 430, slide: 60, T: 1.05, fast: 0.8, poly: [[1725, 332], [1736, 332], [1735, 560], [1740, 748], [1715, 748], [1719, 560]] },
  { x: 1384, y: 926, w: 156, h: 300, slide: 56, T: 0.9, fast: 0.9, poly: [[1432, 932], [1532, 932], [1528, 1010], [1502, 1120], [1500, 1215], [1392, 1215], [1400, 1080], [1424, 1010]] }
];
let streakCv = null;
function streaks() {
  if (streakCv) return streakCv; streakCv = makeCanvas(256, 512); const x = streakCv.getContext('2d'); let sd = 77; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) { const px = rnd() * 256, py = rnd() * 512, len = 50 + rnd() * 190, w = 0.8 + rnd() * rnd() * 5, dark = rnd() < 0.3, a = dark ? 0.10 + rnd() * 0.16 : 0.10 + rnd() * 0.34; for (const oy of [0, -512]) { const g = x.createLinearGradient(0, py + oy, 0, py + oy + len), c = dark ? '14,26,36' : '222,240,250'; g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.7, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.fillRect(px, py + oy, w, len); } }
  return streakCv;
}
function drawPaintedFalls(bg, px, py, scale, now) {
  const f = bg.width / 2576, s = scale * f, t = now * 0.001;
  FALLS.forEach((o, n) => {
    const X = px + o.x * s, Y = py + o.y * s, W2 = o.w * s, H2 = o.h * s; if (X > viewW + 80 || X + W2 < -80 || Y > VIRTUAL_H + 60) return;
    if (!o.cv) {
      o.cv = makeCanvas(o.w, o.h); const small = makeCanvas(o.w / 5, o.h / 5), m = small.getContext('2d'); m.scale(0.2, 0.2); m.translate(-o.x, -o.y); m.beginPath(); o.poly.forEach(([a, b], i) => i ? m.lineTo(a, b) : m.moveTo(a, b)); m.closePath(); m.fill(); // blurred by scaling back up
      o.mask = makeCanvas(o.w, o.h); const q = o.mask.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(small, 0, 0, o.w, o.h); fadeEdges(o.mask, { b: 0.26, t: 0.09 });
    }
    const c = o.cv.getContext('2d'); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, o.w, o.h);
    for (let k = 0; k < 2; k++) { const ph = (t / o.T + k * 0.5) % 1, d = ph * o.slide; c.globalAlpha = k ? 1 - Math.abs(ph * 2 - 1) : 1; const lip = 24, up = d - o.slide; c.drawImage(bg, o.x * f, (o.y + lip) * f, o.w * f, (o.h + o.slide) * f, 0, up, o.w, o.h + o.slide); } // always samples water from below the lip, never the rock above it
    const st = streaks(); for (const [v, a, sx] of [[250, 0.9, 1], [390, 0.6, 1.7]]) { const off = (t * v * o.fast) % 512; c.globalAlpha = a; for (let y = off - 512; y < o.h; y += 512) c.drawImage(st, 0, y, 256 * sx, 512); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(o.mask, 0, 0);
    ctx.drawImage(o.cv, X, Y, W2, H2); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.26; ctx.drawImage(o.cv, X, Y, W2, H2); ctx.restore();
  });
  // spray boiling up where the big fall lands, and light running over the pool
  const bx = px + 1550 * s, by = py + 800 * s; if (bx < -300 || bx > viewW + 300) return;
  ctx.save(); for (let i = 0; i < 9; i++) { const q = (t * (0.17 + (i % 3) * 0.045) + i * 0.111) % 1, w = (150 + q * 260) * s, side = Math.sin(i * 5.1) * (55 + q * 95) * s; ctx.globalAlpha = Math.sin(q * Math.PI) * 0.62; ctx.drawImage(fogSprite(i), bx + side - w / 2, by - (q * 105 - 10) * s - w * 0.25, w, w * 0.5); }
  ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(214,236,246,0.75)'; for (let i = 0; i < 26; i++) { const q = (t * (0.75 + (i % 5) * 0.13) + i * 0.173) % 1, dir = Math.sin(i * 3.7), x = bx + (dir * 60 + dir * q * 62) * s, y = by - (Math.sin(q * Math.PI) * (26 + (i % 6) * 9) - 6) * s; ctx.globalAlpha = 0.7 * (1 - q); ctx.fillRect(x, y, 1.8, 1.8 + (i % 3)); }
  for (let i = 0; i < 7; i++) { const q = (t * 0.32 + i * 0.143) % 1, w = (26 + i % 3 * 16) * s; ctx.globalAlpha = Math.sin(q * Math.PI) * 0.34; ctx.fillRect(px + (1444 + (i * 37) % 80 - q * 14) * s - w / 2, py + (890 + q * 38) * s, w, 1.6); }
  ctx.restore();
}


// Water falling through the chasms in front of the painting: same streaks, soft sides, no hard column
function drawChasmFall(wf, now) {
  const t = now * 0.001, h = wf.yBottom - wf.yTop, cw = 200, ch = 560, c = (wf.cv || (wf.cv = makeCanvas(cw, ch))).getContext('2d'), st = streaks();
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, cw, ch); c.fillStyle = 'rgba(120,150,168,0.20)'; c.fillRect(0, 0, cw, ch);
  for (const [v, a, sx] of [[330, 0.9, 0.8], [470, 0.7, 1.3]]) { c.globalAlpha = a; for (let y = (t * v) % 512 - 512; y < ch; y += 512) c.drawImage(st, 0, y, 256 * sx, 512); }
  if (!wf.mask) { wf.mask = makeCanvas(cw, ch); const m = wf.mask.getContext('2d'); m.fillRect(0, 0, cw, ch); fadeEdges(wf.mask, { l: 0.42, r: 0.42, b: 0.42 }); }
  c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(wf.mask, 0, 0);
  ctx.save(); ctx.globalAlpha = 0.62; ctx.drawImage(wf.cv, wf.x, wf.yTop, wf.w, h);
  for (let i = 0; i < 6; i++) { const q = (t * (0.2 + (i % 3) * 0.05) + i * 0.17) % 1, w = 300 + q * 260; ctx.globalAlpha = Math.sin(q * Math.PI) * 0.5; ctx.drawImage(fogSprite(i), wf.x + wf.w / 2 + Math.sin(i * 4.3) * 90 - w / 2, wf.yBottom - 330 - q * 150, w, w * 0.45); }
  ctx.restore();
}

function drawAnimatedWaterfallAndMist(nowMs) {
  const tSec = nowMs * 0.001;
  (activeRegion.waterfalls || []).forEach(wf => {
    if (wf.x + wf.w < cameraX - 280 || wf.x > cameraX + viewW + 280) return;
    drawChasmFall(wf, nowMs);
  });
}

function getRoomFloorY(room) {
  return (room && room.height ? room.height : VIRTUAL_H) - 162;
}

function isOverFloorGap(room, x) {
  if (!room || !room.floorGaps) return false;
  return room.floorGaps.some(g => x > g.x1 + 8 && x < g.x2 - 8);
}

// Two levels can share an x: `deep` picks the slopes of the passage underneath
// and with floors above one another in there, `y` picks the first slope at or just above your feet
function getSlopeYAt(room, x, deep = inPassage(), y = player.y) {
  if (!room || !room.slopes) return null; let best = null;
  for (const s of room.slopes) {
    if (Boolean(s.deep) !== deep) continue;
    const minX = Math.min(s.x1, s.x2), maxX = Math.max(s.x1, s.x2);
    if (x >= minX && x <= maxX) {
      const t = (x - s.x1) / Math.max(1, s.x2 - s.x1);
      const q = lerp(s.y1, s.y2, clamp(t, 0, 1)); if (!deep) return q;
      if (best === null || (q >= y - 30 ? best < y - 30 || q < best : q > best)) best = q;
    }
  }
  return best;
}

function buildEnemyInstance(spec, floorY) {
  if (spec.kind) return buildCreature(spec, floorY);
  return {
    id: spec.id, deep: Boolean(spec.deep), x: spec.x, y: typeof spec.y === 'number' ? spec.y : floorY, baseY: typeof spec.y === 'number' ? spec.y : floorY, vx: 0, vy: 0, facing: -1, onGround: true,
    minX: typeof spec.minX === 'number' ? spec.minX : (spec.x - 260),
    maxX: typeof spec.maxX === 'number' ? spec.maxX : (spec.x + 260),
    hp: spec.hp, maxHp: spec.hp, state: 'idle', stateTime: 0, gaitPhase: 0,
    aiTimer: 1.0, hitApplied: false, vineTimer: 0, chillTimer: 0, exploded: false,
    buffs: { redLightning: 0, fire: 0, invisible: 0 },
    def: spec, title: spec.title || '', awake: false, size: spec.size || 1, renderScale: spec.size || 1, power: spec.power || 1, speed: spec.speed || 120, poise: 0,
    gear: { head: spec.head || 'undead_skull', helmet: spec.helmet || null, chest: spec.chest, arms: spec.arms, legs: spec.legs, sword: spec.sword || 0, shield: spec.shield || 'none', weight: spec.weight || 'medium', plain: true }
  };
}

function buildBossInstance(b) {
  if (b.kind === 'dragon') return buildDragon(b);
  if (b.kind) return Object.assign(buildCreature(b, b.y), { name: b.name, telegraphTimer: 0, gate: b.gate ? buildGate(b) : null }); // a creature behind a gate: Sangrath (js/crimson.js)
  return {
    id: b.id, def: b, x: b.x, y: b.y, baseY: b.y, minX: b.minX, maxX: b.maxX,
    vx: 0, vy: 0, facing: -1, onGround: true,
    name: b.name, hp: b.hp, maxHp: b.hp,
    state: 'idle', stateTime: 0, gaitPhase: 0, aiTimer: 1.4, hitApplied: false,
    gate: b.gate ? buildGate(b) : null,
    renderScale: b.scale || 1.35, telegraphTimer: 0, vineTimer: 0, chillTimer: 0, exploded: false,
    buffs: { redLightning: 0, fire: 0, invisible: 0 },
    gear: { shield: 'none', weight: 'heavy', ...b.gear }
  };
}
// The gate's own edge counts too: pressed against it you once stood 1 px outside the arena, and the boss froze (the user found it)
const inArenaBox = b => { const A = b.def.arena, g = b.def.gate, stop = g ? GATE_STOP - 8 : 0, x0 = g && g.x < A.x0 ? Math.min(A.x0, g.x + stop) : A.x0, x1 = g && g.x > A.x1 ? Math.max(A.x1, g.x - stop) : A.x1; return heroesUp().some(c => c.x > x0 && c.x < x1 && c.y < A.yMax); };
const inArena = b => !b.def.ambush && (b.kind !== 'dragon' || b.awake) && inArenaBox(b) && (!b.gate || b.hp <= 0 || b.gate.phase === 'fight'); // behind a gate it sleeps until you are locked in
function pickBoss() { dungeonBoss = regionBosses.find(inArena) || regionBosses.filter(b => !b.def.ambush).reduce((m, b) => (!m || Math.abs(b.x - player.x) < Math.abs(m.x - player.x) ? b : m), null); }

// =========================================================================
// ARCANE GATES: a boss with a `gate` in its region file stands behind one (fields: js/regions.js).
//   sealed -> open      the boss's art has arrived; the prompt shows
//   open -> entering    you pressed interact and are walking through (controls off, as in a cutscene)
//   entering -> fight   locked behind you; only a death ends it
//   fight -> fading     the boss fell. Its id is in the save, so the gate is never built again
// The state lives on the boss instance. enterDungeonRoom() rebuilds those, so a respawn or a loaded save always starts sealed.
// =========================================================================
const GATE_STOP = 41, GATE_TALL = 900; // how near its centre you can stand; how high it blocks
function buildGate(b) {
  const g = b.gate, y = typeof g.y === 'number' ? g.y : terrainY(g.x, b.y) ?? b.y;
  return {
    x: g.x, y, tall: g.tall || clamp(y - 40, 420, 800), dir: g.x <= (b.arena.x0 + b.arena.x1) / 2 ? 1 : -1, // dir: the way in
    phase: 'sealed', t: 0, ask: 0, share: 0, glow: 0.22, flash: 0,
    light: { x: g.x, y: y - 130, r: 330, c: '90,215,255', a: 0 }
  };
}
const gatedBosses = () => regionBosses.filter(b => b.gate);
const pastGate = (g, x) => (x - g.x) * g.dir; // above 0: on the boss's side
const besideGate = (g, y) => y > g.y - Math.min(GATE_TALL, g.tall + 160) && y < g.y + 200;
// Read by the control and cutscene code: the direction you are being walked, 0 when you are not
function gateWalk() {
  if (gameMode !== 'story') return 0;
  const b = regionBosses.find(q => q.gate && q.gate.phase === 'entering'); return b ? b.gate.dir : 0;
}
// Called after every step the player takes. Goes by which side you came from, so no speed or frame rate gets through.
function holdAtGate(fromX) {
  if (gameMode !== 'story') return;
  gatedBosses().forEach(({ gate: g }) => {
    if (g.phase === 'entering' || g.phase === 'fading' || !besideGate(g, player.y)) return;
    const inside = pastGate(g, fromX) > 0; if (inside && g.phase !== 'fight') return; // never shut in without a fight
    const stop = g.x + g.dir * (inside ? GATE_STOP : -GATE_STOP);
    if (inside ? pastGate(g, player.x) < GATE_STOP : pastGate(g, player.x) > -GATE_STOP) { player.x = stop; player.vx = 0; }
  });
}
// Nothing on the other side of a closed gate, or on the other level of a passage, can be hurt, and a gated boss only during its fight
function gateShields(e) {
  if (!sameLevel(e)) return true; // rock between you
  if (wallBetween(e, player)) return true; // a house wall (js/collision.js)
  if (e.kind === 'dragon' && !e.awake) return true; // still inside the wall
  if (e.gate && e.hp > 0 && e.gate.phase !== 'fight') return true;
  return regionBosses.some(({ gate: g }) => g && g.phase !== 'fading' && besideGate(g, player.y) && pastGate(g, player.x) * pastGate(g, e.x) < 0);
}
const gateInReach = () => (player.onGround && player.state !== 'death' ? gatedBosses().find(({ gate: g }) => g.phase === 'open' && Math.abs(player.y - g.y) < 90 && pastGate(g, player.x) <= 0 && pastGate(g, player.x) > -125) : null) || null;
function enterGate(b) {
  if (b.gate.phase !== 'open') return;
  if (visiting()) { showWorldToast('ONLY THE HOST CAN OPEN THE GATE'); return; }
  if (b.def.ambush && party.lock) { showWorldToast(LOCK_TEXT, 2000); return; } // it leads into the next area (js/net-areas.js)
  Object.assign(b.gate, { phase: 'entering', t: 0 }); player.state = 'idle'; player.stateTime = 0; player.vx = 0; player.facing = b.gate.dir;
  AUDIO.playWorld('arcane_gate'); syncGameFlow();
}
function lockGate(b) {
  const g = b.gate; Object.assign(g, { phase: b.def.ambush ? 'shut' : 'fight', t: 0, flash: 1 }); player.vx = 0;
  shake = Math.max(shake, 9); AUDIO.playAttack('block'); gateSparks(g, 18); syncGameFlow();
  if (b.def.gate.next) preloadRegion(b.def.gate.next);
  partyThroughGate(b); couchGather(true);
  if (b.def.ambush) startLedgeFall(b);
}
function gateSparks(g, n) { for (let i = 0; i < n; i++) particles.push({ kind: 'spark', x: g.x + (Math.random() - 0.5) * 50, y: g.y - 10 - Math.random() * 260, vx: (Math.random() - 0.5) * 340, vy: -60 - Math.random() * 240, life: 0.4 + Math.random() * 0.5, maxLife: 0.9, size: 1.5 + Math.random() * 2, color: Math.random() < 0.5 ? '#d8f6ff' : '#5ad7ff', floor: g.y }); }
// Runs in play and during the walk through. All easing is by elapsed time, so 20 fps looks and behaves the same as 60.
function updateGates(dt) {
  gatedBosses().forEach(b => {
    const g = b.gate; g.t += dt; g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.phase === 'sealed') {
      g.share = bossArtShare(b.def);
      if (g.share >= 1) { Object.assign(g, { phase: 'open', t: 0 }); if (Math.abs(player.x - g.x) < 1200) { g.flash = 0.7; gateSparks(g, 10); } }
      else if (Math.abs(player.x - g.x) < (b.def.gate.loadAt || 2600) && (g.ask -= dt) <= 0) { g.ask = 3; requestPacks(bossPacks(b.def), true, true); } // asks again every 3s; only a failed pack is fetched again
    } else if (g.phase === 'entering') {
      if (player.state === 'death') g.phase = 'open';
      else if (pastGate(g, player.x) >= GATE_STOP + 20) lockGate(b);
      else if (g.t > 2.5) { player.x = g.x + g.dir * (GATE_STOP + 20); lockGate(b); } // something held you up: finish the step
    } else if (g.phase === 'fight') {
      if (b.hp <= 0) { Object.assign(g, { phase: 'fading', t: 0 }); gateSparks(g, 24); }
      else if (pastGate(g, player.x) <= 0) Object.assign(b, buildBossInstance(b.def), { gate: Object.assign(g, { phase: 'open', t: 0 }) }); // moved out by a debug tool: start over
    }
    if (g.phase === 'open' && inArenaBox(b)) lockGate(b); // already in there, for example set down by a cutscene
    const want = { sealed: 0.22 + g.share * 0.12, open: 1, entering: 1.15, fight: 0.8, shut: 0.8, fading: 0 }[g.phase];
    g.glow = lerp(g.glow, want, 1 - Math.exp(-dt * (g.phase === 'fading' ? 2 : 4)));
    if (g.phase === 'fading' && g.t > 3) { b.gate = null; g.light.x = -1e6; return; }
    g.light.a = 0.62 * Math.min(1.2, g.glow + g.flash * 0.4); g.light.r = 250 + 130 * g.glow;
  });
}

// ---- Drawing. The pictures are painted once and then stamped, so a frame costs a dozen or so small images. ----
let gateArt = null;
function paintGateArt() {
  const cv = (w, h, f) => { const c = makeCanvas(w, h); f(c.getContext('2d'), w, h); return c; };
  const veil = cv(64, 256, (d, w, h) => { // soft streaks, fading towards the top and the sides; wraps from top to bottom
    for (let i = 0; i < 15; i++) { const x = 6 + (i * 23.7) % 52, a = 0.10 + (i % 4) * 0.07, y = (i * 71) % h, len = 90 + (i % 5) * 34; [y, y - h].forEach(q => { const s = d.createLinearGradient(0, q, 0, q + len); s.addColorStop(0, 'rgba(120,220,255,0)'); s.addColorStop(0.5, `rgba(170,236,255,${a})`); s.addColorStop(1, 'rgba(120,220,255,0)'); d.fillStyle = s; d.fillRect(x, q, 1.5 + (i % 3) * 2, len); }); }
    d.globalCompositeOperation = 'destination-in'; const m = d.createLinearGradient(0, 0, w, 0); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.5, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)'); d.fillStyle = m; d.fillRect(0, 0, w, h);
  });
  const beam = cv(64, 256, (d, w, h) => { // the wall of light itself
    const x = d.createLinearGradient(0, 0, w, 0); [[0, 0], [0.25, 0.07], [0.42, 0.3], [0.5, 0.62], [0.58, 0.3], [0.75, 0.07], [1, 0]].forEach(([q, a]) => x.addColorStop(q, `rgba(${90 + a * 100},${205 + a * 40},255,${a})`)); d.fillStyle = x; d.fillRect(0, 0, w, h);
    d.globalCompositeOperation = 'destination-in'; const y = d.createLinearGradient(0, 0, 0, h); y.addColorStop(0, 'rgba(0,0,0,0)'); y.addColorStop(0.55, 'rgba(0,0,0,0.45)'); y.addColorStop(0.9, '#000'); y.addColorStop(1, 'rgba(0,0,0,0.7)'); d.fillStyle = y; d.fillRect(0, 0, w, h);
  });
  const dot = cv(32, 32, d => { const r = d.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(225,248,255,0.95)'); r.addColorStop(0.3, 'rgba(110,215,255,0.5)'); r.addColorStop(1, 'rgba(60,160,255,0)'); d.fillStyle = r; d.fillRect(0, 0, 32, 32); });
  const rune = n => cv(28, 36, d => {
    d.translate(14, 18); d.lineCap = d.lineJoin = 'round';
    const path = [[[-6, 11, -6, -11], [-6, -11, 7, -3], [7, -3, -6, 4]], [[0, 12, 0, -12], [0, -4, 8, -11], [0, -4, -8, -11]], [[-7, 11, 0, -11], [0, -11, 7, 11], [-4, 2, 4, 2]], [[-7, -10, 7, 10], [7, -10, -7, 10], [0, -13, 0, -6]], [[0, -12, 8, 0], [8, 0, 0, 12], [0, 12, -8, 0], [-8, 0, 0, -12]]][n];
    [[6, 'rgba(70,180,255,0.28)'], [2.4, 'rgba(205,244,255,0.95)']].forEach(([w, c]) => { d.lineWidth = w; d.strokeStyle = c; d.beginPath(); path.forEach(([a, b, e, f]) => { d.moveTo(a, b); d.lineTo(e, f); }); d.stroke(); });
  });
  const shards = cv(190, 150, (d, w, h) => { // crystal growing out of the ground, each blade with a lit and a shaded face
    [[-44, 62, -0.42, 13], [42, 70, 0.38, 14], [-22, 104, -0.17, 17], [24, 96, 0.2, 16], [-64, 34, -0.7, 9], [62, 38, 0.66, 10], [0, 58, 0.03, 15]].forEach(([x, len, lean, r]) => {
      d.save(); d.translate(w / 2 + x, h - 12); d.rotate(lean); const face = (a, b, top, low) => { const s = d.createLinearGradient(0, -len, 0, 10); s.addColorStop(0, top); s.addColorStop(1, low); d.fillStyle = s; d.beginPath(); d.moveTo(a, 14); d.lineTo(a, -len * 0.72); d.lineTo(r * 0.1, -len); d.lineTo(b, -len * 0.6); d.lineTo(b, 14); d.closePath(); d.fill(); };
      face(-r * 0.62, r * 0.15, '#9fdcf2', '#16384e'); face(r * 0.15, r * 0.62, '#4a93b8', '#0b1c2a');
      d.strokeStyle = 'rgba(205,244,255,0.55)'; d.lineWidth = 1; d.beginPath(); d.moveTo(-r * 0.62, 6); d.lineTo(-r * 0.62, -len * 0.72); d.lineTo(r * 0.1, -len); d.lineTo(r * 0.15, -len * 0.2); d.stroke(); d.restore();
    });
    d.globalCompositeOperation = 'source-atop'; const s = d.createLinearGradient(0, h - 58, 0, h - 14); s.addColorStop(0, 'rgba(8,14,22,0)'); s.addColorStop(1, 'rgba(8,14,22,0.8)'); d.fillStyle = s; d.fillRect(0, 0, w, h);
    d.globalCompositeOperation = 'destination-out'; const e = d.createLinearGradient(0, h - 34, 0, h - 10); e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(1, '#000'); d.fillStyle = e; d.fillRect(0, h - 34, w, 34); // melts into the ground, no hard foot
  });
  const ring = cv(160, 780, (d, w, h) => { // the doorway: two fine ovals and the pale film stretched between them
    d.translate(w / 2, h / 2); d.save(); d.scale(1, 372 / 66); const film = d.createRadialGradient(0, 0, 0, 0, 0, 66); film.addColorStop(0, 'rgba(60,160,215,0.05)'); film.addColorStop(0.75, 'rgba(80,190,240,0.16)'); film.addColorStop(1, 'rgba(120,220,255,0.34)'); d.fillStyle = film; d.beginPath(); d.arc(0, 0, 66, 0, 7); d.fill(); d.restore();
    [[68, 382, 7, 0.16], [68, 382, 2, 0.8], [40, 326, 5, 0.1], [40, 326, 1.3, 0.5]].forEach(([rx, ry, lw, a]) => { d.lineWidth = lw; d.strokeStyle = `rgba(150,230,255,${a})`; d.beginPath(); d.ellipse(0, 0, rx, ry, 0, 0, 7); d.stroke(); });
  });
  return { veil, beam, dot, ring, shards, runes: [0, 1, 2, 3, 4].map(rune) };
}
const gateInView = g => g && g.x > cameraX - 260 && g.x < cameraX + viewW + 260;
// The runes keep an even distance on the long oval, measured along its edge
const GATE_RUNES = 18, GATE_EDGE = (() => { const pts = [[0, 0]]; let d = 0; for (let i = 1; i <= 240; i++) { const a = i / 240 * Math.PI * 2, b = (i - 1) / 240 * Math.PI * 2; d += Math.hypot((Math.cos(a) - Math.cos(b)) * 54, (Math.sin(a) - Math.sin(b)) * 346); pts.push([d, a]); } return pts; })();
const gateRing = (i, H) => { const w = lineAt(GATE_EDGE, ((i / GATE_RUNES) % 1 + 1) % 1 * GATE_EDGE[240][0]); return [Math.cos(w) * 54, 12 - H / 2 + Math.sin(w) * H * 0.455]; };
// See-through mist standing behind the gate from the ground to the roof, drifting upwards
function drawGateFog(g, now) {
  const t = now * 0.001, H = g.tall, n = mobileLowFx() ? 7 : 11, fade = g.phase === 'fading' ? clamp(1 - g.t / 2.4, 0, 1) : g.phase === 'sealed' ? 0.55 : 1;
  ctx.save();
  for (let i = 0; i < n; i++) {
    const q = (i / n + t * 0.018) % 1, w = 430 + (i % 3) * 90 + (1 - q) * 90, h = 230 + (i % 2) * 50, x = g.x + Math.sin(t * 0.32 + i * 2.1) * 34;
    ctx.globalAlpha = Math.sin(Math.PI * clamp(q * 0.94 + 0.06, 0, 1)) ** 0.6 * (0.62 + 0.14 * Math.sin(t * 0.6 + i)) * fade; ctx.drawImage(fogSprite(i), x - w / 2, g.y + 40 - q * (H - 40) - h * 0.72, w, h);
  }
  const s = ctx.createLinearGradient(g.x - 170, 0, g.x + 170, 0); s.addColorStop(0, 'rgba(120,200,235,0)'); s.addColorStop(0.5, `rgba(120,200,235,${0.13 * fade})`); s.addColorStop(1, 'rgba(120,200,235,0)'); ctx.globalAlpha = 1; ctx.fillStyle = s; ctx.fillRect(g.x - 170, g.y - H, 340, H + 8);
  ctx.restore();
}
// Behind the characters: the crystals it grows from
function drawGates(now) {
  regionBosses.forEach(({ gate: g }) => {
    if (!gateInView(g)) return; if (!gateArt) gateArt = paintGateArt(); drawGateFog(g, now);
    ctx.save(); ctx.globalAlpha = g.phase === 'fading' ? clamp(1 - g.t / 2.4, 0, 1) : 1; ctx.drawImage(gateArt.shards, g.x - 95, g.y - 126 + (g.phase === 'fading' ? g.t * 14 : 0), 190, 150); ctx.restore();
  });
}
// Over everything, after the darkness, so the light passes in front of whoever walks through it
function drawGateGlow(now) {
  regionBosses.forEach(({ gate: g }) => {
    if (!gateInView(g)) return; if (!gateArt) gateArt = paintGateArt();
    const t = now * 0.001, A = gateArt, k = g.glow, put = (img, x, y, w, h, a) => { if (a > 0.01) { ctx.globalAlpha = Math.min(1, a); ctx.drawImage(img, g.x + x, g.y + y, w, h); } };
    const low = 12, locked = g.phase === 'fight', wide = 1 + g.flash * 0.9 + Math.sin(t * 2.1) * 0.03;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const H = g.tall; put(A.beam, -62 * wide, -H + low, 124 * wide, H, k * 0.72 + g.flash * 0.4);
    put(A.ring, -80, low - H, 160, H, g.phase === 'sealed' ? 0.2 + g.share * 0.08 : k * (locked ? 1 : 0.8) + g.flash * 0.3);
    if (k > 0.1) { // the veil slides upward: two halves of a wrapping picture
      const H1 = H * 0.98, p = t * (locked ? 0.42 : 0.2) % 1, cut = Math.round(p * 256);
      ctx.globalAlpha = Math.min(1, k * 0.8); const w = 104 * wide, x = g.x - w / 2, top = g.y + low - H1, s = H1 / 256;
      if (cut < 256) ctx.drawImage(A.veil, 0, cut, 64, 256 - cut, x, top, w, (256 - cut) * s);
      if (cut > 0) ctx.drawImage(A.veil, 0, 0, 64, cut, x, top + (256 - cut) * s, w, cut * s);
    }
    for (let i = 0; i < GATE_RUNES; i++) { // a ring of runes; they light one after another as the art arrives
      const turn = locked ? t * 0.9 : g.phase === 'sealed' ? 0 : t * 0.35, [x, y] = gateRing(i + turn, H), lit = g.phase !== 'sealed' || i < g.share * GATE_RUNES;
      put(A.runes[i % 5], x - 12, y - 15, 24, 31, lit ? Math.max(0.42, k) * (0.72 + 0.28 * Math.sin(t * 2.4 + i * 1.7)) * (g.phase === 'fading' ? k * 2 : 1) : 0.13);
    }
    for (let i = 0; i < 14 && k > 0.4; i++) { const q = (t * (0.16 + (i % 3) * 0.05) + i * 0.29) % 1, r = 5 + (i % 3) * 2; put(A.dot, Math.sin(i * 12.9 + t * 0.8) * 46 - r, -20 - q * (H - 60) - r, r * 2, r * 2, Math.sin(q * Math.PI) * k * 0.8); }
    ctx.restore();
  });
}

const livingEnemies = (r, floorY) => (r.enemies || []).filter(s => !(s.title && defeatedBosses.has(s.id))).map(s => buildEnemyInstance(s, floorY)); // a titled creature falls once
function enterDungeonRoom(roomId, spawnX = null, forceRespawnMobs = false, spawnY = null) {
  cancelNarrative(); resetNpcs(); rearmCutsceneTriggers(); clearCreatureShots();
  setRegion(findRegion(roomId) || START_REGION);
  const world = activeRegion;
  const rfY = getRoomFloorY(world);
  groundY = rfY;
  player.x = typeof spawnX === 'number' ? spawnX : world.start.x;
  player.y = typeof spawnY === 'number' ? spawnY : world.start.y;
  resetCaveIn(); camZoom = introEscaped || !world.tunnel ? 1 : 1.34;
  cameraX = clamp(player.x - viewW * 0.5, world.camMinX || 0, Math.max(0, world.width - viewW)); cameraY = clamp(player.y - VIRTUAL_H * storySeat(player.y), 0, world.height - VIRTUAL_H);
  player.vx = 0; player.vy = 0; player.onGround = true; player.jumpsRemaining = 2;
  roomFadeAlpha = 0.55;
  if (forceRespawnMobs) leftBehind.clear();
  if (forceRespawnMobs || !roomEnemies._loaded) {
    roomEnemies = livingEnemies(world, rfY);
    roomEnemies._loaded = true;
  }
  roomEnemies.forEach((e, i) => { if (e.title && !defeatedBosses.has(e.id)) roomEnemies[i] = buildEnemyInstance(e.def, rfY); }); // back to full strength after you die
  regionBosses = world.bosses.filter(b => b.ambush || !defeatedBosses.has(b.id)).map(buildBossInstance);
  dungeonBoss = null; pickBoss(); lightList = null; // the gates' lights are new
  lastZoneName = (zoneHere(world) || world.zones.find(z => !z.deep)).name;
  showZoneToast(lastZoneName);
  couchGather(); saveCurrentProgress(); setTimeout(() => { if (gameMode === 'story') theWeb(); }, 700); // ready before the first hunt, or phones would hitch in the middle of a fight (js/hunt.js)
}

function restAtBonfire() {
  if (altar.t < 1.3) return;
  if (rivalsHere().length) { showWorldToast('YOU CANNOT REST WHILE INVADED'); return; }
  const at = altarAt(activeRegion, player.x, player.y);
  if (party.role === 'friend') { if (at) tellHost({ k: 'rest', id: at.id }); return; } // his world: he does it, and it saves for both (js/net-world.js)
  doRest(at, player.x, player.y);
}

// Into the bag and the save, without a word
const lootHeld = it => Boolean(it.after) && !defeatedBosses.has(it.after); // `after`: not before this one has fallen
function giveLoot(item) {
  lootOf(couch.cur).add(item.id);
  if (!ownedInventory) ownedInventory = makeStarterInventory();
  if (item.slot === 'key') { ownedInventory.keys = ownedInventory.keys || []; if (!ownedInventory.keys.includes(item.itemId)) ownedInventory.keys.push(item.itemId); }
  const bag = ownedInventory[{ sword: 'swords', shield: 'shields', helmet: 'helmets', chest: 'chests', arms: 'arms', legs: 'legs' }[item.slot]];
  if (bag && !bag.includes(item.itemId)) bag.push(item.itemId);
  saveCurrentProgress();
}
function collectLootItem(item) {
  if (!item || lootGone(item.id)) return;
  giveLoot(item);
  AUDIO.playWorld(item.slot === 'key' ? 'key_item' : 'loot');
  showWorldToast(`${couch.on ? `Player ${couch.cur + 1} acquired` : 'Acquired'}: ${item.label}`);
}

// What `player` himself can reach: the prompt may be about the other one
function lookAround() { if (gameMode !== 'story' || player.state === 'death') return null; updateExploration(false); return activeInteractTarget; }
function useHere() { if (couch.on) { if (!lookAround()) return; setLead(couch.cur); } triggerInteract(); }
function triggerInteract() {
  if (!activeInteractTarget || gameMode !== 'story') return;
  if (activeInteractTarget.kind === 'bonfire') { if (invading()) setPartyMenuOpen(true); else restAtBonfire(); }
  else if (activeInteractTarget.kind === 'npc') interactWithNpc(activeInteractTarget.npc);
  else if (activeInteractTarget.kind === 'loot') collectLootItem(activeInteractTarget.item);
  else if (activeInteractTarget.kind === 'gate') enterGate(activeInteractTarget.boss);
  else if (activeInteractTarget.kind === 'barrier') useBarrier(activeInteractTarget.way);
  else if (activeInteractTarget.kind === 'seal') { AUDIO.playAttack('block'); shake = Math.max(shake, 2); showWorldToast('SEALED IN STONE. SOMETHING ELSE MUST BREAK IT', 3200); }
  else if (activeInteractTarget.kind === 'sign') showWorldToast(activeInteractTarget.sign.text, 4200);
}

// =========================================================================
// Per-frame story updates and cave rendering, called in this order from tick() in main.js
// =========================================================================
const zoneHere = r => { const deep = inPassage(); return r.zones.find(z => Boolean(z.deep) === deep && player.x >= z.x0 && player.x <= z.x1 && player.y >= z.y0 && player.y <= z.y1); };
// Zone banners, interaction target and prompt
function updateExploration(banner = true) {
  const world = activeRegion;
  // Seamless zone name banner as you explore (NO loading, NO camera jump!)
  const curZone = zoneHere(world); noteArea(); // js/net-areas.js
  if (banner && curZone && curZone.name !== lastZoneName) {
    lastZoneName = curZone.name;
    showZoneToast(curZone.name, 2000);
  }

  // Interactables: Bonfires & Loot
  activeInteractTarget = null;
  const promptEl = document.getElementById('interactPrompt');
  if (player.state === 'death') { if (promptEl) promptEl.classList.remove('show'); return; } // the dead touch nothing, wherever they are watching
  const nearBf = (world.bonfires || []).find(bf => !(caveIn.on && bf.x < CAVE_LEN) && Math.hypot(player.x - bf.x, player.y - bf.y) < 110);
  if (nearBf) {
    activeInteractTarget = { kind: 'bonfire' };
    if (promptEl) { promptEl.textContent = (invading() ? '' : cap('KeyG') + ' Rest at Bonfire (Save Checkpoint, Refresh Flasks & Respawn Enemies)   |   ') + cap('KeyX') + ' Multiplayer'; promptEl.classList.add('show'); }
  } else if (world.loot) {
    const nearLoot = world.loot.find(it => !lootGone(it.id) && !lootHeld(it) && Math.hypot(player.x - it.x, player.y - it.y) < 95);
    if (nearLoot) {
      activeInteractTarget = { kind: 'loot', item: nearLoot };
      if (promptEl) { promptEl.textContent = `${cap('KeyG')} Pick Up: ${nearLoot.label}`; promptEl.classList.add('show'); }
    }
  }
  if (promptEl) promptEl.classList.toggle('shrine', Boolean(nearBf)); // phones: brings up the multiplayer button
  const npc = nearestTalkableNpc(), here = nearBf || (activeInteractTarget && activeInteractTarget.item);
  if (npc && (!here || Math.hypot(player.x - npc.x, player.y - npc.y) < Math.hypot(player.x - here.x, player.y - here.y))) {
    activeInteractTarget = { kind: 'npc', npc };
    if (promptEl) { promptEl.textContent = `${cap('KeyG')} Talk to ${npc.name}`; promptEl.classList.add('show'); }
  }
  const gated = activeInteractTarget ? null : gateInReach();
  if (gated) {
    activeInteractTarget = { kind: 'gate', boss: gated };
    if (promptEl) { promptEl.textContent = cap('KeyG') + ' Enter the Gate'; promptEl.classList.add('show'); }
  }
  const way = activeInteractTarget ? null : barrierInReach();
  if (way) { activeInteractTarget = { kind: 'barrier', way }; if (promptEl) { promptEl.textContent = cap('KeyG') + barrierPrompt(way); promptEl.classList.add('show'); } }
  const shut = activeInteractTarget ? null : sealInReach();
  if (shut) { activeInteractTarget = { kind: 'seal' }; if (promptEl) { promptEl.textContent = cap('KeyG') + ' Examine the Sealed Door'; promptEl.classList.add('show'); } }
  const sign = activeInteractTarget ? null : (world.signs || []).find(s => Math.hypot(player.x - s.x, player.y - s.y) < 80);
  if (sign) {
    activeInteractTarget = { kind: 'sign', sign };
    if (promptEl) { promptEl.textContent = cap('KeyG') + ' Read the Sign'; promptEl.classList.add('show'); }
  }
  if (!activeInteractTarget && promptEl) promptEl.classList.remove('show');
}

// A skeleton's swing against you. In co-op every game judges this for its own player.
function skeletonBlow(re) {
  if (wallBetween(re, player)) return;
  const a = ANIMS[re.state]; let bite = null; if (invading()) return;
  if (a && !re.hitApplied && ['light1', 'light2', 'light3', 'heavy'].includes(re.state) && (bite = meleeContact(re, player)) && re.stateTime <= a.dur * (a.contact + 0.20)) {
    if (player.state !== 'death' && player.invuln <= 0) {
      re.hitApplied = true;
      const volt = re.buffs.redLightning > 0, dmg = Math.round((re.state === 'heavy' ? 28 : 15) * (re.power || 1)) + (volt ? VANGUARD.volt.dmg : 0); // the Horned Vanguard's lightning (js/vanguard.js)
      if (isParrying(player) && player.facing !== re.facing) parryStun(re, player);
      else if (player.state === 'block' && player.facing !== re.facing) { spendGuard(re.state === 'heavy'); player.vx = re.facing * 120; AUDIO.playAttack('block'); bladeClash(re, player, re.state === 'heavy'); }
      else {
        player.hp = Math.max(0, player.hp - softened(dmg, false, foeSplit(re)));
        AUDIO.playHit(re.state === 'heavy' ? 'heavy' : 'light1', { redLightning: volt });
        bladeBite(re, player, bite, re.state === 'heavy');
        if (player.hp <= 0) killPlayer();
        else { startAction(player, re.state === 'heavy' ? 'hurt_heavy' : 'hurt_light'); player.vx = re.facing * (re.state === 'heavy' ? 230 : 120); shake = Math.max(shake, re.state === 'heavy' ? 8 : 4); }
      }
    }
  }
}
// A champion among them (a rig figure with a `title`): his cuts run on into a second and a third, and his heavy blow splits the ground
function brawl(re, adx, ddx) {
  const a = ANIMS[re.state]; if (!a) return;
  const next = { light1: 'light2', light2: 'light3' }[re.state];
  if (next && re.stateTime >= a.dur * 0.8) { if (adx < 215 && (re.state === 'light2' || re.hp < re.maxHp * 0.7 || Math.random() < 0.6)) { re.facing = ddx >= 0 ? 1 : -1; startAction(re, next); AUDIO.playAttack(next); re.vx = re.facing * 230; } else re.stateTime = Math.max(re.stateTime, a.dur); }
  champSlam(re);
}
// In co-op every game judges the shock for its own player, like any blow
function champSlam(re) {
  if (re.state !== 'heavy') { re.slammed = false; return; } if (re.stateTime < ANIMS.heavy.dur * ANIMS.heavy.ground) { re.slammed = false; return; } if (re.slammed) return;
  re.slammed = true; const x = re.x + re.facing * 105 * re.size; groundStrike(x, re.y, re.facing, 1.55); AUDIO.playAttack('jump_heavy_land'); if (invading()) return;
  eachHero(() => {
    if (Math.abs(player.x - x) > 190 || !player.onGround || Math.abs(player.y - re.y) > 70 || player.invuln > 0 || ['death', 'roll'].includes(player.state) || (re.struck || []).includes(player) || re.hitApplied) return;
    if (player.state === 'block') { spendGuard(true); player.vx = Math.sign(player.x - re.x) * 260; AUDIO.playAttack('block'); return; }
    player.hp = Math.max(0, player.hp - softened(Math.round(16 * re.power), false, BLOW.rock)); AUDIO.playHit('heavy'); if (player.hp <= 0) killPlayer(); else { startAction(player, 'hurt_heavy'); player.vx = Math.sign(player.x - re.x || 1) * 420; }
  });
}
// Skeletons and bandits
function updateRoomEnemies(sdt) {
  // Edge-Aware Skeleton AI (with full knockback, vertical launch physics & player hit pushback!)
  syncHard(); updateAcid(sdt); updateMobBurns(sdt);
  roomEnemies.forEach(re => {
    claimFelled(re); if (visiting()) { puppetEnemy(re, sdt); houseStep(re); return; } // the host moves them
    // Knocked through a cave mouth, in or out: once on his feet he belongs to the side he stands on, or he froze there for good
    if (re.onGround && !re.hop && !re.toss && huntsAlong(re) && !(re.kind && CREATURES[re.kind].flies) && (activeRegion.mouths || []).some(m => Math.abs(re.x - m.x) < 900 && Math.abs(re.y - m.y) < 420)) re.deep = inPassage({ x: re.x, y: re.y - 4 });
    if (!sameLevel(re) && re.onGround && !re.toss && !re.hop && !partnerOn(re.deep)) return; // the other level of a passage stands still, but whoever is in the air comes down first (it hung at cave mouths for good)
    houseStep(re);
    aimAt(re);
    re.stateTime += sdt * mobTempo(re);
    if (re.vineTimer > 0) re.vineTimer = Math.max(0, re.vineTimer - sdt);
    if (re.chillTimer > 0) re.chillTimer = Math.max(0, re.chillTimer - sdt);
    if (tossStep(re, sdt)) return; // on a blade, thrown, or flat on the floor (js/weapons.js)
    if (huntStep(re, sdt)) return; // after you, off his own ground (js/hunt.js)
    if (re.kind) { const { x, y } = re; updateCreature(re, sdt); if (CREATURES[re.kind].flies && huntsAlong(re)) keepFlierOut(re, x, y, sdt); return; }
    if (slipStep(re, sdt) || trySlip(re, sdt)) return; // rolls to your other side (js/creatures.js)
    const reFloor = mobFloor(re);
    if (re.hp <= 0) {
      if (re.state !== 'death') startAction(re, 'death');
      re.vx *= Math.pow(0.002, sdt);
      re.x = clamp(re.x + re.vx * sdt, re.minX, re.maxX); if (re.onGround) re.y = mobFloor(re);
      if (!re.onGround || re.vy < 0) {
        re.onGround = false; re.vy += 1380 * sdt; re.y += re.vy * sdt;
        if (re.y >= reFloor) { re.y = reFloor; re.vy = 0; re.onGround = true; }
      }
      return;
    }
    const ddx = quarry.x - re.x, ddy = Math.abs(quarry.y - re.y), adx = Math.abs(ddx);
    const arms = armsOf(re);
    if (re.title) re.awake = quarry.state !== 'death' && (re.awake ? adx < 1500 : adx < 640 && ddy < 260);
    if (re.def.brain && vanguardStep(re, sdt, adx, ddx)) { /* red lightning, or the impaling charge (js/vanguard.js) */ }
    else if (mobArmStep(re, sdt, adx)) { /* swinging a greatsword or a mace, or drawing a bow (js/mob-arms.js) */ }
    else if (['hurt_light', 'hurt_heavy', 'parried', 'light1', 'light2', 'light3', 'heavy'].includes(re.state)) {
      re.vx *= Math.pow(re.onGround ? 0.002 : 0.35, sdt);
      const a = ANIMS[re.state]; swingAtHeroes(re, () => skeletonBlow(re)); if (re.title) { brawl(re, adx, ddx); if (re.state !== 'heavy' && ANIMS[re.state] !== a) return; }
      if (a && re.stateTime >= a.dur && re.onGround) { re.state = 'idle'; re.stateTime = 0; re.hitApplied = false; }
    } else if (re.onGround && quarry.state !== 'death' && (arms && arms.near ? ddy < 260 && adx < 860 : ddy < 160 && adx < 680)) {
      re.facing = ddx >= 0 ? 1 : -1;
      re.aiTimer -= sdt * (re.title ? bossPace() : 1);
      if (re.vineTimer > 0) {
        re.vx = 0; re.state = 'idle';
      } else {
        const spd = (re.chillTimer > 0 ? 60 : re.speed) * hobble(re), reach = arms ? arms.reach : 135 * (re.title ? 1.15 : 1);
        const nextX = re.x + re.facing * spd * sdt;
        const atEdge = (re.facing < 0 && nextX <= re.minX) || (re.facing > 0 && nextX >= re.maxX);
        if (mobArcher(re, sdt, ddx, adx, spd)) { /* keeps his distance and shoots */ }
        else if (adx > reach && !atEdge) {
          re.state = 'walk';
          re.vx = re.facing * spd;
          re.gaitPhase = (re.gaitPhase + (spd * sdt) / 121.43) % 1;
        } else if (adx <= reach && re.aiTimer <= 0) {
          re.vx = 0;
          const useHeavy = !spamsLight(re) && Math.random() < (re.title ? 0.45 : 0.36);
          if (arms && !(useHeavy && Math.random() < (re.def.slam || 0))) mobAttack(re, useHeavy); else { startAction(re, useHeavy ? 'heavy' : 'light1'); AUDIO.playAttack(useHeavy ? 'heavy' : 'light1'); }
          re.aiTimer = arms ? (re.def.rest || arms.rest) + Math.random() * 0.9 : re.title ? (re.hp < re.maxHp / 2 ? 0.7 : 1.1) + Math.random() * 0.5 : 1.65 + Math.random() * 0.9;
        } else {
          re.vx *= Math.pow(0.002, sdt);
          re.state = 'idle';
        }
      }
    } else {
      re.vx *= Math.pow(0.002, sdt);
      re.state = 'idle';
    }
    re.x = clamp(re.x + re.vx * sdt, re.minX, re.maxX);
    if (!re.onGround || re.vy < 0) {
      re.onGround = false; re.vy += 1380 * sdt; re.y += re.vy * sdt;
      if (re.y >= reFloor) { re.y = reFloor; re.vy = 0; re.onGround = true; }
    } else {
      re.y = reFloor;
    }
  });
}

function bossBlow() {
  const a = ANIMS[dungeonBoss.state]; let bite = null;
  if ((dungeonBoss.state === 'heavy' || dungeonBoss.state === 'light1') && !dungeonBoss.hitApplied && (bite = meleeContact(dungeonBoss, player)) && dungeonBoss.stateTime <= a.dur * (a.contact + 0.24) && player.state !== 'death' && player.invuln <= 0) {
    dungeonBoss.hitApplied = true;
    const dmg = dungeonBoss.state === 'heavy' ? 42 : 22;
    if (isParrying(player) && player.facing !== dungeonBoss.facing) parryStun(dungeonBoss, player);
    else if (player.state === 'block' && player.facing !== dungeonBoss.facing) { spendGuard(true); player.vx = dungeonBoss.facing * 170; AUDIO.playAttack('block'); bladeClash(dungeonBoss, player, true); }
    else {
      player.hp = Math.max(0, player.hp - softened(dmg, false, foeSplit(dungeonBoss)));
      AUDIO.playHit('heavy');
      bladeBite(dungeonBoss, player, bite, true);
      if (player.hp <= 0) killPlayer();
      else { startAction(player, 'hurt_heavy'); player.vx = dungeonBoss.facing * (dungeonBoss.state === 'heavy' ? 290 : 165); shake = Math.max(shake, 11); }
    }
  }
}
// Bosses: knockback physics and weighty poise
function updateBoss(sdt) {
  if (regionBosses.length > 1) pickBoss();
  const bossWrap = document.getElementById('bossBarWrap');
  const wyrm = theWyrm(); if (wyrm) { updateWyrm(wyrm, sdt); const on = wyrm.awake && wyrm.hp > 0 && !scene; bossWrap.classList.toggle('show', on); bossWrap.classList.add('high'); if (on) { document.getElementById('bossNameLabel').textContent = wyrm.name; document.getElementById('bossBarFill').style.width = `${clamp(wyrm.hp / wyrm.maxHp * 100, 0, 100)}%`; } return; }
  bossWrap.classList.remove('high');
  const inSanctum = Boolean(dungeonBoss) && inArena(dungeonBoss);
  if (dungeonBoss && inSanctum && visiting()) { // the host moves him
    puppetEnemy(dungeonBoss, sdt); if (dungeonBoss.telegraphTimer > 0) dungeonBoss.telegraphTimer -= sdt; const on = dungeonBoss.hp > 0; bossWrap.classList.toggle('show', on);
    if (on) { document.getElementById('bossNameLabel').textContent = dungeonBoss.name; document.getElementById('bossBarFill').style.width = `${clamp((dungeonBoss.hp / dungeonBoss.maxHp) * 100, 0, 100)}%`; }
  } else if (dungeonBoss && inSanctum && dungeonBoss.kind) { // Sangrath: moved like any other creature
    const b = dungeonBoss; aimAt(b); b.stateTime += sdt; for (const k of ['vineTimer', 'chillTimer']) if (b[k] > 0) b[k] = Math.max(0, b[k] - sdt); updateCreature(b, sdt);
    const on = b.hp > 0; bossWrap.classList.toggle('show', on); if (on) { document.getElementById('bossNameLabel').textContent = b.name; document.getElementById('bossBarFill').style.width = `${clamp((b.hp / b.maxHp) * 100, 0, 100)}%`; }
  } else if (dungeonBoss && inSanctum) {
    aimAt(dungeonBoss); dungeonBoss.stateTime += sdt;
    const bFloor = typeof dungeonBoss.baseY === 'number' ? dungeonBoss.baseY : groundY;
    if (dungeonBoss.hp <= 0) {
      if (dungeonBoss.state !== 'death') startAction(dungeonBoss, 'death');
      dungeonBoss.vx *= Math.pow(0.002, sdt);
      dungeonBoss.x = clamp(dungeonBoss.x + dungeonBoss.vx * sdt, dungeonBoss.minX, dungeonBoss.maxX);
      bossWrap.classList.remove('show');
    } else {
      bossWrap.classList.add('show');
      document.getElementById('bossNameLabel').textContent = dungeonBoss.name;
      document.getElementById('bossBarFill').style.width = `${clamp((dungeonBoss.hp / dungeonBoss.maxHp) * 100, 0, 100)}%`;
      const bdx = quarry.x - dungeonBoss.x, badx = Math.abs(bdx);
      if (dungeonBoss.telegraphTimer > 0) {
        dungeonBoss.vx *= Math.pow(0.002, sdt);
        dungeonBoss.telegraphTimer -= sdt;
        dungeonBoss.state = 'hurt_heavy';
        if (dungeonBoss.telegraphTimer <= 0) { startAction(dungeonBoss, 'heavy'); AUDIO.playAttack('heavy'); shake = Math.max(shake, 14); }
      } else if (['heavy', 'light1', 'hurt_light', 'hurt_heavy', 'parried'].includes(dungeonBoss.state)) {
        dungeonBoss.vx *= Math.pow(dungeonBoss.onGround ? 0.002 : 0.35, sdt);
        const a = ANIMS[dungeonBoss.state]; swingAtHeroes(dungeonBoss, bossBlow);
        if (a && dungeonBoss.stateTime >= a.dur && dungeonBoss.onGround) { dungeonBoss.state = 'idle'; dungeonBoss.stateTime = 0; dungeonBoss.hitApplied = false; }
      } else if (dungeonBoss.onGround && quarry.state !== 'death') {
        dungeonBoss.facing = bdx >= 0 ? 1 : -1;
        dungeonBoss.aiTimer -= sdt * bossPace();
        if (badx > 180) {
          dungeonBoss.state = 'walk';
          dungeonBoss.vx = dungeonBoss.facing * 145 * hobble(dungeonBoss);
          dungeonBoss.gaitPhase = (dungeonBoss.gaitPhase + (145 * sdt) / 121.43) % 1;
        } else if (dungeonBoss.aiTimer <= 0) { dungeonBoss.vx = 0; dungeonBoss.telegraphTimer = 0.65; dungeonBoss.aiTimer = 2.1; }
        else { dungeonBoss.vx *= Math.pow(0.002, sdt); dungeonBoss.state = 'idle'; }
      }
      dungeonBoss.x = clamp(dungeonBoss.x + dungeonBoss.vx * sdt, dungeonBoss.minX, dungeonBoss.maxX);
      if (!dungeonBoss.onGround || dungeonBoss.vy < 0) {
        dungeonBoss.onGround = false; dungeonBoss.vy += 1380 * sdt; dungeonBoss.y += dungeonBoss.vy * sdt;
        if (dungeonBoss.y >= bFloor) { dungeonBoss.y = bFloor; dungeonBoss.vy = 0; dungeonBoss.onGround = true; }
      } else {
        dungeonBoss.y = bFloor;
      }
    }
  } else {
    const big = titledFight(); bossWrap.classList.toggle('show', Boolean(big));
    if (big) { document.getElementById('bossNameLabel').textContent = big.title; document.getElementById('bossBarFill').style.width = `${clamp(big.hp / big.maxHp * 100, 0, 100)}%`; }
  }
}

const paintedGround = q => q.style === 'tunnel' || q.style.startsWith('passage') || q.style.startsWith('forest'); // drawn by drawTunnel(), drawPassage() and drawForestBack()
// Everything behind the player
function renderStoryWorld(now, maxCam, maxCamY, simDt) {
  const world = activeRegion;
  ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, viewW, VIRTUAL_H);
  // Far parallax painting (background/2-0.jpeg) with muted atmospheric contrast
  const painting = arenaLayers[world.backdrop];
  if (painting) {
    const bgScale = Math.max((viewW * 1.25) / painting.width, (VIRTUAL_H * 1.15) / painting.height);
    const bw = painting.width * bgScale;
    const bh = painting.height * bgScale;
    const px = maxCam > 0 ? -clamp((cameraX - CAVE_LEN) / Math.max(1, maxCam - CAVE_LEN), 0, 1) * Math.max(0, bw - viewW) : -(bw - viewW) * 0.5;
    const py = maxCamY > 0 ? -Math.min(1, cameraY / maxCamY) * Math.max(0, bh - VIRTUAL_H) : -(bh - VIRTUAL_H) * 0.5;
    ctx.drawImage(painting, px, py, bw, bh);
    if (world.paintedFalls && cameraX + viewW > CAVE_LEN - 700) drawPaintedFalls(painting, px, py, bgScale, now);
    if (world.backdrop === 'caveBg') paintedFires(CAVE_PAINTED, painting, px, py, bgScale, bgScale, 0, now);
    // Dark atmospheric haze so background recedes and playable floor/characters pop (Hollow Knight / hand-drawn Soulslike look)
    ctx.fillStyle = world.haze || 'rgba(6, 9, 16, 0.48)';
    ctx.fillRect(-60, -60, viewW + 120, VIRTUAL_H + 120); // past the edges: the picture shakes
  }

  drawForestFar();

  ctx.save(); ctx.translate(-cameraX, -cameraY);

  // PASS A: Animated Waterfall + Drifting Chasm Fog (behind arches & bridges)
  drawAnimatedWaterfallAndMist(now);
  const fogT = now * 0.00035;
  (world.fogBands || []).forEach((fb, idx) => {
    if (fb.x + fb.w < cameraX - 200 || fb.x > cameraX + viewW + 200) return;
    const drift = Math.sin(fogT + idx * 1.7) * 55;
    const fg = ctx.createRadialGradient(
      fb.x + fb.w * 0.5 + drift, fb.y + fb.h * 0.5, fb.w * 0.08,
      fb.x + fb.w * 0.5 + drift, fb.y + fb.h * 0.5, Math.max(fb.w, fb.h) * 0.58
    );
    fg.addColorStop(0, fb.color);
    fg.addColorStop(1, 'rgba(5, 6, 10, 0)');
    ctx.fillStyle = fg;
    { const cx = fb.x + fb.w * 0.5 + drift, cy = fb.y + fb.h * 0.5, R0 = Math.max(fb.w, fb.h) * 0.58; ctx.save(); ctx.translate(0, cy); ctx.scale(1, Math.min(1, (fb.h * 0.62) / R0)); ctx.translate(0, -cy); ctx.beginPath(); ctx.arc(cx, cy, R0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } // soft all round, no straight edge
  });

  // PASS B: Background Arches, Pillars, Braziers & Grounded Boulders (strict native aspect ratio!)
  if (arenaLayers.caveReady) {
    (world.props || []).filter(p => p.layer === 'far' || p.layer === 'bg').forEach(p => {
      if (p.x < cameraX - 520 || p.x > cameraX + viewW + 520) return;
      drawDressed(p, now);
    });
  }

  drawGraveBack(now); drawForestBack(now);

  // PASS C: Solid Fade-to-Black Underground Mass + Natural Tapered Rock Cliff Edges
  // (Mixes boulder_cluster + base_rubble_mound + debris_boulders + under_bridge_arch — NEVER straight down!)
  if (arenaLayers.caveReady) {
    (world.platforms || []).forEach(pl => {
if (!pl.solid || !pl.fillH || paintedGround(pl)) return;
      if (pl.x + pl.w < cameraX - 360 || pl.x > cameraX + viewW + 360) return;

      const coreX = pl.x;
      const coreW = pl.w;
      const coreY = pl.y + 18;

      // 1) Pure black underground mass with horizontal fade-to-transparent near cliff edges
      //    (ONLY the black fades near the edge — the floor & cliff end caps stay 100% crisp!)
      const fadeW = 145;
      const solidStart = pl.edgeL ? (coreX + fadeW) : coreX;
      const solidEnd   = pl.edgeR ? (coreX + coreW - fadeW) : (coreX + coreW);
      if (solidEnd > solidStart) {
        ctx.fillStyle = '#05060a';
        ctx.fillRect(solidStart, coreY, solidEnd - solidStart, pl.fillH + 220);
      }
      if (pl.edgeL) {
        const egL = ctx.createLinearGradient(coreX, 0, coreX + fadeW, 0);
        egL.addColorStop(0.0, 'rgba(5, 6, 10, 0.0)');
        egL.addColorStop(0.45, 'rgba(5, 6, 10, 0.55)');
        egL.addColorStop(1.0, 'rgba(5, 6, 10, 1.0)');
        ctx.fillStyle = egL;
        ctx.fillRect(coreX, coreY, fadeW, pl.fillH + 220);
      }
      if (pl.edgeR) {
        const egR = ctx.createLinearGradient(coreX + coreW - fadeW, 0, coreX + coreW, 0);
        egR.addColorStop(0.0, 'rgba(5, 6, 10, 1.0)');
        egR.addColorStop(0.55, 'rgba(5, 6, 10, 0.55)');
        egR.addColorStop(1.0, 'rgba(5, 6, 10, 0.0)');
        ctx.fillStyle = egR;
        ctx.fillRect(coreX + coreW - fadeW, coreY, fadeW, pl.fillH + 220);
      }
    });
  }

  // PASS E: Solid black underground fill beneath slopes (always behind flat floors & feathered slopes)
  (world.slopes || []).forEach(sl => {
    if (paintedGround(sl)) return;
    const sx = Math.min(sl.x1, sl.x2);
    const sw = Math.abs(sl.x2 - sl.x1);
    if (sx + sw < cameraX - 320 || sx > cameraX + viewW + 320) return;
    const bottomY = world.height + 200;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sl.x1 - 30, sl.y1 + 14);
    ctx.lineTo(sl.x2 + 30, sl.y2 + 14);
    ctx.lineTo(sl.x2 + 30, bottomY);
    ctx.lineTo(sl.x1 - 30, bottomY);
    ctx.closePath();
    ctx.fillStyle = '#05060a';
    ctx.fill();
    ctx.restore();
  });

  { const T = tunnelHere(); if (T) inTunnel(T, () => drawTunnel(now)); } drawMouthBack();
  drawCaveIn(now);
  drawPassage(); drawCaveLips(); drawCrimson(now);

  // PASS F: Walkable Rock Floors (feathered slope joints + tapered end caps) & Jumping Platforms
  (world.platforms || []).forEach((pl, pIdx) => {
    if (pl.x + pl.w < cameraX - 360 || pl.x > cameraX + viewW + 360) return;
    if (!arenaLayers.caveReady) { ctx.fillStyle = '#33303a'; ctx.fillRect(pl.x, pl.y, pl.w, 22); return; }

    if (paintedGround(pl) || (pl.deep && pl.oneWay && passageShow <= 0)) return; // ledges inside a cave show only from inside
    if (pl.solid) {
      const isVine = pl.style === 'vine_slab';
      const isFlag = pl.style === 'flagstone_slab';
      const mainRim = isFlag
        ? (caveParts.floor_flagstone_slab || caveParts.under_bridge_arch)
        : (caveParts.floor_vine_slab || caveParts.under_bridge_arch);

      const capLImg = pl.edgeL
        ? (isFlag ? caveParts.cap_flagstone_r : caveParts.cap_vine_l)
        : null;
      const capLFlip = Boolean(pl.edgeL && isFlag);
      const capRImg = pl.edgeR
        ? (isFlag ? caveParts.cap_flagstone_r : caveParts.cap_vine_r)
        : null;

      const topOff = isVine ? 32 : 28;
      const capYOff = isVine ? (topOff - 8) : topOff;
      const capW = 290; // same scale as the floor stones
      const runStart = capLImg ? (pl.x + Math.round(capW * 0.52)) : (pl.x - 24);
      const runEnd   = capRImg ? (pl.x + pl.w - Math.round(capW * 0.52)) : (pl.x + pl.w + 24);

      // 2) Feathered flat floor strip (no hard vertical clip lines where it meets slopes!)
      if (mainRim && runEnd > runStart) {
        const cachedFlat = getFeatheredFlatFloorCanvas(pl, pIdx, mainRim, topOff, runStart, runEnd, isFlag);
        if (cachedFlat) ctx.drawImage(cachedFlat.canvas, cachedFlat.x, cachedFlat.y);
      }

      // 3) Smooth black fade under the middle floor run (stops before cliff end caps so caps stay 100% crisp!)
      const fadeL = capLImg ? (pl.x + capW * 0.65) : (pl.x - 16);
      const fadeR = capRImg ? (pl.x + pl.w - capW * 0.65) : (pl.x + pl.w + 16);
      if (fadeR > fadeL) {
        const fg = ctx.createLinearGradient(0, pl.y + 30, 0, pl.y + 128);
        fg.addColorStop(0.0, 'rgba(5, 6, 10, 0.0)');
        [[0.2, 0.14], [0.4, 0.42], [0.6, 0.73], [0.8, 0.93]].forEach(([u, a]) => fg.addColorStop(u, `rgba(5, 6, 10, ${a})`)); // eased: no band where it begins or ends
        const under = world.passage && !pl.deep && pl.x < world.passage.mouth && pl.x + pl.w > world.passage.x0 ? passageShow : 0;
        fg.addColorStop(1.0, `rgba(5, 6, 10, ${1 - under})`); // over an open passage it melts into the rock below instead of stopping at a line
        ctx.fillStyle = fg;
        const soft = pl.deep ? 160 : 0; // the lip of a passage: its shadow comes in gradually from the slope
        for (let i = 0; i < soft; i += 8) { ctx.globalAlpha = smoothstep((i + 4) / soft); ctx.fillRect(fadeL + i, pl.y + 30, 8, 137); }
        ctx.globalAlpha = 1;
        ctx.fillRect(fadeL + soft, pl.y + 30, fadeR - fadeL - soft, 137);
      }

      // 4) Crisp tapered cliff end caps (native aspect ratio, flush top alignment)
      if (capLImg) {
        const capH = Math.round(capW * (capLImg.height / Math.max(1, capLImg.width)));
        drawCaveSprite(softCap(isFlag ? 'cap_flagstone_r' : 'cap_vine_l', capLFlip), pl.x - 18, pl.y - capYOff, capW, capH, capLFlip, false, 1);
      }
      if (capRImg) {
        const capH = Math.round(capW * (capRImg.height / Math.max(1, capRImg.width)));
        drawCaveSprite(softCap(isFlag ? 'cap_flagstone_r' : 'cap_vine_r', true), pl.x + pl.w - capW + 18, pl.y - capYOff, capW, capH, false, false, 1);
      }
    } else if (pl.style === 'grey_ledge' && caveParts.ledge_grey_float) {
      const gImg = caveParts.ledge_grey_float;
      const dw = pl.w + 22;
      const dh = Math.round(dw * (gImg.height / Math.max(1, gImg.width)));
      ctx.drawImage(gImg, pl.x - 11, pl.y - Math.round(dh * 0.34), dw, dh);
    } else if (pl.style === 'flesh_ledge' && caveParts.c_ledge_1) {
      const rib = pl.x % 3 === 1 && caveParts.c_ledge_2, img = rib || caveParts.c_ledge_1, dw = pl.w + (rib ? 34 : 24), dh = dw * img.height / img.width;
      ctx.drawImage(img, pl.x + pl.w / 2 - dw / 2, pl.y - dh * (rib ? 0.17 : 0.11), dw, dh);
    } else if (pl.style === 'crystal_ledge' && caveParts.cap_under_crystal) {
      const lImg = caveParts.cap_under_crystal;
      const dw = pl.w + 24;
      const dh = Math.round(dw * (lImg.height / Math.max(1, lImg.width)));
      ctx.drawImage(lImg, pl.x - 12, pl.y - Math.round(dh * 0.14), dw, dh);
    } else if (pl.style === 'stalact_ledge' && (caveParts.cap_under_stalact || caveParts.cap_under_crystal)) {
      const lImg = caveParts.cap_under_stalact || caveParts.cap_under_crystal;
      const dw = pl.w + 24;
      const dh = Math.round(dw * (lImg.height / Math.max(1, lImg.width)));
      ctx.drawImage(lImg, pl.x - 12, pl.y - Math.round(dh * 0.14), dw, dh);
    } else if (caveParts.floating_ledge) {
      const fl = caveParts.floating_ledge;
      const dw = pl.w + 20;
      const dh = Math.round(dw * (fl.height / Math.max(1, fl.width)));
      ctx.drawImage(fl, pl.x - 10, pl.y - Math.round(dh * 0.27), dw, dh);
    }
  });

  // PASS F2: Feathered Slopes + Subtle Joint Mist (blends seamlessly into flat floors with ZERO hard vertical lines!)
  if (arenaLayers.caveReady) {
    (world.slopes || []).forEach((sl, sIdx) => {
      if (paintedGround(sl)) return;
      const sx = Math.min(sl.x1, sl.x2);
      const sw = Math.abs(sl.x2 - sl.x1);
      if (sx + sw < cameraX - 320 || sx > cameraX + viewW + 320) return;
      const cachedSlope = getFeatheredSlopeCanvas(sl, sIdx);
      if (cachedSlope) ctx.drawImage(cachedSlope.canvas, cachedSlope.ox, cachedSlope.oy);
      // Soft atmospheric mist wisps hugging both slope joints
      [[sl.x1, sl.y1], [sl.x2, sl.y2]].forEach(([jx, jy]) => {
        const jg = ctx.createRadialGradient(jx, jy + 18, 6, jx, jy + 18, 72);
        jg.addColorStop(0.0, 'rgba(135, 175, 205, 0.14)');
        jg.addColorStop(0.55, 'rgba(18, 24, 34, 0.12)');
        jg.addColorStop(1.0, 'rgba(5, 6, 10, 0)');
        ctx.fillStyle = jg;
        ctx.beginPath();
        ctx.arc(jx, jy + 18, 72, 0, Math.PI * 2);
        ctx.fill();
      });
    });
  }

  drawPassageCover(); drawBarriers(now);

  // PASS G: Continuous Organic Cave Ceiling Overhang (using under_bridge_arch + stalactites fading to black!)
  if (arenaLayers.caveReady && !world.openTop) {
    const archImg = caveParts.under_bridge_arch;
    if (archImg) {
      const segW = 420;
      const segH = Math.round(segW * (archImg.height / Math.max(1, archImg.width)));
      let ci = 0;
      for (let cx = CAVE_LEN + 130; cx < world.width + 60; cx += segW - 55, ci++) {
        if (cx + segW < cameraX - 240 || cx > cameraX + viewW + 240) continue;
        drawCaveSprite(archImg, cx, -18, segW, segH, (ci % 2) === 1, false, 1);
      }
      // Small crisp black fade along the very top of the ceiling
      const ceilGrad = ctx.createLinearGradient(0, 0, 0, 118);
      ceilGrad.addColorStop(0.0, 'rgba(5, 6, 10, 1.0)');
      ceilGrad.addColorStop(0.38, 'rgba(5, 6, 10, 0.82)');
      ceilGrad.addColorStop(0.75, 'rgba(5, 6, 10, 0.32)');
      ceilGrad.addColorStop(1.0, 'rgba(5, 6, 10, 0)');
      ctx.fillStyle = ceilGrad;
      if (cameraX + viewW > CAVE_LEN) ctx.fillRect(Math.max(cameraX - 40, CAVE_LEN + 130), 0, viewW + 80, 118);
      // Subtle drifting mist/fog along the cave ceiling
      const cFogSec = now * 0.001;
      for (let ci2 = 0; ci2 < 12; ci2++) {
        const cCycle = (cFogSec * (0.09 + (ci2 % 4) * 0.02) + ci2 * 0.41) % 1;
        const cfx = cameraX + ((ci2 * 230 + cFogSec * 22) % (viewW + 320)) - 160;
        const cfy = 42 + cCycle * 95;
        const cfr = 95 + (ci2 % 3) * 34;
        const cfa = cfx > CAVE_LEN + 400 ? Math.sin(cCycle * Math.PI) * 0.10 : 0;
        const cfg = ctx.createRadialGradient(cfx, cfy, cfr * 0.1, cfx, cfy, cfr);
        cfg.addColorStop(0.0, `rgba(155, 195, 225, ${cfa.toFixed(3)})`);
        cfg.addColorStop(1.0, 'rgba(90, 130, 165, 0)');
        ctx.fillStyle = cfg;
        ctx.beginPath();
        ctx.arc(cfx, cfy, cfr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    (world.ceilingStalactites || []).forEach(st => {
      if (st.x < cameraX - 480 || st.x > cameraX + viewW + 480) return;
      drawCaveProp(st, 0.94);
    });
  }

  // PASS H: Bonfire Shrines (multiple checkpoints across the interconnected world)
  (world.bonfires || []).forEach(bf => {
    if (bf.x < cameraX - 240 || bf.x > cameraX + viewW + 240) return;
    if (bf.fire) { drawCampfire(bf, now); return; }
    if (arenaLayers.caveReady && caveParts.bonfire_shrine) {
      const bfImg = coldShrine();
      const bfH = bf.h || 186;
      const bfW = Math.round(bfH * (bfImg.width / Math.max(1, bfImg.height)));
      ctx.drawImage(bfImg, bf.x - bfW * 0.5, bf.y - bfH + 16, bfW, bfH);
    }
    const glowR = 64 + Math.sin(now * 0.012) * 8;
    const g = ctx.createRadialGradient(bf.x, bf.y - 64, 4, bf.x, bf.y - 64, glowR);
    g.addColorStop(0, 'rgba(255, 200, 95, 0.78)'); g.addColorStop(1, 'rgba(255, 110, 20, 0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bf.x, bf.y - 64, glowR, 0, Math.PI * 2); ctx.fill();
    if (arenaLayers.caveReady && caveParts.bonfire_shrine) { const h = bf.h || 186, w = Math.round(h * caveParts.bonfire_shrine.width / Math.max(1, caveParts.bonfire_shrine.height)); shrineFlames(bf, bf.x - w * 0.5, bf.y - h + 16, w, now); }
  });

  // PASS I: Glowing Loot Pickups
  (world.loot || []).forEach(it => {
    if (lootGoneForAll(it.id) || lootHeld(it)) return;
    if (it.x < cameraX - 160 || it.x > cameraX + viewW + 160) return;
    if (it.slot === 'key') { if (!(dungeonBoss && dungeonBoss.id === it.after && dungeonBoss.stateTime < 4.4)) drawKeyLoot(it, now); return; }
    const pulse = 16 + Math.sin(now * 0.008) * 4;
    const lg = ctx.createRadialGradient(it.x, it.y - 28, 2, it.x, it.y - 28, pulse * 1.8);
    lg.addColorStop(0, '#fff3bf'); lg.addColorStop(0.5, 'rgba(255, 209, 102, 0.75)'); lg.addColorStop(1, 'rgba(255, 209, 102, 0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(it.x, it.y - 28, pulse * 1.8, 0, Math.PI * 2); ctx.fill();
  });

  drawLostCinder(now); // js/stats.js
  drawGates(now);

  drawArtBack(); // the backs of what is round a fighter (js/bow-arts.js: the bone cage)
  // PASS J: Room Undead Skull Enemies (culled to visible viewport, full death collapse!)
  roomEnemies.forEach(re => {
    if (re.x < cameraX - 260 * (re.size || 1) || re.x > cameraX + viewW + 260 * (re.size || 1) || (re.deep && passageShow <= 0)) return;
    const rPose = re.kind ? creaturePose(re) : animateCharacter(re, simDt), barY = re.y - (re.kind ? CREATURES[re.kind].barY : 176);
    const z = re.size || 1;
    if (z !== 1) { ctx.save(); ctx.translate(re.x, re.y); ctx.scale(z, z); ctx.translate(-re.x, -re.y); }
    renderCharacter(re, rPose, debugMode, re.y, false);
    if (z !== 1) ctx.restore();
    if (re.hp > 0 && !re.title) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(re.x - 32, barY, 64, 6);
      ctx.fillStyle = '#b52828'; ctx.fillRect(re.x - 31, barY + 1, 62 * (re.hp / re.maxHp), 4);
    }
  });
  drawAcid(); drawMobArrows(simDt);

  renderNpcs(simDt);

  // PASS K: Boss
  drawWyrm(now); drawGraveFront(now, simDt); drawFilmActors(simDt);
  if (dungeonBoss && dungeonBoss.kind && dungeonBoss.kind !== 'dragon' && !(dungeonBoss.gate && dungeonBoss.gate.phase === 'sealed') && Math.abs(dungeonBoss.x - cameraX - viewW / 2) < viewW / 2 + 1000) {
    const b = dungeonBoss, z = b.size; ctx.save(); ctx.translate(b.x, b.y); ctx.scale(z, z); ctx.translate(-b.x, -b.y); renderCharacter(b, creaturePose(b), debugMode, b.y, false); ctx.restore();
  }
  if (dungeonBoss && !dungeonBoss.kind && !(dungeonBoss.gate && dungeonBoss.gate.phase === 'sealed') && dungeonBoss.x > cameraX - 360 && dungeonBoss.x < cameraX + viewW + 360) {
    const bPose = animateCharacter(dungeonBoss, simDt);
    ctx.save(); ctx.translate(dungeonBoss.x, dungeonBoss.y); ctx.scale(dungeonBoss.renderScale, dungeonBoss.renderScale); ctx.translate(-dungeonBoss.x, -dungeonBoss.y);
    if (dungeonBoss.hp > 0 && dungeonBoss.telegraphTimer > 0) {
      ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 4; ctx.strokeRect(dungeonBoss.x - 52, dungeonBoss.y - 190, 104, 190);
    }
    renderCharacter(dungeonBoss, bPose, debugMode, dungeonBoss.y, false);
    ctx.restore();
  }
  ctx.restore();
}

// Where a fighter's shadow falls
function storyFloorBelowPlayer(c = player) {
  let bestY = null;
  const sY = getSlopeYAt(activeRegion, c.x, inPassage(c), c.y);
  if (sY !== null && sY >= c.y - 10) bestY = sY;
  (activeRegion.platforms || []).forEach(pl => {
    if (c.x >= pl.x - 16 && c.x <= pl.x + pl.w + 16 && pl.y >= c.y - 10) {
      if (bestY === null || pl.y < bestY) bestY = pl.y;
    }
  });
  return bestY !== null ? bestY : (c.y + 420);
}

// Foreground rocks, steam and vignette
function renderStoryForeground(now) {
  const world = activeRegion; drawSlabsFront(); /* js/crimson.js */ drawWaysFront(); drawForestFront(now); drawAreaLock(); /* js/net-areas.js */
  (world.props || []).filter(p => p.layer === 'fg').forEach(p => {
    if (p.x < cameraX - 360 || p.x > cameraX + viewW + 360) return;
    drawCaveProp(p, 0.96);
  });
  drawDepthsFront(); // js/depths.js
  // Procedural rising steam / ground fog drifting up from the bottom of the cavern (no sprite needed!)
  ctx.save();
  ctx.translate(cameraX, cameraY);
  const steamSec = now * 0.001;
  const openAir = smoothstep((cameraX + viewW * 0.5 - CAVE_LEN + 100) / 700) * (1 - passageShow);
  for (let i = 0; i < 14 && openAir > 0.01 && !world.grave && !world.forest; i++) { // the grave has its own mist, the forest its leaves
    const cycle = (steamSec * (0.045 + (i % 5) * 0.008) + i * 0.37) % 1, fw = 760 + (i % 4) * 190;
    const sx = ((i * 233 - cameraX * 0.45 + steamSec * (8 + i % 3 * 5)) % (viewW + fw) + (viewW + fw)) % (viewW + fw) - fw;
    ctx.globalAlpha = Math.sin(cycle * Math.PI) * 0.62 * openAir; ctx.drawImage(mistSprite(i), sx, VIRTUAL_H - 90 - cycle * 250, fw, fw * 0.36);
  }
  ctx.globalAlpha = 1;
  // Subtle continuous bottom mist band
  const botFog = ctx.createLinearGradient(0, VIRTUAL_H - 180, 0, VIRTUAL_H);
  const cold = [130, 175, 205], k = activeRegion.tunnelCopy ? caveShare() : 0, tint = k > 0 ? world.mist.split(',').map((v, i) => Math.round(lerp(Number(v), cold[i], k))).join(',') : world.mist || cold.join(',');
  botFog.addColorStop(0.0, `rgba(${tint}, 0)`);
  botFog.addColorStop(1.0, `rgba(${tint}, 0.14)`);
  ctx.fillStyle = botFog;
  ctx.fillRect(0, VIRTUAL_H - 180, viewW, 180);
  // Soft dark cavern vignette around viewport edges
  const vig = ctx.createRadialGradient(viewW * 0.5, VIRTUAL_H * 0.48, VIRTUAL_H * 0.34, viewW * 0.5, VIRTUAL_H * 0.5, viewW * 0.68);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(4, 5, 10, 0.46)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, VIRTUAL_H);
  ctx.restore();
}

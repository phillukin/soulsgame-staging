'use strict';

// ASSETS: rosters, sheet loading, sprite and cave slicing, prepared-art caches.

// =========================================================================
// 1. MODULAR SPRITE SHEETS AUTO-LOADER & SLICER (17 SHEETS / 42 ARMOR SETS)
// =========================================================================
const SHEET_FILES = {
  head: 'character/head.webp',
  sprinthead: 'character/sprinthead.webp',
  death: 'character/death.webp',
  shields: 'character/shields.webp',
  blood: 'effects/blood.webp',
  swords: 'character/swords.webp',
  swordeffects: 'effects/swordeffects.webp',
  helmets1: 'character/helmets1.webp',
  chest1: 'character/chest1.webp',
  arms1: 'character/arms1.webp',
  arms2: 'character/arms2.webp',
  arms3: 'character/arms3.webp',
  arms4: 'character/arms4.webp',
  arms5: 'character/arms5.webp',
  legs1: 'character/legs1.webp',
  legs2: 'character/legs2.webp',
  legs3: 'character/legs3.webp',
  legs4: 'character/legs4.webp',
  legs5: 'character/legs5.webp'
};

// Exact 6x3 grid order matching head.png and death.png (18 unique heads)
const HEAD_ROSTER = [
  { id: 'nosferatu',    label: 'Nosferatu' },
  { id: 'orc',          label: 'Orc' },
  { id: 'elf_silver',   label: 'High Elf' },
  { id: 'woman_braid',  label: 'Braided Woman' },
  { id: 'woman_short',  label: 'Short-Hair Woman' },
  { id: 'beard_rugged', label: 'Rugged Beard' },
  { id: 'eyepatch',     label: 'Eyepatch' },
  { id: 'woman_bun',    label: 'Bun Woman' },
  { id: 'elf_dark',     label: 'Dark Elf' },
  { id: 'bald_scar',    label: 'Scarred Bald' },
  { id: 'vampire_pale', label: 'Pale Vampire' },
  { id: 'elder_beard',  label: 'Elder Beard' },
  { id: 'undead_skull', label: 'Undead Skull' },
  { id: 'tiefling',     label: 'Horned Fiend' },
  { id: 'merc_dark',    label: 'Dark Mercenary' },
  { id: 'merc_crop',    label: 'Cropped Mercenary' },
  { id: 'woman_locs',   label: 'Locs Woman' },
  { id: 'elder_alt',    label: 'Iron-Jaw Elder' }
];

// 42 Armor Sets (Sets 1–10 Light, 11–20 Medium, 21–42 Heavy). `parts`: a piece that has a name of its own, because it looks different from the rest of its number
const ARMOR_SETS = [
  { id: 1,  name: 'Starter Brigandine', weight: 'light' },
  { id: 2,  name: 'Rogue Leather',      weight: 'light' },
  { id: 3,  name: 'Wanderer Wraps',     weight: 'light' },
  { id: 4,  name: 'Brigand Studded',    weight: 'light' },
  { id: 5,  name: 'Cultist Rags',       weight: 'light' },
  { id: 6,  name: 'Shadow Assassin',    weight: 'light' },
  { id: 7,  name: 'Forest Ranger',      weight: 'light' },
  { id: 8,  name: 'Desert Nomad',       weight: 'light' },
  { id: 9,  name: 'Beast Hunter',       weight: 'light' },
  { id: 10, name: 'Silent Monk',        weight: 'light' },
  { id: 11, name: 'Knight Errant',      weight: 'medium' },
  { id: 12, name: 'Elite Mercenary',    weight: 'medium' },
  { id: 13, name: 'Centurion',          weight: 'medium' },
  { id: 14, name: 'Vanguard Mail',      weight: 'medium' },
  { id: 15, name: 'Templar',            weight: 'medium' },
  { id: 16, name: 'Barbarian',          weight: 'medium' },
  { id: 17, name: 'Viking Raider',      weight: 'medium' },
  { id: 18, name: 'Eastern Lamellar',   weight: 'medium' },
  { id: 19, name: 'Scale Mail',         weight: 'medium' },
  { id: 20, name: 'Dark Paladin',       weight: 'medium' },
  { id: 21, name: 'Gothic Fluted',      weight: 'heavy' },
  { id: 22, name: 'Iron Juggernaut',    weight: 'heavy' },
  { id: 23, name: 'Crusader Heavy',     weight: 'heavy' },
  { id: 24, name: 'Executioner',        weight: 'heavy' },
  { id: 25, name: 'Black Iron Abyss',   weight: 'heavy' },
  { id: 26, name: 'Dragon Slayer',      weight: 'heavy' },
  { id: 27, name: 'Dwarven Forge',      weight: 'heavy' },
  { id: 28, name: 'Stone Guardian',     weight: 'heavy' },
  { id: 29, name: 'Lich Champion',      weight: 'heavy' },
  { id: 30, name: 'Demonic Knight',     weight: 'heavy' },
  { id: 31, name: 'Magmaforged',        weight: 'heavy', parts: { chest: 'Chainbound Brute' } },
  { id: 32, name: 'Skullreaver',        weight: 'heavy', parts: { chest: 'Nightblade', helmet: 'Black Ronin' } },
  { id: 33, name: 'Horned Warlord',     weight: 'heavy', parts: { helmet: 'Tourney Knight' } },
  { id: 34, name: 'Beast Lord',         weight: 'heavy', parts: { helmet: 'Leafguard' } },
  { id: 35, name: 'Golden Sentinel',    weight: 'heavy' },
  { id: 36, name: 'Knotwork Thane',     weight: 'heavy' },
  { id: 37, name: 'Runebound',          weight: 'heavy', parts: { legs: 'Bonewalker' } },
  { id: 38, name: 'Frostguard',         weight: 'heavy', parts: { legs: 'Black Wyrm' } },
  { id: 39, name: 'Wildwood Warden',    weight: 'heavy', parts: { legs: 'Nightblade' } },
  { id: 40, name: 'Royal Azure',        weight: 'heavy', parts: { legs: 'Legionary' } },
  { id: 41, name: 'Crimson Samurai',    weight: 'heavy', parts: { legs: 'Holy Crusader' } },
  { id: 42, name: 'Violet Dragon',      weight: 'heavy', parts: { legs: 'Chainbound Brute' } }
];
const pieceName = (set, slot) => (set.parts && set.parts[slot]) || set.name;

const SWORD_ROSTER = [
  { id: 0,  name: 'Starter Longsword',  skill: 'Green Spark Thrust' },
  { id: 1,  name: 'Knight Longsword',   skill: 'Green Spark Thrust' },
  { id: 2,  name: 'Orcish Cleaver',     skill: 'Red Lightning (30s)' },
  { id: 3,  name: 'High-Elf Blade',     skill: 'Golden Energy Blast' },
  { id: 4,  name: 'Assassin Falchion',  skill: '5-Slice Fury Combo' },
  { id: 5,  name: 'Brass Broadsword',   skill: 'Shockwave Cleave' },
  { id: 6,  name: 'Templar Crusader',   skill: 'Fire Blade (30s)' },
  { id: 7,  name: 'Executioner Blade',  skill: 'Boomerang Throw' },
  { id: 8,  name: 'Paladin Blade',      skill: 'Sky Quake Slam' },
  { id: 9,  name: 'Abyssal Blade',      skill: 'Vampire Thrust' },
  { id: 10, name: 'Dragonscale Blade',  skill: 'Shadow Veil (15s)' },
  { id: 11, name: 'Dwarven Runeblade',  skill: 'Stalagmite Spike' },
  { id: 12, name: 'Stone Greatsword',   skill: 'Vine Snare' },
  { id: 13, name: 'Lich Boneblade',     skill: 'Summon Skeleton' },
  { id: 14, name: 'Demonic Magmablade', skill: 'Lava Volley' },
  { id: 15, name: 'Frost Runeblade',    skill: 'Ice Shard' }
];

const SHIELD_ROSTER = [
  { id: 's1',  name: 'Kite Shield',        round: false },
  { id: 's2',  name: 'Round Shield',       round: true  },
  { id: 's3',  name: 'Heater Shield',      round: false },
  { id: 's4',  name: 'Buckler',            round: true  },
  { id: 's5',  name: 'Tower Shield',       round: false },
  { id: 's6',  name: 'Oval Shield',        round: false },
  { id: 's7',  name: 'Triangle Heater',    round: false },
  { id: 's8',  name: 'Spiked Kite',        round: false },
  { id: 's9',  name: 'Large Round Shield', round: true  },
  { id: 's10', name: 'Leaf Kite',          round: false },
  { id: 's11', name: 'Coffin Shield',      round: false },
  { id: 's12', name: 'Fluted Heater',      round: false },
  { id: 's13', name: 'Hexagonal Shield',   round: false },
  { id: 's14', name: 'Teardrop Shield',    round: false },
  { id: 's15', name: 'Spiked Buckler',     round: true  }
];

// Uniform orc-matched head & helmet scale
const ORC_HEAD_FIT = { w: 49.59, h: 52.40, px: 0.50, py: 0.94, rotOff: 0, preserveAspect: false };
const ORC_DEAD_HEAD_FIT = { w: 54.27, h: 40.24, px: 0.50, py: 0.72, rotOff: 0.35, preserveAspect: false };

const spriteParts = {};
const vfxFrames = {};
const sourceSheetImgs = {};
const arenaLayers = { fg: null, bg: null, fgReady: false, bgReady: false };

const loadingScreenEl = document.getElementById('loadingScreen');
const loadingBarFillEl = document.getElementById('loadingBarFill');
const loadingMetaEl = document.getElementById('loadingMeta');
const mainMenuEl = document.getElementById('mainMenu');
let initialLoadDone = false;

const CAVE_SHEET_DEFS = [
  {
    file: 'background/2-1.webp',
    keys: [
      'left_cap', 'center_floor', 'right_cap',
      'crystal_floor', 'stairs_up_right', 'stairs_up_left',
      'floating_ledge', 'stalagmite_pillar', 'stone_bridge'
    ]
  },
  {
    file: 'background/2-2.webp',
    keys: [
      'stalactite_cluster', 'stalactite_needle', 'stalactite_crystal',
      'stalagmite_tall', 'stalagmite_cluster', 'boulder_cluster',
      'waterfall_stream', 'waterfall_pool', 'crystal_cluster'
    ]
  },
  {
    file: 'background/2-3.webp',
    keys: [
      'rope_bridge', 'wood_scaffold', 'mining_crane',
      'gothic_arch', 'ruined_pillar', 'ruined_stone_bridge',
      'brazier', 'bonfire_shrine', 'hanging_cage'
    ]
  },
  {
    file: 'background/2-4.webp',
    keys: [
      'cap_cliff_l', 'cap_cliff_r', 'floor_vine_slab',
      'cap_vine_l', 'cap_vine_r', 'floor_flagstone_slab',
      'slope_vine_up_r', 'slope_vine_dn_r', 'cap_flagstone_r'
    ]
  },
  {
    file: 'background/2-5.webp',
    altFile: 'background/2.5.webp',
    rowBounds: [0.0, 0.445, 0.730, 1.0],
    keys: [
      'fill_bedrock_crystal', 'fill_rock_earth', 'fill_crystal_veins',
      'base_rubble_mound', 'under_bridge_arch', 'pillar_base_roots',
      'cap_under_crystal', 'cap_under_stalact', 'debris_boulders'
    ]
  },
  {
    file: 'background/2-6.webp',
    altFile: 'background/2.6.webp',
    keys: [
      'rock_cluster_crystal', 'rock_cluster_low', 'rock_spire_cluster',
      'rock_cluster_vine', 'rock_stalagmite_group', 'rock_stepped_outcrop',
      'floor_vine_wide', 'rock_rubble_scatter', 'ledge_grey_float'
    ]
  }
];

// Plain addresses let the browser reuse its saved copy; `fresh` (the Reload button) forces a new download.
const assetUrl = (file, fresh) => fresh ? `${file}?t=${Date.now()}` : file;

function loadArenaLayers(onItemSettled, fresh = false) {
  const bgImg = new Image();
  bgImg.onload = () => { arenaLayers.bg = bgImg; arenaLayers.bgReady = true; if (onItemSettled) onItemSettled('1-1.webp'); };
  bgImg.onerror = () => { arenaLayers.bgReady = false; if (onItemSettled) onItemSettled('1-1.webp'); };
  bgImg.src = assetUrl('background/1-1.webp', fresh);

  const fgImg = new Image();
  fgImg.onload = () => { arenaLayers.fg = fgImg; arenaLayers.fgReady = true; if (onItemSettled) onItemSettled('1-0.webp'); };
  fgImg.onerror = () => { arenaLayers.fgReady = false; if (onItemSettled) onItemSettled('1-0.webp'); };
  fgImg.src = assetUrl('background/1-0.webp', fresh);

  const caveBgImg = new Image();
  caveBgImg.onload = () => { arenaLayers.caveBg = caveBgImg; arenaLayers.caveBgReady = true; if (onItemSettled) onItemSettled('2-0.jpeg'); };
  caveBgImg.onerror = () => { arenaLayers.caveBgReady = false; if (onItemSettled) onItemSettled('2-0.jpeg'); };
  caveBgImg.src = assetUrl('background/2-0.jpeg', fresh);

  CAVE_SHEET_DEFS.forEach(def => {
    const im = new Image();
    let triedAlt = false;
    im.onload = () => {
      sliceCaveSheet3x3(im, def.keys, def.rowBounds || null);
      arenaLayers.caveReady = true;
      if (onItemSettled) onItemSettled(def.file);
    };
    im.onerror = () => {
      if (!triedAlt && def.altFile) {
        triedAlt = true;
        im.src = assetUrl(def.altFile, fresh);
        return;
      }
      if (onItemSettled) onItemSettled(def.file);
    };
    im.src = assetUrl(def.file, fresh);
  });
}
let bgTolerance = 42, sheetsAsked = false;
let uiRefreshTimer = null;

const statusBanner = document.getElementById('statusBanner');
const statusText = document.getElementById('statusText');
const spriteStatusLabel = document.getElementById('spriteStatusLabel');

function showStatus(msg) { statusText.textContent = msg; statusBanner.classList.add('show'); }
function hideStatus() { statusBanner.classList.remove('show'); }

function trimAndClearBg(img) {
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const octx = off.getContext('2d', { willReadFrequently: true });
  octx.drawImage(img, 0, 0);
  try {
    const imgData = octx.getImageData(0, 0, W, H);
    const data = imgData.data;
    const total = W * H;
    const isBg = new Uint8Array(total);
    const tol = bgTolerance;
    const isNearWhite = idx => data[idx + 3] < 20 || ((255 - data[idx]) <= tol && (255 - data[idx + 1]) <= tol && (255 - data[idx + 2]) <= tol);
    const queue = new Int32Array(total);
    let qHead = 0, qTail = 0;
    const enqueue = (x, y) => { const p = y * W + x; if (!isBg[p] && isNearWhite(p * 4)) { isBg[p] = 1; queue[qTail++] = p; } };
    for (let x = 0; x < W; x++) { enqueue(x, 0); enqueue(x, H - 1); }
    for (let y = 0; y < H; y++) { enqueue(0, y); enqueue(W - 1, y); }
    while (qHead < qTail) {
      const p = queue[qHead++], x = p % W, y = (p - x) / W;
      if (x > 0) enqueue(x - 1, y);
      if (x < W - 1) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y < H - 1) enqueue(x, y + 1);
    }
    for (let p = 0; p < total; p++) if (isBg[p]) data[p * 4 + 3] = 0;
    octx.putImageData(imgData, 0, 0);
    return { off, data, W, H, clean: true };
  } catch (_) {
    return { off, data: null, W, H, clean: false };
  }
}

function extractBlobsFromRegion(prep, rx0, ry0, rw, rh, minArea = 28) {
  const { off, data, W } = prep;
  if (!data) return [];
  const ds = Math.max(1, Math.round(rw / 440));
  const dw = Math.ceil(rw / ds), dh = Math.ceil(rh / ds);
  const mask = new Uint8Array(dw * dh);
  for (let y = 0; y < rh; y++) {
    const dy = (y / ds) | 0;
    const sy = ry0 + y;
    for (let x = 0; x < rw; x++) {
      if (data[(sy * W + (rx0 + x)) * 4 + 3] > 28) mask[dy * dw + ((x / ds) | 0)] = 1;
    }
  }
  const dil = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) if (mask[y * dw + x]) {
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const ny = y + oy, nx = x + ox;
      if (ny >= 0 && ny < dh && nx >= 0 && nx < dw) dil[ny * dw + nx] = 1;
    }
  }
  const visited = new Uint8Array(dw * dh);
  const blobs = [];
  const bq = new Int32Array(dw * dh);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const start = y * dw + x;
    if (!dil[start] || visited[start]) continue;
    let head = 0, tail = 0; visited[start] = 1; bq[tail++] = start;
    let minX = x, maxX = x, minY = y, maxY = y, area = 0;
    while (head < tail) {
      const cur = bq[head++], cx = cur % dw, cy = (cur - cx) / dw; area++;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      const nbs = [cx > 0 ? cur - 1 : -1, cx < dw - 1 ? cur + 1 : -1, cy > 0 ? cur - dw : -1, cy < dh - 1 ? cur + dw : -1];
      for (let i = 0; i < 4; i++) if (nbs[i] >= 0 && !visited[nbs[i]] && dil[nbs[i]]) { visited[nbs[i]] = 1; bq[tail++] = nbs[i]; }
    }
    if (area < minArea) continue;
    const fx0 = rx0 + Math.max(0, minX * ds), fy0 = ry0 + Math.max(0, minY * ds);
    const fx1 = rx0 + Math.min(rw - 1, (maxX + 1) * ds), fy1 = ry0 + Math.min(rh - 1, (maxY + 1) * ds);
    let tMinX = fx1, tMaxX = fx0, tMinY = fy1, tMaxY = fy0;
    for (let py = fy0; py <= fy1; py++) for (let px = fx0; px <= fx1; px++) {
      if (data[(py * W + px) * 4 + 3] > 25) {
        if (px < tMinX) tMinX = px; if (px > tMaxX) tMaxX = px;
        if (py < tMinY) tMinY = py; if (py > tMaxY) tMaxY = py;
      }
    }
    if (tMaxX > tMinX && tMaxY > tMinY) {
      const w = tMaxX - tMinX + 1, h = tMaxY - tMinY + 1;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(off, tMinX, tMinY, w, h, 0, 0, w, h);
      blobs.push({
        canvas: c, x: tMinX, y: tMinY, w, h,
        cx: (tMinX + tMaxX) * 0.5, cy: (tMinY + tMaxY) * 0.5,
        ncx: ((tMinX + tMaxX) * 0.5 - rx0) / rw,
        ncy: ((tMinY + tMaxY) * 0.5 - ry0) / rh,
        area: w * h
      });
    }
  }
  return blobs;
}

function extractBlobs(prep, minArea = 35) {
  return extractBlobsFromRegion(prep, 0, 0, prep.W, prep.H, minArea);
}

function trimWholeSheet(prep) {
  const { off, data, W, H } = prep;
  if (!data) return off;
  let tMinX = W - 1, tMaxX = 0, tMinY = H - 1, tMaxY = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (data[(y * W + x) * 4 + 3] > 25) {
      if (x < tMinX) tMinX = x; if (x > tMaxX) tMaxX = x;
      if (y < tMinY) tMinY = y; if (y > tMaxY) tMaxY = y;
    }
  }
  if (tMaxX <= tMinX || tMaxY <= tMinY) return off;
  const w = tMaxX - tMinX + 1, h = tMaxY - tMinY + 1;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(off, tMinX, tMinY, w, h, 0, 0, w, h);
  return c;
}

function normalizeHeadCanvas(trimmedHead, isDead) {
  const normSize = 180;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = normSize;
  normCanvas.height = normSize;
  const nctx = normCanvas.getContext('2d');
  const pad = 16;
  const targetW = isDead ? 164 : 152;
  const targetH = isDead ? 132 : 158;
  const scale = Math.min(targetW / Math.max(1, trimmedHead.width), targetH / Math.max(1, trimmedHead.height));
  const dw = trimmedHead.width * scale;
  const dh = trimmedHead.height * scale;
  nctx.drawImage(trimmedHead, (normSize - dw) * 0.5, normSize - pad - dh, dw, dh);
  return normCanvas;
}

function clusterBlobsByX(blobs, gapThreshold) {
  if (!blobs.length) return [];
  const sorted = [...blobs].sort((a, b) => a.cx - b.cx);
  const cols = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const lastCol = cols[cols.length - 1];
    const avgX = lastCol.reduce((s, b) => s + b.cx, 0) / lastCol.length;
    if (Math.abs(sorted[i].cx - avgX) <= gapThreshold) lastCol.push(sorted[i]);
    else cols.push([sorted[i]]);
  }
  return cols;
}

function sliceArmsBand(prep, setNum, ry0, rh) {
  // Skip left margin where "SET X" text is drawn
  const skipX = Math.floor(prep.W * 0.14);
  const rw = prep.W - skipX;
  const blobs = extractBlobsFromRegion(prep, skipX, ry0, rw, rh, 18);
  if (!blobs.length) return 0;

  // Group into vertical columns by X proximity
  const cols = clusterBlobsByX(blobs, rw * 0.068);
  const prefix = `arms_${setNum}_`;

  const assignPair = (col, fgKey, bgKey) => {
    if (!col || !col.length) return;
    const byY = [...col].sort((a, b) => a.cy - b.cy);
    spriteParts[prefix + fgKey] = byY[0].canvas;
    spriteParts[prefix + bgKey] = (byY[1] || byY[0]).canvas;
  };

  if (cols.length >= 6) {
    assignPair(cols[0], 'upper_arm_fg', 'upper_arm_bg');
    assignPair(cols[1], 'forearm_fg', 'forearm_bg');
    assignPair(cols[2], 'hand_fg_fist', 'hand_bg_fist');
    assignPair(cols[3], 'hand_fg_open', 'hand_bg_open');
    assignPair(cols[4], 'hand_fg_grip', 'hand_bg_grip');
    const rightCol = cols[cols.length - 1].sort((a, b) => a.cy - b.cy);
    spriteParts[prefix + 'forearm_block_palm'] = rightCol[0].canvas;
  } else {
    // Fallback: sort left-to-right and assign safely
    const byX = [...blobs].sort((a, b) => a.cx - b.cx);
    if (byX[0]) {
      spriteParts[prefix + 'upper_arm_fg'] = byX[0].canvas;
      spriteParts[prefix + 'upper_arm_bg'] = byX[0].canvas;
    }
    if (byX[1]) {
      spriteParts[prefix + 'forearm_fg'] = byX[1].canvas;
      spriteParts[prefix + 'forearm_bg'] = byX[1].canvas;
    }
    if (byX.length >= 3) {
      spriteParts[prefix + 'forearm_block_palm'] = byX[byX.length - 1].canvas;
    }
  }
  return blobs.length;
}

function sliceLegsBand(prep, setNum, ry0, rh) {
  // Skip left margin where "SET 25"–"SET 30" text is drawn
  const skipX = Math.floor(prep.W * 0.19);
  const rw = prep.W - skipX;
  let blobs = extractBlobsFromRegion(prep, skipX, ry0, rw, rh, 28);
  if (!blobs.length) return 0;

  // Keep only the 7 largest armor blobs (drops any stray text fragments or specks)
  if (blobs.length > 7) {
    blobs = [...blobs].sort((a, b) => b.area - a.area).slice(0, 7);
  }

  const prefix = `legs_${setNum}_`;
  // Leftmost armor piece is always hips
  const byX = [...blobs].sort((a, b) => a.cx - b.cx);
  const hipsBlob = byX[0];
  spriteParts[prefix + 'hips'] = hipsBlob.canvas;

  const rest = byX.slice(1);
  if (rest.length >= 6) {
    // Group into 3 columns (thigh, shin, boot) by X, then top = fg, bottom = bg
    const cols = clusterBlobsByX(rest, rw * 0.10);
    if (cols.length === 3 && cols.every(c => c.length === 2)) {
      const names = [['thigh_fg', 'thigh_bg'], ['shin_fg', 'shin_bg'], ['boot_fg', 'boot_bg']];
      cols.forEach((col, i) => {
        const byY = [...col].sort((a, b) => a.cy - b.cy);
        spriteParts[prefix + names[i][0]] = byY[0].canvas;
        spriteParts[prefix + names[i][1]] = byY[1].canvas;
      });
    } else {
      const byY = [...rest].sort((a, b) => a.cy - b.cy);
      const top3 = byY.slice(0, 3).sort((a, b) => a.cx - b.cx);
      const bot3 = byY.slice(3, 6).sort((a, b) => a.cx - b.cx);
      ['thigh_fg', 'shin_fg', 'boot_fg'].forEach((k, i) => { if (top3[i]) spriteParts[prefix + k] = top3[i].canvas; });
      ['thigh_bg', 'shin_bg', 'boot_bg'].forEach((k, i) => { if (bot3[i]) spriteParts[prefix + k] = bot3[i].canvas; });
    }
  } else if (rest.length > 0) {
    const midY = rest.reduce((s, b) => s + b.cy, 0) / rest.length;
    const top = rest.filter(b => b.cy <= midY).sort((a, b) => a.cx - b.cx);
    const bot = rest.filter(b => b.cy > midY).sort((a, b) => a.cx - b.cx);
    ['thigh_fg', 'shin_fg', 'boot_fg'].forEach((k, i) => { if (top[i]) spriteParts[prefix + k] = top[i].canvas; });
    ['thigh_bg', 'shin_bg', 'boot_bg'].forEach((k, i) => { if (bot[i]) spriteParts[prefix + k] = bot[i].canvas; });
  }
  return blobs.length;
}

function fallbackDirectSheet(sheetKey, img) {
  const W = img.naturalWidth || img.width || 1, H = img.naturalHeight || img.height || 1;
  const makeCrop = (nx, ny, nw, nh) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * W));
    c.height = Math.max(1, Math.round(nh * H));
    c.getContext('2d').drawImage(img, nx * W, ny * H, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  };
  if (sheetKey === 'swords') {
    spriteParts['sword'] = makeCrop(0, 0, 1, 1);
    spriteParts['sword_0'] = spriteParts['sword'];
  } else if (sheetKey === 'swords1') {
    const cols = 3, rows = 5;
    for (let idx = 0; idx < 15; idx++) {
      const r = Math.floor(idx / cols), c = idx % cols;
      spriteParts['sword_' + (idx + 1)] = makeCrop(c / cols, r / rows, 1 / cols, 1 / rows);
    }

  } else if (sheetKey === 'swordeffects') {
    const rows = 15, cols = 7, sx = 0.145, uw = 1 - sx;
    for (let r = 0; r < rows; r++) {
      vfxFrames[r + 1] = [];
      for (let c = 0; c < cols; c++) {
        const fr = makeCrop(sx + (c / cols) * uw, r / rows, uw / cols, 1 / rows);
        vfxFrames[r + 1].push(fr);
        spriteParts[`vfx_q${r + 1}_${c}`] = fr;
      }
    }
  }
  else if (sheetKey === 'head' || sheetKey === 'sprinthead' || sheetKey === 'death') {
    const isDead = sheetKey === 'death';
    const prefix = sheetKey === 'sprinthead' ? 'sprinthead_' : 'head_';
    const cols = 6, rows = 3;
    HEAD_ROSTER.forEach((h, idx) => {
      const r = Math.floor(idx / cols), c = idx % cols;
      const raw = makeCrop(c / cols, r / rows, 1 / cols, 1 / rows);
      spriteParts[prefix + h.id + (isDead ? '_dead' : '')] = normalizeHeadCanvas(raw, isDead);
    });
  } else if (sheetKey === 'helmets1') {
    const cols = 6, rows = 5;
    for (let idx = 0; idx < 30; idx++) {
      const r = Math.floor(idx / cols), c = idx % cols;
      spriteParts['helmet_' + (idx + 1)] = normalizeHeadCanvas(makeCrop(c / cols, r / rows, 1 / cols, 1 / rows), false);
    }
  } else if (sheetKey === 'chest1') {
    const cols = 6, rows = 5;
    for (let idx = 0; idx < 30; idx++) {
      const r = Math.floor(idx / cols), c = idx % cols;
      spriteParts['chest_' + (idx + 1)] = makeCrop(c / cols, r / rows, 1 / cols, 1 / rows);
    }
  } else if (sheetKey.startsWith('arms')) {
    const sheetNum = parseInt(sheetKey.replace('arms', ''), 10) || 1;
    const startSet = (sheetNum - 1) * 6 + 1;
    for (let row = 0; row < 6; row++) {
      const s = startSet + row;
      const y0 = row / 6, h = 1 / 6;
      spriteParts[`arms_${s}_upper_arm_fg`] = makeCrop(0.15, y0, 0.14, h);
      spriteParts[`arms_${s}_upper_arm_bg`] = spriteParts[`arms_${s}_upper_arm_fg`];
      spriteParts[`arms_${s}_forearm_fg`] = makeCrop(0.29, y0, 0.12, h);
      spriteParts[`arms_${s}_forearm_bg`] = spriteParts[`arms_${s}_forearm_fg`];
      spriteParts[`arms_${s}_forearm_block_palm`] = makeCrop(0.75, y0, 0.22, h * 0.55);
    }
  } else if (sheetKey.startsWith('legs')) {
    const sheetNum = parseInt(sheetKey.replace('legs', ''), 10) || 1;
    const startSet = (sheetNum - 1) * 6 + 1;
    for (let row = 0; row < 6; row++) {
      const s = startSet + row;
      const y0 = row / 6, h = 1 / 6;
      spriteParts[`legs_${s}_hips`] = makeCrop(0.16, y0, 0.18, h);
      spriteParts[`legs_${s}_thigh_fg`] = makeCrop(0.36, y0, 0.14, h * 0.52);
      spriteParts[`legs_${s}_shin_fg`] = makeCrop(0.54, y0, 0.14, h * 0.52);
      spriteParts[`legs_${s}_boot_fg`] = makeCrop(0.72, y0, 0.14, h * 0.52);
      spriteParts[`legs_${s}_thigh_bg`] = makeCrop(0.42, y0 + h * 0.48, 0.14, h * 0.52);
      spriteParts[`legs_${s}_shin_bg`] = makeCrop(0.60, y0 + h * 0.48, 0.14, h * 0.52);
      spriteParts[`legs_${s}_boot_bg`] = makeCrop(0.78, y0 + h * 0.48, 0.16, h * 0.52);
    }
  } else if (sheetKey === 'shields') {
    const cols = 5, rows = 3;
    for (let idx = 0; idx < 15; idx++) {
      const r = Math.floor(idx / cols), c = idx % cols;
      spriteParts['shield_s' + (idx + 1)] = makeCrop(c / cols, r / rows, 1 / cols, 1 / rows);
    }
    spriteParts['shield_kite'] = spriteParts['shield_s1'];
    spriteParts['shield_buckler'] = spriteParts['shield_s4'];
  } else if (sheetKey === 'blood') {
    spriteParts['blood_puddle'] = makeCrop(0, 0, 1, 0.5);
    spriteParts['blood_splatter_1'] = makeCrop(0, 0.5, 0.33, 0.5);
    spriteParts['blood_splatter_2'] = makeCrop(0.33, 0.5, 0.33, 0.5);
    spriteParts['blood_stain'] = makeCrop(0.66, 0.5, 0.34, 0.5);
  }
}

function sliceModularSheet(sheetKey, img) {
  const prep = trimAndClearBg(img);
  if (!prep.clean) {
    fallbackDirectSheet(sheetKey, img);
    return { clean: false, count: 0 };
  }
  if (sheetKey === 'swords') {
    const allBlobs = extractBlobs(prep, 30);
    if (allBlobs.length >= 12) {
      const top15 = [...allBlobs].sort((a, b) => b.area - a.area).slice(0, 15);
      top15.sort((a, b) => a.cy - b.cy);
      const ordered = [];
      for (let r = 0; r < 5; r++) ordered.push(...top15.slice(r * 3, (r + 1) * 3).sort((a, b) => a.cx - b.cx));
      ordered.forEach((b, i) => { spriteParts['sword_' + (i + 1)] = b.canvas; });
      spriteParts['sword'] = ordered[0].canvas;
      spriteParts['sword_0'] = ordered[0].canvas;
      return { clean: true, count: ordered.length };
    }
    spriteParts['sword'] = trimWholeSheet(prep);
    spriteParts['sword_0'] = spriteParts['sword'];
    return { clean: true, count: 1 };
  }
  if (sheetKey === 'swords1') {
    const allBlobs = extractBlobs(prep, 30);
    if (allBlobs.length >= 15) {
      const top15 = [...allBlobs].sort((a, b) => b.area - a.area).slice(0, 15);
      top15.sort((a, b) => a.cy - b.cy);
      const ordered = [];
      for (let r = 0; r < 5; r++) ordered.push(...top15.slice(r * 3, (r + 1) * 3).sort((a, b) => a.cx - b.cx));
      ordered.forEach((b, i) => { spriteParts['sword_' + (i + 1)] = b.canvas; });
      return { clean: true, count: ordered.length };
    }
    const trimmedSheet = trimWholeSheet(prep);
    const tW = trimmedSheet.width, tH = trimmedSheet.height, cellW = tW / 3, cellH = tH / 5;
    for (let idx = 0; idx < 15; idx++) {
      const r = Math.floor(idx / 3), c = idx % 3;
      const x0 = Math.floor(c * cellW), y0 = Math.floor(r * cellH);
      const w = Math.min(tW - x0, Math.ceil(cellW)), hPx = Math.min(tH - y0, Math.ceil(cellH));
      const cc = document.createElement('canvas'); cc.width = w; cc.height = hPx;
      const cctx = cc.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(trimmedSheet, x0, y0, w, hPx, 0, 0, w, hPx);
      spriteParts['sword_' + (idx + 1)] = trimWholeSheet({ off: cc, data: cctx.getImageData(0, 0, w, hPx).data, W: w, H: hPx });
    }
    return { clean: true, count: 15 };
  }
  if (sheetKey === 'shields') {
    const allBlobs = extractBlobs(prep, 30);
    if (allBlobs.length >= 15) {
      const top15 = [...allBlobs].sort((a, b) => b.area - a.area).slice(0, 15);
      top15.sort((a, b) => a.cy - b.cy);
      const ordered = [];
      for (let r = 0; r < 3; r++) ordered.push(...top15.slice(r * 5, (r + 1) * 5).sort((a, b) => a.cx - b.cx));
      ordered.forEach((b, i) => { spriteParts['shield_s' + (i + 1)] = b.canvas; });
      spriteParts['shield_kite'] = ordered[0].canvas;
      spriteParts['shield_buckler'] = ordered[3].canvas;
      return { clean: true, count: ordered.length };
    }
    const trimmedSheet = trimWholeSheet(prep);
    const tW = trimmedSheet.width, tH = trimmedSheet.height, cellW = tW / 5, cellH = tH / 3;
    for (let idx = 0; idx < 15; idx++) {
      const r = Math.floor(idx / 5), c = idx % 5;
      const x0 = Math.floor(c * cellW), y0 = Math.floor(r * cellH);
      const w = Math.min(tW - x0, Math.ceil(cellW)), hPx = Math.min(tH - y0, Math.ceil(cellH));
      const cc = document.createElement('canvas'); cc.width = w; cc.height = hPx;
      const cctx = cc.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(trimmedSheet, x0, y0, w, hPx, 0, 0, w, hPx);
      spriteParts['shield_s' + (idx + 1)] = trimWholeSheet({ off: cc, data: cctx.getImageData(0, 0, w, hPx).data, W: w, H: hPx });
    }
    spriteParts['shield_kite'] = spriteParts['shield_s1'];
    spriteParts['shield_buckler'] = spriteParts['shield_s4'];
    return { clean: true, count: 15 };
  }
  if (sheetKey === 'swordeffects') {
    // 15 rows (Q1..Q15) x 7 frames each, skipping the left text label column (~14.5%)
    const rows = 15, cols = 7;
    const skipX = Math.floor(prep.W * 0.145);
    const rw = prep.W - skipX;
    const cellW = rw / cols, cellH = prep.H / rows;
    let count = 0;
    for (let r = 0; r < rows; r++) {
      const qNum = r + 1;
      vfxFrames[qNum] = [];
      const y0 = Math.floor(r * cellH);
      const hPx = Math.min(prep.H - y0, Math.ceil(cellH));
      for (let c = 0; c < cols; c++) {
        const x0 = Math.floor(skipX + c * cellW);
        const w = Math.min(prep.W - x0, Math.ceil(cellW));
        const cc = document.createElement('canvas');
        cc.width = w; cc.height = hPx;
        cc.getContext('2d').drawImage(prep.off, x0, y0, w, hPx, 0, 0, w, hPx);
        vfxFrames[qNum].push(cc);
        spriteParts[`vfx_q${qNum}_${c}`] = cc;
        count++;
      }
    }
    return { clean: true, count };
  }
  if (sheetKey === 'head' || sheetKey === 'sprinthead' || sheetKey === 'death') {
    const isDead = sheetKey === 'death';
    const prefix = sheetKey === 'sprinthead' ? 'sprinthead_' : 'head_';
    const cols = 6, rows = 3;
    const cellW = prep.W / cols, cellH = prep.H / rows;
    HEAD_ROSTER.forEach((h, idx) => {
      const r = Math.floor(idx / cols), c = idx % cols;
      const x0 = Math.floor(c * cellW), y0 = Math.floor(r * cellH);
      const w = Math.ceil(cellW), hPx = Math.ceil(cellH);
      const cellCanvas = document.createElement('canvas');
      cellCanvas.width = w; cellCanvas.height = hPx;
      const cctx = cellCanvas.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(prep.off, x0, y0, w, hPx, 0, 0, w, hPx);
      const cellData = cctx.getImageData(0, 0, w, hPx).data;
      const trimmedHead = trimWholeSheet({ off: cellCanvas, data: cellData, W: w, H: hPx });
      spriteParts[prefix + h.id + (isDead ? '_dead' : '')] = normalizeHeadCanvas(trimmedHead, isDead);
    });
    return { clean: true, count: HEAD_ROSTER.length };
  }
  if (sheetKey === 'helmets1' || sheetKey === 'chest1') {
    const isHelmet = sheetKey === 'helmets1', chestPrefix = 'chest_';
    const cols = 6, rows = 5;
    // Extract blobs directly so outer white margins never misalign the 6x5 grid
    const allBlobs = extractBlobs(prep, 45);
    if (allBlobs.length >= 30) {
      // Keep the 30 largest blobs (drops any tiny stray specks)
      const top30 = [...allBlobs].sort((a, b) => b.area - a.area).slice(0, 30);
      // Sort into 5 rows of 6 by Y, then left-to-right by X within each row
      top30.sort((a, b) => a.cy - b.cy);
      const ordered = [];
      for (let r = 0; r < rows; r++) {
        const rowBlobs = top30.slice(r * cols, (r + 1) * cols).sort((a, b) => a.cx - b.cx);
        ordered.push(...rowBlobs);
      }
      ordered.forEach((b, idx) => {
        if (isHelmet) {
          spriteParts['helmet_' + (idx + 1)] = normalizeHeadCanvas(b.canvas, false);
        } else {
          spriteParts[chestPrefix + (idx + 1)] = b.canvas;
        }
      });
      return { clean: true, count: ordered.length };
    }
    // Fallback: trim outer sheet margins first, then slice 6x5 grid
    const trimmedSheet = trimWholeSheet(prep);
    const tW = trimmedSheet.width, tH = trimmedSheet.height;
    const cellW = tW / cols, cellH = tH / rows;
    for (let idx = 0; idx < 30; idx++) {
      const r = Math.floor(idx / cols), c = idx % cols;
      const x0 = Math.floor(c * cellW), y0 = Math.floor(r * cellH);
      const w = Math.min(tW - x0, Math.ceil(cellW));
      const hPx = Math.min(tH - y0, Math.ceil(cellH));
      const cellCanvas = document.createElement('canvas');
      cellCanvas.width = w; cellCanvas.height = hPx;
      const cctx = cellCanvas.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(trimmedSheet, x0, y0, w, hPx, 0, 0, w, hPx);
      const cellData = cctx.getImageData(0, 0, w, hPx).data;
      const trimmed = trimWholeSheet({ off: cellCanvas, data: cellData, W: w, H: hPx });
      if (isHelmet) {
        spriteParts['helmet_' + (idx + 1)] = normalizeHeadCanvas(trimmed, false);
      } else {
        spriteParts[chestPrefix + (idx + 1)] = trimmed;
      }
    }
    return { clean: true, count: 30 };
  }
  if (sheetKey.startsWith('arms')) {
    const sheetNum = parseInt(sheetKey.replace('arms', ''), 10) || 1;
    const startSet = (sheetNum - 1) * 6 + 1;
    const bandH = prep.H / 6;
    let total = 0;
    for (let row = 0; row < 6; row++) {
      const ry0 = Math.floor(row * bandH);
      const rh = Math.min(prep.H - ry0, Math.ceil(bandH));
      total += sliceArmsBand(prep, startSet + row, ry0, rh);
    }
    return { clean: true, count: total };
  }
  if (sheetKey.startsWith('legs')) {
    const sheetNum = parseInt(sheetKey.replace('legs', ''), 10) || 1;
    const startSet = (sheetNum - 1) * 6 + 1;
    const bandH = prep.H / 6;
    let total = 0;
    for (let row = 0; row < 6; row++) {
      const ry0 = Math.floor(row * bandH);
      const rh = Math.min(prep.H - ry0, Math.ceil(bandH));
      total += sliceLegsBand(prep, startSet + row, ry0, rh);
    }
    return { clean: true, count: total };
  }

  const blobs = extractBlobs(prep, sheetKey === 'blood' ? 12 : 28);
  if (!blobs.length) {
    fallbackDirectSheet(sheetKey, img);
    return { clean: true, count: 0 };
  }
  if (sheetKey === 'blood') {
    const sortedByArea = [...blobs].sort((a, b) => b.area - a.area);
    spriteParts['blood_puddle'] = sortedByArea[0].canvas;
    const rest = blobs.filter(b => b !== sortedByArea[0]).sort((a, b) => a.cx - b.cx);
    ['blood_splatter_1', 'blood_splatter_2', 'blood_stain'].forEach((k, i) => {
      if (rest[i]) spriteParts[k] = rest[i].canvas;
    });
  }
  return { clean: true, count: blobs.length };
}

function scheduleUiRefresh() {
  if (uiRefreshTimer) clearTimeout(uiRefreshTimer);
  uiRefreshTimer = setTimeout(() => {
    uiRefreshTimer = null;
    if (artPacks) spriteStatusLabel.textContent = `Loaded ${Object.values(packState).filter(v => v === 'ready').length}/${Object.keys(artPacks).length} packs`;
    rebuildSliceGrid();
    renderCharacterCreationGrid();
    if (inventoryOpen) renderInventoryModal();
  }, 60);
}

function processSheet(sheetKey, img) {
  sourceSheetImgs[sheetKey] = img;
  const res = sliceModularSheet(sheetKey, img);
  const loadedCount = Object.keys(sourceSheetImgs).length;
  const totalCount = Object.keys(SHEET_FILES).length;
  const missingNames = Object.keys(SHEET_FILES).filter(k => !sourceSheetImgs[k]).map(k => SHEET_FILES[k]);
  spriteStatusLabel.textContent = `Loaded ${loadedCount}/${totalCount} sheets`;
  if (!res.clean) {
    showStatus(`Browser file:// security blocked slicing ${SHEET_FILES[sheetKey]}. Run via local server or re-select.`);
  } else if (missingNames.length === 0) {
    hideStatus();
  }
  scheduleUiRefresh();
}

// Slices the original sheets. Only used by tools/cut-sprites.py, the inspector, and when the ready-cut packs cannot be read.
function autoLoadAll(fresh = false) {
  const missing = [];
  const sheetEntries = Object.entries(SHEET_FILES);
  const totalAssets = sheetEntries.length + 9;
  let settledAssets = 0;
  let pendingSheets = sheetEntries.length;

  const onAssetSettled = (label) => {
    settledAssets++;
    const pct = Math.min(100, Math.round((settledAssets / totalAssets) * 100));
    if (loadingBarFillEl) loadingBarFillEl.style.width = pct + '%';
    if (loadingMetaEl) loadingMetaEl.textContent = `Loaded ${label} — ${pct}% (${settledAssets} / ${totalAssets})`;
    if (!initialLoadDone && settledAssets >= totalAssets) {
      initialLoadDone = true;
      if (loadingMetaEl) loadingMetaEl.textContent = `Ready — 100% (${totalAssets} / ${totalAssets})`;
      setTimeout(() => {
        if (loadingScreenEl) {
          loadingScreenEl.classList.add('fade-out');
          setTimeout(() => loadingScreenEl.classList.add('hidden'), 450);
        }
        if (mainMenuEl) mainMenuEl.classList.remove('hidden');
      }, 250);
    }
  };

  loadArenaLayers(onAssetSettled, fresh); loadCreatureSheets(fresh);
  sheetEntries.forEach(([sheetKey, fileName]) => {
    const img = new Image();
    img.onload = () => {
      processSheet(sheetKey, img);
      if (--pendingSheets === 0 && missing.length > 0) {
        showStatus(`Missing sheets (${missing.length}): ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '...' : ''}`);
      }
      onAssetSettled(fileName);
    };
    img.onerror = () => {
      missing.push(fileName); spriteStatusLabel.textContent = `Missing: ${missing.length} sheet(s)`;
      if (--pendingSheets === 0 && missing.length > 0) {
        showStatus(`Could not auto-load: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '...' : ''}`);
      }
      onAssetSettled(fileName);
    };
    img.src = assetUrl(fileName, fresh);
  });
}

function matchSheetKeyFromFilename(fileName) {
  const lower = fileName.toLowerCase();
  const base = lower.replace(/\.(png|webp|jpg|jpeg)$/, '');
  const entries = Object.entries(SHEET_FILES);
  const exact = entries.find(([k, fn]) => lower === fn.toLowerCase() || base === k.toLowerCase());
  if (exact) return exact[0];
  // Sort by longest key first so arms1 matches before arms
  const sorted = [...entries].sort((a, b) => b[0].length - a[0].length);
  return sorted.find(([k]) => base.includes(k.toLowerCase()))?.[0] || null;
}

function loadFileAsImage(file, cb) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { const img = new Image(); img.onload = () => cb(img); img.src = e.target.result; };
  reader.readAsDataURL(file);
}

document.getElementById('fileInput').addEventListener('change', e => {
  const files = Array.from(e.target.files || []);
  files.forEach(file => {
    const matchedKey = matchSheetKeyFromFilename(file.name);
    if (matchedKey) loadFileAsImage(file, img => processSheet(matchedKey, img));
  });
});
document.getElementById('pickSpriteBtn').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('uploadAltBtn').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('reloadBtn').addEventListener('click', reloadGameArt);
document.getElementById('bgTolSlider').addEventListener('input', e => {
  bgTolerance = parseInt(e.target.value, 10);
  document.getElementById('bgTolVal').textContent = bgTolerance;
  if (!Object.keys(sourceSheetImgs).length) { if (!sheetsAsked) { sheetsAsked = true; autoLoadAll(); } return; } // the full sheets are only needed for re-cutting
  Object.entries(sourceSheetImgs).forEach(([k, im]) => processSheet(k, im));
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  const files = Array.from(e.dataTransfer.files || []);
  files.forEach(file => {
    const matchedKey = matchSheetKeyFromFilename(file.name);
    if (matchedKey) loadFileAsImage(file, img => processSheet(matchedKey, img));
  });
});
const caveParts = {};
const caveSilhouettes = {};
const caveTinted = {};

function getColorMatchedCap(key) {
  if (caveTinted[key]) return caveTinted[key];
  const img = caveParts[key];
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const cctx = c.getContext('2d');
  cctx.drawImage(img, 0, 0);
  // Warm-neutral dark slate overlay to match 2-5.png under_bridge_arch tone
  cctx.globalCompositeOperation = 'source-atop';
  cctx.fillStyle = 'rgba(34, 30, 26, 0.24)';
  cctx.fillRect(0, 0, c.width, c.height);
  cctx.globalCompositeOperation = 'multiply';
  cctx.fillStyle = 'rgba(218, 212, 204, 1.0)';
  cctx.fillRect(0, 0, c.width, c.height);
  // Restore original alpha mask cleanly
  cctx.globalCompositeOperation = 'destination-in';
  cctx.drawImage(img, 0, 0);
  caveTinted[key] = c;
  return c;
}
const slopeCache = {};
const flatFloorCache = {};

function getFeatheredSlopeCanvas(sl, idx) {
  const cacheKey = `${idx}_${sl.style}_${sl.x1}_${sl.y1}_${sl.x2}_${sl.y2}`;
  if (slopeCache[cacheKey]) return slopeCache[cacheKey];
  const rimImg = sl.style === 'vine_slab'
    ? (caveParts.floor_vine_slab || caveParts.under_bridge_arch)
    : (caveParts.floor_flagstone_slab || caveParts.under_bridge_arch);
  if (!rimImg) return null;

  const minX = Math.min(sl.x1, sl.x2);
  const maxX = Math.max(sl.x1, sl.x2);
  const minY = Math.min(sl.y1, sl.y2);
  const maxY = Math.max(sl.y1, sl.y2);
  const padX = 28;
  const padTop = 70;
  const padBot = 210;
  const cw = Math.ceil((maxX - minX) + padX * 2);
  const ch = Math.ceil((maxY - minY) + padTop + padBot);
  const ox = minX - padX;
  const oy = minY - padTop;

  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const sctx = c.getContext('2d');

  const dx = sl.x2 - sl.x1, dy = sl.y2 - sl.y1;
  const dist = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const segW = 240;
  const segH = Math.round(segW * (rimImg.height / Math.max(1, rimImg.width)));
  const slTopOff = sl.style === 'vine_slab' ? 28 : 24;
  const steps = Math.max(3, Math.ceil(dist / 120));

  // Clip strictly to the slope horizontal span (+ small overlap) so rotated tiles NEVER poke up past x1/x2!
  sctx.save();
  sctx.beginPath();
  sctx.rect(padX - 18, 0, (maxX - minX) + 36, ch);
  sctx.clip();

  layFloor(sctx, sl.style === 'vine_slab' ? 'floor_vine_slab' : 'floor_flagstone_slab', sl.x1 - ox, sl.y1 - oy, sl.x2 - ox, sl.y2 - oy, 290, sl.style === 'vine_slab' ? 32 : 28, sl.style === 'vine_slab');
  // One continuous shadow under the whole slope instead of one per stone
  { const a = Math.atan2(dy, dx), nx = -Math.sin(a), ny = Math.cos(a), lg = sctx.createLinearGradient(sl.x1 - ox + nx * 42, sl.y1 - oy + ny * 42, sl.x1 - ox + nx * 145, sl.y1 - oy + ny * 145);
    lg.addColorStop(0, 'rgba(5, 6, 10, 0)'); lg.addColorStop(0.58, 'rgba(5, 6, 10, 0.78)'); lg.addColorStop(1, 'rgba(5, 6, 10, 1)'); sctx.globalCompositeOperation = 'source-atop'; sctx.fillStyle = lg; sctx.fillRect(0, 0, cw, ch); sctx.globalCompositeOperation = 'source-over'; }
  sctx.restore();

  // Smooth horizontal opacity feather on BOTH ends of the slope so there is ZERO hard vertical seam!
  const featherW = Math.min(72, Math.round((maxX - minX) * 0.24));
  sctx.globalCompositeOperation = 'destination-in';
  const maskG = sctx.createLinearGradient(padX - 18, 0, cw - padX + 18, 0);
  const totalSpan = Math.max(1, (maxX - minX) + 36);
  const fFrac = clamp(featherW / totalSpan, 0.05, 0.35);
  maskG.addColorStop(0.0, 'rgba(255,255,255,0)');
  maskG.addColorStop(fFrac, 'rgba(255,255,255,1)');
  maskG.addColorStop(1.0 - fFrac, 'rgba(255,255,255,1)');
  maskG.addColorStop(1.0, 'rgba(255,255,255,0)');
  sctx.fillStyle = maskG;
  sctx.fillRect(0, 0, cw, ch);

  const out = { canvas: c, ox, oy };
  slopeCache[cacheKey] = out;
  return out;
}

function getFeatheredFlatFloorCanvas(pl, idx, mainRim, topOff, runStart, runEnd, isFlag) {
  const key = `${idx}_${pl.style}_${runStart}_${runEnd}_${Boolean(pl.edgeL)}_${Boolean(pl.edgeR)}`;
  if (flatFloorCache[key]) return flatFloorCache[key];
  const spanW = Math.max(1, Math.ceil(runEnd - runStart));
  const segW = 290;
  const segH = Math.round(segW * (mainRim.height / Math.max(1, mainRim.width)));
  const padTop = 12;
  const ch = segH + padTop + 28;

  const c = document.createElement('canvas');
  c.width = spanW;
  c.height = ch;
  const fctx = c.getContext('2d');

  layFloor(fctx, isFlag ? 'floor_flagstone_slab' : 'floor_vine_slab', 0, padTop, spanW, padTop, segW, 0, !isFlag);

  // Feather left/right edges where flat floor meets a slope (no endcap on that side)
  {
    fctx.globalCompositeOperation = 'destination-in';
    const mg = fctx.createLinearGradient(0, 0, spanW, 0);
    const fL = clamp(60 / spanW, 0.02, 0.25);
    const fR = clamp(60 / spanW, 0.02, 0.25);
    mg.addColorStop(0.0, fL > 0 ? 'rgba(255,255,255,0)' : 'rgba(255,255,255,1)');
    if (fL > 0) mg.addColorStop(fL, 'rgba(255,255,255,1)');
    if (fR > 0) mg.addColorStop(1.0 - fR, 'rgba(255,255,255,1)');
    mg.addColorStop(1.0, fR > 0 ? 'rgba(255,255,255,0)' : 'rgba(255,255,255,1)');
    fctx.fillStyle = mg;
    fctx.fillRect(0, 0, spanW, ch);
  }

  const out = { canvas: c, x: runStart, y: pl.y - topOff - padTop };
  flatFloorCache[key] = out;
  return out;
}


// Generates and caches a pure-black silhouette version of any cave sprite for Hollow Knight-style foreground depth & seam-hiding
function getBlackSilhouette(key) {
  if (caveSilhouettes[key]) return caveSilhouettes[key];
  const img = caveParts[key];
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const cctx = c.getContext('2d');
  cctx.drawImage(img, 0, 0);
  cctx.globalCompositeOperation = 'source-in';
  cctx.fillStyle = '#05060a';
  cctx.fillRect(0, 0, c.width, c.height);
  caveSilhouettes[key] = c;
  return c;
}


// Where each piece really sits in its cell (left, top, right, bottom). Used when the browser will not let us read pixels, e.g. the game opened straight from disk.
const CAVE_ART_BOUNDS = {
  left_cap: [0.1228, 0.2361, 0.9275, 0.8889],
  center_floor: [0.0714, 0.2421, 0.9275, 0.8889],
  right_cap: [0.0714, 0.2361, 0.8772, 0.8889],
  crystal_floor: [0.0658, 0.246, 0.9196, 0.8948],
  stairs_up_right: [0.0938, 0.1369, 0.9263, 0.8948],
  stairs_up_left: [0.0748, 0.1369, 0.9074, 0.8948],
  floating_ledge: [0.0681, 0.244, 0.9174, 0.8611],
  stalagmite_pillar: [0.26, 0.1032, 0.7388, 0.9325],
  stone_bridge: [0.0614, 0.2421, 0.9386, 0.8948],
  stalactite_cluster: [0.1283, 0.0873, 0.875, 0.9206],
  stalactite_needle: [0.2578, 0.0913, 0.7444, 0.9603],
  stalactite_crystal: [0.2009, 0.0992, 0.798, 0.8968],
  stalagmite_tall: [0.1629, 0.0516, 0.8371, 0.9722],
  stalagmite_cluster: [0.1306, 0.0675, 0.8772, 0.9722],
  boulder_cluster: [0.1228, 0.1825, 0.8761, 0.9623],
  waterfall_stream: [0.2054, 0.0754, 0.7913, 1.0],
  waterfall_pool: [0.0658, 0.0774, 0.9342, 0.9325],
  crystal_cluster: [0.2121, 0.125, 0.7824, 0.9286],
  rope_bridge: [0.0636, 0.2798, 0.9364, 0.8333],
  wood_scaffold: [0.1708, 0.125, 0.8203, 0.9484],
  mining_crane: [0.2656, 0.0833, 0.6875, 0.9683],
  gothic_arch: [0.1473, 0.0694, 0.8527, 0.9623],
  ruined_pillar: [0.3103, 0.0655, 0.6842, 0.9643],
  ruined_stone_bridge: [0.067, 0.2103, 0.9342, 0.9524],
  brazier: [0.375, 0.0516, 0.6261, 0.9306],
  bonfire_shrine: [0.1473, 0.0694, 0.8538, 0.9405],
  hanging_cage: [0.4029, 0.0317, 0.6004, 0.9206],
  cap_cliff_l: [0.1719, 0.2659, 0.9487, 0.998],
  cap_cliff_r: [0.1127, 0.2659, 0.8895, 0.998],
  floor_vine_slab: [0.0525, 0.2579, 0.8382, 0.9702],
  cap_vine_l: [0.1719, 0.1786, 0.9475, 0.9325],
  cap_vine_r: [0.1127, 0.1786, 0.8895, 0.9306],
  floor_flagstone_slab: [0.0525, 0.2024, 0.8382, 0.9008],
  slope_vine_up_r: [0.1674, 0.1369, 0.9509, 0.8611],
  slope_vine_dn_r: [0.1094, 0.1091, 0.894, 0.8611],
  cap_flagstone_r: [0.0536, 0.127, 0.8348, 0.8571],
  fill_bedrock_crystal: [0.2243, 0.1324, 0.8259, 0.9345],
  fill_rock_earth: [0.1987, 0.1324, 0.8013, 0.9345],
  fill_crystal_veins: [0.1741, 0.1324, 0.7757, 0.9345],
  base_rubble_mound: [0.1864, 0.1558, 0.8571, 0.914],
  under_bridge_arch: [0.0011, 0.1535, 1.0, 0.8512],
  pillar_base_roots: [0.1786, 0.0907, 0.7746, 0.9302],
  cap_under_crystal: [0.2467, 0.0686, 0.7879, 0.8407],
  cap_under_stalact: [0.2422, 0.0662, 0.7533, 0.8382],
  debris_boulders: [0.1585, 0.1103, 0.7946, 0.8162],
  rock_cluster_crystal: [0.1004, 0.1726, 0.8906, 0.9325],
  rock_cluster_low: [0.125, 0.3492, 0.8772, 0.9087],
  rock_spire_cluster: [0.1741, 0.1647, 0.8393, 0.9266],
  rock_cluster_vine: [0.125, 0.2063, 0.8605, 0.9484],
  rock_stalagmite_group: [0.1496, 0.1349, 0.8493, 0.9286],
  rock_stepped_outcrop: [0.1138, 0.248, 0.8873, 0.9147],
  floor_vine_wide: [0.0658, 0.2401, 0.9196, 0.8929],
  rock_rubble_scatter: [0.1205, 0.3353, 0.8806, 0.9226],
  ledge_grey_float: [0.1462, 0.3433, 0.8605, 0.9226]
};
// Auto-trimming 3x3 transparent-PNG slicer for 2-1.png .. 2-6.png
// Supports custom rowBounds so taller/wider sprites (like 2-5.png row 1 & under-bridge arch) never clip.
function sliceCaveSheet3x3(img, keys, rowBounds = null) {
  const Wc = img.naturalWidth || img.width;
  const Hc = img.naturalHeight || img.height;
  const cw = Wc / 3;
  const rb = rowBounds && rowBounds.length === 4 ? rowBounds : [0, 1 / 3, 2 / 3, 1];
  const ALIASES = {
    left_cap: 'plat_rock_cap_l',
    center_floor: 'plat_rock_mid',
    right_cap: 'plat_rock_cap_r',
    crystal_floor: 'plat_crystal_mid',
    floating_ledge: 'ledge_float_rock',
    stone_bridge: 'bridge_stone_arch',
    rope_bridge: 'bridge_rope',
    wood_scaffold: 'scaffold_wood',
    ruined_stone_bridge: 'bridge_ruin_span',
    gothic_arch: 'ruin_arch_gothic',
    ruined_pillar: 'ruin_pillar_cap',
    brazier: 'prop_brazier',
    bonfire_shrine: 'shrine_bonfire',
    hanging_cage: 'prop_cage_hang',
    slope_rock_up_r: 'slope_up_right',
    slope_rock_dn_r: 'slope_down_right',
    stairs_ledge_r: 'stone_stairs_ledge',
    cliff_wall_l: 'cliff_wall_left',
    cliff_wall_r: 'cliff_wall_right',
    ladder_cave: 'cave_ladder',
    ledge_diag_steps: 'diag_stones',
    pillar_spiral: 'spiral_pillar',
    ledge_wood_wall: 'wall_wood_ledge',
    fill_bedrock_crystal: 'fill_masonry_dark',
    fill_crystal_veins: 'cliff_base_crystal',
    debris_boulders: 'prop_crates_barrels',
    base_rubble_mound: 'prop_chests_iron',
    pillar_base_roots: 'prop_racks_bones'
  };

  keys.forEach((k, idx) => {
    const col = idx % 3, row = Math.floor(idx / 3);
    const sx = Math.floor(col * cw);
    const sy = Math.floor(rb[row] * Hc);
    const sw = Math.max(1, Math.floor(cw));
    const sh = Math.max(1, Math.floor((rb[row + 1] - rb[row]) * Hc));
    const raw = document.createElement('canvas');
    raw.width = sw; raw.height = sh;
    const rctx = raw.getContext('2d', { willReadFrequently: true });
    rctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    let outCanvas = raw;
    try {
      const data = rctx.getImageData(0, 0, sw, sh).data;
      let minX = sw, maxX = -1, minY = sh, maxY = -1;
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          if (data[(y * sw + x) * 4 + 3] > 60) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX > minX && maxY > minY) {
        const tw = maxX - minX + 1, th = maxY - minY + 1;
        const trimmed = document.createElement('canvas');
        trimmed.width = tw; trimmed.height = th;
        trimmed.getContext('2d').drawImage(raw, minX, minY, tw, th, 0, 0, tw, th);
        outCanvas = trimmed;
      }
    } catch (_) {
      // file:// CORS fallback crop
      const b = CAVE_ART_BOUNDS[k] || [0.08, 0.08, 0.92, 0.92];
      const px = Math.floor(sw * b[0]), py = Math.floor(sh * b[1]);
      const tw = Math.max(1, Math.ceil(sw * b[2]) - px), th = Math.max(1, Math.ceil(sh * b[3]) - py);
      const trimmed = document.createElement('canvas');
      trimmed.width = tw; trimmed.height = th;
      trimmed.getContext('2d').drawImage(raw, px, py, tw, th, 0, 0, tw, th);
      outCanvas = trimmed;
    }

    caveParts[k] = outCanvas;
    if (ALIASES[k]) caveParts[ALIASES[k]] = outCanvas;
  });
}

// ---- Soft-edged art ---------------------------------------------------------------------------------
const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
// Fade out any side of a canvas; each value is the fraction of that dimension used for the ramp
function fadeEdges(c, { l = 0, r = 0, t = 0, b = 0 }) {
  const x = c.getContext('2d'), w = c.width, h = c.height; x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-in';
  const ramp = (g, from, to) => { [[0, 0], [0.25, 0.10], [0.5, 0.5], [0.75, 0.90], [1, 1]].forEach(([q, a]) => g.addColorStop(clamp(lerp(from, to, q), 0, 1), `rgba(0,0,0,${a})`)); x.fillStyle = g; x.fillRect(0, 0, w, h); };
  if (l) ramp(x.createLinearGradient(0, 0, w, 0), 0, l); if (r) ramp(x.createLinearGradient(w, 0, 0, 0), 0, r);
  if (t) ramp(x.createLinearGradient(0, 0, 0, h), 0, t); if (b) ramp(x.createLinearGradient(0, h, 0, 0), 0, b);
  x.globalCompositeOperation = 'source-over'; return c;
}
const softCache = {};
// Middle of a floor slab with a ramp on its left side: laid left to right, each tile melts into the one before it
function floorTile(key, flip) {
  const id = `tile_${key}_${flip}`, img = caveParts[key]; if (!img) return null; if (softCache[id]) return softCache[id];
  const x0 = img.width * 0.13, w = img.width * 0.74, c = makeCanvas(w, img.height), x = c.getContext('2d');
  if (flip) { x.translate(w, 0); x.scale(-1, 1); } x.drawImage(img, -x0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
  return (softCache[id] = { c: fadeEdges(c, { l: 0.24 }), raw: 0.74, step: 0.76 });
}
// Lay tiles along any straight run of ground. `segW` is the drawn width of the full, uncropped slab. `key` may be a list of slabs to take in turn
function layFloor(ctx2, key, x1, y1, x2, y2, segW, topOff, canFlip = true) {
  const keys = [key].flat(), img = caveParts[keys[0]]; if (!img) return; const dist = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1), tw = segW * 0.74, th = segW * img.height / img.width;
  ctx2.save(); ctx2.translate(x1, y1); ctx2.rotate(ang);
  for (let d = -tw * 0.3, i = 0; d < dist; d += tw * 0.76, i++) { const k = keys[i % keys.length], t = floorTile(k, canFlip && (keys.length > 1 ? i * 7 % 5 % 2 : i % 2) === 1); ctx2.drawImage(t.c, d, -topOff, tw, keys.length > 1 ? segW * caveParts[k].height / caveParts[k].width : th); }
  ctx2.restore();
}
// Cliff end piece: same scale as the floor, its inner side melts into the floor and its underside into shadow
function softCap(key, innerLeft) {
  const id = `cap_${key}_${innerLeft}`, img = caveParts[key]; if (!img) return null; if (softCache[id]) return softCache[id];
  const c = makeCanvas(img.width, img.height), x = c.getContext('2d'), w = c.width, h = c.height; x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  const g = x.createLinearGradient(innerLeft ? 0 : w, h, innerLeft ? w * 0.55 : w * 0.45, h * 0.30); g.addColorStop(0, 'rgba(5,6,10,1)'); g.addColorStop(0.45, 'rgba(5,6,10,0.72)'); g.addColorStop(1, 'rgba(5,6,10,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  return (softCache[id] = fadeEdges(c, innerLeft ? { l: 0.34 } : { r: 0.34 }));
}
// Background props sink into haze and into the ground; foreground ones become near-black shapes, slightly out of focus
function dressed(key, mode) {
  const id = `${mode}_${key}`, img = caveParts[key]; if (!img) return null; if (softCache[id]) return softCache[id];
  const near = mode === 'near'; let src = img; if (near || mode === 'pile') while (src.height > 300) { const hc = makeCanvas(src.width / 2, src.height / 2); hc.getContext('2d').drawImage(src, 0, 0, hc.width, hc.height); src = hc; }
  const c = makeCanvas(src.width, src.height), x = c.getContext('2d'), w = c.width, h = c.height; x.drawImage(src, 0, 0, w, h);
  x.globalCompositeOperation = 'source-atop';
  if (near) { x.fillStyle = 'rgba(5,7,11,0.90)'; x.fillRect(0, 0, w, h); }
  else if (mode === 'wall') { x.fillStyle = 'rgba(15,4,6,0.50)'; x.fillRect(0, 0, w, h); } // grown into the wall behind you, and as dark as that
  else if (mode === 'flesh') { // the Bleeding Dark's own art is dark and red already: only its foot sinks into the gloom
    if (key.startsWith('f_')) { x.globalCompositeOperation = 'color'; x.fillStyle = 'rgba(96,58,54,0.75)'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0, w, h); x.globalCompositeOperation = 'source-atop'; } // the ruins it swallowed are soaked
    x.fillStyle = `rgba(16,4,6,${key === 'c_throne' ? 0.34 : 0.16})`; x.fillRect(0, 0, w, h); const g = x.createLinearGradient(0, h * 0.45, 0, h); g.addColorStop(0, 'rgba(12,2,4,0)'); g.addColorStop(1, 'rgba(12,2,4,0.55)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  else {
    x.fillStyle = mode === 'ruin' ? 'rgba(20,27,38,0.34)' : 'rgba(17,26,37,0.46)'; x.fillRect(0, 0, w, h);
    const g = x.createLinearGradient(0, h * 0.35, 0, h); g.addColorStop(0, 'rgba(8,11,17,0)'); g.addColorStop(1, 'rgba(8,11,17,0.72)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  x.globalCompositeOperation = 'source-over';
  if (mode === 'flesh') return (softCache[id] = solidFlesh(key, c)); // solid to the foot: the floor is laid over it
  if (!near && mode !== 'wall') fadeEdges(c, { b: 0.05 });
  return (softCache[id] = c);
}
// Nothing in the Bleeding Dark may let the cave behind it show (user's rule). The throne has a skin of dark flesh behind its ribs and tusks, in the picture's own pixels
// (630 x 467), and the knight's soft edges are drawn in
const THRONE_BACK = [
  [[250, 40], [318, 40], [346, 88], [368, 150], [380, 205], [372, 262], [440, 262], [440, 380], [200, 380], [204, 262], [196, 205], [194, 150], [218, 88]],
  [[88, 172], [132, 222], [212, 256], [230, 385], [90, 385], [62, 300], [66, 225]], [[532, 172], [500, 208], [440, 250], [430, 385], [545, 385], [562, 300], [552, 225]]
];
function solidFlesh(key, c) {
  if (key !== 'c_throne' && key !== 'c_knight') return c; const o = makeCanvas(c.width, c.height), x = o.getContext('2d');
  if (key === 'c_knight') { for (let i = 0; i < 6; i++) x.drawImage(c, 0, 0); return o; }
  const wall = caveParts.c_wall; x.save(); x.scale(c.width / 630, c.height / 467); x.lineJoin = 'round'; x.beginPath(); THRONE_BACK.forEach(p => { p.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath(); }); x.fillStyle = x.strokeStyle = '#1a0507'; x.lineWidth = 10; x.stroke(); x.fill();
  if (wall) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.34; x.drawImage(wall, 0, 0, 630, 630); } x.restore(); x.drawImage(c, 0, 0); return o;
}
// Wispy fog, painted once from hundreds of faint strokes so no single round blob is ever visible
const fogArt = [];
function fogSprite(i) {
  if (!fogArt.length) for (let n = 0; n < 3; n++) {
    const c = makeCanvas(640, 260), x = c.getContext('2d'); let s = 91 + n * 57; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let j = 0; j < 210; j++) {
      const a = rnd() * Math.PI * 2, q = Math.sqrt(rnd()), px = 320 + Math.cos(a) * q * 235, py = 130 + Math.sin(a) * q * 66 + Math.sin(px * 0.021 + n) * 20, r = 16 + rnd() * 46;
      x.save(); x.translate(px, py); x.scale(2.1, 0.8); const g = x.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, 'rgba(168,196,216,0.05)'); g.addColorStop(1, 'rgba(168,196,216,0)'); x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2); x.restore();
    }
    fogArt.push(c);
  }
  return fogArt[i % 3];
}

// =========================================================================
// ART PACKS: small ready-cut files made from the sheets above by tools/cut-sprites.py.
//   1. `basePacks()` and the arena load first, then the menu appears.
//   2. The cave and skill effects follow quietly while the player is on the menu.
//   3. `whenArtReady(packs, go)` holds New Game / Continue / Sandbox only if something is still missing.
//   4. Any gear drawn for the first time (inventory, PvP opponent, NPC) is fetched by `wantGear()`.
//   5. A boss behind a gate is fetched by updateGates() as the player comes near.
// If the pack list cannot be read (game opened straight from disk) the original sheets are sliced instead.
// =========================================================================
let artPacks = null, artFresh = false;     // name -> { file, hash, bytes, parts: [[x, y, w, h, ...names]] }
const packState = {}, thumbParts = {};     // packState: undefined | 'queued' | 'loading' | 'ready' | 'failed'
const packQueue = [], artWaiters = new Set();
let packsActive = 0;
const isPack = name => Boolean(artPacks) && Object.prototype.hasOwnProperty.call(artPacks, name);
const packSettled = name => packState[name] === 'ready';

function fetchImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img)); // decoded off the main thread, so no hitch in play
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}
async function fetchImageRetry(url) {
  for (let i = 0; ; i++) {
    try { return await fetchImage(url); }
    catch (err) { if (i >= 2) throw err; await new Promise(r => setTimeout(r, 500 * (i + 1) * (i + 1))); }
  }
}
function unpackArt(name, img) {
  const thumbs = name.startsWith('thumbs'), cave = /^(cave|forest|flesh|way)_/.test(name);
  artPacks[name].parts.forEach(([x, y, w, h, ...names]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
    names.forEach(n => {
      if (thumbs) { thumbParts[n] = c; return; }
      if (cave) { caveParts[n] = c; return; }
      spriteParts[n] = c;
      const fx = /^vfx_q(\d+)_(\d+)$/.exec(n);
      if (fx) (vfxFrames[fx[1]] = vfxFrames[fx[1]] || [])[Number(fx[2])] = c;
    });
  });
}
function pumpPacks() {
  while (packsActive < 6 && packQueue.length) {
    const name = packQueue.shift(), p = artPacks[name];
    packsActive++; packState[name] = 'loading';
    fetchImageRetry(`${p.file}?h=${p.hash}${artFresh ? '&t=' + Date.now() : ''}`)
      .then(img => { unpackArt(name, img); return relief.on && dressRelief(name); }).then(() => { packState[name] = 'ready'; }, () => { packState[name] = 'failed'; setTimeout(() => { if (packState[name] === 'failed') delete packState[name]; }, 15000); }) // free to be asked for again later
      .then(() => { packsActive--; if (!name.startsWith('thumbs')) scheduleUiRefresh(); artWaiters.forEach(w => w()); pumpPacks(); });
  }
}
// `urgent` jumps the queue. Failed packs are tried again only when `retry` is set, so drawing never hammers a dead link.
function requestPacks(names, urgent = false, retry = false) {
  names.forEach(name => {
    if (!isPack(name)) return;
    const st = packState[name];
    if (st === 'queued') { if (urgent) { packQueue.splice(packQueue.indexOf(name), 1); packQueue.unshift(name); } return; }
    if (st && !(st === 'failed' && retry)) return;
    packState[name] = 'queued';
    if (urgent) packQueue.unshift(name); else packQueue.push(name);
  });
  pumpPacks();
}

const artPacksOf = g => { // the greatswords' and maces' Q moves (js/greatsword-arts.js, js/mace-arts.js)
  const has = (a, b = a) => [g.sword, g.alt].some(i => i >= a && i <= b); if (g.plain || (!has(16, 30) && !has(46, 60) && !has(3) && !has(31, 45))) return []; // `plain`: an enemy, who has no Q move to load
  return [...(has(16, 30) || has(60) || has(3) ? ['arts'] : []), ...(has(17) ? ['drake'] : []), ...(has(46, 60) || has(36) ? ['maces'] : []), ...(has(55) ? ['whelp'] : []), ...[g.sword, g.alt].filter(i => i >= 31 && i <= 45).map(i => 'bowfx_' + (i - 30))]; // 60 borrows the block of ice, the High-Elf Blade (3) the energy blast
};
const gearPacks = g => !g ? [] : [
  'head_' + (g.head || 'nosferatu'), 'helmet_' + g.helmet, 'chest_' + (g.chest || 1), 'arms_' + (g.arms || 1), 'legs_' + (g.legs || 1),
  'sword_' + (g.sword || 1), 'sword_' + g.alt, 'shield_' + g.shield, ...artPacksOf(g) // `alt`: the second weapon, ready to be swapped to. Sword 0 is the same art as sword 1
].filter(isPack);
// Called for every figure drawn, so it only does work when the gear object holds something new
function wantGear(g) {
  if (!artPacks || !g) return;
  const missing = n => isPack(n) && !packState[n];
  if (missing('head_' + g.head) || missing('helmet_' + g.helmet) || missing('chest_' + g.chest) || missing('arms_' + g.arms)
    || missing('legs_' + g.legs) || missing('sword_' + g.sword) || missing('sword_' + g.alt) || missing('shield_' + g.shield) || artPacksOf(g).some(missing)) requestPacks(gearPacks(g), true);
}
const vfxPacks = () => Object.keys(artPacks || {}).filter(n => n.startsWith('vfx_') || n === 'guard');
// Set 1, the first head, sword and shields are what the renderer falls back to while something else is on its way
const basePacks = () => ['thumbs', 'thumbs_weapons', 'thumbs_armor', 'blood', 'shield_s1', 'shield_s4', ...gearPacks({}), ...gearPacks(player.gear), ...gearPacks(enemy.gear)];
const bossPacks = b => b.kind ? creaturePacks(b.kind).filter(isPack) : [...gearPacks({ shield: 'none', ...b.gear }), ...(b.ambush ? regionPacks(REGIONS[b.gate.next]).filter(isPack) : [])]; // an ambush carries you straight into the next region, so that must be in too
// How much of a boss's art is in, 0 to 1. Once complete it stays complete: a reload from the inspector keeps the old pictures until the new ones land.
const bossArtIn = new Set();
function bossArtShare(b) {
  if (bossArtIn.has(b.id)) return 1;
  const need = bossPacks(b), share = artPacks ? need.filter(packSettled).length / Math.max(1, need.length) : Number(initialLoadDone);
  if (share >= 1 || (artPacks && !need.length)) { bossArtIn.add(b.id); return 1; }
  return share;
}
// Fetch a region ahead of time, behind anything more pressing. Unknown ids do nothing.
function preloadRegion(id) {
  const r = REGIONS[id]; if (!r) return;
  requestPacks(regionPacks(r), false, true); r.art.layers.forEach(loadLayer);
}
function regionPacks(r = newGameRegion()) { // everything that can appear in a region
  const item = { sword: 'sword_', shield: 'shield_', helmet: 'helmet_', chest: 'chest_', arms: 'arms_', legs: 'legs_' };
  return [
    ...r.art.packs, ...vfxPacks(),
    ...r.enemies.flatMap(e => e.kind ? creaturePacks(e.kind) : gearPacks(buildEnemyInstance(e, 0).gear)), ...r.bosses.filter(b => !b.gate).flatMap(bossPacks), // a gated boss loads as you approach
    ...NPC_DEFS.filter(d => inRegion(d, r)).flatMap(d => gearPacks({ ...NPC_GEAR, ...d.gear })),
    ...[...r.loot, ...r.enemies.flatMap(e => e.drop || [])].filter(l => item[l.slot]).map(l => item[l.slot] + l.itemId)
  ];
}
const PRELOAD_BAG = 60; // a bag fuller than this (Give All Items) is not fetched ahead: the bag shows its small pictures, and gear loads as it is put on
const ownedPacks = o => { const l = bagPacks(o); return l.length > PRELOAD_BAG ? [] : l; };
const bagPacks = o => !o ? [] : [
  ...((o.keys || []).includes('dragon_heart') ? ['flesh_heart'] : []),
  ...(o.swords || []).map(i => 'sword_' + (i || 1)), ...(o.shields || []).map(i => 'shield_' + i), ...(o.helmets || []).map(i => 'helmet_' + i),
  ...(o.chests || []).map(i => 'chest_' + i), ...(o.arms || []).map(i => 'arms_' + i), ...(o.legs || []).map(i => 'legs_' + i)
];

// Big single pictures that are not cut up
const LAYERS = { bg: 'background/1-1.webp', fg: 'background/1-0.webp', caveBg: 'background/2-0.jpeg', forestBg: 'background/forest/backdrop.webp', forestLine: 'background/parts/forest_line.webp',
  bloodFar: 'background/parts/blood_far.webp', bloodMid: 'background/parts/blood_pillars.webp', bloodTop: 'background/parts/blood_top.webp', bloodLow: 'background/parts/blood_low.webp' }, layerJobs = {};
function loadLayer(key) {
  return layerJobs[key] = layerJobs[key] || fetchImageRetry(assetUrl(LAYERS[key], artFresh)).then(img => relief.on ? dressLayer(key, img).then(() => img) : img).then(img => { arenaLayers[key] = img; arenaLayers[key + 'Ready'] = true; }, () => { layerJobs[key] = null; }).then(() => artWaiters.forEach(w => w()));
}

function setLoadingBar(pct, text) {
  if (loadingBarFillEl) loadingBarFillEl.style.width = pct + '%';
  if (loadingMetaEl) loadingMetaEl.textContent = text;
}
let artHold = false; // one wait at a time: a double tap must not start the game twice
// Run `go` once every pack and layer is in. Shows the loading screen only if there is something to wait for.
function whenArtReady(names, layers, go) {
  if (!artPacks) { go(); return; }
  if (artHold) return;
  const need = [...new Set(names)].filter(isPack), size = n => artPacks[n].bytes;
  const settle = () => { if (need.some(n => n.startsWith('cave_'))) arenaLayers.caveReady = true; go(); };
  const done = () => need.every(packSettled) && layers.every(k => arenaLayers[k + 'Ready']);
  if (done()) { settle(); return; }
  artHold = true;
  const ask = retry => { requestPacks([...need].reverse(), true, retry); layers.forEach(loadLayer); };
  loadingScreenEl.classList.remove('hidden', 'fade-out'); setLoadingBar(0, 'Loading... 0%');
  const total = need.reduce((s, n) => s + size(n), 0) + layers.length * 2e6;
  const check = () => {
    const got = need.reduce((s, n) => s + (packSettled(n) ? size(n) : 0), 0) + layers.filter(k => arenaLayers[k + 'Ready']).length * 2e6;
    const pct = Math.min(100, Math.round(got / Math.max(1, total) * 100)), left = need.filter(n => !packSettled(n));
    if (done()) {
      artWaiters.delete(check); setLoadingBar(100, 'Ready — 100%'); artHold = false; settle();
      // let the first frame paint behind the screen before lifting it
      requestAnimationFrame(() => requestAnimationFrame(() => { loadingScreenEl.classList.add('fade-out'); setTimeout(() => { if (!artHold) loadingScreenEl.classList.add('hidden'); }, 450); }));
    } else if (left.every(n => packState[n] === 'failed') && layers.every(k => arenaLayers[k + 'Ready'] || !layerJobs[k])) {
      setLoadingBar(pct, 'Connection problem — tap here to try again');
      loadingScreenEl.addEventListener('click', () => { setLoadingBar(pct, `Loading... ${pct}%`); ask(true); }, { once: true });
    } else setLoadingBar(pct, `Loading... ${pct}%`);
  };
  artWaiters.add(check); ask(true); check();
}

async function loadGameArt(fresh = false) {
  if (location.protocol !== 'file:') {
    try {
      const res = await fetch('data/sprite-packs.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      artPacks = await res.json(); if (mobileGfx) Object.values(artPacks).forEach(p => { if (p.small) Object.assign(p, p.small); }); // the same pictures cut smaller, for a phone's memory
    } catch (err) { console.warn('data/sprite-packs.json not loaded, slicing the full sheets:', err.message); }
  }
  if (!artPacks) { autoLoadAll(fresh); return; }
  artFresh = fresh;
  whenArtReady(basePacks(), ['bg', 'fg'], () => {
    initialLoadDone = true; mainMenuEl.classList.remove('hidden'); renderCharacterCreationGrid();
    requestPacks(regionPacks()); newGameRegion().art.layers.forEach(loadLayer);
  });
}
// Inspector "Reload": fetch again whatever is loaded now
function reloadGameArt() {
  if (!artPacks) { autoLoadAll(true); return; }
  artFresh = true; const names = Object.keys(packState).filter(n => packState[n] === 'ready' || packState[n] === 'failed');
  names.forEach(n => { delete packState[n]; }); requestPacks(names);
}

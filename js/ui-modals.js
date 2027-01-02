'use strict';

// UI-MODALS: inventory, character creation, save slots, options, animation tester, fullscreen and touch controls.

const deathOverlay = document.getElementById('deathOverlay');

function rebuildSliceGrid() {
  const grid = document.getElementById('sliceGrid');
  grid.innerHTML = '';
  const allKeys = Object.keys(spriteParts);
  document.getElementById('sliceCount').textContent = allKeys.length;
  const cId = player.gear.chest || 1, aId = player.gear.arms || 1, lId = player.gear.legs || 1;
  const previewKeys = [
    player.gear.helmet ? `helmet_${player.gear.helmet}` : `head_${player.gear.head}`,
    `chest_${cId}`,
    `arms_${aId}_upper_arm_fg`, `arms_${aId}_forearm_fg`, `arms_${aId}_forearm_block_palm`,
    `legs_${lId}_hips`, `legs_${lId}_thigh_fg`, `legs_${lId}_shin_fg`, `legs_${lId}_boot_fg`,
    `legs_${lId}_thigh_bg`, `legs_${lId}_shin_bg`, `legs_${lId}_boot_bg`,
    'sword', 'shield_s1', 'shield_s2'
  ].filter(k => spriteParts[k]);
  previewKeys.forEach(k => {
    const card = document.createElement('div'); card.className = 'slice-card';
    const c = document.createElement('canvas'); const src = spriteParts[k];
    c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
    const lbl = document.createElement('span'); lbl.textContent = k;
    card.appendChild(c); card.appendChild(lbl); grid.appendChild(card);
  });
}
let inventoryOpen = false;
let activeInvTab = 'weapons';

const btnInventory = document.getElementById('btnInventory');
const invModal = document.getElementById('invModal');
const invEquippedBar = document.getElementById('invEquippedBar');
const invTabs = document.getElementById('invTabs');
const invGrid = document.getElementById('invGrid');
const btnCloseInv = document.getElementById('btnCloseInv');

function getArmorSetMeta(id) {
  return ARMOR_SETS.find(s => s.id === id) || ARMOR_SETS[0];
}

function drawThumbnailToCanvas(c, img) {
  const cx = c.getContext('2d');
  cx.clearRect(0, 0, c.width, c.height);
  if (!img) return;
  const pad = 6;
  const scale = Math.min((c.width - pad * 2) / Math.max(1, img.width), (c.height - pad * 2) / Math.max(1, img.height));
  const dw = img.width * scale, dh = img.height * scale;
  cx.drawImage(img, (c.width - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
}

function drawCompositeThumb(c, imgA, imgB) {
  const cx = c.getContext('2d');
  cx.clearRect(0, 0, c.width, c.height);
  if (imgA && imgB) {
    const half = c.width * 0.5;
    const drawHalf = (img, ox) => {
      const s = Math.min((half - 4) / Math.max(1, img.width), (c.height - 10) / Math.max(1, img.height));
      const dw = img.width * s, dh = img.height * s;
      cx.drawImage(img, ox + (half - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
    };
    drawHalf(imgA, 0);
    drawHalf(imgB, half);
  } else {
    drawThumbnailToCanvas(c, imgA || imgB);
  }
}

let bagShelf = ''; // which kind of weapon the bag shows; empty: the kind in the chosen slot
let bagSlot = 0; // which of the two weapons the bag is choosing
const thumbOf = key => spriteParts[key] || thumbParts[key];
function renderInventoryModal() {
  const helmetMeta = player.gear.helmet ? getArmorSetMeta(player.gear.helmet) : null;
  const chestMeta = getArmorSetMeta(player.gear.chest);
  const armsMeta = getArmorSetMeta(player.gear.arms);
  const legsMeta = getArmorSetMeta(player.gear.legs);
  const second = Number.isInteger(player.gear.alt) ? player.gear.alt : null; if (activeInvTab !== 'weapons') bagSlot = 0;
  const shieldMeta = player.gear.shield && player.gear.shield !== 'none'
    ? (SHIELD_ROSTER.find(s => s.id === player.gear.shield) || SHIELD_ROSTER[0])
    : null;

  invEquippedBar.innerHTML = `
      <div class="inv-slot-card">
        <div class="inv-slot-top">
          <span class="inv-slot-title">Weapons ${cap('KeyC')}</span>
          ${second !== null ? '<button class="inv-unequip-btn" id="btnUnequipSecond">Unequip 2nd</button>' : ''}
        </div>
        <div class="inv-slot-val">${weaponName(player.gear.sword)}${second !== null ? ' + ' + weaponName(second) : ''}</div>
      </div>
      <div class="inv-slot-card">
        <div class="inv-slot-top">
          <span class="inv-slot-title">Shield (Optional)</span>
          ${shieldMeta ? '<button class="inv-unequip-btn" id="btnUnequipShield">Unequip</button>' : ''}
        </div>
        <div class="inv-slot-val">${shieldMeta ? shieldMeta.name : 'None'}</div>
      </div>
      <div class="inv-slot-card">
        <div class="inv-slot-top">
          <span class="inv-slot-title">Helmet (Optional)</span>
          ${helmetMeta ? '<button class="inv-unequip-btn" id="btnUnequipHelmet">Unequip</button>' : ''}
        </div>
        <div class="inv-slot-val">${helmetMeta ? `#${helmetMeta.id} ${pieceName(helmetMeta, 'helmet')}` : 'None (Showing Head)'}</div>
      </div>
      <div class="inv-slot-card">
        <div class="inv-slot-top"><span class="inv-slot-title">Chest (Required)</span></div>
        <div class="inv-slot-val">#${chestMeta.id} ${pieceName(chestMeta, 'chest')}</div>
      </div>
      <div class="inv-slot-card">
        <div class="inv-slot-top"><span class="inv-slot-title">Arms (Required)</span></div>
        <div class="inv-slot-val">#${armsMeta.id} ${pieceName(armsMeta, 'arms')}</div>
      </div>
      <div class="inv-slot-card">
        <div class="inv-slot-top"><span class="inv-slot-title">Legs (Required)</span></div>
        <div class="inv-slot-val">#${legsMeta.id} ${pieceName(legsMeta, 'legs')}</div>
      </div>
    `;

  const unequipBtn = document.getElementById('btnUnequipHelmet');
  if (unequipBtn) {
    unequipBtn.addEventListener('click', () => {
      player.gear.helmet = null;
      renderInventoryModal();
      rebuildSliceGrid();
    });
  }
  document.getElementById('btnUnequipSecond')?.addEventListener('click', () => { player.gear.alt = null; syncSwapButton(); renderInventoryModal(); });
  const unequipShieldBtn = document.getElementById('btnUnequipShield');
  if (unequipShieldBtn) {
    unequipShieldBtn.addEventListener('click', () => {
      player.gear.shield = 'none';
      document.getElementById('btnShield').textContent = 'Shield: None';
      renderInventoryModal();
      rebuildSliceGrid();
    });
  }

  invTabs.querySelectorAll('.inv-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === activeInvTab);
  });

  invModal.classList.toggle('on-weapons', activeInvTab === 'weapons'); bagSummary();
  invGrid.innerHTML = '';

  if (activeInvTab === 'weapons') {
    // Two slots: choose which one to fill, then the weapon
    const pick = document.createElement('div'); pick.className = 'inv-slots';
    [['In hand', player.gear.sword], ['Second weapon', second]].forEach(([label, id], i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn inv-slot-pick' + (bagSlot === i ? ' active' : ''); b.setAttribute('aria-pressed', bagSlot === i);
      b.textContent = `${label}: ${id === null ? 'none' : weaponName(id)}`; b.addEventListener('click', () => { bagSlot = i; bagShelf = ''; renderInventoryModal(); }); pick.appendChild(b);
    });
    invGrid.appendChild(pick);
    const owned = id => !ownedInventory || ownedInventory.swords.includes(id);
    // One button per kind, so nobody has to scroll past the swords to find a bow
    const kinds = [['sword', 'Swords'], ...Object.entries(WEAPON_KINDS).map(([k, w]) => [k, w.title]), ['shield', 'Shields']].filter(([k]) => k === 'shield' || (k === 'sword' ? SWORD_ROSTER : WEAPON_ROSTER.filter(w => w.kind === k)).some(w => owned(w.id)));
    const inSlot = bagSlot ? second : player.gear.sword, want = bagShelf || (inSlot === null ? kinds[0][0] : kindOf(inSlot)), show = kinds.some(([k]) => k === want) ? want : kinds[0][0];
    const chips = document.createElement('div'); chips.className = 'inv-kinds';
    kinds.forEach(([k, label]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'inv-tab' + (k === show ? ' active' : ''); b.textContent = label; b.setAttribute('aria-pressed', k === show); b.addEventListener('click', () => { bagShelf = k; renderInventoryModal(); invGrid.scrollTop = 0; }); chips.appendChild(b); });
    invGrid.appendChild(chips);
    const shelf = (title, list, line) => {
      const mine = list.filter(w => owned(w.id)); if (!mine.length) return;
      const head = document.createElement('div'); head.className = 'inv-section-header'; head.textContent = title; invGrid.appendChild(head);
      mine.forEach(w => {
        const at = player.gear.sword === w.id ? 'In hand' : second === w.id ? 'Second' : '', btn = document.createElement('button'); btn.type = 'button';
        btn.className = 'inv-item' + ((bagSlot ? second : player.gear.sword) === w.id ? ' equipped' : '');
        const c = document.createElement('canvas'); c.width = 72; c.height = 72; drawThumbnailToCanvas(c, thumbOf('sword_' + (w.id || 1)));
        const name = document.createElement('span'); name.className = 'inv-item-name'; name.textContent = w.name;
        const text = document.createElement('span'); text.className = 'inv-item-skill'; text.textContent = at || line(w);
        btn.append(c, name, text, weaponLines(w.id)); btn.addEventListener('click', () => { equipWeapon(w.id, bagSlot); renderInventoryModal(); rebuildSliceGrid(); }); invGrid.appendChild(btn);
      });
    };
    if (bagSlot && second !== null && show !== 'shield') {
      const none = document.createElement('button'); none.type = 'button'; none.className = 'btn inv-none'; none.textContent = `Put away ${weaponName(second)}`; none.addEventListener('click', () => { player.gear.alt = null; syncSwapButton(); renderInventoryModal(); }); chips.appendChild(none);
    }
    if (show === 'sword') shelf('Swords (Q: skill)', SWORD_ROSTER, w => `Q: ${w.skill}`);
    Object.entries(WEAPON_KINDS).forEach(([kind, k]) => show === kind && shelf(`${k.title} (${k.tag})`, WEAPON_ROSTER.filter(w => w.kind === kind), w => ART_LIST[w.id] ? `Q: ${ART_LIST[w.id].name}` : k.name));
    if (show !== 'shield') return;

    const shHeader = document.createElement('div');
    shHeader.className = 'inv-section-header';
    shHeader.textContent = 'Shields (15)';
    invGrid.appendChild(shHeader);

    const noShBtn = document.createElement('button');
    noShBtn.type = 'button';
    noShBtn.className = 'inv-item' + (player.gear.shield === 'none' ? ' equipped' : '');
    const nc = document.createElement('canvas'); nc.width = 72; nc.height = 72;
    const nName = document.createElement('span'); nName.className = 'inv-item-name'; nName.textContent = 'No Shield';
    const nTag = document.createElement('span'); nTag.className = 'inv-item-tag'; nTag.textContent = 'Unequip';
    noShBtn.appendChild(nc); noShBtn.appendChild(nName); noShBtn.appendChild(nTag);
    noShBtn.addEventListener('click', () => {
      player.gear.shield = 'none';
      document.getElementById('btnShield').textContent = 'Shield: None';
      renderInventoryModal();
      rebuildSliceGrid();
    });
    invGrid.appendChild(noShBtn);

    SHIELD_ROSTER.filter(sh => !ownedInventory || ownedInventory.shields.includes(sh.id)).forEach(sh => {
      const isEquipped = player.gear.shield === sh.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inv-item' + (isEquipped ? ' equipped' : '');
      const c = document.createElement('canvas'); c.width = 72; c.height = 72;
      const src = thumbOf('shield_' + sh.id);
      drawThumbnailToCanvas(c, src);
      const name = document.createElement('span'); name.className = 'inv-item-name'; name.textContent = sh.name;
      const tag = document.createElement('span'); tag.className = 'inv-item-tag'; tag.textContent = sh.round ? 'Round' : 'Kite';
      btn.append(c, name, tag, shieldLines(sh.id));
      btn.addEventListener('click', () => {
        player.gear.shield = sh.id;
        document.getElementById('btnShield').textContent = 'Shield: ' + sh.name;
        renderInventoryModal();
        rebuildSliceGrid();
      });
      invGrid.appendChild(btn);
    });
    return;
  }

  if (activeInvTab === 'keys') { // things to open doors with: nothing to put on
    const mine = ((ownedInventory && ownedInventory.keys) || []).filter(id => KEY_ITEMS[id]);
    if (!mine.length) { const p = document.createElement('p'); p.className = 'inv-empty'; p.textContent = 'You have not found any key items yet.'; invGrid.appendChild(p); return; }
    mine.forEach(id => {
      const box = document.createElement('div'); box.className = 'inv-item inv-key'; const c = document.createElement('canvas'); c.width = c.height = 144; c.getContext('2d').drawImage(keyPicture(id), 0, 0);
      const name = document.createElement('span'); name.className = 'inv-item-name'; name.textContent = KEY_ITEMS[id].name; const text = document.createElement('span'); text.className = 'inv-item-skill'; text.textContent = KEY_ITEMS[id].text; box.append(c, name, text); invGrid.appendChild(box);
    });
    return;
  }

  if (activeInvTab === 'helmet') {
    const noneBtn = document.createElement('button');
    noneBtn.type = 'button';
    noneBtn.className = 'inv-item' + (!player.gear.helmet ? ' equipped' : '');
    const c = document.createElement('canvas'); c.width = 72; c.height = 72;
    drawThumbnailToCanvas(c, thumbOf('head_' + player.gear.head));
    const name = document.createElement('span'); name.className = 'inv-item-name'; name.textContent = 'No Helmet (Show Head)';
    const tag = document.createElement('span'); tag.className = 'inv-item-tag'; tag.textContent = 'Unequip';
    noneBtn.appendChild(c); noneBtn.appendChild(name); noneBtn.appendChild(tag);
    noneBtn.addEventListener('click', () => {
      player.gear.helmet = null;
      renderInventoryModal();
      rebuildSliceGrid();
    });
    invGrid.appendChild(noneBtn);
  }

  ARMOR_SETS.filter(set => {
    if (!ownedInventory) return true;
    const key = activeInvTab === 'chest' ? 'chests' : (activeInvTab === 'helmet' ? 'helmets' : activeInvTab);
    return (ownedInventory[key] || []).includes(set.id);
  }).forEach(set => {
    const isEquipped = player.gear[activeInvTab] === set.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'inv-item' + (isEquipped ? ' equipped' : '');
    const c = document.createElement('canvas'); c.width = 72; c.height = 72;

    if (activeInvTab === 'helmet') {
      drawThumbnailToCanvas(c, thumbOf('helmet_' + set.id));
    } else if (activeInvTab === 'chest') {
      drawThumbnailToCanvas(c, thumbOf('chest_' + set.id));
    } else if (activeInvTab === 'arms') {
      drawCompositeThumb(c, thumbOf(`arms_${set.id}_upper_arm_fg`), thumbOf(`arms_${set.id}_forearm_fg`));
    } else if (activeInvTab === 'legs') {
      drawCompositeThumb(c, thumbOf(`legs_${set.id}_hips`), thumbOf(`legs_${set.id}_shin_fg`));
    }

    const name = document.createElement('span'); name.className = 'inv-item-name'; name.textContent = `#${set.id} ${pieceName(set, activeInvTab)}`;
    const tag = document.createElement('span'); tag.className = `inv-item-tag ${set.weight}`; tag.textContent = set.weight;
    btn.append(c, name, tag, armorLines(activeInvTab, set.id));

    btn.addEventListener('click', () => {
      if (activeInvTab === 'helmet') {
        player.gear.helmet = (player.gear.helmet === set.id) ? null : set.id;
      } else {
        player.gear[activeInvTab] = set.id;
      }
      renderInventoryModal();
      rebuildSliceGrid();
    });
    invGrid.appendChild(btn);
  });
}

// Opened by one of the players: in local co-op it shows and changes that one's gear
function openBag(i) { if (brawlLocked()) { showWorldToast('GEAR IS LOCKED UNTIL THE NEXT MATCH'); return; } if (i < 0 || !upright(bodyOf(i)) && couch.on) return; if (couch.on) { couch.lead = i; become(i); } setInventoryOpen(true); }
function setInventoryOpen(open) {
  if (open && !inventoryOpen) AUDIO.playWorld('menu_open');
  inventoryOpen = open; document.getElementById('invTitle').textContent = couch.on ? `PLAYER ${couch.cur + 1} EQUIPMENT` : 'EQUIPMENT INVENTORY';
  invModal.classList.toggle('hidden', !open);
  btnInventory.classList.toggle('active', open);
  if (open) {
    for (const k in keys) keys[k] = false;
    renderInventoryModal();
  }
}

btnInventory.addEventListener('click', () => { if (inventoryOpen) setInventoryOpen(false); else openBag(couch.cur); });
btnCloseInv.addEventListener('click', () => setInventoryOpen(false));
invTabs.addEventListener('click', e => {
  const tab = e.target.closest('.inv-tab');
  if (!tab) return;
  activeInvTab = tab.dataset.tab;
  renderInventoryModal();
});

const INSPECT_LIST = [
  ['idle', 'Idle Stance'], ['walk', 'Walk Cycle'], ['run', 'Sprint Run'], ['crouch', 'Crouch'], ['block', 'Shield Block'], ['parry', 'Shield Parry'], ['parried', 'Parried (Stunned)'],
  ['light1', 'Light Slash 1'], ['light2', 'Light Slash 2'], ['light3', 'Light Thrust 3'], ['heavy', 'Heavy Cleave'],
  ['crouch_light', 'Crouch Spear Poke'], ['crouch_heavy', 'Crouch Uppercut'], ['jump_light', 'Jump Spear Poke'], ['jump_heavy', 'Jump Crash Slam'],
  ['special', 'Unique Art (2H)'], ['q_thrust', 'Q: Thrust (2H)'], ['q_buff', 'Q: Enchant (2H)'], ['q_laser', 'Q: Golden Blast (2H)'], ['fury_combo', 'Q: 5-Slice Fury'], ['q_cleave', 'Q: Slam (2H)'], ['q_throw', 'Q: Boomerang'], ['vine_stab', 'Q: Vine Plunge (2H)'], ['q_cast', 'Q: Arcane Cast'], ['sprint_attack', 'Sprint Thrust'], ['sprint_heavy', 'Sprint Cleave (2H)'], ...Object.keys(MOVES).filter(k => !k.startsWith('drk_')).map(k => [k, k.replace('gs_', 'Greatsword: ').replace('ga_', 'Greatsword Q: ').replace('mc_', 'Mace: ').replace('sp_', 'Spear: ').replace('bow_', 'Bow: ')]), ['skewered', 'Skewered'], ['tumble', 'Thrown'], ['flat', 'On the Floor'], ['roll', 'Dodge Roll'],
  ['jump', 'Jump / Fall'], ['heal', 'Heal Flask'], ['hurt_light', 'Light Hurt'], ['hurt_heavy', 'Heavy Hurt'], ['death', 'Death Collapse']
];
const animButtonsEl = document.getElementById('animButtons');
INSPECT_LIST.forEach(([id, label]) => {
  const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.dataset.anim = id;
  b.addEventListener('click', () => { inspectAnim = id; inspectTime = 0; inspectPaused = false; deathOverlay.classList.remove('show'); document.getElementById('btnPlayPause').textContent = 'Pause'; updateAnimBtnHighlights(); });
  animButtonsEl.appendChild(b);
});
const updateAnimBtnHighlights = () => animButtonsEl.querySelectorAll('.btn').forEach(b => b.classList.toggle('active', b.dataset.anim === inspectAnim));
document.getElementById('btnFreePlay').addEventListener('click', () => { inspectAnim = null; inspectPaused = false; updateAnimBtnHighlights(); });
document.getElementById('btnPlayPause').addEventListener('click', e => { inspectPaused = !inspectPaused; e.target.textContent = inspectPaused ? 'Resume' : 'Pause'; });
document.getElementById('btnStepFwd').addEventListener('click', () => { if (!inspectAnim) inspectAnim = 'death'; inspectPaused = true; inspectTime += 1 / 60; updateAnimBtnHighlights(); });
document.getElementById('btnStepBack').addEventListener('click', () => { if (!inspectAnim) inspectAnim = 'death'; inspectPaused = true; inspectTime = Math.max(0, inspectTime - 1 / 60); updateAnimBtnHighlights(); });

function syncHeadButtonLabel() {
  const entry = HEAD_ROSTER.find(h => h.id === player.gear.head) || HEAD_ROSTER[0];
  if (couchDraft) { document.getElementById('charCreateSelected').textContent = 'Selected: ' + (HEAD_ROSTER.find(h => h.id === couchDraft.head) || entry).label; return; }
  document.getElementById('btnHead').textContent = 'Head: ' + entry.label;
  document.getElementById('charCreateSelected').textContent = 'Selected: ' + entry.label;
}
// Invasions start switched on for every new character; for a mere change of head the box shows what is set (user's rule)
const chkCreateInvasions = document.getElementById('chkCreateInvasions');
// Local co-op: the same screen makes player 2's character. While `couchDraft` is set, nothing here touches player 1.
let couchDraft = null; // { slot, head }
const btnConfirmCreate = document.getElementById('btnConfirmCreate'), btnCancelCreate = document.getElementById('btnCancelCreate');
function dressCreation() {
  document.getElementById('charCreateTitle').textContent = couchDraft ? 'PLAYER 2: NEW CHARACTER' : 'CHARACTER CREATION'; btnConfirmCreate.textContent = couchDraft ? 'Join Game' : 'Enter Arena';
  btnCancelCreate.classList.toggle('hidden', !couchDraft); chkCreateInvasions.closest('label').classList.toggle('hidden', Boolean(couchDraft)); syncHeadButtonLabel();
}
function openCouchCreation(slot) {
  couchDraft = { slot, head: HEAD_ROSTER.find(h => h.id !== player.gear.head).id }; dressCreation(); renderCharacterCreationGrid();
  document.getElementById('charCreateModal').classList.remove('hidden'); syncGameFlow();
}
function closeCouchCreation() { couchDraft = null; dressCreation(); document.getElementById('charCreateModal').classList.add('hidden'); syncGameFlow(); }
btnCancelCreate.addEventListener('click', () => { if (couchDraft) { closeCouchCreation(); setCouchPickOpen(true); } });
function openCharacterCreation() {
  chkCreateInvasions.checked = pendingNewSaveSlot !== null || invasionsOn(); renderCharacterCreationGrid();
  document.getElementById('charCreateModal').classList.remove('hidden');
}
function renderCharacterCreationGrid() {
  const grid = document.getElementById('charHeadGrid');
  if (!grid) return;
  grid.innerHTML = '';
  HEAD_ROSTER.forEach(h => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'head-option' + ((couchDraft || player.gear).head === h.id ? ' selected' : '');
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const src = thumbOf('head_' + h.id);
    if (src) {
      const cx = c.getContext('2d');
      const scale = Math.min(60 / Math.max(1, src.width), 60 / Math.max(1, src.height));
      const dw = src.width * scale, dh = src.height * scale;
      cx.drawImage(src, (64 - dw) * 0.5, (64 - dh) * 0.5, dw, dh);
    }
    const lbl = document.createElement('span');
    lbl.textContent = h.label;
    btn.appendChild(c); btn.appendChild(lbl);
    btn.addEventListener('click', () => {
      (couchDraft || player.gear).head = h.id;
      syncHeadButtonLabel();
      renderCharacterCreationGrid();
    });
    grid.appendChild(btn);
  });
}
document.getElementById('btnHead').addEventListener('click', () => {
  const idx = HEAD_ROSTER.findIndex(h => h.id === player.gear.head);
  const next = HEAD_ROSTER[(idx + 1) % HEAD_ROSTER.length];
  player.gear.head = next.id;
  syncHeadButtonLabel();
});

document.getElementById('btnMenuCreate').addEventListener('click', () => {
  AUDIO.unlock();
  if (!isFullscreenActive()) toggleFullscreen();
  mainMenuEl.classList.add('hidden');
  openCharacterCreation();
});
document.getElementById('btnMusic').addEventListener('click', e => {
  const on = AUDIO.setMusic(!AUDIO.isMusicOn());
  e.target.textContent = 'Music: ' + (on ? 'ON' : 'OFF');
  e.target.classList.toggle('active', on);
});
document.getElementById('btnSfx').addEventListener('click', e => {
  const on = AUDIO.setSfx(!AUDIO.isSfxOn());
  e.target.textContent = 'SFX: ' + (on ? 'ON' : 'OFF');
  e.target.classList.toggle('active', on);
});
btnConfirmCreate.addEventListener('click', () => {
  if (couchDraft) { const { slot, head } = couchDraft; closeCouchCreation(); couchStart(slot, head); return; }
  document.getElementById('charCreateModal').classList.add('hidden'); setInvasions(chkCreateInvasions.checked);
  if (pendingNewSaveSlot !== null) whenArtReady([...regionPacks(), ...gearPacks({ head: player.gear.head, shield: 's1' })], newGameRegion().art.layers, () => {
    leaveParty();
    const saves = loadAllSaves();
    const created = createSaveObject(player.gear.head);
    saves[pendingNewSaveSlot] = created;
    persistAllSaves(saves);
    gameMode = 'story';
    activeSaveSlot = pendingNewSaveSlot;
    pendingNewSaveSlot = null;
    ownedInventory = created.owned;
    player.gear = { ...created.gear }; readProgress(player, created);
    collectedLootIds.clear();
    restoreBosses(created); restoreFlags(created.flags);
    checkpointRoom = created.checkpointRoom;
    checkpointX = created.checkpointX; checkpointY = created.checkpointY; introEscaped = false; restoreAltars(created);
    freshBody(player);
    enterDungeonRoom(checkpointRoom, checkpointX, true, checkpointY);
  });
});
document.getElementById('btnNewCharacter').addEventListener('click', () => {
  setInventoryOpen(false);
  openCharacterCreation();
});

document.getElementById('btnShield').addEventListener('click', e => { const o = [...SHIELD_ROSTER.map(s => s.id), 'none']; player.gear.shield = o[(o.indexOf(player.gear.shield) + 1) % o.length]; const sh = SHIELD_ROSTER.find(s => s.id === player.gear.shield); e.target.textContent = 'Shield: ' + (sh ? sh.name : 'None'); });
document.getElementById('btnWeight').addEventListener('click', e => { if (gameMode === 'story') { syncWeightButton(); return; } const o = ['light', 'medium', 'heavy']; player.gear.weight = o[(o.indexOf(player.gear.weight) + 1) % o.length]; e.target.textContent = 'Roll: ' + player.gear.weight[0].toUpperCase() + player.gear.weight.slice(1); });
const syncWeightButton = () => { const g = player.gear, b = document.getElementById('btnWeight'); b.textContent = gameMode === 'story' ? `Load: ${Math.round(loadOf(player) * 100)}% (${loadWord(loadOf(player)).toLowerCase()} roll)` : 'Roll: ' + g.weight[0].toUpperCase() + g.weight.slice(1); }; // in story mode the weight of the gear decides
const speeds = [1.0, 0.5, 0.25, 0.1];
document.getElementById('btnSpeed').addEventListener('click', e => { timeScale = speeds[(speeds.indexOf(timeScale) + 1) % speeds.length]; e.target.textContent = `Speed: ${timeScale}x`; });
document.getElementById('btnDebug').addEventListener('click', e => { debugMode = !debugMode; e.target.classList.toggle('active', debugMode); });
// Options Modal + Tabs + Network HUD Toggle + Network Console
const optionsModal = document.getElementById('optionsModal');
const btnOptions = document.getElementById('btnOptions');
const btnCloseOptions = document.getElementById('btnCloseOptions');

function setOptionsOpen(open) {
  if (open && optionsModal.classList.contains('hidden')) AUDIO.playWorld('menu_open');
  optionsModal.classList.toggle('hidden', !open);
  btnOptions.classList.toggle('active', open);
  if (open) { for (const k in keys) keys[k] = false; syncControlsUi(); showShrineList(false); syncWeightButton(); } syncAllItems();
}
// ---- Teleport to any shrine of any region, rested at or not. New `bonfires` show up by themselves, named after their zone ----
const shrineListEl = document.getElementById('shrineList'), btnTeleport = document.getElementById('btnTeleport');
const shrineName = (r, b) => { const z = r.zones.find(q => !q.deep && b.x >= q.x0 && b.x <= q.x1 && b.y >= q.y0 && b.y <= q.y1); return z ? z.name : b.id; };
function showShrineList(on) {
  shrineListEl.classList.toggle('hidden', !on); [btnTeleport.parentElement, document.getElementById('mobileFsNote')].forEach(el => el.classList.toggle('hidden', on)); if (!on) return; // a page of its own: on a phone both would not fit
  shrineListEl.replaceChildren(...Object.values(REGIONS).filter(r => r.bonfires.length).flatMap(r => {
    const title = document.createElement('h3'), grid = document.createElement('div'); title.textContent = r.name; grid.className = 'options-grid';
    r.bonfires.forEach(b => { const el = document.createElement('button'); el.type = 'button'; el.className = 'btn'; el.textContent = shrineName(r, b); el.addEventListener('click', () => teleportToShrine(r, b)); grid.append(el); });
    return [title, grid];
  }));
  const back = document.createElement('button'); back.type = 'button'; back.className = 'btn'; back.textContent = 'Back'; back.addEventListener('click', () => showShrineList(false)); shrineListEl.lastChild.append(back);
  optionsModal.firstElementChild.scrollTop = 0;
}
const teleportBlocked = () => gameMode !== 'story' ? 'START A STORY GAME FIRST' : partyLive() || party.seeking ? 'NOT WHILE PLAYING ONLINE' : player.state === 'death' ? 'NOT WHILE YOU ARE DEAD' : scene || leaving ? 'NOT RIGHT NOW' : '';
let teleportNote = 0;
function saidNoTeleport() { // said on the button itself: the options cover the toasts
  const no = teleportBlocked(); if (!no) return false; showShrineList(false);
  btnTeleport.textContent = no; clearTimeout(teleportNote); teleportNote = setTimeout(() => { btnTeleport.textContent = 'Teleport to Shrine'; }, 1800); return true;
}
function teleportToShrine(r, b) {
  if (saidNoTeleport()) return;
  setOptionsOpen(false);
  whenArtReady(regionPacks(r), r.art.layers, () => {
    if (teleportBlocked()) return;
    if (r.tunnel) introEscaped = b.x > r.openFrom; // the shrine behind the cave-in opens the tunnel again; any other cave shrine lies beyond it
    checkpointRoom = r.roomId; checkpointX = b.x; checkpointY = b.y; // dying brings you back here, never to a place the tunnel now cuts off
    heroBodies().forEach(c => { if (c.state !== 'death') { startAction(c, 'idle'); c.invuln = Math.max(c.invuln, 1.5); } }); // a moment to look round
    enterDungeonRoom(r.roomId, b.x, false, b.y); roomFadeAlpha = 1;
  });
}
btnTeleport.addEventListener('click', () => { if (saidNoTeleport()) return; showShrineList(shrineListEl.classList.contains('hidden')); });
// ---- Every weapon, shield and piece of armor, for testing. Alone in story mode only; the save keeps them, so the first press asks ----
const btnAllItems = document.getElementById('btnAllItems'), ids = list => list.map(q => q.id);
const everything = () => ({ swords: ids([...SWORD_ROSTER, ...WEAPON_ROSTER]), shields: ids(SHIELD_ROSTER), helmets: ids(ARMOR_SETS), chests: ids(ARMOR_SETS), arms: ids(ARMOR_SETS), legs: ids(ARMOR_SETS), keys: Object.keys(KEY_ITEMS) });
const hasEverything = () => gameMode === 'story' && Boolean(ownedInventory) && Object.entries(everything()).every(([k, l]) => l.every(id => (ownedInventory[k] || []).includes(id)));
const allItemsBlocked = () => gameMode !== 'story' ? 'START A STORY GAME FIRST' : partyLive() || party.seeking ? 'NOT WHILE PLAYING ONLINE' : couch.on ? 'NOT IN LOCAL CO-OP' : '';
let allItemsTimer = 0, allItemsSure = false;
function syncAllItems(text = '', sure = false) { // what it says for a moment, then its ordinary name again
  clearTimeout(allItemsTimer); allItemsSure = sure; btnAllItems.textContent = text || (hasEverything() ? 'All Items: Owned' : 'Give All Items'); btnAllItems.classList.toggle('active', sure);
  if (text) allItemsTimer = setTimeout(() => syncAllItems(), sure ? 4000 : 1800);
}
btnAllItems.addEventListener('click', () => {
  const no = allItemsBlocked(); if (no) { syncAllItems(no); return; } if (hasEverything()) { syncAllItems(); return; }
  if (!allItemsSure) { syncAllItems('Sure? This save keeps them', true); return; }
  ownedInventory = { ...ownedInventory, ...everything() }; saveCurrentProgress(); AUDIO.playAttack('parry_success'); syncAllItems('All items are in your bag');
});
btnOptions.addEventListener('click', () => { AUDIO.unlock(); setOptionsOpen(optionsModal.classList.contains('hidden')); });
btnCloseOptions.addEventListener('click', () => setOptionsOpen(false));
// Esc opens and closes the options. The bag and film skipping keep their own Esc. Returns true when the key is used up.
function escapeToOptions(e) {
  if (couchDraft) { e.preventDefault(); btnCancelCreate.click(); return true; }
  if (couchPickOpen()) { e.preventDefault(); setCouchPickOpen(false); return true; }
  if (partyMenuOpen()) { e.preventDefault(); setPartyMenuOpen(false); return true; }
  if (levelsOpen()) { e.preventDefault(); closeLevels(); return true; }
  const open = !optionsModal.classList.contains('hidden');
  if (!open && (syncGameFlow() === 'menu' || scene)) return false;
  e.preventDefault();
  if (!e.repeat && performance.now() - fsLostAt > 400) setOptionsOpen(!open); // the same press may have ended fullscreen and opened them already
  return true;
}
document.getElementById('optionsTabs').addEventListener('click', e => {
  const tab = e.target.closest('.options-tab');
  if (!tab) return;
  const target = tab.dataset.opt;
  document.querySelectorAll('.options-tab').forEach(t => t.classList.toggle('active', t === tab));
  document.getElementById('optPaneGeneral').classList.toggle('active', target === 'general');
  document.getElementById('optPaneControls').classList.toggle('active', target === 'controls');
  document.getElementById('optPaneGraphics').classList.toggle('active', target === 'graphics');
  document.getElementById('optPaneNetwork').classList.toggle('active', target === 'network');
  document.getElementById('optPaneInspector').classList.toggle('active', target === 'inspector');
});

const saveSelectModal = document.getElementById('saveSelectModal');
function renderSaveSlots() {
  const list = document.getElementById('saveSlotList');
  const saves = loadAllSaves();
  list.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const s = saves[i];
    const row = document.createElement('div');
    row.className = 'save-slot';
    row.innerHTML = s
      ? `<div class="save-slot-meta"><div class="save-slot-title">Slot ${i + 1}: ${s.head}</div><span>${(findRegion(s.roomId) || START_REGION).name} • Saved ${s.updatedAt}</span></div>
           <div style="display:flex;gap:6px;"><button class="btn pvp-find" data-act="load" data-i="${i}">Continue</button><button class="btn pvp-cancel" data-act="del" data-i="${i}">Delete</button></div>`
      : `<div class="save-slot-meta"><div class="save-slot-title">Slot ${i + 1}: Empty</div><span>New Journey (Starter sword, chest 1, arms 1, legs 1, shield s1, no helmet)</span></div>
           <button class="btn pvp-find" data-act="new" data-i="${i}">New Game</button>`;
    list.appendChild(row);
  }
  syncBackupNote();
}
document.getElementById('btnMenuStartGame').addEventListener('click', () => {
  AUDIO.unlock();
  mainMenuEl.classList.add('hidden');
  renderSaveSlots(); AUDIO.preloadCaveSong();
  saveSelectModal.classList.remove('hidden');
});
document.getElementById('btnMenuSandbox').addEventListener('click', () => {
  AUDIO.unlock(); leaveParty();
  whenArtReady([...vfxPacks(), ...gearPacks(player.gear)], [], () => {
  cancelNarrative(); restoreFlags(null);
  gameMode = 'sandbox'; if (player.state === 'death') freshBody(player);
  ownedInventory = null;
  activeSaveSlot = null;
  document.getElementById('bossBarWrap').classList.remove('show');
  mainMenuEl.classList.add('hidden');
  });
});
document.getElementById('btnReturnMainMenu').addEventListener('click', () => {
  leaveParty(); cancelNarrative();
  setOptionsOpen(false);
  mainMenuEl.classList.remove('hidden');
});
document.getElementById('btnCloseSaves').addEventListener('click', () => {
  saveSelectModal.classList.add('hidden');
  mainMenuEl.classList.remove('hidden');
});
document.getElementById('saveSlotList').addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const i = parseInt(btn.dataset.i, 10);
  const act = btn.dataset.act;
  const saves = loadAllSaves();
  if (act === 'del') { saves[i] = null; persistAllSaves(saves); renderSaveSlots(); return; }
  if (act === 'new') {
    pendingNewSaveSlot = i;
    saveSelectModal.classList.add('hidden');
    openCharacterCreation();
  } else if (act === 'load' && saves[i]) {
    const s = saves[i];
    const known = findRegion(s.checkpointRoom || s.roomId || START_REGION.roomId), region = known || START_REGION; // unknown: a save from a newer build
    whenArtReady([...regionPacks(region), ...gearPacks(s.gear)], region.art.layers, () => {
    leaveParty();
    gameMode = 'story';
    activeSaveSlot = i;
    ownedInventory = s.owned || makeStarterInventory();
    player.gear = { ...s.gear }; readProgress(player, s); // js/stats.js
    collectedLootIds.clear(); (s.collectedLoot || []).forEach(id => collectedLootIds.add(id));
    restoreBosses(s); restoreFlags(s.flags); // older saves have none
    checkpointRoom = region.roomId;
    // saves from earlier versions of the level: same spot, moved along with it
    const v = s.worldV || 1; introEscaped = v < 2 || Boolean(s.introEscaped);
    checkpointX = known ? migrateSaveX(s.checkpointX || 380, v) : region.start.x; checkpointY = known ? s.checkpointY || 820 : region.start.y; restoreAltars(s);
    if (region.id === 'undead_caves' && checkpointX > 11000 && !altarAt(region, checkpointX, checkpointY)) { const b = region.bonfires.reduce((m, q) => Math.abs(q.x - checkpointX) < Math.abs(m.x - checkpointX) ? q : m); [checkpointX, checkpointY] = [b.x, b.y]; } // the gallery's shrine moved when the chasm grew (v4.23): the old spot is thin air now
    if (region.id === 'crimson_hollow' && !region.bonfires.some(b => Math.hypot(b.x - checkpointX, b.y - checkpointY) < 200)) [checkpointX, checkpointY] = [region.bonfires[0].x, region.bonfires[0].y]; // saved before the cave was rebuilt (v4.11, v4.20): its shrine stands elsewhere now
    freshBody(player);
    saveSelectModal.classList.add('hidden');
    enterDungeonRoom(checkpointRoom, checkpointX, true, checkpointY);
    requestPacks(ownedPacks(ownedInventory)); // the rest of the bag, in the background
    });
  }
});
// ---- Back up and restore. Saves live only in this browser, and phones can clear them after a while without a visit. ----
const LAST_BACKUP_KEY = 'ashen_duel_last_backup', BEFORE_RESTORE_KEY = 'ashen_duel_saves_before_restore';
const readStored = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };
const store = (key, v) => { try { localStorage.setItem(key, v); } catch (_) {} };
function syncBackupNote() {
  const el = document.getElementById('backupNote'), at = Number(readStored(LAST_BACKUP_KEY)) || 0, days = Math.floor((Date.now() - at) / 86400000);
  const any = loadAllSaves().some(Boolean), due = any && (!at || days >= 7);
  el.textContent = !any ? 'Saves are kept in this browser only.' : !at ? 'Not backed up yet. Saves are kept in this browser only.' : `Last backup: ${days < 1 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago'}`;
  el.style.color = due ? '#ffb86b' : '';
}
document.getElementById('btnExportSave').addEventListener('click', async () => {
  const saves = loadAllSaves(); if (!saves.some(Boolean)) { showWorldToast('Nothing to back up yet'); return; }
  const file = new File([JSON.stringify(saves, null, 2)], `ashen-duel-saves-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  const done = () => { store(LAST_BACKUP_KEY, String(Date.now())); syncBackupNote(); };
  if (document.body.classList.contains('mobile-mode') && navigator.canShare && navigator.canShare({ files: [file] })) { // phones: Save to Files, AirDrop, mail...
    try { await navigator.share({ files: [file] }); done(); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000); done();
});
const importSaveInput = document.getElementById('importSaveInput');
document.getElementById('btnImportSave').addEventListener('click', () => importSaveInput.click());
importSaveInput.addEventListener('change', async e => {
  const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
  let list = null; try { list = JSON.parse(await f.text()); } catch (_) {}
  const good = s => s === null || (typeof s === 'object' && !Array.isArray(s) && s.gear && typeof s.gear === 'object');
  if (!Array.isArray(list) || !list.slice(0, 3).every(good) || !list.slice(0, 3).some(Boolean)) { window.alert('That file is not an Ashen Duel backup. Your saves have not been changed.'); return; }
  list = [0, 1, 2].map(i => list[i] || null);
  const now = loadAllSaves();
  if (now.some(Boolean)) {
    const line = (a, i) => `Slot ${i + 1}: ${a[i] ? `${a[i].head || 'saved'} (${a[i].updatedAt || 'no date'})` : 'empty'}`, all = a => [0, 1, 2].map(i => line(a, i)).join('\n');
    if (!window.confirm(`Replace your current saves with this backup?\n\nNOW\n${all(now)}\n\nBACKUP\n${all(list)}`)) return;
    store(BEFORE_RESTORE_KEY, JSON.stringify(now)); // one step back, just in case
  }
  persistAllSaves(list); renderSaveSlots(); showWorldToast('Saves Restored');
});
// =========================================================================
// 6. FULLSCREEN (DESKTOP & MOBILE) + GUARDED MOBILE TOUCH CONTROLS
// =========================================================================
const btnFullscreen = document.getElementById('btnFullscreen');
let fsLostAt = -1e9, fsLeaving = false, f11At = -1e9;
window.addEventListener('keydown', e => { if (e.code === 'F11') f11At = performance.now(); }, true);
// In fullscreen the game gets Esc and the keys the browser keeps for itself (Ctrl+W, T, N, Q and the Windows key). Holding Esc still leaves fullscreen.
// Chrome and Edge take this call; Firefox 151+ and Safari 26.4+ the `keyboardLock` option of requestFullscreen().
function lockGameKeys() { navigator.keyboard?.lock?.(['Escape', 'KeyW', 'KeyT', 'KeyN', 'KeyQ', 'MetaLeft', 'MetaRight']).catch(() => {}); }
// Older browsers end fullscreen on Esc whatever the page says: at least the options come up
function onFullscreenChange() {
  if (isFullscreenActive()) fsLeaving = false;
  else {
    const now = performance.now(), chosen = fsLeaving || now - f11At < 800; fsLeaving = false; fsLostAt = now;
    if (!chosen && !document.body.classList.contains('mobile-mode') && document.hasFocus() && syncGameFlow() !== 'menu' && !scene) setOptionsOpen(true);
  }
  syncFullscreenButton(); resize();
}
const isFullscreenActive = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

function syncFullscreenButton() {
  if (!btnFullscreen) return;
  const active = isFullscreenActive();
  btnFullscreen.textContent = active ? 'Exit Fullscreen' : 'Fullscreen';
  btnFullscreen.classList.toggle('active', active);
}

const isIosSafari = () => /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
const isStandaloneDisplay = () =>
  Boolean(window.navigator.standalone) ||
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

function updateMobileFsNote(msg = '') {
  const el = document.getElementById('mobileFsNote');
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    return;
  }
  if (isIosSafari() && !isStandaloneDisplay()) {
    el.textContent = 'iOS Safari only allows native fullscreen on <video> elements (webkitEnterFullscreen), not arbitrary <div>/<canvas> games. Use Share -> Add to Home Screen for true fullscreen; portrait auto-rotates horizontally.';
  } else if (isStandaloneDisplay()) {
    el.textContent = 'Standalone Home Screen mode active.';
  } else {
    el.textContent = '';
  }
}

function applyLandscapeRotationFallback() {
  const isMobile = document.body.classList.contains('mobile-mode');
  const isPortrait = window.innerHeight > window.innerWidth;
  const lockedByOs = screen.orientation && typeof screen.orientation.type === 'string' &&
    screen.orientation.type.startsWith('landscape');
  const shouldRotate = isMobile && isPortrait && !lockedByOs;
  document.body.classList.toggle('force-landscape-rotate', shouldRotate);
}

async function toggleFullscreen() {
  try {
    if (!isFullscreenActive()) {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen({ keyboardLock: 'browser' }); lockGameKeys();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else {
        throw new Error('Fullscreen API unavailable');
      }
      if (document.body.classList.contains('mobile-mode') && screen.orientation && screen.orientation.lock) {
        try {
          await screen.orientation.lock('landscape');
          logNet('Orientation locked to landscape.');
        } catch (err) {
          logNet('Orientation lock skipped: ' + (err && err.message ? err.message : err));
        }
      }
    } else {
      fsLeaving = true;
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
    }
  } catch (err) {
    const reason = err && err.message ? err.message : String(err);
    logNet('Fullscreen blocked: ' + reason);
    if (isIosSafari() && !isStandaloneDisplay()) {
      updateMobileFsNote('iOS Safari does not support Fullscreen API. Tap Share -> Add to Home Screen for true fullscreen.');
    }
  }
  applyLandscapeRotationFallback();
  resize();
  syncFullscreenButton();
}

const btnMobileFullscreen = document.getElementById('btnMobileFullscreen');
const syncAllFullscreenButtons = () => {
  syncFullscreenButton();
  if (btnMobileFullscreen) {
    const active = isFullscreenActive();
    btnMobileFullscreen.textContent = active ? 'Exit' : 'Full';
    btnMobileFullscreen.classList.toggle('active', active);
  }
};
if (btnFullscreen) btnFullscreen.addEventListener('click', () => { AUDIO.unlock(); toggleFullscreen().then(syncAllFullscreenButtons); });
if (btnMobileFullscreen) btnMobileFullscreen.addEventListener('click', e => {
  e.preventDefault();
  e.stopPropagation();
  AUDIO.unlock();
  toggleFullscreen().then(syncAllFullscreenButtons);
});
let lastTouchEnd = 0;
document.addEventListener('touchend', e => {
  const now = Date.now();
  if (now - lastTouchEnd <= 320) {
    e.preventDefault();
  }
  lastTouchEnd = now;
}, { passive: false });
document.addEventListener('fullscreenchange', onFullscreenChange);
if (!('onfullscreenchange' in document)) document.addEventListener('webkitfullscreenchange', onFullscreenChange);

function isMobileDevice() {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return Boolean(mobileUA || (coarse && hasTouch));
}

function applyMobileMode() {
  const mobile = isMobileDevice();
  document.body.classList.toggle('mobile-mode', mobile);
  applyLandscapeRotationFallback();
  updateMobileFsNote();
}
applyMobileMode();

// ---- Touch controller: floating stick on the left, action cluster on the right ----
// Touches only ever press the same `keys` the keyboard does, so combat and movement rules live in one place.
const buzz = ms => { try { navigator.vibrate?.(ms); } catch (_) {} };
const touchReleases = []; // one per control: lets go of it, whatever finger is still down

// Follows one finger from press to lift, even if it slides off the button
function bindTouch(el, onDown, onUp, onMove) {
  if (!el) return;
  let finger = null;
  const letGo = () => { if (finger === null) return; finger = null; if (onUp) asKeys(onUp, true); };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    e.stopPropagation();
    AUDIO.unlock();
    if (finger !== null || isModalBlockingInput() || keysOwner() < 0) return; noteDevice('keys');
    finger = e.pointerId;
    try { el.setPointerCapture(finger); } catch (_) {}
    asKeys(() => onDown(e));
  });
  if (onMove) el.addEventListener('pointermove', e => { if (e.pointerId === finger) asKeys(() => onMove(e)); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => el.addEventListener(type, e => {
    if (e.pointerId !== finger) return;
    e.preventDefault();
    letGo();
  }));
  touchReleases.push(letGo);
}
function bindHoldButton(id, onDown, onUp) {
  const el = document.getElementById(id);
  bindTouch(el, () => { el.classList.add('active'); buzz(8); onDown(); }, () => { el.classList.remove('active'); onUp?.(); });
}
const bindTapButton = (id, onTap) => bindHoldButton(id, onTap);

// Called by clearHeldKeys(): nothing stays pressed across a menu, a scene or a lost window
function releaseTouchControls() { touchReleases.forEach(letGo => letGo()); setTouchSprint(false); }

// Sprint: tap once to run, and it lasts until the stick is let go (or stamina runs out), so the same thumb can attack mid-sprint
let touchSprint = false;
const stickEl = document.getElementById('mStick');
function setTouchSprint(on) {
  if (on === touchSprint) return;
  touchSprint = on;
  keys['ShiftLeft'] = on;
  stickEl.classList.toggle('sprint', on);
  document.getElementById('mBtnSprint').classList.toggle('on', on);
}

const STICK_DEAD = 0.28;   // share of the stick's radius before it counts as a push
const STICK_VERTICAL = 0.5; // up and down need a firmer push, so running never turns into a crouch
const stickZone = document.getElementById('mStickZone'), stickKnob = document.getElementById('mStickKnob');
const stickDirs = { KeyA: 'mBtnLeft', KeyD: 'mBtnRight', KeyW: 'mStickUp', KeyS: 'mBtnCrouch' };
Object.keys(stickDirs).forEach(code => { stickDirs[code] = { el: document.getElementById(stickDirs[code]), on: false }; });
const stick = { x: 0, y: 0, r: 1 };
function setStickDir(code, on) {
  const dir = stickDirs[code];
  if (dir.on === on) return;
  dir.on = on; keys[code] = on;
  dir.el.classList.toggle('active', on);
}
// Finger position inside the stick zone, also when the page is turned sideways for a phone held in portrait
function stickPoint(e) {
  const turned = document.body.classList.contains('force-landscape-rotate');
  return {
    x: (turned ? e.clientY : e.clientX) - stickZone.offsetLeft,
    y: (turned ? window.innerWidth - e.clientX : e.clientY) - stickZone.offsetTop
  };
}
function moveStick(e) {
  const p = stickPoint(e);
  let dx = p.x - stick.x, dy = p.y - stick.y;
  const dist = Math.hypot(dx, dy), reach = stick.r * 1.35;
  if (dist > reach) { // the base trails a thumb that drifts away, so turning around is always a short move
    const pull = 1 - reach / dist;
    stick.x += dx * pull; stick.y += dy * pull; dx -= dx * pull; dy -= dy * pull;
  }
  stickEl.style.left = `${stick.x}px`; stickEl.style.top = `${stick.y}px`;
  const cap = Math.min(1, stick.r / Math.max(1, Math.hypot(dx, dy)));
  stickKnob.style.transform = `translate(${dx * cap}px, ${dy * cap}px)`;
  const nx = dx / stick.r, ny = dy / stick.r, steep = Math.abs(ny) > Math.abs(nx) && Math.abs(ny) > STICK_VERTICAL;
  const side = steep ? STICK_VERTICAL : STICK_DEAD; // pulling straight down should not also walk
  setStickDir('KeyA', nx < -side); setStickDir('KeyD', nx > side);
  setStickDir('KeyW', steep && ny < 0); setStickDir('KeyS', steep && ny > 0);
}
bindTouch(stickZone, e => {
  const p = stickPoint(e);
  stick.r = stickEl.offsetWidth * 0.5;
  // Leave room to pull left and down even when the thumb lands right at the edge
  stick.x = Math.max(p.x, stick.r * 0.7); stick.y = Math.min(p.y, stickZone.offsetHeight - stick.r * 0.6);
  stickEl.classList.add('held');
  moveStick(e);
}, () => {
  Object.keys(stickDirs).forEach(code => setStickDir(code, false));
  setTouchSprint(false);
  stickEl.classList.remove('held');
  stickEl.style.left = stickEl.style.top = stickKnob.style.transform = '';
}, moveStick);

bindTapButton('mBtnSprint', () => { if (player.state !== 'death' && !player.exhausted) setTouchSprint(!touchSprint); });
bindHoldButton('mBtnBlock',  () => { keys['KeyF'] = true; }, () => { keys['KeyF'] = false; });
// A near miss between two buttons does nothing, instead of reaching the canvas and swinging the sword
document.querySelector('.mobile-right-pad').addEventListener('pointerdown', e => e.preventDefault());

let shownFlasks = null;
function syncTouchHud() {
  syncSwapButton();
  const left = bodyOf(Math.max(0, keysOwner())).flasks; if (left === shownFlasks) return;
  shownFlasks = left;
  document.getElementById('mFlaskCount').textContent = shownFlasks;
  document.getElementById('mBtnHeal').classList.toggle('empty', shownFlasks <= 0);
}
document.body.classList.add('controls-off'); // the game opens on a menu; syncGameFlow() takes over from here

bindHoldButton('mBtnLight', () => { if (!isModalBlockingInput() && player.state !== 'death') { keys.KeyJ = true; triggerLightAttack(); } }, () => { keys.KeyJ = false; });
bindHoldButton('mBtnHeavy', () => { if (!isModalBlockingInput() && player.state !== 'death') { keys.KeyK = true; triggerHeavyAttack(); } }, () => { keys.KeyK = false; });
bindTapButton('mBtnSwap', () => { if (!isModalBlockingInput()) swapWeapon(); });
bindTapButton('mBtnRoll',  () => { if (!isModalBlockingInput() && player.state !== 'death') triggerRoll(); });
bindHoldButton('mBtnQ',    () => { if (!isModalBlockingInput() && player.state !== 'death') { keys.KeyQ = true; triggerUniqueAttack(); } }, () => { keys.KeyQ = false; });
bindTapButton('mBtnParry', () => { if (!isModalBlockingInput() && player.state !== 'death') triggerParry(); });
bindTapButton('mBtnHeal',  () => { if (!isModalBlockingInput() && player.state !== 'death') triggerHeal(); });
bindTapButton('mBtnParty', () => { if (!isModalBlockingInput() && canOpenPartyMenu()) setPartyMenuOpen(true); });
bindTapButton('mBtnInteract', () => { if (!isModalBlockingInput() && player.state !== 'death') useHere(); });
bindHoldButton('mBtnJump',  () => {
  if (isModalBlockingInput() || player.state === 'death') return; keys.Space = true; // held: the dragon glides
  if (player.onGround && isCrouchingInput() && gameMode === 'story') {
    player.dropThroughTimer = 0.24; player.onGround = false; player.y += 8; player.vy = 80; player.state = 'jump'; return;
  }
  if (player.onGround && ['idle', 'walk', 'run', 'crouch'].includes(player.state)) {
    player.vy = -610; player.onGround = false; player.jumpsRemaining = 1; player.state = 'jump'; AUDIO.playAttack('jump');
  } else if (!player.onGround && player.jumpsRemaining > 0 && !noAirJump()) {
    player.vy = -580; player.jumpsRemaining--; player.state = 'jump'; AUDIO.playAttack('jump');
    castParticles(player.x, player.y - 8, '#cfc3b0', 12, 160);
  }
}, () => { keys.Space = false; });

let autoFsAttempted = false;
const tryAutoFullscreenOnce = () => {
  if (autoFsAttempted) return;
  autoFsAttempted = true;
  if (!isFullscreenActive()) toggleFullscreen();
};

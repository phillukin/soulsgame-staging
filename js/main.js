'use strict';

// MAIN: shared state, game flow and input, player, combat resolution, main loop, startup. Loads last.

const BUILD_VERSION = 'v4.79-DUEL';
{ // Corner label: index.html carries its own copy, so a stale page or stale code shows up as a mismatch
  const tag = document.getElementById('versionTag');
  if (tag && tag.textContent !== BUILD_VERSION) tag.textContent = `OUT OF SYNC: page ${tag.textContent} / code ${BUILD_VERSION}`;
}

const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d'); // swapped while a character is drawn on its own layer

// =========================================================================
// 4. 1V1 ARENA, INVENTORY, DUMMY TOGGLE & P2P MATCHMAKING
// =========================================================================
const WORLD_W = 3840, VIRTUAL_H = 1080;
let W = WORLD_W, H = VIRTUAL_H, groundY = 918, dpr = 1;
let viewScale = 1, viewW = 1920, cameraX = Math.round((WORLD_W - 1920) * 0.5), cameraY = 0, arenaCamY = 0, roomFadeAlpha = 0;

let keys = {}; // of the player being moved right now, like `player` itself: in local co-op both are lent out in turn (js/couch.js)
let player = {
  x: 1660, y: 0, vx: 0, vy: 0, facing: 1, onGround: true,
  hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, flasks: 5, jumpsRemaining: 2, dropThroughTimer: 0,
  state: 'idle', stateTime: 0, gaitPhase: 0, comboQueued: false,
  hitApplied: false, slamLanded: false, exhausted: false, sprintLocked: false, invuln: 0,
  furyHitStep: 0, vineTimer: 0, chillTimer: 0, exploded: false,
  buffs: { redLightning: 0, fire: 0, invisible: 0 },
  gear: { head: 'nosferatu', helmet: null, chest: 2, arms: 1, legs: 1, sword: 1, shield: 's1', weight: 'medium' }
};
player.y = groundY;

const enemy = {
  x: 2180, y: groundY, vx: 0, vy: 0, facing: -1, onGround: true,
  hp: 160, maxHp: 160, state: 'idle', stateTime: 0, gaitPhase: 0,
  aiTimer: 1.2, hitApplied: false, enabled: true, vineTimer: 0, chillTimer: 0, exploded: false,
  buffs: { redLightning: 0, fire: 0, invisible: 0 },
  gear: { head: 'orc', helmet: null, chest: 1, arms: 1, legs: 1, sword: 0, shield: 's2', weight: 'medium' }
};

// =========================================================================
// 5. 1V1 GAMEPLAY LOOP, COMBAT & UI
// =========================================================================
function getLogicalViewport() {
  const isPortraitRotated = document.body.classList.contains('mobile-mode') &&
    document.body.classList.contains('force-landscape-rotate');
  if (isPortraitRotated) {
    return { vw: window.innerHeight, vh: window.innerWidth };
  }
  return { vw: window.innerWidth, vh: window.innerHeight };
}

// ---- Resolution: steps down only while real play stays slow ----
// Phones start at 2x resolution instead of 3x. Desktop starts at the monitor's full resolution, and a computer that keeps up never leaves it.
const MOBILE_DPR = [2, 1.6, 1.3], DESKTOP_LINES = [1080, 900, 720], MOBILE_MAX_PARTICLES = 160;
let mobileGfx = false, gfxLevel = 0;
const mobileLowFx = () => mobileGfx && gfxLevel === MOBILE_DPR.length - 1;
const gfxPerf = { time: 0, frames: 0, slow: 0, firstAvg: 0, locked: false, screen: '' };
// Every resolution this screen may be drawn at, sharpest first
function gfxSteps() {
  const native = Math.max(1, window.devicePixelRatio || 1), { vh } = getLogicalViewport();
  return mobileGfx ? MOBILE_DPR.map(d => Math.min(native, d)) : [native, ...DESKTOP_LINES.filter(h => h < vh * native * 0.92).map(h => h / vh)];
}
function sizeGameCanvas() {
  const steps = gfxSteps(), { vw, vh } = getLogicalViewport();
  dpr = steps[Math.min(gfxLevel, steps.length - 1)];
  const w = Math.round(vw * dpr), h = Math.round(vh * dpr);
  if (canvas.width === w && canvas.height === h) return; // reallocating is slow on phones
  canvas.width = w;
  canvas.height = h;
}
function setGfxLevel(n) {
  gfxLevel = n; sizeGameCanvas();
  if (!mobileGfx) [bodyCv, rimCv, castCv].forEach(c => { c.width = c.height = 1; }); // these only ever grow (js/lighting.js): start them again at the new size
}
// Another window size or monitor on desktop: judge it afresh, from full resolution
function noteScreen() {
  const { vw, vh } = getLogicalViewport(), screen = mobileGfx ? 'phone' : `${vw}x${vh}@${window.devicePixelRatio}`;
  if (screen !== gfxPerf.screen) { gfxLevel = 0; Object.assign(gfxPerf, { time: 0, frames: 0, slow: 0, firstAvg: 0, locked: false, screen }); luxAfresh(); syncLux(); }
}
// Runs before anything is drawn, so a change of resolution never shows a blank frame
function watchSpeed(frameMs) {
  const p = gfxPerf, last = gfxSteps().length - 1; if ((p.locked || last < 1) && !luxWanted()) return;
  if (gameFlowMode !== 'gameplay' || frameMs > 250) { p.time = p.frames = 0; return; } // menus, app switches
  p.time += frameMs; p.frames++;
  if (p.time < 1500) return;
  const avg = p.time / p.frames; p.time = p.frames = 0;
  if (luxJudge(avg) || last < 1) return; // the lighting goes before any sharpness does (js/lux.js)
  if (p.locked) return;
  if (gfxLevel >= last) {
    // Lowest step and no faster: something else sets the pace (Low Power Mode holds iPhones at 30fps), so keep the sharper picture
    p.locked = true; if (avg > p.firstAvg * 0.88) setGfxLevel(0);
  } else if (avg <= 20) p.slow = 0;
  else if (++p.slow >= 2) { p.slow = 0; if (!p.firstAvg) p.firstAvg = avg; setGfxLevel(Math.min(last, gfxLevel + (!mobileGfx && avg > 40 ? 2 : 1))); } // 3 slow seconds in a row, not one hiccup
}
// Same text again would still make the phone lay the HUD out again
const setHudText = (id, text) => { const el = document.getElementById(id); if (mobileGfx && el.hudText === text) return; el.hudText = text; el.textContent = text; };

function resize() {
  mobileGfx = document.body.classList.contains('mobile-mode');
  const { vw, vh } = getLogicalViewport();
  noteScreen(); sizeGameCanvas();
  const isMobileZoom = document.body.classList.contains('mobile-mode');
  viewScale = (vh / VIRTUAL_H) * (isMobileZoom ? 1.38 : 1.0);
  viewW = vw / viewScale;
  arenaCamY = isMobileZoom ? VIRTUAL_H - vh / viewScale : 0; // the phone zoom shows less height: keep the arena floor in view
  W = WORLD_W;
  H = VIRTUAL_H;
  if (typeof gameMode === 'undefined' || gameMode !== 'story') {
    groundY = 918;
    if (player.onGround) player.y = groundY;
    if (enemy.onGround) enemy.y = groundY;
    pvp.remote.y = pvp.remote.ty = groundY;
  }
  const activeWorldW = (typeof gameMode !== 'undefined' && gameMode === 'story')
    ? activeRegion.width
    : WORLD_W;
  const maxCam = Math.max(0, activeWorldW - viewW);
  cameraX = maxCam > 0 ? clamp(player.x - viewW * 0.5, 0, maxCam) : -(viewW - activeWorldW) * 0.5;
}
const startAction = (ch, state) => { if (state === 'hurt_light' && drakeOn(ch)) return; ch.state = state; ch.stateTime = 0; ch.hitApplied = false; ch.struck = null; ch.parried = false; ch.comboQueued = false; ch.lungeBoost = 1; if (state === 'jump_heavy') ch.slamLanded = false; };
const isCrouchingInput = () => Boolean(keys['KeyS'] || keys['ArrowDown']);

// ---- Game flow: the one place that decides who gets the controls ------------------------------------------
// gameplay | dialogue | cutscene | menu. Only syncGameFlow() writes it. A menu always wins, and pauses any scene under it.
let gameFlowMode = 'menu';
const MENU_IDS = ['charCreateModal', 'saveSelectModal', 'loadingScreen', 'mainMenu', 'optionsModal', 'invModal', 'partyModal', 'couchPickModal', 'levelModal', 'frameViewer', 'brawlModal'];
const isMenuOpen = () => inventoryOpen || MENU_IDS.some(id => !document.getElementById(id).classList.contains('hidden'));
function clearHeldKeys() { heroBodies().forEach(c => { c.comboQueued = false; }); releaseTouchControls(); forgetPads(); allKeys().forEach(ks => { for (const k in ks) ks[k] = false; }); }
function syncGameFlow() {
  if (viewer.sim) return 'gameplay'; // the Frame Viewer's stage (js/frame-viewer.js)
  const mode = isMenuOpen() ? 'menu' : (narrativeMode() || (brawlHold() ? 'cutscene' : 'gameplay'));
  if (mode !== gameFlowMode) { gameFlowMode = mode; document.body.classList.toggle('controls-off', mode !== 'gameplay'); clearHeldKeys(); } // nothing held or queued carries across a change
  return mode;
}
// ---- Music: the title song on every screen before play and in the sandbox, the cave song in story mode ----
let onTitleScreens = true;
function musicScene() {
  if (['mainMenu', 'saveSelectModal', 'loadingScreen'].some(id => !document.getElementById(id).classList.contains('hidden'))) onTitleScreens = true;
  else if (gameFlowMode !== 'menu') onTitleScreens = false; // the bag and options, opened in play, change nothing
  if (onTitleScreens || gameMode !== 'story') return 'title';
  const wyrm = theWyrm(); // the dragon's song: from the touch of the portal, through the fall, to the end of the fight
  if (wyrm) return wyrm.hp <= 0 ? 'end' : wyrm.raged ? 'rage' : wyrm.burst ? 'wyrm' : 'portal';
  const gate = regionBosses.find(b => b.def.ambush && b.gate);
  if (gate && !defeatedBosses.has('hollow_wyrm')) {
    if (gate.gate.phase === 'entering' || gate.gate.phase === 'shut') return 'portal';
    if (Math.abs(player.x - gate.gate.x) < 2600) AUDIO.preloadDragonSong();
  }
  const red = crimsonMusic(); if (red) return red; // js/crimson.js
  if (activeRegion.song) { // its own song, with the wind and the camp's fire soft behind it. Walking in under the rock it dies away, and the caves' song comes up
    const k = introEscaped ? 0 : caveShare(), f = activeRegion.bonfires.find(b => b.fire); AUDIO.setShare(k < 0.5 ? 1 - 2 * k : 2 * k - 1, (1 - 0.7 * Math.max(passageDeep, k)) * 0.5);
    AUDIO.setFire(f ? clamp(1 - Math.hypot(player.x - f.x, player.y - f.y) / 900, 0, 1) : 0); return k < 0.5 ? activeRegion.song : 'dread';
  }
  AUDIO.setShare(1, 0);
  if (activeRegion.quiet) { AUDIO.setShare(0, 1); const f = activeRegion.bonfires.find(b => b.fire); AUDIO.setFire(f ? clamp(1 - Math.hypot(player.x - f.x, player.y - f.y) / 900, 0, 1) : 0); return 'hush'; } // no song yet: wind and fire (js/audio.js)
  if (!activeRegion.tunnel || introEscaped) return 'wonder'; // regions without a song of their own keep this one
  return caveIn.on ? 'collapse' : 'dread';
}
function isModalBlockingInput() { return syncGameFlow() !== 'gameplay'; }
// Input is off, but the body still falls and settles: during scenes, and in a live match where the opponent can see you
const bodyKeepsMoving = () => gameFlowMode === 'dialogue' || gameFlowMode === 'cutscene' || pvp.mode === 'matched' || partyLive() || bout.on;
window.addEventListener('blur', clearHeldKeys); // keyup never arrives once another window has focus


function killPlayer(explode = false, blastDir = 1) {
  if (player.state === 'death') return; cancelNarrative(); player.hp = 0; startAction(player, 'death'); player.vx = -player.facing * 120; dropCinder(); // js/stats.js
  if (explode) {
    explodeCharacter(player, blastDir);
  } else {
    AUDIO.playAttack('death'); hitstop = 0.08; shake = 12; spawnParticles(player.x, player.y - 100, '#a81414', 32, 240);
  }
  if (!brawlFell(explode, blastDir) && !couchFell()) { deathOverlay.classList.add('show'); AUDIO.playWorld('you_died'); }
  if (pvp.conn?.open) sendPvpPacket(buildStatePacket());
  partyDeath(explode, blastDir);
}
// Alive, rested and standing: after a death, and whenever a save is loaded or begun
function freshBody(c) { tuneBody(c); Object.assign(c, { hp: c.maxHp, stamina: c.maxStamina, mana: c.maxMana, flasks: 5, exhausted: false, sprintLocked: false, exploded: false, state: 'idle', stateTime: 0, skewer: null, toss: null, reel: null, rolled: null, spin: 0, muck: 0, lame: 0, frost: 0, pet: null }); deathOverlay.classList.remove('show'); }
// Story mode: back at the last bonfire, or, from somebody else's world, back in your own. Dying fills the flasks and brings every monster back (user's rule).
function respawnInStory() {
  if (partyLive() && sharesFate()) return; // co-op: the other one brings you back, or you both return together (js/net-world.js)
  if (visiting()) { goHome(); return; }
  if (mateUp()) return; // local co-op: the fallen wait until both are down (user's rule)
  heroBodies().forEach(freshBody);
  enterDungeonRoom(checkpointRoom, checkpointX, true, checkpointY);
}
// After every death both fighters stand on opposite sides again (user's rule), the winner too: nobody comes back on top of the other. Close enough that each sees the other
const CORNER = 380, cornerOf = role => Math.round(W * 0.5 + (role === 'p2' ? CORNER : -CORNER)), otherRole = r => (r === 'p2' ? 'p1' : 'p2');
function takeCorners() {
  const role = pvp.role === 'p2' ? 'p2' : 'p1'; Object.assign(player, { x: cornerOf(role), y: groundY, vx: 0, vy: 0, onGround: true, facing: role === 'p2' ? -1 : 1, skewer: null, toss: null, reel: null, rolled: null, spin: 0, ice: 0, grip: 0, muck: 0, lame: 0, frost: 0, colWas: null });
  if (player.state !== 'death' || player.hp > 0) { player.state = 'idle'; player.stateTime = 0; } projectiles.length = quakeWaves.length = 0; activeBoomerang = null; clearGhosts();
  if (pvp.mode === 'matched') { const r = pvp.remote; r.x = r.tx = cornerOf(otherRole(role)); r.y = r.ty = groundY; r.vx = 0; pvpRival.side = 0; }
  else if (enemy.hp > 0 && enemy.state !== 'death') Object.assign(enemy, { x: cornerOf('p2'), y: groundY, vx: 0, vy: 0, onGround: true, facing: -1, state: 'idle', stateTime: 0, skewer: null, toss: null, reel: null, rolled: null, spin: 0, colWas: null });
}
function respawnPlayer() {
  if (bout.on || duel()) return; // the next round brings you back
  player.hp = player.maxHp; player.stamina = player.maxStamina; player.mana = player.maxMana; player.flasks = 5; player.exhausted = false; player.sprintLocked = false; player.exploded = false;
  takeCorners();
  deathOverlay.classList.remove('show');
  if (pvp.mode === 'matched') { sendPvpPacket({ type: 'event', event: { seq: ++pvp.eventSeq, kind: 'respawn' } }); sendPvpPacket(buildStatePacket()); }
}
const btnRespawn = document.getElementById('btnRespawn');
if (btnRespawn) {
  btnRespawn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    btnRespawn.blur();
    if (player.state !== 'death') return;
    AUDIO.unlock();
    if (gameMode === 'story') respawnInStory(); else {
      respawnPlayer();
    }
  });
}

const STAMINA_RECOVERY_RATIO = 0.20;
let stamDenyTimer = 0, timeScale = 1.0, debugMode = false, inspectAnim = null, inspectPaused = false, inspectTime = 0, hitstop = 0, shake = 0;

function flashStaminaDenied() { if (couch.on && couch.cur === 1) { denyStamina2(); return; } stamDenyTimer = 0.24; const wrap = document.getElementById('stamWrap'); wrap.classList.remove('denied'); void wrap.offsetWidth; wrap.classList.add('denied'); }
const canSpendStamina = cost => { if (player.exhausted || player.stamina < cost) { flashStaminaDenied(); return false; } return true; };

function triggerRoll() {
  if (mounted(player)) return; // no rolling a dragon
  if (player.state === 'death' || !player.onGround || ['roll', 'hurt_heavy', 'parried', 'heal', 'gs_lift', ...TOSSED].includes(player.state) || !canSpendStamina(18)) return;
  player.stamina -= 18; startAction(player, 'roll'); AUDIO.playAttack('roll');
  const dir = (keys['KeyD'] || keys['ArrowRight']) ? 1 : (keys['KeyA'] || keys['ArrowLeft']) ? -1 : player.facing;
  player.facing = dir; player.vx = dir * rollSpeed(player); spawnDust(player.x, player.y, -dir, 5, 1.2);
}
function triggerLightAttack() {
  if (player.state === 'death') return; if (holds(player) !== 'sword') { weaponButton('light'); return; } // js/weapons.js
  if (!player.onGround) { if (player.state === 'jump' && !player.airCut && canSpendStamina(14)) { player.airCut = true; player.stamina -= 14; startAction(player, 'jump_light'); AUDIO.playAttack('jump_light'); } return; }
  if (player.state === 'light1' || player.state === 'light2') { if (player.stateTime > 0.16) player.comboQueued = true; return; }
  if (!['idle', 'walk', 'run', 'crouch', 'block'].includes(player.state) || !canSpendStamina(14)) return;
  player.stamina -= 14;
  if (player.state === 'run' && (keys['ShiftLeft'] || keys['ShiftRight'])) { startAction(player, 'sprint_heavy'); AUDIO.playAttack('sprint_heavy'); }
  else if (player.state === 'crouch' || isCrouchingInput()) { startAction(player, 'crouch_light'); AUDIO.playAttack('crouch_light'); }
  else { startAction(player, 'light1'); AUDIO.playAttack('light1'); }
}
function triggerHeavyAttack() {
  if (player.state === 'death') return; if (holds(player) !== 'sword') { weaponButton('heavy'); return; }
  if (!player.onGround) { if (['jump', 'jump_light'].includes(player.state) && canSpendStamina(24)) { player.stamina -= 24; player.specialTag = null; startAction(player, 'jump_heavy'); AUDIO.playAttack('jump_heavy'); } return; }
  if (!['idle', 'walk', 'run', 'crouch', 'block'].includes(player.state) || !canSpendStamina(24)) return;
  player.stamina -= 24;
  if (player.state === 'run' && (keys['ShiftLeft'] || keys['ShiftRight'])) { startAction(player, 'sprint_attack'); AUDIO.playAttack('sprint_attack'); }
  else if (player.state === 'crouch' || isCrouchingInput()) { startAction(player, 'crouch_heavy'); AUDIO.playAttack('crouch_heavy'); }
  else { startAction(player, 'heavy'); AUDIO.playAttack('heavy'); }
}

// Everyone the player's sword could hit
function meleeTargets(hasPvpConn) {
  if (hasPvpConn) return pvp.remote.hp > 0 ? [pvp.remote] : []; if (bout.on || duel()) return rivalsHere().filter(e => Math.abs(e.x - player.x) < 420 && Math.abs(e.y - player.y) < 420);
  if (gameMode === 'story') return [...rivalsHere(), ...(invading() ? [] : [...roomEnemies, dungeonBoss])].filter(e => e && e.hp > 0 && !gateShields(e) && !(!e.pid && slipsAway(e)) && Math.abs(e.x - player.x) < (e.kind === 'dragon' ? 1600 : 420) && Math.abs(e.y - player.y) < 420);
  return enemy.enabled && enemy.hp > 0 && enemy.state !== 'death' ? [enemy] : [];
}

function getOpponentTarget(hasPvpConn) {
  if (hasPvpConn) return pvp.remote; if (bout.on) return nearestRival(player.x); if (duel()) return rivalsHere()[0] || null;
  if (gameMode === 'story') {
    const candidates = rivalsHere();
    if (!invading()) roomEnemies.forEach(re => { if (re.hp > 0 && !gateShields(re)) candidates.push(re); });
    if (!invading() && dungeonBoss && dungeonBoss.hp > 0 && !gateShields(dungeonBoss)) candidates.push(dungeonBoss);
    if (!candidates.length) return null;
    candidates.sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x));
    return candidates[0];
  }
  return enemy.enabled ? enemy : null;
}

// An enemy's end, by a blow or by fire. Only the game that owns the world runs this.
function mobFalls(e, dir, boom = false, kb = 0) {
  tellAll({ k: 'felled', id: e.id, boom, dir });
  if (e.kind === 'dragon') { fellWyrm(e); return; }
  startAction(e, 'death'); e.vx = dir * 200 * kb;
  if (boom) explodeCharacter(e, dir);
  else { AUDIO.playAttack('death'); spawnParticles(e.x, e.y - 95, '#a81414', 26, 230); }
  if (regionBosses.includes(e)) {
    bossFell(e.id);
    document.getElementById('bossBarWrap')?.classList.remove('show');
    showWorldToast(e.def.felled || `${e.name} FELLED`);
    saveCurrentProgress();
  }
}

// A blow landing on something that lives in the caves. `by` is you, or in co-op a guest whose game says he hit it.
function hurtMob(stTarget, finalDmg, heavy, opts, by, hitAudioOpts = {}) {
  if (opts.dot) { dotMob(stTarget, finalDmg, opts, by); return; } // bleeding, burning ground: no stagger
  if (by === player && slipsAway(stTarget)) return; // rolling or darting past you. A guest's blow was judged on his own screen
  if (stTarget.kind === 'dragon') hitAudioOpts.bone = true; hitAudioOpts = { ...hitAudioOpts, ...hitFeel(stTarget, by, opts) };
  AUDIO.playHit(opts.hitKind || (heavy ? 'heavy' : 'light1'), hitAudioOpts);
  if (opts.fate !== 'freeze') { const more = breakIce(stTarget); if (!visiting()) finalDmg += more; } // a guest's blow: the host adds it
  const visit = visiting(); if (visit) tellHost({ k: 'mob', id: stTarget.id, d: finalDmg, h: heavy, ...blowPacket(opts) }); // the host takes it off his health
  else stTarget.hp = Math.max(0, stTarget.hp - finalDmg);
  if (opts.lifesteal) {
    by.hp = Math.min(by.maxHp, by.hp + Math.round(finalDmg * 0.7));
    spawnParticles(by.x, by.y - 100, '#ff3b5c', 16, 140);
  }
  if (opts.vine) stTarget.vineTimer = Math.max(stTarget.vineTimer || 0, 3.5);
  if (opts.chill) stTarget.chillTimer = Math.max(stTarget.chillTimer || 0, 4.0);
  if ((!opts.contact && !opts.spot) || opts.color !== '#c92a2a') spawnParticles(stTarget.x, stTarget.y - 100, opts.color || '#c92a2a', 14, 180);
  const kbMult = opts.kbMult || 1;
  const bossPoise = stTarget === dungeonBoss ? 0.55 : stTarget.title ? 0.3 : 1.0;
  if (opts.contact) bladeBite(by, stTarget, opts.contact, heavy);
  else {
    if (opts.spot) { sprayBlood(opts.spot, heavy, stTarget.floorY ?? stTarget.y, bleedOf(stTarget)); hitFx(stTarget, opts.spot, heavy); if (!stTarget.kind) jolt(stTarget, Math.sign(opts.spot.dx) || 1, heavy ? 1.3 : 0.7, opts.spot.y); }
    else if (stTarget.kind) { const c = { x: stTarget.x - by.facing * 30, y: stTarget.y - 95, dx: by.facing, dy: -0.2 }; sprayBlood(c, false, stTarget.floorY, bleedOf(stTarget)); hitFx(stTarget, c, heavy); }
    hitstop = Math.max(hitstop, heavy ? 0.055 : 0.025); shake = heavy ? 9 : 4; // skills and missiles land often: barely a hold
  }
  if (opts.contact && by.buffs && by.buffs.fire > 0) setAlight(stTarget, opts.contact, by.facing);
  if (visit) { if (opts.fate === 'skewer' && canToss(stTarget)) { stTarget.skewer = { by, t: 0 }; stTarget.mine = performance.now() + 900; startAction(stTarget, stTarget.kind ? 'hurt_heavy' : 'skewered'); } return; }
  if (opts.fate === 'skewer' && stTarget.hp <= 0 && canToss(stTarget)) stTarget.hp = 1; // the throw finishes him
  if (stTarget.hp <= 0) mobFalls(stTarget, by.facing, Boolean(heavy || opts.special), kbMult * bossPoise);
  else if (stTarget.kind !== 'dragon') { // too big to push or stagger
    stTarget.vx = by.facing * (heavy ? 240 : 120) * kbMult * bossPoise;
    if (opts.kbUp) {
      stTarget.vy = -opts.kbUp * bossPoise;
      stTarget.onGround = false;
    }
    if (isStunned(stTarget)) { /* a parried enemy stays stunned through every blow */ }
    else if (stTarget !== dungeonBoss || stTarget.telegraphTimer <= 0) {
      if (stTarget.kind) creatureHurt(stTarget, heavy);
      else if (stTarget.title && (stTarget.poise += finalDmg) < 95) { /* a champion shrugs off a few blows before he staggers */ }
      else { stTarget.poise = 0; startAction(stTarget, heavy ? 'hurt_heavy' : 'hurt_light'); }
    }
    if (opts.vx) stTarget.vx = opts.vx * (stTarget === dungeonBoss || stTarget.title ? 0.5 : 1);
    if (opts.fate) suffer(stTarget, opts.fate, by);
  }
}
function applyDamageToOpponent(dmg, heavy, hasPvpConn, opts = {}) {
  if ((bout.on && !brawlFighting()) || (duel() && couch.over)) return; // between rounds, and while choosing gear
  let finalDmg = dmg > 0 ? Math.max(1, Math.round(dmg * might(player))) : dmg; // his strength and the weapon's (js/stats.js)
  const hadRed = !opts.dot && player.buffs.redLightning > 0;
  const hadFire = !opts.dot && player.buffs.fire > 0;
  let wasCrit = false;
  if (opts.contact && onHim(player, 'grow')) finalDmg = Math.round(finalDmg * MACE.grow.dmg);
  if (hadRed) finalDmg += 10;
  if (hadFire) finalDmg += 10;
  if (!opts.dot && player.buffs.invisible > 0) {
    finalDmg = Math.round(finalDmg * 2);
    player.buffs.invisible = 0;
    wasCrit = true;
    castParticles(player.x, player.y - 90, '#c084fc', 24, 220);
  }
  const hitAudioOpts = { redLightning: hadRed, fire: hadFire, crit: wasCrit, step: opts.step, returning: opts.returning };

  const aim = (gameMode === 'story' && partyLive()) || bout.on || duel() ? opts.target || getOpponentTarget(false) : null, rivalHit = hasPvpConn ? pvp.remote : aim && aim.pid ? aim : null;
  if (rivalHit) {
    if (rivalHit.hp <= 0 || (hasPvpConn ? pvp.linkDown : rivalHit.away)) return; // no free hits on someone who is reconnecting
    const foe = rivalHit, guarding = foe.state === 'block' && foe.facing !== player.facing, evading = foe.state === 'roll' || foe.state === 'parry';
    const blow = { kind: 'hit', dmg: finalDmg, heavy, special: Boolean(opts.special), kbMult: opts.kbMult || 1, kbUp: opts.kbUp || 0, hitKind: opts.hitKind || (heavy ? 'heavy' : 'light1'), melee: Boolean(opts.contact), color: opts.color, vine: Boolean(opts.vine), chill: Boolean(opts.chill), fate: opts.fate || '', push: Math.round(opts.vx || 0), shot: Boolean(opts.shot), dot: Boolean(opts.dot), bolt: opts.bolt || '', bs: opts.bs || 0, ...(hasPvpConn || bout.on ? {} : { ty: splitOf(player.gear.sword) }) };
    if (duel()) { duelBlow(foe, blow, opts, finalDmg); return; } // js/couch.js
    if (hasPvpConn) sendPvpPacket({ type: 'event', event: { seq: ++pvp.eventSeq, ...blow } }); else tellRival(foe, blow);
    if (mirrored(foe) && isFlying(blow)) { if (boltNow) boltNow.t = 99; if (!(fxClock - (foe.mirrorAt ?? -9) < 0.18)) AUDIO.playAttack('parry_success'); foe.mirrorAt = fxClock; return; } // it comes back: his game sends it
    if (opts.dot) { drip(foe, opts.color); if (opts.color === FIRE_RED) setAlight(foe, null, player.facing); return; } if (warded(foe)) { foe.wardAt = fxClock; AUDIO.playAttack('block'); return; }
    // Show what the other player is actually doing about it: shield up = clash, rolling or parrying = their call
    if (evading) return;
    if (guarding) { AUDIO.playAttack('block'); if (opts.contact) bladeClash(player, foe, heavy); else { spawnSparks(foe.x + foe.facing * 36, foe.y - 115, foe.facing, -0.4, 14); wardHit(foe); } return; }
    AUDIO.playHit(opts.hitKind || (heavy ? 'heavy' : 'light1'), { ...hitAudioOpts, ...hitFeel(foe, player, opts) });
    if (opts.contact) { bladeBite(player, foe, opts.contact, heavy); if (hadFire) setAlight(foe, null, player.facing); }
    if (!opts.contact || (opts.color && opts.color !== '#c92a2a')) spawnParticles(foe.x, foe.y - 100, opts.color || '#ffd466', 14, 180);
    if (opts.lifesteal) player.hp = Math.min(player.maxHp, player.hp + Math.round(finalDmg * 0.65)), castParticles(player.x, player.y - 100, '#ff3b5c', 16, 140);
    if (bout.on) brawlGrab(foe, opts.fate); // js/brawl.js
    return;
  }
  if (bout.on || duel()) return;
  if (gameMode === 'story') {
    const stTarget = opts.target || getOpponentTarget(false);
    if (!stTarget || stTarget.hp <= 0) return;
    if (finalDmg > 0) finalDmg = Math.max(1, Math.round(finalDmg * foeTakes(stTarget, player.gear.sword)));
    if (stTarget.kind === 'dragon') finalDmg = wyrmDamage(stTarget, finalDmg, opts.contact || opts.spot);
    else if (stTarget.kind && CREATURES[stTarget.kind].toll) finalDmg = Math.max(1, Math.round(finalDmg * CREATURES[stTarget.kind].toll(stTarget))); // the bear's hide (js/beasts.js)
    hurtMob(stTarget, finalDmg, heavy, opts, player, hitAudioOpts);
    return;
  }
  if (!enemy.enabled || enemy.state === 'death') return;
  if (opts.dot) { if (opts.fate !== 'frost') drip(enemy, opts.color); if (opts.color === FIRE_RED) setAlight(enemy, null, player.facing); enemy.hp = Math.max(0, enemy.hp - finalDmg); if (enemy.hp <= 0) { startAction(enemy, 'death'); AUDIO.playAttack('death'); } else if (opts.fate) suffer(enemy, opts.fate, player); return; }
  if (opts.fate !== 'freeze') finalDmg += breakIce(enemy);
  AUDIO.playHit(opts.hitKind || (heavy ? 'heavy' : 'light1'), { ...hitAudioOpts, ...hitFeel(enemy, player, opts) });
  enemy.hp = Math.max(opts.fate === 'skewer' ? 1 : 0, enemy.hp - finalDmg); // on the blade: the throw finishes him
  if (opts.lifesteal) {
    player.hp = Math.min(player.maxHp, player.hp + Math.round(finalDmg * 0.7));
    spawnParticles(player.x, player.y - 100, '#ff3b5c', 16, 140);
  }
  if (opts.vine) enemy.vineTimer = Math.max(enemy.vineTimer, 3.5);
  if (opts.chill) enemy.chillTimer = Math.max(enemy.chillTimer, 4.0);

  const kbMult = opts.kbMult || 1;
  if (opts.contact) { bladeBite(player, enemy, opts.contact, heavy); if (hadFire) setAlight(enemy, null, player.facing); }
  if (enemy.hp <= 0) {
    startAction(enemy, 'death'); enemy.vx = player.facing * 180 * kbMult;
    if (heavy || opts.special) {
      explodeCharacter(enemy, player.facing);
    } else {
      AUDIO.playAttack('death'); hitstop = 0.12; shake = 14;
      spawnParticles(enemy.x, enemy.y - 100, '#a81414', 32, 260);
    }
  } else {
    if (!isStunned(enemy)) startAction(enemy, heavy ? 'hurt_heavy' : 'hurt_light');
    enemy.vx = player.facing * (heavy ? 240 : 110) * kbMult;
    if (opts.kbUp) {
      enemy.vy = -opts.kbUp;
      enemy.onGround = false;
    }
    if (opts.vx) enemy.vx = opts.vx;
    if (opts.fate) suffer(enemy, opts.fate, player);
    if (opts.spot) { sprayBlood(opts.spot, heavy, enemy.y); hitFx(enemy, opts.spot, heavy); jolt(enemy, Math.sign(opts.spot.dx) || 1, heavy ? 1.3 : 0.7, opts.spot.y); }
    if (!opts.contact) { hitstop = heavy ? 0.055 : 0.025; shake = heavy ? 9 : 4; }
    if ((!opts.contact && !opts.spot) || opts.color !== '#c92a2a') spawnParticles(enemy.x, enemy.y - 100, opts.color || '#c92a2a', 14, 180);
  }
}
function triggerParry() { if (drakeOn(player)) return; if (holds(player) !== 'bow' && player.state !== 'death' && player.onGround && ['idle', 'walk', 'run', 'block'].includes(player.state)) { if (player.exhausted) { flashStaminaDenied(); return; } startAction(player, 'parry'); AUDIO.playAttack('parry'); } }
function triggerHeal() { if (drakeOn(player)) return; if (player.state !== 'death' && player.onGround && player.flasks > 0 && ['idle', 'walk', 'run', 'crouch', 'block'].includes(player.state)) { player.flasks--; startAction(player, 'heal'); AUDIO.playAttack('heal'); } }

// ---- Browser shortcuts: off while playing (Ctrl is roll, so Ctrl+D, Ctrl+S, Ctrl+W... come up in every fight). Menus keep them all.
// Ctrl+W, T and N belong to the browser: only fullscreen can hold those (lockGameKeys() in js/ui-modals.js); in a window the player is asked before leaving.
const BROWSER_KEYS = new Set(['Tab', 'AltLeft', 'AltRight', 'ContextMenu', 'Backspace', 'Slash', 'Quote', 'F1', 'F3', 'F5', 'F6', 'F7', 'F10']); // F11 and F12 still work
const typingInBox = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
window.addEventListener('keydown', e => {
  if (typingInBox() || syncGameFlow() === 'menu' || e.code === 'F11' || e.code === 'F12') return;
  if (e.ctrlKey || e.metaKey || e.altKey || BROWSER_KEYS.has(e.code)) e.preventDefault();
}, true);
window.addEventListener('wheel', e => { if (e.ctrlKey && gameFlowMode !== 'menu') e.preventDefault(); }, { passive: false }); // Ctrl + wheel zooms the page
window.addEventListener('contextmenu', e => { if (gameFlowMode !== 'menu') e.preventDefault(); });
window.addEventListener('beforeunload', e => {
  if (gameFlowMode === 'menu' || !['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight'].some(k => keys[k])) return; // closed on purpose
  e.preventDefault(); e.returnValue = ''; setTimeout(clearHeldKeys, 0);
});

window.addEventListener('keydown', e => {
  if (e.code === 'Escape' && !inventoryOpen && escapeToOptions(e)) return;
  if (document.activeElement === pvpCodeInput || document.activeElement === partyCodeInput) return;
  if (e.code === 'KeyI' && !e.repeat) {
    if (inventoryOpen || syncGameFlow() === 'gameplay') { e.preventDefault(); if (inventoryOpen) setInventoryOpen(false); else openBag(keysOwner()); }
    return;
  }
  if (e.code === 'Escape' && inventoryOpen) {
    e.preventDefault();
    setInventoryOpen(false);
    return;
  }
  if (isModalBlockingInput()) { if (gameFlowMode !== 'menu') handleNarrativeKey(e); return; }
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();
  if (e.code === 'Space') e.preventDefault();
  if (e.repeat) return; noteDevice('keys'); asKeys(() => pressKey(e.code));
});
// A key goes down for `player`. The one place that turns keys into moves: gamepads come through here too (js/input.js)
function pressKey(code) {
  keys[code] = true; if (inspectAnim) return;
  if (code === 'KeyG' && gameMode === 'story') { useHere(); return; }
  if (code === 'KeyX' && canOpenPartyMenu()) { setPartyMenuOpen(true); return; }
  if (code === 'KeyR' && player.state === 'death') {
    if (gameMode === 'story') respawnInStory(); else {
      respawnPlayer();
    }
    return;
  }
  if (code === 'Space') {
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
  }
  if (player.state === 'death') return;
  if (code === 'ControlLeft' || code === 'ControlRight') triggerRoll();
  else if (code === 'KeyC') swapWeapon();
  else if (code === 'KeyQ') triggerUniqueAttack();
  else if (code === 'KeyR') triggerParry();
  else if (code === 'KeyE') triggerHeal();
  else if (code === 'KeyJ') triggerLightAttack();
  else if (code === 'KeyK') triggerHeavyAttack();
  else if (code === 'Space') {
    if (player.onGround && isCrouchingInput() && gameMode === 'story') {
      const room = activeRegion;
      const onPlat = (room?.platforms || []).some(pl => pl.oneWay && !pl.room && player.x >= pl.x - 18 && player.x <= pl.x + pl.w + 18 && Math.abs(player.y - pl.y) < 12);
      if (onPlat) {
        player.dropThroughTimer = 0.24;
        player.onGround = false;
        player.y += 8;
        player.vy = 80;
        player.state = 'jump';
        return;
      }
    }
    if (player.onGround && ['idle', 'walk', 'run', 'crouch'].includes(player.state)) {
      player.vy = -610; player.onGround = false; player.jumpsRemaining = 1; player.state = 'jump'; AUDIO.playAttack('jump');
    } else if (!player.onGround && player.jumpsRemaining > 0 && !noAirJump()) {
      player.vy = -580; player.jumpsRemaining--; player.state = 'jump'; AUDIO.playAttack('jump');
      castParticles(player.x, player.y - 8, '#cfc3b0', 12, 160);
    }
  }
  else if (code === 'Digit1') { startAction(player, 'hurt_light'); spawnParticles(player.x, player.y - 100, '#c92a2a', 10); }
  else if (code === 'Digit2') { startAction(player, 'hurt_heavy'); player.vx = -player.facing * 220; shake = 8; }
  else if (code === 'Digit3') killPlayer();
}
window.addEventListener('keyup', e => { asKeys(() => { keys[e.code] = false; }, true); });
canvas.addEventListener('mousedown', e => { if (isModalBlockingInput()) { if (gameFlowMode !== 'menu' && e.button === 0) advanceLine(); return; } if (inspectAnim) return; AUDIO.unlock(); asKeys(() => { if (player.state === 'death') return; if (e.button === 0) { keys.KeyJ = true; triggerLightAttack(); } else if (e.button === 2) { keys.KeyK = true; triggerHeavyAttack(); } }); });
window.addEventListener('mouseup', e => { if (e.button === 0 || e.button === 2) asKeys(() => { keys[e.button ? 'KeyK' : 'KeyJ'] = false; }, true); }); // held: some weapons charge (js/weapons.js)
canvas.addEventListener('contextmenu', e => e.preventDefault());

function updatePlayer(dt) {
  if (player.puppet) return; // a film moves him (js/ledge-scene.js)
  if (isModalBlockingInput() && !bodyKeepsMoving()) return;
  if (player.onGround) player.airCut = false; // one light cut per time in the air
  player.stateTime += dt * swingPace(player); if (player.invuln > 0) player.invuln -= dt; manaStep(dt); // js/stats.js
  const activeMaxW = gameMode === 'story' ? activeRegion.width : W, least = gameMode === 'story' ? activeRegion.minX ?? 70 : 70;
  if (player.state === 'death') {
    player.vx *= Math.pow(0.002, dt);
    const fromX = player.x; player.x = clamp(player.x + player.vx * dt, least, activeMaxW - 70); holdAtGate(fromX);
    if (gameMode !== 'story') player.y = groundY;
    return;
  }
  if (player.stamina <= 0.01) { player.stamina = 0; player.exhausted = true; player.sprintLocked = true; if (couch.cur === Math.max(0, keysOwner())) setTouchSprint(false); }
  if (player.exhausted && player.stamina >= player.maxStamina * STAMINA_RECOVERY_RATIO) { player.exhausted = false; player.sprintLocked = false; }
  const shiftHeld = !isModalBlockingInput() && Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
  if (!shiftHeld && !player.exhausted && player.stamina >= player.maxStamina * STAMINA_RECOVERY_RATIO) player.sprintLocked = false;
  if (['idle', 'walk', 'crouch'].includes(player.state)) player.stamina = Math.min(player.maxStamina, player.stamina + (player.exhausted ? 23.8 : 36.7) * dt);
  else if (player.state === 'block') player.stamina = Math.max(0, player.stamina - BLOCK_COST.hold * dt);
  const moveDir = isModalBlockingInput() ? cutsceneDrive() : ((keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0));
  const sprinting = shiftHeld && !(player.lame > 0) && !player.sprintLocked && !player.exhausted && player.stamina > 0.01;
  if (weaponBusy()) weaponStep(dt, moveDir);
  else if (ANIMS[player.state]) {
    const a = ANIMS[player.state], u = player.stateTime / a.dur;
    if (player.state === 'jump_heavy' && player.onGround) player.slamLanded = true; // on the ground by any other way: never wait for a landing
    const drive = v => { player.vx = lerp(player.vx, player.facing * v * lungeRoom(player), 1 - Math.exp(-30 * dt)); };
    if (player.state === 'light1' && u > 0.24 && u < 0.50) drive(150);
    else if (player.state === 'light2' && u > 0.24 && u < 0.46) drive(140);
    else if (player.state === 'light3' && u > 0.26 && u < 0.52) drive(230 * (player.lungeBoost || 1));
    else if (player.state === 'heavy' && u > 0.36 && u < 0.55) drive(200);
    else if (player.state === 'crouch_light' && u > 0.26 && u < 0.52) drive(215);
    else if (player.state === 'crouch_heavy' && u > 0.12 && u < 0.32) drive(310);
    else if (player.state === 'crouch_heavy' && u >= 0.32 && u < 0.60) drive(260);
    else if (player.state === 'jump_light' && !player.onGround && u > 0.26 && u < 0.58) player.vx = lerp(player.vx, player.facing * 295, dt * 7);
    else if (player.state === 'jump_heavy' && !player.slamLanded) { player.vx = lerp(player.vx, player.facing * 110 * (player.lungeBoost || 1), dt * 5); if (u > 0.22) player.vy = Math.max(player.vy, 1020); if (u > 0.44) player.stateTime = a.dur * 0.44; }
    else if (player.state === 'sprint_attack' && u > 0.18 && u < 0.54) drive(430);
    else if (player.state === 'sprint_heavy' && u > 0.34 && u < 0.62) drive(560);
    else if (player.state === 'q_thrust' && u > 0.26 && u < 0.50) player.vx = player.facing * 200 * (player.lungeBoost || 1);
    else if (player.state === 'q_cleave' && u > 0.34 && u < 0.58) player.vx = player.facing * 185;
    else if (player.state === 'special' && u > 0.28 && u < 0.56) player.vx = player.facing * 320;
    else if (player.onGround) player.vx *= Math.pow(0.001, dt);
    if (player.state === 'heal' && u > 0.45 && !player.hitApplied) { player.hitApplied = true; player.hp = Math.min(player.maxHp, player.hp + 45); castParticles(player.x, player.y - 105, '#f5c242', 20, 140); }
    if (player.state === 'vine_stab' && u >= 0.36 && !player.vineSpawned) {
      player.vineSpawned = true;
      const stabX = player.x + player.facing * 52;
      shake = Math.max(shake, 7);
      castSkillSound(12);
      castParticles(stabX, player.y - 6, '#37b24d', 18, 200);
      castShot({
        kind: 'vine', x: stabX, y: player.y - 26,
        vx: player.facing * 560, vy: 0, life: 1.15, r: 30, dmg: 12, color: '#37b24d'
      });
    }
    if (player.comboQueued && u > (a.chain || 0.60) && !player.exhausted) {
      if (player.state === 'light1' && player.stamina >= 14) { player.stamina -= 14; startAction(player, 'light2'); AUDIO.playAttack('light2'); return; }
      if (player.state === 'light2' && player.stamina >= 16) { player.stamina -= 16; startAction(player, 'light3'); AUDIO.playAttack('light3'); return; }
    }
    if (player.stateTime >= a.dur) { player.state = !player.onGround ? 'jump' : (isCrouchingInput() ? 'crouch' : 'idle'); player.stateTime = 0; }
  } else if (player.state === 'roll') { player.invuln = 0.05; player.vx *= Math.pow(0.28, dt); if (player.stateTime >= rollTime(player)) { player.state = 'idle'; player.stateTime = 0; } }
  else if (!player.onGround) { player.state = 'jump'; if (moveDir !== 0) { player.facing = moveDir; player.vx = lerp(player.vx, moveDir * (drakeGlides() ? 350 : 220), dt * 5); } }
  else if (!isModalBlockingInput() && keys['KeyF'] && !player.exhausted && holds(player) !== 'bow' && !drakeOn(player)) { if (player.state !== 'block') startAction(player, 'block'); player.vx *= Math.pow(0.001, dt); if (moveDir !== 0) player.facing = moveDir; }
  else if (!isModalBlockingInput() && isCrouchingInput()) { player.state = 'crouch'; player.vx *= Math.pow(0.001, dt); if (moveDir !== 0) player.facing = moveDir; }
  else if (moveDir !== 0) { player.facing = moveDir; if (sprinting) { player.state = 'run'; player.vx = moveDir * 447.81 * hobble(player) * runPace(player); player.stamina = Math.max(0, player.stamina - 16 * dt); player.gaitPhase = (player.gaitPhase + (Math.abs(player.vx) * dt) / 200) % 1; } else { player.state = 'walk'; player.vx = moveDir * 234.6 * hobble(player); player.gaitPhase = (player.gaitPhase + (Math.abs(player.vx) * dt) / 121.43) % 1; } }
  else { player.state = 'idle'; player.vx *= Math.pow(0.0005, dt); }
  const pWorldW = gameMode === 'story' ? activeRegion.width : W;
  const prevPlayerX = player.x;
  if (!player.toss) player.x = clamp(player.x + player.vx * dt, least, pWorldW - 70); else player.x = clamp(player.x, least, pWorldW - 70);
  if (gameMode === 'story') { holdAtBodies(prevPlayerX, dt); holdAtRivals(prevPlayerX, dt); holdOnScreen(prevPlayerX); player.x = clamp(player.x, least, pWorldW - 70); } // before the walls, so nobody is pushed into one
  else { holdAtRival(prevPlayerX, dt); holdAtRivals(prevPlayerX, dt); if (duel()) holdOnScreen(prevPlayerX); player.x = clamp(player.x, 70, pWorldW - 70); }
  // Solid cliff side-wall blocking: player cannot walk through or in front of solid cliff faces!
  if (gameMode === 'story') {
    const deep = inPassage();
    const solidPlats = (activeRegion.platforms || []).filter(pl => pl.solid && pl.fillH > 0 && (deep ? pl.deep : !pl.deep || pl.edgeR) && !inDoorway(pl));
    for (const sp of solidPlats) {
      const withinWallY = player.y > sp.y + 22 && player.y - 125 < sp.y + (sp.wallH || sp.fillH);
      if (withinWallY) {
        if (prevPlayerX <= sp.x - 16 && player.x > sp.x - 20) { player.x = sp.x - 20; player.vx = 0; }
        else if (prevPlayerX >= sp.x + sp.w + 16 && player.x < sp.x + sp.w + 20) { player.x = sp.x + sp.w + 20; player.vx = 0; }
      }
    }
    holdAtWalls(dt); holdAtGate(prevPlayerX); holdAtBarriers(prevPlayerX); holdInRock(dt);
  }
  holdAtColumns(); // js/mace-arts.js
  if (player.dropThroughTimer > 0) player.dropThroughTimer = Math.max(0, player.dropThroughTimer - dt);
  const curRoom = gameMode === 'story' ? activeRegion : null;
  const deepNow = inPassage(), roomFloor = deepNow ? 1e9 : curRoom ? getRoomFloorY(curRoom) : groundY; // a passage has no floor but its own

  // Ladder climbing (W / ArrowUp to climb up, S / ArrowDown to climb down)
  let onLadder = false;
  if (curRoom && curRoom.ladders && !drakeOn(player) && !mounted(player) && !isModalBlockingInput() && player.state !== 'death') {
    const upHeld = Boolean(keys['KeyW'] || keys['ArrowUp']);
    const downHeld = Boolean(keys['KeyS'] || keys['ArrowDown']);
    const lad = curRoom.ladders.find(l => Math.abs(player.x - l.x) < 42 && player.y >= l.yTop - 16 && player.y <= l.yBottom + 16);
    if (lad && (upHeld || (downHeld && player.y < lad.yBottom))) {
      onLadder = true;
      player.x = lerp(player.x, lad.x, dt * 14);
      player.vy = upHeld ? -260 : 260;
      player.y = clamp(player.y + player.vy * dt, lad.yTop, lad.yBottom);
      player.onGround = (player.y <= lad.yTop + 4 || player.y >= lad.yBottom - 4);
      player.jumpsRemaining = 2;
      player.state = 'walk';
    }
  }

  if (!onLadder) {
    // Every way of touching the ground goes through here: a dive slam waits for it
    const finishLanding = (landY) => {
      const wasJumpHeavy = player.state === 'jump_heavy';
      if (player.toss && player.state === 'tumble') { player.jumpsRemaining = 2; landTossed(player, landY); return; } // thrown by another player
      player.y = landY; player.vy = 0; player.onGround = true; player.jumpsRemaining = 2; player.airCut = false;
      if (weaponLands(landY)) { /* a dive with another weapon */ }
      else if (wasJumpHeavy) {
        if (player.specialTag !== 'quake_slam') AUDIO.playAttack('jump_heavy_land');
        player.slamLanded = true; player.vx = player.facing * 90;
        if (player.stateTime < ANIMS.jump_heavy.dur * 0.48) player.stateTime = ANIMS.jump_heavy.dur * 0.48;
        shake = Math.max(shake, 16);
        if (player.specialTag === 'quake_slam') {
          player.specialTag = null;
          shake = 24;
          AUDIO.playUnique('quake_slam');
          castQuake({ x: player.x, y: landY, radius: 30, life: 0.55, maxLife: 0.55, hit: false });
          groundSmash(player.x, landY, player.facing, 270, true);
          castParticles(player.x, landY - 6, '#d4a373', 36, 320);
        } else groundSmash(player.x + player.facing * 60, landY, player.facing, 180, true);
      } else if (player.state === 'jump') {
        if (drakeOn(player)) AUDIO.playGs('dragon_step', 0.86); else AUDIO.playAttack('land');
        player.state = isCrouchingInput() ? 'crouch' : 'idle'; player.stateTime = 0;
      }
    };
    houseStep(player); const stairs = curRoom && onStairs(player, dt, !isModalBlockingInput() && Boolean(keys['KeyW'] || keys['ArrowUp'])); // js/collision.js
    // Slope snapping when walking on a slope. Slopes are solid rock: only ledges can be dropped through
    const slopeY = curRoom && !stairs ? getSlopeYAt(curRoom, player.x) : null;
    if (slopeY !== null && player.vy >= 0 && Math.abs(player.y - slopeY) < 28) {
      if (!player.onGround) finishLanding(slopeY);
      player.y = slopeY;
      player.vy = 0;
      player.onGround = true;
      player.jumpsRemaining = 2;
    }

    // Check if player walked off a platform or over a floor gap
    if (player.onGround && curRoom && !stairs) {
      const onSlope = slopeY !== null && Math.abs(player.y - slopeY) < 16;
      if (!onSlope) {
        if (player.y < roomFloor - 4) {
          const stillSupported = (curRoom.platforms || []).some(pl => footing(pl, player) && player.x >= pl.x - 18 && player.x <= pl.x + pl.w + 18 && Math.abs(player.y - pl.y) < 12);
          if (!stillSupported) player.onGround = false;
        } else if (isOverFloorGap(curRoom, player.x)) {
          player.onGround = false;
        }
      }
    }

    if (player.skewer) { /* on somebody's blade, which moves him */ }
    else if (!player.onGround || player.vy < 0) {
      const prevY = player.toss ? player.y - player.vy * dt : player.y;
      player.onGround = false; if (!player.toss) { player.vy += 1450 * dt; if (drakeGlides()) player.vy = Math.min(player.vy, 95); player.y += player.vy * dt; }
      // Slope landing
      const nextSlopeY = curRoom ? getSlopeYAt(curRoom, player.x, inPassage(), prevY) : null;
      if (nextSlopeY !== null && player.vy >= 0 && prevY <= nextSlopeY + 14 && player.y >= nextSlopeY) {
        finishLanding(nextSlopeY);
      }
      // Platform landing (solid cliffs ALWAYS catch you; oneWay platforms respect dropThroughTimer)
      if (!player.onGround && curRoom && player.vy >= 0) {
        for (const pl of (curRoom.platforms || [])) {
          if ((pl.oneWay && !pl.room && player.dropThroughTimer > 0) || !footing(pl, player)) continue;
          if (player.x >= pl.x - 16 && player.x <= pl.x + pl.w + 16 && prevY <= pl.y + (pl.solid && pl.deep ? 26 : 18) && player.y >= pl.y) {
            finishLanding(pl.y);
            break;
          }
        }
      }
      // Abyssal chasm / big cliff drop-off death check
      if (curRoom && !deepNow && player.y > curRoom.height + 140 && player.state !== 'death') {
        killPlayer(false, 1);
        return;
      }
      // Solid main floor landing (unless over a floor gap!)
      if (!player.onGround && player.y >= roomFloor && !(curRoom && isOverFloorGap(curRoom, player.x))) {
        finishLanding(roomFloor);
      }
    } else if (!curRoom) player.y = groundY;
    // Feet inside solid ground (knocked, shoved or jumping sideways into a bank): up onto it, as enemies are (rockTop(), js/lighting.js). Without this he fell through the stage (the user did)
    const rock = curRoom && !inPassage() && !player.skewer && player.state !== 'death' ? rockTop(player.x, player.y) : null;
    if (rock !== null) finishLanding(rock);
  }
}

function updateEnemy(dt) {
  if (!enemy.enabled) return; enemy.stateTime += dt; const dx = player.x - enemy.x, dist = Math.abs(dx);
  if (tossStep(enemy, dt)) return;
  if (enemy.state === 'death') { enemy.vx *= Math.pow(0.002, dt); enemy.x = clamp(enemy.x + enemy.vx * dt, 90, W - 90); enemy.y = groundY; if (enemy.stateTime > 3.2) { enemy.hp = enemy.maxHp; enemy.state = 'idle'; enemy.stateTime = 0; enemy.exploded = false; } return; }
  if (['hurt_light', 'hurt_heavy', 'parried', 'light1'].includes(enemy.state)) { enemy.vx *= Math.pow(enemy.onGround ? 0.002 : 0.35, dt); if (enemy.stateTime >= ANIMS[enemy.state].dur && enemy.onGround) { enemy.state = 'idle'; enemy.stateTime = 0; } }
  else if (player.state === 'death' || isModalBlockingInput()) { enemy.vx *= Math.pow(0.002, dt); enemy.state = 'idle'; }
  else if (enemy.onGround) { enemy.facing = dx >= 0 ? 1 : -1; enemy.aiTimer -= dt; if (enemy.vineTimer > 0) { enemy.vx = 0; enemy.state = 'idle'; } else if (dist > 145) { const spd = (enemy.chillTimer > 0 ? 58 : 122) * hobble(enemy); enemy.state = 'walk'; enemy.vx = enemy.facing * spd; enemy.gaitPhase = (enemy.gaitPhase + (Math.abs(enemy.vx) * dt) / 121.43) % 1; } else { enemy.vx *= Math.pow(0.002, dt); if (enemy.aiTimer <= 0) { startAction(enemy, 'light1'); AUDIO.playAttack('enemy_swing'); enemy.aiTimer = 1.9 + Math.random() * 1.1; } else enemy.state = 'idle'; } }
  enemy.x = clamp(enemy.x + enemy.vx * dt, 90, W - 90);
  if (!enemy.onGround || enemy.vy < 0) { enemy.onGround = false; enemy.vy += 1380 * dt; enemy.y += enemy.vy * dt; if (enemy.y >= groundY) { enemy.y = groundY; enemy.vy = 0; enemy.onGround = true; } } else enemy.y = groundY;
}

function checkCombatHits(pPose, ePose, hasPvpConn) {
  if (player.state === 'fury_combo') {
    const u = player.stateTime / ANIMS.fury_combo.dur;
    const hitThresholds = [0.14, 0.28, 0.44, 0.60, 0.78];
    if (player.furyHitStep < hitThresholds.length && u >= hitThresholds[player.furyHitStep]) {
      player.furyHitStep++;
      meleeTargets(hasPvpConn).forEach(t => {
        const near = Math.abs(player.x - t.x) < 175 && Math.abs(player.y - t.y) < 120 && (t.x - player.x) * player.facing > -48;
        if (near || bladeTouch(player, t)) applyDamageToOpponent(11, player.furyHitStep === 5, hasPvpConn, { target: t, contact: meleeContact(player, t, true), color: '#ffd466', special: true, hitKind: 'fury', step: player.furyHitStep });
      });
    }
  } else if (MOVES[player.state]) weaponHits(pPose, hasPvpConn); // js/weapons.js
  else if (pPose.hitbox && ANIMS[player.state] && player.state !== 'parry') { // a parry deals no blow of its own: it would only interrupt the swing it is meant to turn aside
    const st = player.state, struck = player.struck || (player.struck = []); let tag = player.specialTag;
    for (const t of meleeTargets(hasPvpConn)) {
      if (struck.includes(t)) continue;
      const contact = meleeContact(player, t); if (!contact) continue; // steel has not reached this body
      struck.push(t); player.hitApplied = true;
      const heavy = ['heavy', 'crouch_heavy', 'jump_heavy', 'sprint_attack', 'sprint_heavy', 'special', 'light3', 'q_thrust', 'q_cleave'].includes(st);
      const isGreen = tag === 'green_thrust', isVamp = tag === 'vampire_thrust';
      if (isGreen || isVamp) player.specialTag = null;
      const isHighKb = ['sprint_heavy', 'sprint_attack', 'crouch_heavy', 'jump_heavy'].includes(st);
      applyDamageToOpponent(heavy ? 36 : 18, heavy, hasPvpConn, {
        target: t, contact,
        color: isGreen ? '#39ff7a' : (isVamp ? '#ff2a55' : '#c92a2a'),
        lifesteal: isVamp,
        special: isGreen || isVamp || st === 'special',
        kbMult: isHighKb ? 3 : 1,
        kbUp: st === 'crouch_heavy' ? 620 : 0,
        hitKind: isGreen ? 'green_thrust' : (isVamp ? 'vampire' : st)
      });
    }
  }
  checkEnemySwing(ePose, hasPvpConn);
}

function checkEnemySwing(ePose, hasPvpConn) {
  if (hasPvpConn) return;
  if (gameMode === 'story' || !enemy.enabled || isModalBlockingInput()) return; const dist = Math.abs(player.x - enemy.x);
  if (player.state !== 'death' && enemy.state !== 'death' && ePose?.hitbox && !enemy.hitApplied) {
    const contact = meleeContact(enemy, player); if (!contact) return;
    enemy.hitApplied = true; if (player.invuln > 0) return;
    if (isParrying(player) && player.facing !== enemy.facing) parryStun(enemy, player);
    else if (player.state === 'block' && player.facing !== enemy.facing) { spendGuard(false); AUDIO.playAttack('block'); bladeClash(enemy, player, false); }
    else { player.hp = Math.max(0, player.hp - softened(20)); AUDIO.playHit('light1'); bladeBite(enemy, player, contact, false); if (player.hp <= 0) killPlayer(); else { startAction(player, 'hurt_light'); shake = 5; } }
  }
}

const stamBarEl = document.getElementById('stamBar'), stamThresholdEl = document.getElementById('stamThreshold'), stamRechargeBadgeEl = document.getElementById('stamRechargeBadge');
let lastT = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  if (viewer.on) { viewerFrame(now); return; } // js/frame-viewer.js
  if (mobileGfx && gameFlowMode === 'menu' && pvp.mode !== 'matched' && !partyLive() && !bout.on && now - lastT < 30) return; // 30fps behind menus keeps the phone cool
  watchSpeed(now - lastT);
  const rawDt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
  let pPose, ePose = null; const hasPvpConn = pvp.mode === 'matched', inPvp = hasPvpConn; // the match outlives a dropped socket
  // Impact freeze: bodies grind almost to a halt (blood keeps flying), then the blade drags free
  const frozen = hitstop > 0;
  if (frozen) { hitstop -= rawDt * timeScale; hitRamp = 0; } else hitRamp = Math.min(1, hitRamp + rawDt * timeScale / 0.07);
  const simScale = frozen ? 0.015 : lerp(0.35, 1, hitRamp), fxDt = rawDt * timeScale * (frozen ? 0.65 : 1), simDt = rawDt * timeScale * simScale;
  pollPads(now); syncGameFlow(); couchFrame(rawDt); statsFrame(rawDt); if (gameFlowMode === 'dialogue' || gameFlowMode === 'cutscene') updateNarrative(rawDt);
  AUDIO.setScene(musicScene());
  motionFrame++; syncBloodArt(); if (mobileGfx) warmHitArt(); updateKick(rawDt); updateHitFx(rawDt * timeScale, fxDt);
  [...heroBodies(), enemy, pvp.remote, dungeonBoss, ...party.others.values(), ...bout.figs.values()].forEach(c => { if (c && c.bladeBlood > 0) c.bladeBlood = Math.max(0, c.bladeBlood - rawDt * 0.05); });
  {
    const dt = rawDt * timeScale * simScale; if (shake > 0) shake = Math.max(0, shake - rawDt * 35);
    if (inspectAnim) { if (!inspectPaused) inspectTime += dt; player.x = W * 0.50; player.y = groundY; player.facing = 1; pPose = animateCharacter(player, dt, inspectAnim, inspectTime); }
    else {
      updatePlayer(dt); if (couch.on && !(scene && scene.film)) asMate(() => updatePlayer(dt)); if (inPvp || partyLive() || bout.on) recordLocalSnapshot(now); if (bout.on) updateBrawl(now, rawDt, dt); if (partyLive()) updateParty(now, rawDt, dt);
      if (hasPvpConn) {
        pvp.remote.x = lerp(pvp.remote.x, pvp.remote.tx, Math.min(1, rawDt * 18)); pvp.remote.y = clamp(lerp(pvp.remote.y, pvp.remote.ty, Math.min(1, rawDt * 18)), 80, groundY); pvp.remote.stateTime += dt;
        ePose = animateCharacter(pvp.remote, dt); if (now - pvp.lastSyncSend > 40) { pvp.lastSyncSend = now; sendPvpPacket(buildStatePacket()); }
      } else if (enemy.enabled && gameMode !== 'story') { updateEnemy(dt); ePose = animateCharacter(enemy, dt); }
      pPose = animateCharacter(player, dt); checkCombatHits(pPose, ePose, hasPvpConn); updateCasts(dt, hasPvpConn);
      if (couch.on) asMate(() => { couch.pose = animateCharacter(player, dt); if (!(scene && scene.film)) checkCombatHits(couch.pose, null, false); updateCasts(dt, false); });
      updateSharedFx(dt);
    }
    updateGibsAndDecals(fxDt);
    if (mobileGfx && particles.length > MOBILE_MAX_PARTICLES) particles.splice(0, particles.length - MOBILE_MAX_PARTICLES); // oldest go first
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i]; stepParticle(pt, fxDt);
      if (pt.life <= 0) particles.splice(i, 1);
    }
  }
  if (gameMode === 'story' && !inspectAnim && !isModalBlockingInput()) updateSeams(); // before anything below measures the region
  const activeRoom = gameMode === 'story' ? activeRegion : null;
  const activeWorldW = activeRoom ? activeRoom.width : WORLD_W;
  const activeWorldH = activeRoom ? (activeRoom.height || VIRTUAL_H) : VIRTUAL_H;
  if (roomFadeAlpha > 0) roomFadeAlpha = Math.max(0, roomFadeAlpha - rawDt * 2.4);
  if (scene && scene.film && scene.film.dark > 0) roomFadeAlpha = scene.film.dark;

  if (gameMode === 'story' && gameFlowMode !== 'menu' && !inspectAnim) { updateNpcs(simDt); updateGates(simDt); }
  if (gameMode === 'story' && !inspectAnim && !isModalBlockingInput()) {
    updateHollow(simDt);
    updateExploration(); if (!activeInteractTarget && mateUp()) asMate(() => updateExploration(false));
    updateRoomEnemies(simDt);
    eachHero(() => spreadBodies(simDt));
    updateBoss(simDt);
    if (!visiting()) checkCutsceneTriggers();
  } else {
    document.getElementById('bossBarWrap').classList.remove('show');
    document.getElementById('interactPrompt')?.classList.remove('show');
    if (partyLive() && gameMode === 'story' && !scene && !inspectAnim) { updateHollow(simDt); updateRoomEnemies(simDt); spreadBodies(simDt); updateBoss(simDt); } // others are playing: a menu does not stop this world
  }
  const maxCam = Math.max(0, activeWorldW - viewW);
  const shot = cutsceneCam(), look = brawlWatch() || couchFocus(), focusX = shot ? shot.x : look.x + wyrmCamera(), focusY = shot ? shot.y : look.y;
  const targetCam = maxCam > 0 ? clamp(focusX - viewW * 0.5, gameMode === 'story' ? activeRegion.camMinX || 0 : 0, maxCam) : -(viewW - activeWorldW) * 0.5;
  cameraX = lerp(cameraX, targetCam, Math.min(1, rawDt * 10));
  const maxCamY = Math.max(0, activeWorldH - VIRTUAL_H), camLow = !shot && inPassage() ? activeRegion.passage.height - VIRTUAL_H : maxCamY;
  // `floorSeat`: where on a big screen the region's one floor stays. It holds still when you jump, so waves and rock shadows stay in sight. Phones show less height: 0.68 is their bottom
  const low = !shot && activeRoom && activeRoom.floorSeat && player.y > activeRoom.grave.floor - 700;
  const targetCamY = low ? activeRoom.grave.floor - VIRTUAL_H * (mobileGfx ? 0.68 : lerp(0.68, activeRoom.floorSeat, smoothstep((player.x - (activeRoom.passage?.mouth || -1e6) + 40) / 420))) : maxCamY > 0 ? clamp(focusY - VIRTUAL_H * (shot ? 0.68 : storySeat(focusY)), 0, camLow) : (gameMode === 'story' ? 0 : arenaCamY);
  if (shot && scene.film) { // films hold their subject clear of the black bars; a phone shows less height, so it sits higher there
    const seat = mobileGfx ? 0.545 : activeRoom && activeRoom.floorSeat ? 0.77 : 0.68, y = clamp(focusY - VIRTUAL_H * seat, 0, maxCamY + (mobileGfx ? 190 : 0)); cameraY = shot.snap ? y : lerp(cameraY, y, Math.min(1, rawDt * 8));
  } else cameraY = lerp(cameraY, targetCamY, Math.min(1, rawDt * (low ? 4 : 8)));

  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, 0, 0);
  ctx.save();
  // Camera takes the blow in the direction of the cut, then settles
  if (shake > 0.2) ctx.translate(Math.sin(now * 0.071) * shake * 0.42, Math.sin(now * 0.093 + 1.3) * shake * 0.42);
  { updateCaveCamera(rawDt); const z = (1 + Math.max(0, kick.z)) * camZoom; ctx.translate(viewW * 0.5 * (1 - z) + kick.x, VIRTUAL_H * 0.66 * (1 - z) + kick.y); ctx.scale(z, z); }

  // 1. Parallax Background (2-0.jpeg for Story Cave, 1-1.webp for Sandbox)
  reliefOpen(); // js/relief.js
  if (gameMode === 'story') renderStoryWorld(now, maxCam, maxCamY, simDt);
  else if (arenaLayers.bgReady && arenaLayers.bg) {
    const camRatio = maxCam > 0 ? (cameraX / maxCam) : 0.5;
    const bgParallax = 0.35;
    const bgOffset = maxCam > 0
      ? (camRatio * maxCam * bgParallax + maxCam * (1 - bgParallax) * 0.5)
      : cameraX;
    ctx.drawImage(arenaLayers.bg, -bgOffset, -arenaCamY, WORLD_W, VIRTUAL_H);
  } else if (!arenaLayers.fgReady) {
    ctx.save();
    ctx.translate(-cameraX, -arenaCamY);
    drawBackdrop();
    ctx.restore();
  }

  // 2. World-space camera transform for Foreground (1-0.webp), decals, characters, VFX, and gibs
  ctx.translate(-cameraX, -cameraY);
  if (gameMode !== 'story' && arenaLayers.fgReady && arenaLayers.fg) {
    ctx.drawImage(arenaLayers.fg, 0, 0, WORLD_W, VIRTUAL_H); paintedFires(ARENA_PAINTED, arenaLayers.fg, 0, 0, WORLD_W / arenaLayers.fg.width, VIRTUAL_H / arenaLayers.fg.height, cameraX, now, true);
  }
  renderBloodDecals();
  if (gameMode !== 'story') drawArtBack(); // story mode: before the enemies (js/world-story.js)
  const pSprinting = !inspectAnim && player.state === 'run';
  if (!inspectAnim && ePose && gameMode !== 'story') {
    const opp = hasPvpConn ? pvp.remote : enemy;
    const oppSprinting = opp.state === 'run';
    renderCharacter(opp, ePose, debugMode, groundY, oppSprinting);
    if (opp.hp > 0 && !(opp.buffs && opp.buffs.invisible > 0)) { ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(opp.x - 36, opp.y - 182, 72, 7); ctx.fillStyle = hasPvpConn ? '#d4882a' : '#b52828'; ctx.fillRect(opp.x - 35, opp.y - 181, 70 * (opp.hp / opp.maxHp), 5); }
  }
  if (bout.on && !inspectAnim) drawBrawlers(simDt);
  const playerShadowFloor = gameMode === 'story' ? storyFloorBelowPlayer() : groundY;
  luxPropShadows(); // js/lux.js
  drawArtFloor();
  drawBurns(gameMode === 'story' ? [...roomEnemies, dungeonBoss] : [hasPvpConn ? pvp.remote : enemy]);
  if (gameMode === 'story') { drawAltarFloor(); drawRockfall(); }
  if (gameMode === 'story') drawParty(simDt);
  if (couch.on && couch.pose && !(scene && scene.film)) asMate(() => renderCharacter(player, couch.pose, debugMode, storyFloorBelowPlayer(), player.state === 'run'));
  drawAllies(simDt); // js/bow-arts.js
  renderCharacter(player, pPose, debugMode, playerShadowFloor, pSprinting);
  drawBurns([player, ...partyHere()]);
  if (gameMode === 'story' && arenaLayers.caveReady) renderStoryForeground(now);
  reliefShut(); renderSpecialEntities();
  renderGibs();
  particles.forEach(drawParticle); ctx.globalAlpha = 1;
  if (gameMode === 'story' && arenaLayers.caveReady) { drawCaveAtmosphere(now); drawGraveMist(now, simDt); drawCrimsonMist(now); drawWyrmFx(now); drawGateGlow(now); drawImpacts(); drawAltarGlow(now); }
  drawHitBursts(); if (gameMode === 'story') { drawPartyMarks(); drawHeroTags(); } else if (bout.on) drawBrawlMarks(); else drawHeroTags();
  luxGather(now); ctx.globalAlpha = 1; ctx.restore();
  if (roomFadeAlpha > 0.01) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(6, 7, 11, ${roomFadeAlpha})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
  luxFrame(now); fillLuxDesk(); // the finished picture, lit
  brawlClock(now); couchHud(); statsHud(); const one = bodyOf(0); // the bars top left are player 1's
  const stamPct = clamp((one.stamina / one.maxStamina) * 100, 0, 100);
  if (stamDenyTimer > 0) { stamDenyTimer -= rawDt; if (stamDenyTimer <= 0) document.getElementById('stamWrap').classList.remove('denied'); }
  document.getElementById('hpBar').style.width = `${clamp((one.hp / one.maxHp) * 100, 0, 100)}%`;
  stamBarEl.style.width = `${stamPct}%`; stamBarEl.classList.toggle('exhausted', one.exhausted);
  stamThresholdEl.classList.toggle('show', one.exhausted); stamRechargeBadgeEl.classList.toggle('show', one.exhausted);
  setHudText('stamPctLabel', one.exhausted ? `${Math.floor(stamPct)}% / 20%` : `${Math.round(stamPct)}%`);
  syncTouchHud();
  const buffTags = [];
  if (one.buffs.redLightning > 0) buffTags.push(`RED LIGHTNING ${Math.ceil(one.buffs.redLightning)}s`);
  if (one.buffs.fire > 0) buffTags.push(`FIRE ${Math.ceil(one.buffs.fire)}s`);
  if (one.buffs.invisible > 0) buffTags.push(`INVIS ${Math.ceil(one.buffs.invisible)}s (2x)`);
  buffTags.push(...artTags(one));
  setHudText('stateReadout', couch.on ? (upright(one) ? `PLAYER 1${couch.versus ? ` | WINS: ${couch.score[0]}` : ''} | ROLL: ${one.gear.weight.toUpperCase()} | FLASKS: ${one.flasks}${buffTags.length ? ' | ' + buffTags.join(' + ') : ''}` : couch.versus ? `FALLEN | WINS: ${couch.score[0]}` : 'FALLEN | WAITING FOR PLAYER 2') : `STATE: ${(inspectAnim || one.state).toUpperCase()}${one.exhausted ? ' (RECHARGING <20%)' : ''} | ROLL: ${one.gear.weight.toUpperCase()} | FLASKS: ${one.flasks}${buffTags.length ? ' | ' + buffTags.join(' + ') : ''}`);
}
window.addEventListener('pointerdown', tryAutoFullscreenOnce, { once: true, passive: true });
window.addEventListener('keydown', tryAutoFullscreenOnce, { once: true, passive: true });
window.addEventListener('resize', () => { applyMobileMode(); resize(); });
window.addEventListener('orientationchange', () => { setTimeout(() => { applyMobileMode(); resize(); }, 120); });

// ---- Startup: everything is defined by now ----
setPvpUi('idle', 'PVP: IDLE', '1v1 P2P Arena');
syncDummyUi(); syncCouchUi(); syncControlsUi(); syncPartyUi();
loadDialogueData();
resize(); syncFullscreenButton(); syncHeadButtonLabel(); renderCharacterCreationGrid(); loadGameArt(); requestAnimationFrame(tick);

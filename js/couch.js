'use strict';

// COUCH: local co-op. Two players on one screen, story mode only, never together with online play.
//
// HOW IT WORKS
//   All the game's code is written for one `player` with one set of `keys`. In local co-op those names are lent to one player at a time:
//   asHero(i, f) runs f with `player`, `keys` and the skill shots belonging to player i, then puts everything back.
//   Between such calls `player` is the LEAD: whoever last used something (altar, gate, bag), and always somebody alive if anybody is.
//   eachHero(f) runs f once for every living player. Anything that can hurt, hold or move "the player" must go through it.
//   Alone, both simply run f, so nothing changes.
// VERSUS (user's wish): in the Sandbox Arena player 2 is your opponent (duel()). The other body is the only rival: rivalsHere() and
//   partyHere() give it, and a blow goes straight to takeRivalBlow() (duelBlow()), the same code an online duel uses. No saves, no dummy.
//   When one falls he loses the round; after DUEL.rest seconds both stand again, healed, on opposite sides. `couch.score` counts the rounds.
// DEATH (user's rule, co-op): the one who falls waits until the other rests at an altar. When both are down, both come back at the last one.
// CHARACTERS (user's rule): player 2 is a new character or one from any save except player 1's. `couch.slot` is his save slot.
//   The world, checkpoint and story are player 1's. Gear, bag, loot and boss kills are each one's own, as online: each picks up his own copy.
//   An altar rested at together is lit for both (user's rule), but player 2 still wakes up in his own world where he left it.
//   There are no guests (user's rule): with every slot taken, a new character needs a save deleted first. A `p2` left in a save by v3.63 or v3.64 is ignored.
const makeHero = () => ({
  x: 0, y: 0, vx: 0, vy: 0, facing: 1, onGround: true, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, flasks: 5, jumpsRemaining: 2, dropThroughTimer: 0,
  state: 'idle', stateTime: 0, gaitPhase: 0, comboQueued: false, hitApplied: false, slamLanded: false, exhausted: false, sprintLocked: false, invuln: 0,
  furyHitStep: 0, vineTimer: 0, chillTimer: 0, exploded: false, buffs: { redLightning: 0, fire: 0, invisible: 0 },
  gear: { head: 'orc', helmet: null, chest: 1, arms: 1, legs: 1, sword: 0, shield: 's1', weight: 'light' }
});
const couch = { on: false, cur: 0, lead: 0, sets: [null, null], p2: null, pose: null, roam: [0, 0], was: [null, null], apart: 0, slot: null, loot: new Set(), bosses: new Set(), altars: new Set(), versus: false, over: 0, score: [0, 0], dummy: true };
const DUEL = { rest: 3.2 }; // seconds from a fall to the next round
const duel = () => couch.on && couch.versus;
const NO_CASTS = { projectiles: [], allies: [], quakes: [], boomerang: null };

const swapOut = () => ({ body: player, keys, projectiles, allies, quakes: quakeWaves, boomerang: activeBoomerang, owned: ownedInventory });
function become(i) {
  if (i === couch.cur) return;
  couch.sets[couch.cur] = swapOut(); const s = couch.sets[i]; couch.cur = i;
  player = s.body; keys = s.keys; projectiles = s.projectiles; allies = s.allies; quakeWaves = s.quakes; activeBoomerang = s.boomerang; ownedInventory = s.owned;
}
function asHero(i, f) {
  if (!couch.on || i === couch.cur) return f();
  const was = couch.cur, lead = couch.lead; become(i);
  try { return f(); } finally { if (couch.on) become(was === lead ? couch.lead : was); }
}
const bodyOf = i => (!couch.on || i === couch.cur ? player : couch.sets[i].body);
const bagOf = i => (!couch.on || i === couch.cur ? ownedInventory : couch.sets[i].owned);
const mateBody = () => (couch.on ? bodyOf(1 - couch.cur) : null);          // the other one, dead or alive
const upright = c => Boolean(c) && c.state !== 'death' && c.hp > 0;
const mateUp = () => (upright(mateBody()) ? mateBody() : null);
const asMate = f => asHero(1 - couch.cur, f);
const heroBodies = () => (couch.on ? [bodyOf(0), bodyOf(1)] : [player]);
const heroesUp = () => { const l = heroBodies().filter(upright); return l.length ? l : [player]; };
const otherCasts = () => (couch.on ? couch.sets[1 - couch.cur] : NO_CASTS);
const allKeys = () => (couch.on ? [keys, couch.sets[1 - couch.cur].keys] : [keys]);
function eachHero(f) {
  if (!couch.on) { f(); return; }
  const i = couch.cur, up = [i, 1 - i].filter(n => upright(bodyOf(n))); if (!up.length) { f(); return; }
  up.forEach(n => asHero(n, f));
}
// One swing of an enemy can catch both of you, but each only once. startAction() clears `struck`, so a new swing starts clean.
function swingAtHeroes(e, f) {
  if (!couch.on) { f(); return; }
  const got = e.struck || (e.struck = e.hitApplied ? heroBodies() : []);
  eachHero(() => { if (e.struck !== got) return; e.hitApplied = got.includes(player); f(); if (e.struck === got && e.hitApplied && !got.includes(player)) got.push(player); });
  if (e.struck === got) e.hitApplied = got.length > 0;
}
// The same for things that fly or crawl: f() returns true when it has hit
function hitHeroesOnce(o, f) { eachHero(() => { const got = o.got || (o.got = new Set()); if (!got.has(player) && f()) got.add(player); }); }

// Loot is personal: it lies there for whoever has not taken it yet
const lootOf = i => (couch.on && i === 1 ? couch.loot : collectedLootIds);
const lootGone = id => lootOf(couch.cur).has(id);                  // for `player`
const lootGoneForAll = id => lootOf(0).has(id) && lootOf(1).has(id); // nobody here can still take it

function setLead(i) { if (!couch.on || !upright(bodyOf(i))) return; couch.lead = i; }

// ---- Starting and stopping ----------------------------------------------------------------------------------------
const canCouch = () => playing() && !partyLive() && !scene && !talk && !gateWalk() && !caveIn.on && player.state !== 'death';
function couchReady() {
  if (partyLive()) { showWorldToast('LEAVE ONLINE MULTIPLAYER FIRST'); return false; }
  if (!canCouch()) { showWorldToast('NOT RIGHT NOW'); return false; }
  return true;
}
// slot: player 2's save slot, never player 1's. head: makes a new character, else the saved one is loaded.
function couchStart(slot, head = '') {
  if (couch.on) return true;
  if (!couchReady() || ![0, 1, 2].includes(slot) || slot === activeSaveSlot) return false;
  const saves = loadAllSaves(), old = saves[slot]; if (head ? old : !old) return false;
  const who = head ? createSaveObject(head) : old;
  stopSeeking(); const two = couch.p2 || (couch.p2 = makeHero());
  Object.assign(two, makeHero(), { maxHp: player.maxHp, hp: player.maxHp, maxStamina: player.maxStamina, stamina: player.maxStamina });
  two.gear = cleanGear(who.gear); readProgress(two, who); freshBody(two); const owned = who.owned || makeStarterInventory();
  couch.sets = [null, { body: two, keys: {}, projectiles: [], allies: [], quakes: [], boomerang: null, owned }];
  Object.assign(couch, { on: true, cur: 0, lead: 0, roam: [0, 0], was: [null, null], apart: 0, pose: null, slot, loot: new Set(who.collectedLoot || []), bosses: new Set(who.bosses || []), altars: new Set(altarsOf(who)) });
  requestPacks(ownedPacks(owned)); input.devices = resolveDevices(readPads()); couchGather(); guardWorld(); syncCouchUi(); syncPartyUi(); saveCurrentProgress();
  showWorldToast(deviceOf(1) ? 'PLAYER 2 HAS JOINED' : 'PLAYER 2: PRESS ANY BUTTON ON A CONTROLLER', 3600); return true;
}
// ---- Versus, in the Sandbox Arena --------------------------------------------------------------------------------
const onlineBusy = () => partyLive() || Boolean(bout.room) || !['idle', 'error'].includes(pvp.mode);
function duelStart() {
  if (couch.on) return true;
  if (onlineBusy()) { showWorldToast('LEAVE ONLINE MULTIPLAYER FIRST'); return false; }
  if (inspectAnim) { showWorldToast('NOT RIGHT NOW'); return false; }
  stopSeeking(); const two = couch.p2 || (couch.p2 = makeHero()), heads = HEAD_ROSTER.map(h => h.id);
  Object.assign(two, makeHero()); two.gear = cleanGear({ ...player.gear, head: heads[(heads.indexOf(player.gear.head) + 1) % heads.length] }); // an even match to begin with
  readProgress(two, {});
  couch.sets = [null, { body: two, keys: {}, projectiles: [], allies: [], quakes: [], boomerang: null, owned: null }];
  Object.assign(couch, { on: true, versus: true, cur: 0, lead: 0, roam: [0, 0], was: [null, null], apart: 0, pose: null, slot: null, over: 0, score: [0, 0], dummy: enemy.enabled });
  player.pid = 'p1'; two.pid = 'p2'; enemy.enabled = false; requestPacks(gearPacks(two.gear)); input.devices = resolveDevices(readPads()); duelStand(); syncDummyUi(); syncCouchUi(); syncPartyUi();
  showWorldToast(deviceOf(1) ? 'LOCAL DUEL: FIGHT' : 'PLAYER 2: PRESS ANY BUTTON ON A CONTROLLER', 3600); return true;
}
// Both fresh, on opposite sides (user's rule), nothing left of the last round
function duelStand() {
  couch.over = 0; clearArts(); clearGhosts();
  [0, 1].forEach(i => asHero(i, () => {
    clearHeldKeys(); freshBody(player); for (const k in player.buffs) player.buffs[k] = 0;
    Object.assign(player, { x: cornerOf(i ? 'p2' : 'p1'), y: groundY, vx: 0, vy: 0, facing: i ? -1 : 1, onGround: true, jumpsRemaining: 2, airCut: false, struck: null, hitApplied: false, comboQueued: false, parried: false, invuln: 0, ice: 0, grip: 0, vineTimer: 0, chillTimer: 0, burnTimer: 0, artRest: {}, pet: null, rival: null });
    projectiles.length = quakeWaves.length = allies.length = 0; activeBoomerang = null;
  }));
  cameraX = clamp(W * 0.5 - viewW * 0.5, 0, Math.max(0, WORLD_W - viewW));
}
// A blow of `player` that reaches the other: his side of it is judged as in an online duel, at once
function duelBlow(foe, blow, opts, dmg) {
  const att = player, had = foe.hp, burns = att.buffs.fire > 0;
  asHero(1 - couch.cur, () => { if (player === foe) takeRivalBlow(blow, att, e => { if (e.kind === 'parried') asHero(1 - couch.cur, () => parryStun(player, foe)); }); });
  if (foe.hp >= had) return;
  if (opts.lifesteal) { att.hp = Math.min(att.maxHp, att.hp + Math.round(dmg * 0.65)); castParticles(att.x, att.y - 100, '#ff3b5c', 16, 140); }
  if ((opts.dot && opts.color === FIRE_RED) || (opts.contact && burns)) setAlight(foe, null, att.facing);
}
function duelFrame(dt) {
  const up = [0, 1].map(i => upright(bodyOf(i)));
  if (!couch.over) {
    if (up[0] && up[1]) return; couch.over = DUEL.rest; const won = up[0] ? 0 : up[1] ? 1 : -1; if (won >= 0) couch.score[won]++;
    showWorldToast(won < 0 ? 'BOTH FELL. NOBODY SCORES' : `PLAYER ${won + 1} WINS THE ROUND   ${couch.score[0]} : ${couch.score[1]}`, 3000);
  } else if (gameFlowMode === 'gameplay' && (couch.over -= dt) <= 0) duelStand();
}
function couchStop(text = '') {
  if (!couch.on) return;
  saveCurrentProgress(); // while player 2 is still here
  const versus = couch.versus;
  if (versus) { [0, 1].forEach(i => delete bodyOf(i).pid); clearArts(); clearGhosts(); }
  become(0); couch.lead = 0; couch.on = couch.versus = false; couch.sets = [null, null]; clearHeldKeys();
  if (versus) { couch.over = 0; enemy.enabled = couch.dummy; if (player.state === 'death' || player.hp <= 0) { freshBody(player); player.y = groundY; player.onGround = true; } syncDummyUi(); }
  roomEnemies.forEach(e => { e.prey = null; }); quarry = player;
  deathOverlay.classList.toggle('show', player.state === 'death'); syncCouchUi(); syncPartyUi(); saveCurrentProgress(); guardWorld();
  if (text) showWorldToast(text);
}
// The other one beside the lead: a new place, a gate, the end of a film, or left too far behind
function couchGather(exact = false) {
  if (!couch.on) return; const at = player, cam = cameraX;
  asMate(() => {
    if (!upright(player)) { player.x = at.x; player.y = at.y; player.exploded = true; return; } // his body stays behind
    if (exact) Object.assign(player, { x: at.x, y: at.y, vx: 0, vy: 0, onGround: true, facing: at.facing, state: 'idle', stateTime: 0 }); else standBeside(at.x, at.y);
    player.invuln = Math.max(player.invuln, 0.8);
  });
  cameraX = cam; couch.apart = 0; couch.was = [null, null];
}

// ---- Keeping both on one screen ---------------------------------------------------------------------------------
const seenHigh = () => canvas.height / (dpr * viewScale); // how much of the world's height is on screen
const leashLong = () => viewW / Math.max(1, camZoom) - 170;
// Called after a player's own step: the edge of the screen holds whoever walks away from the other
function holdOnScreen(fromX) {
  const m = mateUp(); if (!m || player.puppet || scene) return;
  const far = leashLong(), d = player.x - m.x; if (Math.abs(d) <= far || Math.abs(d) <= Math.abs(fromX - m.x)) return;
  player.x = Math.abs(fromX - m.x) > far ? fromX : m.x + Math.sign(d) * far; player.vx = 0;
}
// Once a frame, before anybody moves
function couchFrame(dt) {
  if (!couch.on) return;
  if (couch.versus && onlineBusy()) { couchStop('PLAYER 2 HAS LEFT'); return; }
  if (gameMode !== (couch.versus ? 'sandbox' : 'story')) { couchStop(); return; }
  if (!upright(player) && mateUp()) couch.lead = 1 - couch.cur; // somebody alive always leads
  become(couch.lead);
  if (couch.versus) { deathOverlay.classList.remove('show'); duelFrame(dt); return; } // the edge of the screen holds them together, nobody is fetched
  const both = heroBodies(); deathOverlay.classList.toggle('show', !both.some(upright));
  if (gameFlowMode !== 'gameplay' || caveIn.on || !both.every(upright)) { couch.apart = 0; couch.was = [null, null]; return; }
  // Too far apart to show, or one of you in a hidden passage: whoever stayed behind is brought to the one who went ahead
  both.forEach((c, i) => { const w = couch.was[i]; couch.roam[i] = couch.roam[i] * Math.exp(-dt * 0.7) + (w ? Math.min(60, Math.abs(c.x - w.x) + Math.abs(c.y - w.y)) : 0); couch.was[i] = { x: c.x, y: c.y }; });
  const [a, b] = both, split = Math.abs(a.x - b.x) > leashLong() + 140 || Math.abs(a.y - b.y) > Math.min(640, seenHigh() - 260) || inPassage(a) !== inPassage(b);
  couch.apart = split ? couch.apart + dt : 0; if (couch.apart < 1.1) return;
  const ahead = couch.roam[0] >= couch.roam[1] ? 0 : 1; if (!both[ahead].onGround) return;
  couch.lead = ahead; become(ahead); couchGather();
}
// Where the camera looks: between the two
function couchFocus() {
  const up = heroesUp(); if (!couch.on || up.length < 2) return { x: player.x, y: player.y };
  const low = Math.max(up[0].y, up[1].y), mid = (up[0].y + up[1].y) / 2;
  return { x: (up[0].x + up[1].x) / 2, y: Math.max(mid, low - (seenHigh() - 60) + VIRTUAL_H * 0.68) }; // nobody's feet below the edge
}
function couchFell() { // called by killPlayer(): somebody is still standing
  if (duel()) return true; // no death screen: the next round brings him back
  if (!couch.on || !mateUp()) return false;
  showWorldToast(`PLAYER ${couch.cur + 1} HAS FALLEN`, 3000); return true;
}

// ---- On screen ----------------------------------------------------------------------------------------------------
const HERO_COLOR = ['#e8cfa6', '#8fc7ff'];
function drawHeroTags() {
  if (!couch.on || scene) return;
  heroBodies().forEach((c, i) => {
    if (!upright(c)) return; ctx.save(); ctx.textAlign = 'center'; ctx.font = '600 17px Georgia, serif'; ctx.fillStyle = HERO_COLOR[i]; ctx.globalAlpha = 0.9; ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillText(`P${i + 1}`, c.x, c.y - 186); ctx.restore();
  });
}
const hud2 = { box: document.getElementById('hud2'), hp: document.getElementById('hpBar2'), stam: document.getElementById('stamBar2'), wrap: document.getElementById('stamWrap2') };
function couchHud() {
  if (!couch.on) return; const c = bodyOf(1), down = !upright(c);
  hud2.hp.style.width = `${clamp(c.hp / c.maxHp * 100, 0, 100)}%`; hud2.stam.style.width = `${clamp(c.stamina / c.maxStamina * 100, 0, 100)}%`; hud2.stam.classList.toggle('exhausted', c.exhausted);
  const wins = couch.versus ? ` | WINS: ${couch.score[1]}` : '';
  setHudText('stateReadout2', down ? (couch.versus ? `FALLEN${wins}` : 'FALLEN | WAITING FOR PLAYER 1') : `PLAYER 2${wins} | FLASKS: ${c.flasks}`);
}
function denyStamina2() { hud2.wrap.classList.remove('denied'); void hud2.wrap.offsetWidth; hud2.wrap.classList.add('denied'); }

const couchButtons = [document.getElementById('btnCouch'), document.getElementById('btnPartyCouch')], btnHead2 = document.getElementById('btnHead2');
function syncCouchUi() {
  document.body.classList.toggle('couch', couch.on); hud2.box.classList.toggle('hidden', !couch.on);
  couchButtons.forEach(b => { b.textContent = couch.on ? 'Player 2 Leaves' : 'Add Player 2'; b.classList.toggle('pvp-cancel', couch.on); b.disabled = partyLive(); });
  document.getElementById('btnDummy').disabled = duel();
  btnHead2.classList.toggle('hidden', !couch.on); if (couch.on) btnHead2.textContent = 'Player 2 Head: ' + (HEAD_ROSTER.find(h => h.id === bodyOf(1).gear.head) || HEAD_ROSTER[0]).label;
}
couchButtons.forEach(b => b.addEventListener('click', () => {
  AUDIO.unlock(); if (couch.on) { couchStop('PLAYER 2 HAS LEFT'); return; }
  if (gameMode === 'sandbox') { if (duelStart()) { setOptionsOpen(false); setPartyMenuOpen(false); } return; } // no saves there: he joins at once
  if (couchReady()) { setOptionsOpen(false); setPartyMenuOpen(false); setCouchPickOpen(true); }
}));

// ---- Choosing player 2's character --------------------------------------------------------------------------------
const couchPickModal = document.getElementById('couchPickModal'), couchSlotList = document.getElementById('couchSlotList');
const couchPickOpen = () => !couchPickModal.classList.contains('hidden');
function setCouchPickOpen(open) { couchPickModal.classList.toggle('hidden', !open); if (open) { clearHeldKeys(); renderCouchSlots(); } syncGameFlow(); }
function renderCouchSlots() {
  const saves = loadAllSaves(), full = [0, 1, 2].every(i => i === activeSaveSlot || saves[i]);
  const headName = id => (HEAD_ROSTER.find(h => h.id === id) || { label: String(id) }).label, make = (tag, cls, text = '') => { const el = document.createElement(tag); el.className = cls; el.textContent = text; return el; };
  const row = (title, note, buttons) => {
    const r = make('div', 'save-slot party-row'), meta = make('div', 'save-slot-meta'), acts = make('div', 'party-actions'); meta.append(make('div', 'save-slot-title', title), make('span', '', note));
    buttons.forEach(([text, go, cls = 'pvp-find']) => { const b = make('button', 'btn ' + cls, text); b.type = 'button'; if (go) b.addEventListener('click', go); else b.disabled = true; acts.append(b); });
    r.append(meta, acts); return r;
  };
  const load = slot => { setCouchPickOpen(false); couchStart(slot); }, create = slot => { setCouchPickOpen(false); openCouchCreation(slot); };
  const rows = [0, 1, 2].map(i => {
    const s = saves[i];
    if (i === activeSaveSlot) return row(`Slot ${i + 1}: ${headName(player.gear.head)}`, 'Player 1 is playing this character.', [['In Use', null, '']]);
    return s ? row(`Slot ${i + 1}: ${headName(s.gear ? s.gear.head : s.head)}`, `${(findRegion(s.roomId) || START_REGION).name} • Saved ${s.updatedAt}`, [['Load', () => load(i)]]) : row(`Slot ${i + 1}: Empty`, 'Make a new character. It is saved in this slot.', [['New Character', () => create(i)]]);
  });
  document.getElementById('couchPickNote').textContent = full ? 'All three save slots are taken. To make a new character, delete a save from the main menu first.' : "Player 2 joins player 1's world. Each of you has your own save, gear and inventory.";
  couchSlotList.replaceChildren(...rows);
}
document.getElementById('btnCouchPickClose').addEventListener('click', () => setCouchPickOpen(false));
btnHead2.addEventListener('click', () => { if (!couch.on) return; const g = bodyOf(1).gear; g.head = HEAD_ROSTER[(HEAD_ROSTER.findIndex(h => h.id === g.head) + 1) % HEAD_ROSTER.length].id; syncCouchUi(); saveCurrentProgress(); });

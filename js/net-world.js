'use strict';

// NET-WORLD: other players in the story world. Co-op partners and invaders, found from the menu at a shrine ([X]).
// The 1v1 arena (js/net-p2p.js) is separate and keeps its own packets.
//
// WHO DECIDES WHAT
//   The HOST is the player whose world it is. His game alone moves the enemies and bosses, drops the cave-in and opens gates.
//   Guests are a partner ('friend') or an invader ('foe'). They talk only to the host, who passes things on.
//   Every game moves its own player and decides alone what hits him (enemy, rock or rival), so dodges and parries feel right with any lag.
//   A guest's blow on an enemy is sent to the host, who takes it off that enemy's health.
//   Loot is personal: nothing about it is ever sent. A felled boss counts for host and partner.
// SHRINES AND DEATH IN CO-OP (user's rules): both can rest, and it saves for both, each in his own save (doRest(), markRest()).
//   Whoever dies stays and watches the other (fallenStep()) until that one rests at a shrine. When both are down, both come back at the last shrine.
//   The host's `party.rise` counts these returns and travels in every world packet, so a dropped line cannot lose one.
// HARDER (user's rule): see "Harder together" below: more health, harder blows, bosses strike more often, extra enemies.
// ROOM: 1 partner, and 1 invader, or 2 while a partner is there (user's rule). An invader who dies goes home, and so do invaders when the host dies.
//
// FINDING EACH OTHER: everyone takes names on our own server (js/net-colyseus.js), which also carries the game itself. Only when that
//   server cannot be found, PeerJS and its public matchmaker do both (user's rule). raisePeer() picks; all the rest is the same for both.
//   JOIN NEARBY / JOIN ANYWHERE / ROOM CODE (user's rules): there is no Host. Everybody who searches holds a sign AND asks at the others'. Whoever has to travel is
//   the only one told yes (pairTravels()): the one further along comes to the other; somebody on Anywhere comes to somebody on Nearby. The traveller is the partner.
//   INVADING takes no shared shrine: any world with invasions on, in an area the invader has been to (js/net-areas.js).
//   A player who can be joined holds a SIGN, one of a few fixed names. Whoever is looking asks at the signs and gets the name of
//   the player's private DOOR and a ticket for it. The game itself runs over the door only, which is also where a dropped link comes back.
const WORLD_NET = { name: 'ASHENW2', signs: 20, haunts: 30, send: 45, beat: 1000, stale: 7000, staleHidden: 60000, hold: 20000, dial: 10000, slow: 8000, ticket: 25000 };
const party = {
  role: null,          // null: alone. 'host', 'friend' or 'foe' while others are here
  pid: 'h',            // my name in this session; the host is always 'h'
  others: new Map(),   // everybody else, by pid: figures to draw and fight
  links: new Map(),    // host: one per guest
  up: null, caller: null, at: '', key: '', // guest: the line to the host, and what is needed to dial it again
  door: null, doorId: '', opening: null, tickets: new Map(), nextPid: 1,
  sign: null, haunt: null, haunting: false, // names held on the matchmaker: for partners, for invaders
  seeking: null, seekGen: 0, code: '', note: '', // seeking: 'near', 'any', 'code' (co-op) or 'foe'
  uid: Math.random().toString(36).slice(2, 10), travelling: false, doorWay: '', lock: null, lockSafe: null, lockSaid: 0, areaWas: null, // lock: see js/net-areas.js
  home: null, visitGen: 0, down: 0, heardAt: 0, paused: false, lastSend: 0, sendCount: 0, apart: 0, over: false, watch: false, fellT: 0, wipe: 0, rise: null, seen: null, hard: false, short: null, hidden: false, rx: 0
};
let quarry = null; // whom the enemy being moved right now is after. Alone it is always the player
const nobody = { x: -1e6, y: 0, vx: 0, vy: 0, hp: 0, state: 'death', facing: 1, onGround: true };

const partyLive = () => party.role !== null;
const visiting = () => party.role === 'friend' || party.role === 'foe'; // in somebody else's world
const invading = () => party.role === 'foe';
const hosting = () => party.role === 'host';
const hostile = a => (a.role === 'foe') !== invading(); // in a brawl too (js/brawl.js): there nobody is ever invading()
const partyHere = () => duel() ? [mateBody()] : bout.on ? brawlHere() : [...party.others.values()].filter(a => a.here);
const rivalsHere = () => duel() ? partyHere().filter(a => a.hp > 0 && a.state !== 'death') : partyHere().filter(a => hostile(a) && a.hp > 0 && !a.away);
const partners = () => couch.on ? [mateUp()].filter(Boolean) : partyHere().filter(a => a.role !== 'foe' && a.hp > 0 && !a.away);
const partnerOn = deep => (hosting() || couch.on) && partners().some(a => inPassage(a) === Boolean(deep));
const countRole = role => [...party.links.values()].filter(l => l.role === role && !l.leaving).length;
const filmShort = flag => party.short ?? getFlag(flag); // both of you see the same length of film

// ---- Settings ----
const INVASION_KEY = 'ashen_duel_invasions'; // on this device, for every save
let invasionsAllowed = readStoredFlag(INVASION_KEY);
function readStoredFlag(key) { try { return localStorage.getItem(key) !== '0'; } catch (_) { return true; } } // on until switched off (user's rule)
// Ready for the experience system: more per kill while this is true
const invasionsOn = () => invasionsAllowed;
function setInvasions(on) { invasionsAllowed = Boolean(on); try { localStorage.setItem(INVASION_KEY, on ? '1' : '0'); } catch (_) {} guardWorld(); syncPartyUi(); }

// ---- Who comes to whom --------------------------------------------------------------------------------------------
const COOP = ['near', 'any', 'code'];
const coopSeeking = () => COOP.includes(party.seeking);
// What one player tells another before anybody travels
const myCard = mode => ({ u: party.uid, mode, code: mode === 'code' ? party.code : '', area: areaHere(), prog: progressHere(), areas: myAreas() });
function cleanCard(c) {
  if (!c || typeof c !== 'object') return null;
  return { u: String(c.u).slice(0, 12), mode: String(c.mode), code: String(c.code || '').slice(0, 8), area: String(c.area), prog: fin(c.prog, -1e6, 1e6), areas: Array.isArray(c.areas) ? c.areas.slice(0, 8).map(String) : [] };
}
const further = (a, b) => a.prog > b.prog || (a.prog === b.prog && a.u > b.u);
// Is it the asker who travels? 'pick': chosen from Browse Rooms
function pairTravels(asker, holder) {
  if (asker.mode === 'pick') return asker.areas.includes(holder.area);
  if (asker.mode === 'code' || holder.mode === 'code') return asker.mode === holder.mode && asker.code === holder.code && further(asker, holder); // a code gets you anywhere
  const there = asker.areas.includes(holder.area), here = holder.areas.includes(asker.area);
  if (asker.mode === 'near' && holder.mode === 'near') return asker.area === holder.area && further(asker, holder);
  if (asker.mode === 'near') return false; // the one on Anywhere comes to him
  if (holder.mode === 'near') return there;
  return there && (!here || further(asker, holder));
}

// Searching at an altar is using it, like resting there. The checkpoint stays where it was
function touchAltar() {
  const here = !visiting() && altarAt(activeRegion, player.x, player.y); if (!here || litAltars.has(here.id)) return;
  litAltars.add(here.id); saveCurrentProgress();
}

// ---- Enemies and whom they are after ------------------------------------------------------------------------------
// Invaders are never chosen: the creatures of the cave leave them alone (user's rule)
function aimAt(e) {
  const loud = tauntedBy(e); if (loud) return (quarry = loud); // js/greatsword-arts.js
  const pet = petPrey(e, [player, ...(hosting() || couch.on ? partners() : [])]); if (pet) return (quarry = petQuarry(pet)); // a dragonling in the way (js/mace-arts.js)
  if (!hosting() && !couch.on) return (quarry = player);
  let best = null, near = 1e12; const lord = isBossBody(e) || Boolean(e.title), folk = [player, ...partners()];
  if (lord && folk.length > 1 && !(e.swapAt > fxClock)) { e.swapAt = fxClock + 5 + Math.random() * 4; e.prey = folk.find(c => c !== e.prey && c.hp > 0 && c.state !== 'death') || e.prey; } // turns on the other one now and then
  folk.forEach(c => {
    if (c.hp <= 0 || c.state === 'death' || !sameLevel(e, c)) return;
    const d = Math.abs(c.x - e.x) + Math.abs(c.y - e.y) * 1.5 - (e.prey === c ? (lord ? 900 : 130) : 0); if (d < near) { near = d; best = c; } // sticks with one of you unless the other is clearly nearer
  });
  if (best) e.prey = best;
  return (quarry = best || (sameLevel(e) ? player : nobody));
}
const caveRunners = () => [player, ...(hosting() || couch.on || party.role === 'friend' ? partners() : [])].filter(c => c.state !== 'death' && c.hp > 0);
// Set down next to somebody, on firm ground
function standBeside(x, y) {
  const spot = [-74, 74, -40, 40, 0].map(d => ({ x: x + d, g: groundUnder(x + d, y - 90) })).find(s => s.g && Math.abs(s.g.y - y) < 130) || { x, g: groundUnder(x, y - 90) };
  player.x = spot.x; player.y = spot.g ? spot.g.y : y; player.vx = 0; player.vy = 0; player.onGround = Boolean(spot.g); player.jumpsRemaining = 2;
  if (['jump', 'jump_light', 'jump_heavy', 'roll', 'hurt_heavy', 'hurt_light'].includes(player.state)) { player.state = 'idle'; player.stateTime = 0; }
  cameraX = player.x - viewW * 0.5; castParticles(player.x, player.y - 80, '#e5b567', 26, 220);
}
// Your partner's summoned skeleton, as seen here: it goes for whatever is nearest that its owner would fight
function allyPrey(a) {
  const own = a.owner || nobody, list = bout.on ? brawlFoesOf(own) : own.role === 'foe' ? [player, ...partyHere().filter(o => o.role !== 'foe')] : [...roomEnemies, ...partyHere().filter(o => o.role === 'foe'), ...(invading() ? [player] : [])];
  return list.filter(e => e.hp > 0 && Math.abs(e.y - a.y) < 420).sort((p, q) => Math.abs(p.x - a.x) - Math.abs(q.x - a.x))[0] || null;
}

// ---- Packets ------------------------------------------------------------------------------------------------------
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
const fin = (v, lo, hi, def = 0) => (Number.isFinite(v) ? clamp(v, lo, hi) : def);
function post(conn, m, skippable = false) {
  if (!conn || !conn.open) return false;
  if (skippable && conn.dataChannel && conn.dataChannel.bufferedAmount > 12000) return false; // a position a moment later is better than a queue of old ones
  try { conn.send(m); return true; } catch (_) { return false; }
}
const tellHost = ev => { if (visiting()) post(party.up, { t: 'e', ...ev }); };
const tellAll = (ev, except = null) => { if (hosting()) party.links.forEach(l => { if (l.pid !== except) post(l.conn, { t: 'e', ...ev }); }); };
const tellEveryone = ev => { if (bout.on) { brawlSay({ t: 'e', ...ev }); return; } if (hosting()) tellAll({ ...ev, from: 'h' }); else tellHost(ev); };
function tellRival(foe, ev) { // straight at one player
  if (bout.on) { brawlSay({ t: 'e', ...ev, k: 'blow' }, foe.pid); return; }
  const m = { ...ev, k: 'blow', to: foe.pid };
  if (hosting()) post(party.links.get(foe.pid)?.conn, { t: 'e', ...m, from: 'h' }); else tellHost(m);
}
const blowPacket = o => ({ o: { kb: o.kbMult || 1, up: o.kbUp || 0, sp: Boolean(o.special), vine: Boolean(o.vine), chill: Boolean(o.chill), kind: o.hitKind || '', col: o.color || '', fate: o.fate || '', dot: Boolean(o.dot), push: Math.round(o.vx || 0), c: o.contact ? { x: r1(o.contact.x), y: r1(o.contact.y), dx: r2(o.contact.dx), dy: r2(o.contact.dy) } : null }, f: player.facing });
// You turned a blow aside in the host's world: his game must stun the attacker too
function tellStun(e) { if (!visiting() || !e || !e.id || e.pid) return; e.mine = performance.now() + 450; tellHost({ k: 'stun', id: e.id }); }

function myState() {
  const p = player, b = p.buffs, up = v => Math.max(0, r1(v || 0));
  return { r: activeRegion.roomId, x: r1(p.x), y: r1(p.y), vx: Math.round(p.vx), vy: Math.round(p.vy), g: p.onGround ? 1 : 0, f: p.facing, hp: r1(p.hp), mh: p.maxHp, st: p.state, tm: r2(p.stateTime), gp: r2(p.gaitPhase),
    fx: [b.redLightning, b.fire, b.invisible, p.vineTimer, p.chillTimer, b.ward, b.green, b.roar, b.drake, p.ice, ...MACE_FX(p)].map(up), pet: petPacket(p), mn: allyPacket(p), bw: [r1(b.ride || 0), r1(b.blue || 0)], gear: p.gear, away: scene || p.puppet || party.watch ? 1 : 0 }; // 1: in a film, not to be seen. 2: his line is down (set by the host)
}
const cleanGear = g => {
  const n = (v, def) => (Number.isInteger(v) && v >= 0 && v < 100 ? v : def), id = (v, def) => (typeof v === 'string' && /^[a-z0-9_]{1,24}$/i.test(v) ? v : def); g = g && typeof g === 'object' ? g : {};
  return { head: id(g.head, 'orc'), helmet: n(g.helmet, null), chest: n(g.chest, 1), arms: n(g.arms, 1), legs: n(g.legs, 1), sword: n(g.sword, 0), alt: n(g.alt, null), shield: id(g.shield, 'none'), weight: ['light', 'medium', 'heavy'].includes(g.weight) ? g.weight : 'medium', ...(Number.isFinite(g.rl) ? { rl: clamp(g.rl, 0.3, 1) } : {}) };
};
function newFigure(pid, role) {
  return { pid, role, x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, facing: 1, onGround: true, hp: 100, maxHp: 100, state: 'idle', stateTime: 0, gaitPhase: 0, exploded: false, vineTimer: 0, chillTimer: 0,
    buffs: { redLightning: 0, fire: 0, invisible: 0 }, gear: cleanGear(null), seenAt: 0, room: '', here: false, away: false, deep: false, seq: 0 };
}
function applyFigure(a, s) {
  if (!s || typeof s !== 'object') return;
  const first = !a.seenAt, was = a.hp; a.seenAt = performance.now(); a.raw = s; a.room = String(s.r || ''); a.away = Boolean(s.away);
  a.tx = fin(s.x, -500, 60000); a.ty = fin(s.y, -3000, 12000); a.vx = fin(s.vx, -3000, 3000); a.vy = fin(s.vy, -3000, 3000);
  if (first || Math.abs(a.tx - a.x) > 420 || Math.abs(a.ty - a.y) > 420) { a.x = a.tx; a.y = a.ty; }
  a.onGround = Boolean(s.g); a.facing = s.f < 0 ? -1 : 1; a.maxHp = fin(s.mh, 1, 5000, 100); a.hp = fin(s.hp, 0, a.maxHp, 100); a.gaitPhase = fin(s.gp, 0, 1);
  if (a.hp > 0 && was <= 0) a.exploded = false;
  if (Array.isArray(s.fx)) { const v = i => fin(s.fx[i], 0, 99); a.buffs = { redLightning: v(0), fire: v(1), invisible: v(2), ward: v(5), green: v(6), roar: v(7), drake: v(8) }; a.vineTimer = v(3); a.chillTimer = v(4); a.ice = v(9); readMaceFx(a, v); }
  if (Array.isArray(s.bw)) { a.buffs.ride = fin(s.bw[0], 0, 99); a.buffs.blue = fin(s.bw[1], 0, 99); }
  readAllies(a, s.mn); readPet(a, s.pet);
  if (typeof s.st === 'string' && (ANIMS[s.st] || ['idle', 'walk', 'run', 'crouch', 'block', 'jump', 'roll'].includes(s.st))) {
    const tm = fin(s.tm, 0, 1e6), began = s.st !== a.state || tm < a.stateTime - 0.2;
    if (began && !first && a.here && Math.abs(a.x - player.x) < 1500) remoteActed(s.st, a.vy, a);
    if (began || first || Math.abs(tm - a.stateTime) > 0.12) a.stateTime = tm; a.state = s.st;
  }
  const g = JSON.stringify(s.gear); if (g !== a.gearText) { a.gearText = g; a.gear = cleanGear(s.gear); }
}

// ---- Enemies as the host sees them ----
const mobState = e => [e.id, r1(e.x), r1(e.y), Math.round(e.vx || 0), Math.round(e.vy || 0), e.facing, e.state, r2(e.stateTime), Math.round(e.hp), (e.onGround ? 1 : 0) | (e.landed ? 2 : 0) | (e.parried ? 4 : 0) | (e.awake ? 8 : 0) | (e.exploded ? 16 : 0), r2(e.stagger || 0), r2(e.tilt || 0), r2(e.telegraphTimer || 0), r1(e.burnTimer || 0), r1(e.ice || 0), r1(e.muck || 0), r1(e.lame || 0), r1(e.frost || 0)];
const wyrmState = e => ({ id: e.id, hp: Math.round(e.hp), st: e.state, tm: r2(e.stateTime), turn: e.turn || 0, aim: Math.round(e.aim), rage: e.raged ? 1 : 0, up: e.awake ? 1 : 0, bn: r1(e.burnTimer || 0) });
function worldPacket(all, near) {
  const wyrm = theWyrm(), mobs = [...roomEnemies, ...regionBosses.filter(b => !isWyrm(b) && !b.def.ambush)];
  const list = mobs.filter(e => { const act = e.state + (e.stateTime < (e.sentTime || 0) - 0.2 ? '!' : ''), fresh = act !== e.sentState; return all || ((party.sendCount & 1 || fresh) && near.some(x => Math.abs(x - e.x) < 2300)); });
  return { t: 'w', lk: party.lock || 0, co: coopHard() ? 1 : 0, up: party.rise || [0], r: activeRegion.roomId, p: scene ? 1 : 0, all: all ? 1 : 0, e: list.map(mobState), d: wyrm ? wyrmState(wyrm) : 0, c: caveIn.on ? [r1(caveIn.x), Math.round(caveIn.v)] : 0, o: [['h', 'host', myState()], ...[...party.links.values()].filter(l => !l.leaving && l.fig.raw).map(l => [l.pid, l.role, l.lost ? { ...l.fig.raw, away: 2 } : l.fig.raw])] };
}
function applyMob(e, s, snap = false) {
  const now = performance.now(), hp = fin(s[8], 0, 1e5), st = String(s[6]), tm = fin(s[7], 0, 1e6), fl = s[9] | 0, first = snap || e.nx === undefined;
  if (e.hp <= 0 && hp > 0) { e.exploded = false; e.landed = false; e.state = 'idle'; e.stateTime = 0; } // it is up again
  e.nx = fin(s[1], -500, 60000); e.ny = fin(s[2], -3000, 12000); e.nvx = fin(s[3], -3000, 3000); e.nvy = fin(s[4], -3000, 3000); e.heard = now;
  if (first || Math.abs(e.nx - e.x) > 320 || Math.abs(e.ny - e.y) > 320) { e.x = e.nx; e.y = e.ny; }
  const wasUp = e.hp > 0; e.hp = hp; e.onGround = Boolean(fl & 1); e.awake = Boolean(fl & 8); e.stagger = fin(s[10], 0, 9); e.netTilt = fin(s[11], -2, 2); if (e.ice > 0 && !(s[14] > 0)) breakIce(e); e.ice = fin(s[14], 0, 20); e.muck = fin(s[15], 0, 20); e.lame = fin(s[16], 0, 30); e.frost = fin(s[17], 0, 3); e.telegraphTimer = fin(s[12], 0, 5); if (!(now < (e.burnMine || 0))) e.burnTimer = fin(s[13], 0, 9); if (e.telegraphTimer > 0 || !(now < (e.mine || 0))) e.facing = s[5] < 0 ? -1 : 1;
  if (fl & 16 && first) e.exploded = true;
  if (now < (e.mine || 0) && !(fl & 4) && st !== 'parried' && hp > 0) return; // I have just stunned it and the host has not heard yet
  if (st !== e.state || tm < e.stateTime - 0.3) {
    const known = ANIMS[st] || ['idle', 'walk', 'run', 'fly', slipState(e)].includes(st) || (e.kind && (CREATURE_MOVES[e.kind] || {})[st]); if (!known) return;
    startAction(e, st); e.stateTime = tm; e.boomed = tm > 0.8; e.landed = Boolean(fl & 2); if (!first) mobActed(e, wasUp);
  } else if (Math.abs(tm - e.stateTime) > 0.15) e.stateTime = tm;
  e.parried = Boolean(fl & 4); e.landed = Boolean(fl & 2);
}
// What the start of an enemy's move sounds and looks like; on the host its brain does this
function mobActed(e, wasUp) {
  if (Math.abs(e.x - player.x) > 1500) return; const st = e.state;
  if (st === 'death') { if (wasUp && !e.exploded) { AUDIO.playAttack('death'); spawnParticles(e.x, e.y - 95, '#a81414', 26, 230); } return; }
  if (st === slipState(e)) { AUDIO.playAttack('roll'); return; }
  if (!e.kind) { if (mobSwings(st)) { e.shot = false; swingSound(st); return; } if (st === 'heavy' || st === 'light1') AUDIO.playAttack(st); return; }
  if (e.kind === 'spider') { if (st === 'slam') AUDIO.playAttack('heavy'); else if (st === 'stab') AUDIO.playAttack('light2'); }
  else if (st === 'claw') AUDIO.playAttack('light1'); else if (st === 'dive') AUDIO.playAttack('sprint_attack'); else if (st === 'slammed') { const g = groundUnder(e.x, e.y - 40); batBoom(e, g ? g.y : e.y); }
}
const hostHeard = () => !party.paused && !party.down && performance.now() - party.heardAt < 700; // if he falls silent his enemies stand still rather than fight on blindly
// A guest's copy of an enemy: goes where the host says, and strikes this game's own player by the usual rules
function puppetEnemy(e, dt) {
  if (e.nx === undefined) return;
  if (e.skewer) { if (holdOnBlade(e, dt)) return; e.skewer = null; } // on my own blade: here he hangs where I see it, and the host throws him
  if (hostHeard()) { const lead = performance.now() - e.heard < 250; if (lead) { e.nx += e.nvx * dt; if (!e.onGround || CREATURES[e.kind]?.flies) e.ny += e.nvy * dt; } e.stateTime += dt * mobTempo(e); if (e.kind) { e.clock += dt; crimsonCues(e); } }
  const k = 1 - Math.exp(-16 * dt), x0 = e.x; e.x = lerp(e.x, e.nx, k); e.y = lerp(e.y, e.ny, k); e.vx = e.nvx; e.vy = e.nvy; const went = Math.abs(e.x - x0);
  if (e.vineTimer > 0) e.vineTimer = Math.max(0, e.vineTimer - dt); if (e.chillTimer > 0) e.chillTimer = Math.max(0, e.chillTimer - dt);
  if (e.kind) { e.gait = ((e.gait || 0) + went / ((CREATURES[e.kind].stride || SPIDER_STRIDE) * e.size)) % 1; e.tilt = lerp(e.tilt || 0, e.netTilt || 0, k); const g = groundUnder(e.x, e.y - 40); e.floorY = g ? g.y : e.y; } else e.gaitPhase = (e.gaitPhase + went / 121.43) % 1;
  if (e.hp <= 0) { if (e.state !== 'death') startAction(e, 'death'); if (e.kind === 'dread') { e.stateTime += hostHeard() ? 0 : dt; e.floorY = mobFloor(e); } return; }
  if (e.kind === 'dread') { e.raged = e.hp < e.maxHp * DREAD.half; e.floorY = mobFloor(e); }
  if (gameMode === 'story' && !(CREATURES[e.kind] || {}).flies && !regionBosses.includes(e)) e.deep = inPassage({ x: e.x, y: e.y - 4 }); // followed somebody into a cave, or out of one (js/hunt.js)
  if (!hostHeard() || !sameLevel(e)) return;
  if (e.kind) {
    const m = creatureMove(e); if (!m) return; moveHits(e, m);
    if (e.kind === 'spider' && e.state === 'slam' && e.stateTime >= 0.74 && !e.boomed) spiderBoom(e, e.floorY);
  } else {
    if (e === dungeonBoss) bossBlow(); else { if (mobSwings(e.state)) mobArmBlow(e); else skeletonBlow(e); if (e.title) champSlam(e); if (e.def.brain) vanguardPuppet(e, dt); }
    const a = ANIMS[e.state]; if (a && e.stateTime >= a.dur && e.state !== 'death') { e.state = 'idle'; e.stateTime = 0; }
  }
}
function applyWyrm(e, s) {
  if (!(performance.now() < (e.burnMine || 0))) e.burnTimer = fin(s.bn, 0, 9); e.raged = Boolean(s.rage); if (s.hp > 0 || e.hp <= 0) e.hp = fin(s.hp, 0, 1e5); e.aim = fin(s.aim, -5000, 9000);
  if (s.up && !e.awake && !scene) { e.hide = 0; e.burst = e.awake = true; } // missed his entrance
  if (!e.awake || s.turn === e.netTurn || !(WYRM_MOVES[s.st] || s.st === 'idle')) return;
  if (performance.now() < (e.mine || 0) && s.st !== 'stun') return;
  e.netTurn = s.turn; if (s.st === 'fall') { fellWyrm(e); return; }
  e.jet = null; wyrmGo(e, s.st); e.aim = fin(s.aim, -5000, 9000); e.stateTime = fin(s.tm, 0, 99); wyrmCry(e);
}
const findFoe = id => roomEnemies.find(e => e.id === id) || regionBosses.find(b => b.id === id) || null;
// Killed in this world: it counts in the world and, for a partner, in his own save as well
// The dragons' song has an ending of its own, so no gong for them
function bossFell(id) { if (!['hollow_wyrm', 'sangrath'].includes(id)) AUDIO.playWorld('boss_felled'); defeatedBosses.add(id); if (couch.on) couch.bosses.add(id); if (party.home) party.home.bosses.add(id); }

// ---- What others tell us ----------------------------------------------------------------------------------------
// Another player's blow must not freeze or shake this screen
function quietly(f) { const keep = [hitstop, shake, lastHold, { ...kick }]; f(); [hitstop, shake, lastHold] = keep; Object.assign(kick, keep[3]); }
function hearEvent(m, from) { // from: the figure who sent it, or null for the host's own news
  if (m.k === 'blow') {
    if (m.kind === 'hit') {
      if (!from || !hostile(from) || !from.here || player.state === 'death' || scene || player.puppet || party.down) return;
      takeRivalBlow({ ...m, dmg: fin(m.dmg, 0, 400, 18), kbMult: fin(m.kbMult, 0, 4, 1), kbUp: fin(m.kbUp, 0, 900) }, from, ev => tellRival(from, ev));
    } else if (m.kind === 'parried' && from) parryStun(player, from);
    else if (m.kind === 'exploded' && from) explodeCharacter(from, m.dir < 0 ? -1 : 1);
  } else if (m.k === 'fx') { if (from && from.here) receiveFx(m.f, m.d, from); }
  else if (m.k === 'burst') { if (from) explodeCharacter(from, m.dir < 0 ? -1 : 1); }
}
function hearGuest(link, m) { // host
  const a = link.fig; link.rx = Date.now(); if (link.leaving) return;
  if (m.t === 's') { const was = a.hp; applyFigure(a, m.s); if (was > 0 && a.hp <= 0) guestFell(link); return; }
  if (m.t === 'ping') { link.hidden = Boolean(m.hidden); return; }
  if (m.t === 'bye') { dropGuest(link, link.role === 'foe' ? 'THE INVADER HAS LEFT' : 'YOUR PARTNER HAS LEFT'); return; }
  if (m.t !== 'e') return;
  if (m.k === 'mauled') { const e = link.role === 'friend' && findFoe(m.id); if (canTopple(e)) e.mauled = true; return; } // his leap struck my partner: he does not go down
  if (m.k === 'mob') {
    const e = link.role === 'friend' && findFoe(m.id), o = m.o || {}; if (!e || e.hp <= 0 || scene || (isWyrm(e) && !e.awake)) return;
    a.facing = m.f < 0 ? -1 : 1; const c = o.c && Number.isFinite(o.c.x) ? { x: fin(o.c.x, -500, 60000), y: fin(o.c.y, -3000, 12000), dx: fin(o.c.dx, -1, 1), dy: fin(o.c.dy, -1, 1) } : null;
    quietly(() => hurtMob(e, fin(m.d, 0, 600), Boolean(m.h), { contact: c, kbMult: fin(o.kb, 0, 4, 1), kbUp: fin(o.up, 0, 900), special: Boolean(o.sp), vine: Boolean(o.vine), chill: Boolean(o.chill), dot: Boolean(o.dot), fate: FATES.has(o.fate) ? o.fate : '', vx: fin(o.push, -900, 900), hitKind: typeof o.kind === 'string' && o.kind ? o.kind : undefined, color: /^#[0-9a-f]{3,8}$/i.test(o.col) ? o.col : undefined }, a));
  } else if (m.k === 'rest') { // my partner kneels at a shrine
    const b = link.role === 'friend' && a.hp > 0 && !scene && !caveIn.on && activeRegion.bonfires.find(q => q.id === m.id && Math.hypot(q.x - a.tx, q.y - a.ty) < 260);
    if (b && !rivalsHere().length && !regionBosses.some(q => q.gate && q.gate.phase === 'fight')) doRest(b, b.x, b.y, a);
  } else if (m.k === 'door') { heardDoor(String(m.f));
  } else if (m.k === 'taunt') { if (link.role === 'friend' && !scene) tauntAround(a);
  } else if (m.k === 'stun') {
    const e = link.role === 'friend' && findFoe(m.id); if (!e || e.hp <= 0) return;
    quietly(() => { if (isWyrm(e)) { if (e.awake && (e.state === 'claw' || e.state === 'bite')) stunWyrm(e); } else parryStun(e, a); });
  } else if (m.k === 'blow') {
    if (m.to === 'h') hearEvent(m, a); else { const to = party.links.get(m.to); if (to && (to.role === 'foe') !== (link.role === 'foe')) post(to.conn, { ...m, from: link.pid }); }
  } else if (m.k === 'fx' || m.k === 'burst') { hearEvent(m, a); tellAll({ ...m, from: link.pid }, link.pid); }
}
function hearHost(m) { // guest
  if (!visiting()) return; // still loading
  party.heardAt = performance.now(); party.rx = Date.now();
  if (m.t === 'w') { hearWorld(m); return; }
  if (m.t === 'ping') { party.hidden = Boolean(m.hidden); return; }
  if (m.t === 'over') { sentHome(m.why); return; }
  if (m.t !== 'e' || party.over) return;
  if (m.from) { hearEvent(m, party.others.get(m.from)); return; }
  if (m.k === 'acid') { const a = m.a || {}, big = 60000; if (acidShots.length < 40) acidShots.push({ x: fin(a.x, -big, big), y: fin(a.y, -big, big), vx: fin(a.vx, -900, 900), vy: fin(a.vy, -900, 900), g: fin(a.g, 100, 900, 520), life: 2.4, hide: fin(a.hide, 0, 1), dmg: fin(a.dmg, 0, 60, 11), ...(a.arrow ? { arrow: Math.round(fin(a.arrow, 31, 45, 31)) } : {}) }); if (Math.abs(fin(a.x, -big, big) - player.x) < 1500) a.arrow ? AUDIO.playAttack('bow_loose') : AUDIO.playWorld('spit'); }
  else if (m.k === 'rocks') { const e = theWyrm(); if (e && e.awake && Array.isArray(m.l)) m.l.slice(0, 8).forEach(r => e.rocks.push({ x: fin(r.x, 0, 60000), t: fin(r.t, -4, 0), y: e.y - 1010, vy: 0, a: fin(r.a, 0, 7), r: fin(r.r, 10, 80, 40), k: r.k === 'boulder_cluster' ? 'boulder_cluster' : 'rock_cluster_low' })); }
  else if (m.k === 'felled') {
    const e = findFoe(m.id); if (!e) return; const up = e.hp > 0; e.hp = 0; e.mine = 0; if (up || e.state !== 'death') payFor(e);
    if (isWyrm(e)) { fellWyrm(e); return; }
    if (e.state !== 'death') startAction(e, 'death'); if (m.boom) explodeCharacter(e, m.dir < 0 ? -1 : 1); else if (up) mobActed(e, true);
    if (regionBosses.includes(e) && !invading()) { bossFell(e.id); showWorldToast(e.def.felled || `${e.name} FELLED`); saveCurrentProgress(); }
  } else if (m.k === 'rest') {
    roomEnemies = livingEnemies(activeRegion, getRoomFloorY(activeRegion)); roomEnemies._loaded = true;
    if (party.role === 'friend') {
      if (player.state !== 'death') { player.hp = player.maxHp; player.stamina = player.maxStamina; player.mana = player.maxMana; player.flasks = 5; player.exhausted = player.sprintLocked = false; if (m.by === party.pid) askForLevels(); }
      const b = activeRegion.bonfires.find(q => q.id === m.id); if (b) { markRest(b); if (Math.hypot(b.x - player.x, b.y - player.y) < 900) { lightAltar(b); if (m.by !== party.pid) altar.kneel = 0; } }
      AUDIO.playAttack('rest'); showWorldToast(m.by === party.pid ? 'SAVED FOR BOTH OF YOU' : 'YOUR PARTNER RESTED: SAVED FOR BOTH OF YOU', 2800);
    }
  } else if (m.k === 'cave') { if (activeRegion.tunnel && !introEscaped && !caveIn.on) startCaveIn(m.pid === party.pid ? player : { x: fin(m.x, 0, 60000), y: fin(m.y, 0, 5000) }); }
  else if (m.k === 'bar') { (party.bars = party.bars || new Set()).add(String(m.f)); const b = (activeRegion.barriers || []).find(q => q.flag === m.f); if (b && b.kind !== 'door') breakBarrier(b); } // the host has broken through (js/crimson.js), or somebody has opened a door (js/ways.js)
  else if (m.k === 'escaped') { if (activeRegion.tunnel && !introEscaped) sealCaveIn(); }
  else if (m.k === 'gate') followThroughGate(m);
  else if (m.k === 'wyrm') { const e = theWyrm(); if (e && !e.awake && player.state !== 'death') { closePlayMenus(); party.short = Boolean(m.short); startWyrmIntro(e); party.short = null; } }
  else if (m.k === 'filmDone') setTimeout(() => { if (party.role === 'friend' && scene && scene.film) scene.film.skip(); }, 1500);
}
function hearWorld(m) {
  party.paused = Boolean(m.p); party.hard = Boolean(m.co); party.lock = AREAS[m.lk] ? m.lk : null; const seen = new Set(), old = party.others.get('h'), up = old && old.hp > 0;
  (Array.isArray(m.o) ? m.o : []).forEach(([pid, role, s]) => {
    if (pid === party.pid || seen.size > 4) return; seen.add(pid); let a = party.others.get(pid); if (!a) party.others.set(pid, a = newFigure(pid, role)); a.role = role; applyFigure(a, s);
  });
  party.others.forEach((a, pid) => { if (!seen.has(pid)) party.others.delete(pid); });
  const host = party.others.get('h'); if (up && host && host.hp <= 0 && party.role === 'friend' && player.state !== 'death') showWorldToast('THE HOST HAS FALLEN. REST AT A SHRINE TO BRING THEM BACK', 4200);
  if (m.up && !scene && !party.rising) hearRise(m.up);
  if (m.r !== activeRegion.roomId || scene) return;
  const byId = new Map(roomEnemies.concat(regionBosses).map(e => [e.id, e])); (Array.isArray(m.e) ? m.e : []).forEach(s => { const e = Array.isArray(s) && byId.get(s[0]); if (e && !isWyrm(e)) applyMob(e, s); });
  const w = theWyrm(); if (w && m.d) applyWyrm(w, m.d);
  if (caveIn.on && m.c) { const d = m.c[0] - caveIn.x; caveIn.x += Math.abs(d) > 160 ? d : d * 0.15; caveIn.v = fin(m.c[1], 0, 600, 300); }
}

// ---- Through a boss's gate: the host opens it, his partner comes along, invaders are sent away ----
function partyThroughGate(b) {
  if (!hosting()) return;
  party.links.forEach(l => { if (l.role === 'foe') dismiss(l, 'gate'); });
  tellAll({ k: 'gate', id: b.id, short: getFlag('fell_to_grave') });
}
function followThroughGate(m) {
  const b = regionBosses.find(q => q.id === m.id); if (party.role !== 'friend' || !b || !b.gate || scene) return;
  const g = b.gate; requestPacks(bossPacks(b.def), true, true); if (b.def.gate.next) preloadRegion(b.def.gate.next);
  if (player.state === 'death') { Object.assign(g, { phase: b.def.ambush ? 'shut' : 'fight', t: 0, flash: 1 }); return; } // he only watches
  closePlayMenus();
  player.x = g.x + g.dir * (GATE_STOP + 20); player.y = g.y; player.vx = player.vy = 0; player.onGround = true; player.state = 'idle'; player.stateTime = 0; player.facing = g.dir;
  Object.assign(g, { phase: b.def.ambush ? 'shut' : 'fight', t: 0, flash: 1 }); AUDIO.playAttack('block');
  if (b.def.ambush) { party.short = Boolean(m.short); startLedgeFall(b); party.short = null; }
}

// ---- Fallen in co-op: watching the other one, and coming back ------------------------------------------------------
const sharesFate = () => party.role === 'friend' || (hosting() && countRole('friend') > 0);
const watchedOne = () => (party.role === 'friend' ? party.others.get('h') : [...party.links.values()].filter(l => l.role === 'friend' && !l.leaving).map(l => l.fig)[0]) || null;
const watchBar = document.getElementById('watchBar'), deathTitleEl = document.querySelector('#deathOverlay .death-title'), deathHintEl = document.getElementById('deathHint'), DEATH_TEXT = [deathTitleEl.textContent, deathHintEl.textContent];
function syncFallen() {
  const fell = gameMode === 'story' && partyLive() && sharesFate() && player.state === 'death', mate = fell && watchedOne(), both = fell && (!mate || mate.hp <= 0);
  deathOverlay.classList.toggle('shared', fell); document.body.classList.toggle('watching', fell && party.watch); watchBar.classList.toggle('hidden', !(fell && party.watch));
  const say = (el, t) => { if (el.textContent !== t) el.textContent = t; }; say(deathTitleEl, both ? 'YOU BOTH FELL' : DEATH_TEXT[0]); say(deathHintEl, both ? 'Returning to the last shrine' : fell ? 'Your partner fights on' : DEATH_TEXT[1]);
  if (fell) deathOverlay.classList.toggle('show', !party.watch);
}
// His body stays where it fell for a moment. Then he goes along with the other one, unseen: camera, passages, sounds and enemies all go by where `player` is
function fallenStep(dt) {
  if (player.state !== 'death' || !sharesFate()) { if (party.watch) { party.watch = false; } party.fellT = party.wipe = 0; if (deathOverlay.classList.contains('shared')) syncFallen(); return; }
  const mate = watchedOne(), up = Boolean(mate) && mate.hp > 0; party.fellT += dt;
  if (up && party.fellT > 2.4) { party.watch = true; player.exploded = true; if (mate.here && mate.raw.away !== 1) { player.x = mate.x; player.y = mate.y; player.vx = player.vy = 0; player.facing = mate.facing; } }
  else if (!up) party.watch = false;
  syncFallen();
  if (hosting()) { party.wipe = mate && mate.seenAt && !up ? party.wipe + dt : 0; if (party.wipe > 3.6) bothRise(); }
}
const countRise = (x, y, wipe) => { party.rise = [(party.rise ? party.rise[0] : 0) + 1, activeRegion.roomId, r1(x), r1(y), wipe ? 1 : 0]; };
function bothRise() { // host: nobody is left standing
  party.wipe = 0; party.watch = false; freshBody(player); enterDungeonRoom(checkpointRoom, checkpointX, true, checkpointY); player.invuln = 1.5; countRise(player.x, player.y, true); syncFallen();
}
function hearRise(m) { // guest
  if (!Array.isArray(m)) return; const [n, room, x, y, wipe] = m, news = party.seen !== null && n !== party.seen; if (player.state !== 'death' || party.role !== 'friend') { party.seen = n; return; }
  if (!news) { party.seen = n; return; } const r = findRegion(room); if (!r) return; const px = fin(x, 0, 60000), py = fin(y, -3000, 12000), gen = party.visitGen; party.rising = true;
  whenArtReady(regionPacks(r), r.art.layers, () => {
    party.rising = false; if (gen !== party.visitGen || party.role !== 'friend') return; party.seen = n; party.watch = false; freshBody(player);
    if (wipe || room !== activeRegion.roomId) enterDungeonRoom(room, px, true, py); standBeside(px, py); player.invuln = 1.5; syncFallen();
  });
}
// A rest at shrine `b`, by either of you: heals and saves for both, brings the monsters back, and whoever had fallen. The host's game does it
function doRest(b, x, y, guest = null) {
  const back = player.state === 'death'; if (back) { freshBody(player); party.watch = false; standBeside(x, y); player.invuln = 1.5; }
  Object.assign(player, { hp: player.maxHp, stamina: player.maxStamina, mana: player.maxMana, flasks: 5, exhausted: false, sprintLocked: false });
  if (couch.on) { const two = mateBody(), fell = !upright(two); if (fell) { freshBody(two); asMate(() => { standBeside(x, y); player.invuln = 1.5; }); cameraX = player.x - viewW * 0.5; showWorldToast(`PLAYER ${2 - couch.cur} IS BACK`, 2600); } Object.assign(two, { hp: two.maxHp, stamina: two.maxStamina, mana: two.maxMana, flasks: 5, exhausted: false, sprintLocked: false }); }
  checkpointRoom = activeRegion.roomId; checkpointX = x; checkpointY = y;
  if (b) { litAltars.add(b.id); if (couch.on) couch.altars.add(b.id); }
  roomEnemies = livingEnemies(activeRegion, getRoomFloorY(activeRegion)); roomEnemies._loaded = true; leftBehind.clear();
  if (hosting()) { countRise(x, y, false); tellAll({ k: 'rest', id: b ? b.id : '', by: guest ? guest.pid : 'h' }); }
  if (!guest || Math.hypot(player.x - x, player.y - y) < 900) { lightAltar(b); if (guest) altar.kneel = 0; }
  AUDIO.playAttack('rest'); if (guest) showWorldToast(back ? 'YOUR PARTNER BROUGHT YOU BACK' : 'YOUR PARTNER RESTED: SAVED FOR BOTH OF YOU', 2800); else if (hosting() && countRole('friend')) showWorldToast('SAVED FOR BOTH OF YOU', 2400);
  syncFallen(); saveCurrentProgress(); if (!guest) askForLevels(); // js/stats.js
}
// Guest: the shrine is lit in my own save, and I wake up there in my own world (user's choice)
function markRest(b) {
  const h = party.home; if (!h) return; litAltars.add(b.id); [checkpointRoom, checkpointX, checkpointY] = [activeRegion.roomId, b.x, b.y]; // its flame burns here for me too
  const cave = Boolean(activeRegion.tunnel), beyond = cave && b.x > activeRegion.openFrom;
  if (!(cave && !beyond && h.intro)) { Object.assign(h, { room: activeRegion.roomId, x: b.x, y: b.y, cp: [activeRegion.roomId, b.x, b.y], rested: true }); if (beyond) h.intro = true; } // never back behind a cave-in that is already down
  h.hp = player.maxHp; h.flasks = 5; saveVisit();
}

// ---- Harder together (user's rule: clearly harder than alone) ------------------------------------------------------
const HARD = { hp: 1.6, blow: 1.25, pace: 1.4, extra: 3 }; // health, damage to you, how fast bosses are ready again, one more enemy for every `extra` of the region's
const coopHard = () => gameMode === 'story' && (couch.on || party.role === 'friend' || (hosting() ? countRole('friend') > 0 : party.role === 'foe' && party.hard));
const bossPace = () => (coopHard() ? HARD.pace : 1);
const extraEnemies = r => (r.enemies || []).filter((s, i) => i % HARD.extra === 1 && !s.title && !(r.tunnel && !s.deep && s.x < (r.openFrom || 0))).map(s => { // the same ones in every game, so they need no packets of their own
  const lo = (s.minX ?? s.x - 260) + 30, hi = (s.maxX ?? s.x + 260) - 30, x = s.x + 150 <= hi ? s.x + 150 : s.x - 150 >= lo ? s.x - 150 : clamp(s.x + 90, lo, hi); return { ...s, id: s.id + '_co', x };
});
function syncHard() { // once a frame: goes on when a partner comes and off again when he leaves
  const on = coopHard(); if (Boolean(roomEnemies.hard) !== on) {
    if (on) roomEnemies.push(...extraEnemies(activeRegion).filter(s => !roomEnemies.some(e => e.id === s.id)).map(s => buildEnemyInstance(s, getRoomFloorY(activeRegion))));
    else for (let i = roomEnemies.length - 1; i >= 0; i--) if (String(roomEnemies[i].id).endsWith('_co')) { const e = roomEnemies[i]; if (e.hp > 0 && Math.abs(e.x - player.x) < 1500) spawnParticles(e.x, e.y - 90, '#8d8478', 18, 160); roomEnemies.splice(i, 1); }
    roomEnemies.hard = on;
  }
  for (const list of [roomEnemies, regionBosses]) for (const e of list) { const base = e.baseHp || (e.baseHp = e.maxHp), want = Math.round(base * (on ? HARD.hp : 1)); if (e.maxHp !== want) { if (e.hp > 0) e.hp = Math.max(1, Math.round(e.hp * want / e.maxHp)); e.maxHp = want; } }
}

// ---- Every frame while others are here ----------------------------------------------------------------------------
function updateParty(now, rawDt, dt) {
  party.others.forEach(a => {
    a.here = gameMode === 'story' && a.room === activeRegion.roomId && a.seenAt > 0; if (!a.here) return;
    const old = now - a.seenAt, lead = Math.min(0.12, Math.max(0, old / 1000)), k = Math.min(1, rawDt * 18), px = a.tx + (a.away ? 0 : a.vx * lead);
    a.x = lerp(a.x, px, k); a.y = lerp(a.y, a.onGround ? a.ty : a.ty + a.vy * lead, k); if (old < 700 && !a.away) a.stateTime += dt; a.deep = inPassage(a);
  });
  if (visiting()) {
    const host = party.others.get('h'); // he went somewhere else without us noticing
    if (host && host.seenAt && host.room !== activeRegion.roomId && !host.away && !scene && !party.rising && !party.over) { party.apart += rawDt; if (party.apart > 1.5) { party.apart = 0; followHost(host); } } else party.apart = 0;
  }
  fallenStep(rawDt); if (!partyLive()) return;
  if (now - party.lastSend < WORLD_NET.send) return; party.lastSend = now; party.sendCount++;
  if (visiting()) { post(party.up, { t: 's', s: myState() }, true); return; }
  const near = [player.x, ...[...party.links.values()].map(l => l.fig.x)], all = party.sendCount % 45 === 0, w = worldPacket(all, near); let sent = false;
  party.links.forEach(l => { if (!l.lost && !l.leaving) sent = post(l.conn, w, true) || sent; });
  if (sent) [...roomEnemies, ...regionBosses].forEach(e => { e.sentState = e.state; e.sentTime = e.stateTime; });
}
function followHost(host) {
  const r = findRegion(host.room); if (!r) { leaveParty(); return; }
  if (invading()) { goHome('THE HOST HAS MOVED ON'); return; }
  const s = (activeRegion.seams || []).find(q => REGIONS[q.to] === r && Math.abs(player.x - q.x) < 1000 && Math.abs(player.y - q.y) < 420 && inPassage() !== Boolean(q.surface)); // close behind him, in the stretch both regions share: you walk on where you are
  whenArtReady(regionPacks(r), r.art.layers, () => { if (party.role === 'friend' && host.room !== activeRegion.roomId) { if (s && activeRegion.seams.includes(s)) { crossSeam(s); return; } enterDungeonRoom(host.room, host.tx, true, host.ty); standBeside(host.tx, host.ty); } });
}

// ---- Drawing ------------------------------------------------------------------------------------------------------
const PARTY_LOOK = { host: ['HOST', '229,181,103'], friend: ['PARTNER', '229,181,103'], foe: ['INVADER', '214,44,32'] };
// How red a fighter burns: invaders, and yourself while you are one
const foeGlow = ch => bout.on ? 0 : (ch.role === 'foe' || (ch === player && invading()) ? 0.86 + 0.14 * Math.sin(performance.now() * 0.004) : 0);
function drawParty(dt) {
  partyHere().forEach(a => {
    houseStep(a); if (scene || a.raw.away === 1) return; // in a film everybody sees only himself
    if (a.x < cameraX - 300 || a.x > cameraX + viewW + 300 || (a.deep && passageShow <= 0)) return;
    const [, rgb] = PARTY_LOOK[a.role] || PARTY_LOOK.friend, unseen = a.buffs.invisible > 0;
    if (!unseen && a.hp > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(a.x, a.y - 88, 135, [[0, `rgba(${rgb},${a.role === 'foe' ? 0.5 : 0.17})`], [1, `rgba(${rgb},0)`]]); ctx.restore(); }
    renderCharacter(a, animateCharacter(a, dt), debugMode, storyFloorBelowPlayer(a), a.state === 'run');
  });
}
// Over the darkness: names, health, and an arrow at the edge of the screen towards those out of sight (nobody is told where an invader is)
function drawPartyMarks() {
  if (!partyLive() || scene) return;
  partyHere().forEach(a => {
    if (a.raw.away === 1) return;
    const [name, rgb] = PARTY_LOOK[a.role] || PARTY_LOOK.friend, zoom = camZoom, mid = cameraX + viewW * 0.5, half = viewW * 0.5 / zoom, col = `rgb(${rgb})`; ctx.save(); ctx.textAlign = 'center'; ctx.font = '600 18px Georgia, serif';
    if (Math.abs(a.x - mid) < half + 30) {
      if (a.hp > 0 && !(a.buffs.invisible > 0 && hostile(a)) && !(a.deep && passageShow <= 0)) {
        ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(a.x - 36, a.y - 182, 72, 7); ctx.fillStyle = col; ctx.fillRect(a.x - 35, a.y - 181, 70 * clamp(a.hp / a.maxHp, 0, 1), 5);
        ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillText(party.down || a.away ? `${name} ...` : name, a.x, a.y - 191);
      }
    } else if (a.role !== 'foe' || invading()) {
      const side = a.x > mid ? 1 : -1, x = mid + side * (half - 46 / zoom), y = cameraY + VIRTUAL_H * 0.42; ctx.globalAlpha = 0.85; ctx.fillStyle = col; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(x + side * 20, y); ctx.lineTo(x - side * 8, y - 16); ctx.lineTo(x - side * 8, y + 16); ctx.closePath(); ctx.fill(); ctx.fillText(name, x - side * 14, y - 26);
    }
    ctx.restore();
  });
}

// ---- Coming and going: guest side ---------------------------------------------------------------------------------
// Only what is yours goes into your save: gear, bag, loot, felled bosses and flags. Never the host's progress, but a shrine you rested at with him is yours too (user's choice).
function saveVisit() {
  const saves = loadAllSaves(), cur = saves[activeSaveSlot]; if (!cur || !party.home) return;
  cur.gear = { ...player.gear }; cur.owned = ownedInventory ? JSON.parse(JSON.stringify(ownedInventory)) : cur.owned; cur.collectedLoot = [...collectedLootIds];
  cur.bosses = [...party.home.bosses]; cur.bossDefeated = party.home.bosses.has('gravewarden'); cur.flags = { ...storyFlags }; cur.prog = packProgress(player); cur.altars = [...litAltars]; cur.areas = [...visitedAreas];
  if (party.home.rested) { cur.worldV = 3; cur.roomId = party.home.cp[0]; [cur.checkpointRoom, cur.checkpointX, cur.checkpointY] = party.home.cp; cur.introEscaped = party.home.intro; }
  cur.updatedAt = new Date().toLocaleString(); persistAllSaves(saves);
}
const playing = () => gameMode === 'story' && activeSaveSlot !== null && !onTitleScreens && mainMenuEl.classList.contains('hidden');
const canTravel = () => playing() && !couch.on && !partyLive() && !scene && !talk && !gateWalk() && !caveIn.on && player.state !== 'death' && player.onGround && !(theWyrm() && theWyrm().awake && theWyrm().hp > 0) && !regionBosses.some(b => b.gate && b.gate.phase === 'fight');
const canReceive = () => playing() && !couch.on && !visiting() && activeRegion.bonfires.length > 0 && !scene && !talk && !gateWalk() && !caveIn.on && player.state !== 'death' && player.onGround && !regionBosses.some(b => b.gate && ['entering', 'fight', 'shut'].includes(b.gate.phase));
function closePlayMenus() { setPartyMenuOpen(false); if (levelsOpen()) closeLevels(); if (couchPickOpen()) setCouchPickOpen(false); if (couchDraft) closeCouchCreation(); if (inventoryOpen) setInventoryOpen(false); setOptionsOpen(false); syncGameFlow(); }

function beginVisit(m, conn, caller) {
  const w = m.world || {}, region = findRegion(w.r); if (!region) { try { conn.close(); } catch (_) {} return false; }
  const gen = ++party.visitGen; stopSeeking(true);
  whenArtReady(regionPacks(region), region.art.layers, () => {
    if (gen !== party.visitGen || !playing()) { try { conn.close(); } catch (_) {} return; }
    closePlayMenus(); cancelNarrative(); saveCurrentProgress();
    party.home = { room: activeRegion.roomId, x: player.x, y: player.y, bosses: new Set(defeatedBosses), intro: introEscaped, cp: [checkpointRoom, checkpointX, checkpointY], hp: player.hp, flasks: player.flasks };
    Object.assign(party, { role: m.role === 'foe' ? 'foe' : 'friend', pid: String(m.pid), up: conn, caller, key: String(m.key), down: 0, watch: false, fellT: 0, seen: null, rising: false, hard: m.role !== 'foe', over: false, paused: false, apart: 0, lastSend: 0, heardAt: performance.now(), rx: Date.now() });
    party.others.clear(); clearGhosts(); clearMyShots(); party.lock = AREAS[m.lk] ? m.lk : null; party.lockSafe = null;
    defeatedBosses.clear(); (Array.isArray(w.bosses) ? w.bosses : []).forEach(id => defeatedBosses.add(String(id))); introEscaped = Boolean(w.out); party.bars = new Set(Array.isArray(w.bars) ? w.bars.map(String) : []);
    [checkpointRoom, checkpointX, checkpointY] = [w.r, -1e6, 0]; // no shrine burns for you here
    const s = m.spawn || {}; enterDungeonRoom(w.r, fin(s.x, 0, 60000, 9000), true, fin(s.y, 0, 9000, 820)); standBeside(player.x, player.y); player.invuln = 1.5;
    const byId = new Map(roomEnemies.map(e => [e.id, e])); (Array.isArray(w.e) ? w.e : []).forEach(q => { const e = byId.get(q[0]); if (e) { applyMob(e, q, true); if (e.hp <= 0) e.paid = true; } }); // fell before I came: not my cinder
    leavePvpMatch(); logNet(`World: joined as ${party.role} (${conn.peer && conn.peer.online ? 'Colyseus' : 'P2P'})`); syncPartyUi(); showWorldToast(invading() ? 'YOU HAVE INVADED ANOTHER WORLD' : 'YOU HAVE JOINED ANOTHER WORLD', 3200);
  });
  return true;
}
const clearMyShots = () => { projectiles.length = allies.length = quakeWaves.length = 0; activeBoomerang = null; };
// Back to your own world, where you left it
function goHome(text = '') {
  if (!visiting()) return; const h = party.home, up = party.up, caller = party.caller; if (player.state === 'death') { h.hp = player.maxHp; h.flasks = 5; } // you died: whole again, like any death
  post(up, { t: 'bye' });
  setTimeout(() => { try { up && up.close(); } catch (_) {} endPeer(caller); }, 200);
  cancelNarrative(); player.puppet = false; saveVisit();
  Object.assign(party, { role: null, pid: 'h', up: null, caller: null, home: null, down: 0, over: false, paused: false, short: null, watch: false, rising: false, seen: null, hard: false, lock: null, lockSafe: null }); party.visitGen++; party.others.clear(); quarry = player;
  clearGhosts(); clearMyShots(); defeatedBosses.clear(); h.bosses.forEach(id => defeatedBosses.add(id)); introEscaped = h.intro; [checkpointRoom, checkpointX, checkpointY] = h.cp;
  Object.assign(player, { hp: Math.max(1, h.hp), flasks: h.flasks, stamina: player.maxStamina, exhausted: false, sprintLocked: false, exploded: false, state: 'idle', stateTime: 0, vineTimer: 0, chillTimer: 0, spin: 0 }); deathOverlay.classList.remove('show');
  enterDungeonRoom(h.room, h.x, true, h.y); syncFallen(); syncPartyUi(); showWorldToast(text || 'YOU ARE BACK IN YOUR OWN WORLD', 3000);
}
const HOME_TEXT = { host: 'THE HOST HAS FALLEN', gate: 'THE HOST HAS GONE TO FACE A BOSS', left: 'THE HOST HAS LEFT', balance: 'THE HOST IS ALONE: ONE INVADER ONLY', closed: 'THE HOST HAS LEFT' };
function sentHome(why) { // the host closed his world to us
  if (!visiting() || party.over) return; party.over = true; const text = HOME_TEXT[why] || HOME_TEXT.left, gen = party.visitGen;
  showWorldToast(text, 2600); setTimeout(() => { if (gen === party.visitGen) goHome(text); }, why === 'host' ? 2600 : 900);
}
// The line dropped without a goodbye: ring the host's door until he lets us back in
async function redialHost() {
  if (!visiting() || party.down || party.over) return; const gen = party.visitGen, since = party.down = Date.now(); syncPartyUi(); logNet('World: link lost, dialling again');
  const way = wayOf(party.caller); // his door stands where it stood: never look for it the other way
  while (gen === party.visitGen && visiting() && Date.now() - since < WORLD_NET.hold) {
    if (!party.caller || party.caller.destroyed || party.caller.disconnected) { endPeer(party.caller); const p = await raisePeer(null, () => gen === party.visitGen, way); if (gen !== party.visitGen) { endPeer(p); return; } party.caller = p.error || p.taken ? null : p; }
    if (party.caller) { const res = await knock(party.caller, party.at, { again: party.pid, key: party.key }); if (gen !== party.visitGen) return; if (res && res.m) { party.up = res.conn; party.down = 0; party.rx = Date.now(); hearFrom(res.conn, gen); syncPartyUi(); logNet('World: link restored'); return; } if (res && res.no === 'gone') break; }
    await wait(900);
  }
  if (gen === party.visitGen) goHome('CONNECTION TO THE HOST LOST');
}
function hearFrom(conn, gen) {
  conn.on('data', m => { if (gen === party.visitGen && conn === party.up && m && typeof m === 'object') hearHost(m); });
  const lost = () => { if (gen === party.visitGen && conn === party.up) redialHost(); }; conn.on('close', lost); conn.on('error', lost);
}

// ---- Coming and going: host side ----------------------------------------------------------------------------------
const roomFor = role => (role === 'friend' ? coopSeeking() && countRole('friend') < 1 : invasionsOn() && party.role !== 'friend' && countRole('foe') < (countRole('friend') ? 2 : 1));
function openDoor() { // the private line, kept for as long as anybody may come
  if (party.door && !party.door.destroyed && !outdated(party.door)) return Promise.resolve(party.door); if (party.opening) return party.opening; endPeer(party.door); party.door = null;
  // While others are here it comes back under the same name and the same way: a lost server never turns a running game into P2P (user's rule)
  const held = party.links.size > 0 && party.doorId, id = held ? party.doorId : `${WORLD_NET.name}_D_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
  return (party.opening = raisePeer(id, () => true, held ? party.doorWay : '').then(p => {
    party.opening = null; if (p.error || p.taken) return null; party.door = p; party.doorId = id; party.doorWay = wayOf(p);
    p.on('connection', conn => { const t = setTimeout(() => { try { conn.close(); } catch (_) {} }, WORLD_NET.dial + WORLD_NET.slow); conn.on('data', m => { if (conn.known || !m || m.t !== 'join') return; clearTimeout(t); conn.known = true; atDoor(conn, m); }); });
    return p;
  }));
}
function atDoor(conn, m) {
  const refuse = no => { post(conn, { t: 'no', no }); setTimeout(() => { try { conn.close(); } catch (_) {} }, 400); };
  if (m.again) { const l = party.links.get(m.again); if (!l || l.leaving || l.key !== m.key) { refuse('gone'); return; } const old = l.conn; l.conn = conn; l.lost = 0; l.rx = Date.now(); try { old.close(); } catch (_) {} hearFromGuest(l, conn); post(conn, { t: 'welcome', again: 1 }); return; }
  const tk = party.tickets.get(m.key); party.tickets.delete(m.key);
  if (!tk || Date.now() > tk.until || m.b !== BUILD_VERSION) { refuse('gone'); return; }
  if (!roomFor(tk.role)) { refuse('busy'); return; } if (!canReceive()) { refuse('later'); return; }
  const pid = 'g' + party.nextPid++, key = Math.random().toString(36).slice(2), l = { pid, role: tk.role, key, conn, rx: Date.now(), lost: 0, leaving: false, hidden: false, fig: newFigure(pid, tk.role) };
  const at = tk.role === 'foe' ? invaderSpot() : player; if (!at) { refuse('later'); return; }
  party.links.set(pid, l); party.others.set(pid, l.fig); if (!party.role) { party.role = 'host'; party.pid = 'h'; clearGhosts(); }
  if (tk.role === 'foe' && !party.lock) party.lock = areaHere();
  hearFromGuest(l, conn);
  post(conn, { t: 'welcome', pid, key, role: tk.role, lk: party.lock || 0, spawn: { x: r1(at.x), y: r1(at.y) }, world: { r: activeRegion.roomId, out: introEscaped, bosses: [...defeatedBosses], bars: Object.values(REGIONS).flatMap(r => r.barriers || []).filter(b => b.flag && getFlag(b.flag)).map(b => b.flag), e: roomEnemies.map(mobState) } });
  if (tk.role === 'friend') { stopSeeking(); showWorldToast('YOUR PARTNER HAS ARRIVED', 3000); } else { shake = Math.max(shake, 8); showWorldToast('AN INVADER HAS ENTERED YOUR WORLD', 3400); if (party.seeking === 'foe') stopSeeking(); }
  AUDIO.playAttack(tk.role === 'foe' ? 'explode' : 'parry_success'); logNet(`World: ${tk.role} ${pid} came in (${conn.peer && conn.peer.online ? 'Colyseus' : 'P2P'})`); syncPartyUi();
}
function hearFromGuest(l, conn) {
  conn.on('data', m => { if (conn === l.conn && m && typeof m === 'object' && party.links.get(l.pid) === l) hearGuest(l, m); });
  const lost = () => { if (conn === l.conn && party.links.get(l.pid) === l && !l.lost && !l.leaving) { l.lost = Date.now(); l.fig.away = true; syncPartyUi(); } }; conn.on('close', lost); conn.on('error', lost);
}
function dropGuest(l, text = '') {
  if (party.links.get(l.pid) !== l) return; party.links.delete(l.pid); party.others.delete(l.pid); const c = l.conn; setTimeout(() => { try { c.close(); } catch (_) {} }, 400);
  if (text) showWorldToast(text, 2800);
  if (!party.links.size) { party.role = null; quarry = player; clearGhosts(); roomEnemies.forEach(e => { e.prey = null; }); } else keepBalance();
  if (player.state === 'death' && l.role === 'friend' && !countRole('friend')) { party.watch = false; syncFallen(); deathOverlay.classList.add('show'); } // alone again: the ordinary way back
  syncPartyUi();
}
function dismiss(l, why, text = '') { if (l.leaving) return; l.leaving = true; post(l.conn, { t: 'over', why }); setTimeout(() => dropGuest(l, text), 500); }
// Two invaders only while there is a partner
function keepBalance() { if (!hosting() || countRole('friend')) return; const foes = [...party.links.values()].filter(l => l.role === 'foe' && !l.leaving && l.fig.hp > 0); foes.slice(1).forEach(l => dismiss(l, 'balance', 'ONE INVADER HAS BEEN SENT AWAY')); }
function guestFell(l) {
  if (l.role === 'friend') { if (player.state !== 'death') showWorldToast('YOUR PARTNER HAS FALLEN. REST AT A SHRINE TO BRING THEM BACK', 4200); return; } // he stays and watches (user's rule)
  showWorldToast('INVADER DEFEATED', 3000); l.leaving = true; setTimeout(() => dropGuest(l), 3200); // he goes home by himself; his body lies here a moment
}
// Called by killPlayer(). In co-op nobody leaves (user's rule). It ends an invader's visit, and the host's death sends invaders home.
function partyDeath(explode, dir) {
  if (!partyLive()) return; if (explode) tellEveryone({ k: 'burst', dir });
  party.fellT = party.wipe = 0; party.watch = false; const shared = sharesFate();
  if (hosting()) { party.links.forEach(l => { if (l.role === 'friend') { if (shared) post(l.conn, worldPacket(false, [])); return; } if (!l.leaving) { post(l.conn, worldPacket(false, [])); l.leaving = true; post(l.conn, { t: 'over', why: 'host' }); setTimeout(() => dropGuest(l), 3000); } }); if (shared) syncFallen(); else stopSeeking(); return; }
  if (shared) { post(party.up, { t: 's', s: myState() }); syncFallen(); return; }
  post(party.up, { t: 's', s: myState() }); party.over = true; const gen = party.visitGen; setTimeout(() => { if (gen === party.visitGen && visiting()) goHome(); }, 5000);
}
// Leave on purpose, or because the game is going back to its menus
function leaveParty() {
  leaveBrawl();
  couchStop();
  stopSeeking(); party.visitGen++;
  if (visiting()) goHome(); else if (hosting()) [...party.links.values()].forEach(l => { post(l.conn, { t: 'over', why: 'left' }); l.leaving = true; dropGuest(l); });
}

// ---- The matchmaker -----------------------------------------------------------------------------------------------
function endPeer(p) { try { if (p && p.destroy) { p.released = true; p.destroy(); } } catch (_) {} }
const wayOf = p => (!p ? '' : p.online ? 'online' : 'p2p');
const outdated = p => Boolean(p && !p.online && ONLINE.up && !party.links.size); // still on P2P, and our server has come back: change over, unless somebody is here on it
// Resolves to a Peer, or { taken } / { error }. way: 'online' or 'p2p' when it must match a line that is there already
async function raisePeer(id, alive, way = '') {
  const online = way ? way === 'online' : await onlineReach(); if (!alive()) return { error: 'cancelled' };
  return new Promise(done => {
    if (!online && typeof Peer === 'undefined') { done({ error: 'missing' }); return; }
    let p, tries = 0, settled = false; const end = v => { if (!settled) { settled = true; clearTimeout(tm); done(v); } }, tm = setTimeout(() => { end({ error: 'timeout' }); endPeer(p); }, 15000);
    p = online ? new OnlinePeer(id) : id ? new Peer(id, PEER_CONFIG) : new Peer(PEER_CONFIG); p.dials = {};
    p.on('open', () => { tries = 0; if (!settled && !alive()) { endPeer(p); end({ error: 'cancelled' }); return; } if (typeof p._cleanupPeer === 'function') p._cleanupPeer = () => {}; end(p); }); // losing the matchmaker must not cut a line that works
    p.on('error', err => {
      const type = err?.type || 'error';
      if (type === 'peer-unavailable') { const k = Object.keys(p.dials).find(q => String(err.message).endsWith(q)); if (k) p.dials[k](); return; }
      if (!settled) { end(type === 'unavailable-id' ? { taken: true } : { error: type }); endPeer(p); }
    });
    p.on('disconnected', () => { if (!settled || p.released) return; setTimeout(() => { if (!p.destroyed && p.disconnected && !p.released) try { p.reconnect(); } catch (_) {} }, Math.min(8000, 700 * Math.pow(1.7, tries++))); });
  });
}
// One question, one answer. Resolves to { m, conn } (the line stays open only for a welcome), { no } or null when nobody is there.
function ringUp(peer, id, first, keep) {
  return new Promise(done => {
    if (!peer || peer.destroyed || peer.disconnected) { done(null); return; }
    let conn, settled = false; const end = v => { if (settled) return; settled = true; clearTimeout(tm); delete peer.dials[id]; if (!keep || !v || v.no) setTimeout(() => { try { conn && conn.close(); } catch (_) {} }, 50); done(v); }, lost = () => end(pc && pc.remoteDescription ? { no: 'blocked' } : null); // he answered through the matchmaker, but no line came about: a router or mobile network is in the way
    let pc = null, tm = setTimeout(() => { if (pc && pc.remoteDescription) tm = setTimeout(lost, WORLD_NET.slow); else end(null); }, WORLD_NET.dial); // somebody is there: give a slow network a little longer
    peer.dials[id] = () => end(null);
    try { conn = peer.connect(id, { reliable: true, serialization: 'json' }); } catch (_) { end(null); return; } if (!conn) { end(null); return; } pc = conn.peerConnection;
    conn.on('open', () => post(conn, first)); conn.on('data', m => { if (!settled && m && typeof m === 'object') end(m.no ? { no: m.no, b: m.b, altar: m.altar } : { m, conn }); }); conn.on('close', lost); conn.on('error', lost);
  });
}
const knock = (peer, id, o) => ringUp(peer, id, { t: 'join', b: BUILD_VERSION, ...o }, true);
async function askSigns(peer, ids, role, card) { // many at once; everybody who says yes
  let old = false, busy = false, blocked = false; const yes = [];
  for (let i = 0; i < ids.length; i += 12) {
    const got = await Promise.all(ids.slice(i, i + 12).map(id => ringUp(peer, id, { t: 'ask', role, b: BUILD_VERSION, me: card }, false).then(r => ({ id, r }))));
    got.forEach(({ id, r }) => {
      if (r && r.no) { if (r.no === 'version') old = true; else if (r.no === 'blocked') blocked = true; else if (r.no === 'busy' || r.no === 'later') busy = true; }
      else if (r && r.m && (r.m.info || (r.m.at && r.m.at !== party.doorId))) yes.push({ id, m: r.m });
    });
  }
  return { yes, old, busy, blocked };
}
const BLOCKED = 'your two networks do not let you connect. Try the same Wi-Fi, or switch one of you between Wi-Fi and mobile data. Still trying.';
// What Browse Rooms shows of this world
const worldInfo = () => ({ u: party.uid, area: areaHere(), place: placeHere(), players: 1 + party.links.size, coop: roomFor('friend'), invade: roomFor('foe') && Boolean(invaderSpot()) });
function holdSign(p, role) { // answers whoever asks
  p.on('connection', conn => { setTimeout(() => {
    if (!conn.open && !conn.asked && role === 'friend' && party.sign?.peer === p) { party.note = `Someone tried to join, but ${BLOCKED}`; syncPartyUi(); }
    try { conn.close(); } catch (_) {} }, WORLD_NET.dial + WORLD_NET.slow); conn.on('data', m => {
    conn.asked = true; if (!m || m.t !== 'ask') return; const card = cleanCard(m.me); let out;
    if (m.b !== BUILD_VERSION) out = { no: 'version', b: BUILD_VERSION }; else if (!card || card.u === party.uid || p.closing || !playing()) out = { no: 'busy' };
    else if (m.role === 'list') out = { info: worldInfo() };
    else if (m.role !== role || !roomFor(role) || party.travelling) out = { no: 'busy' };
    else if (role === 'friend' ? !pairTravels(card, myCard(party.seeking)) : !card.areas.includes(areaHere())) out = { no: 'pair' };
    else if (!canReceive() || !party.door || party.door.disconnected || (role === 'foe' && !invaderSpot())) out = { no: 'later' };
    else { const key = Math.random().toString(36).slice(2); party.tickets.forEach((t, k) => { if (Date.now() > t.until) party.tickets.delete(k); }); party.tickets.set(key, { role, until: Date.now() + WORLD_NET.ticket }); out = { at: party.doorId, key }; }
    post(conn, { t: 'answer', ...out });
  }); });
}
const signName = (role, code, i) => `${WORLD_NET.name}_${role === 'foe' ? 'I_' + i : code ? 'C_' + code + (i ? '-' + i : '') : 'P_' + i}`;
const hauntSigns = () => Array.from({ length: WORLD_NET.haunts }, (_, i) => signName('foe', '', i)).filter(id => id !== party.haunt?.name);

function stopSeeking(keepCaller = false) {
  party.seekGen++; party.seeking = null; party.note = ''; if (party.sign) { endPeer(party.sign.peer); party.sign = null; }
  if (party.scout && !keepCaller) endPeer(party.scout); party.scout = null; syncPartyUi();
}
// CO-OP (user's rules): no Host. Whoever searches puts up a sign and asks at the others'; see pairTravels()
const coopSigns = code => (code ? [0, 1].map(i => signName('friend', code, i)) : Array.from({ length: WORLD_NET.signs }, (_, i) => signName('friend', '', i)));
const NO_SERVER = 'Cannot reach the matchmaking server, trying again...';
const SEEK_TEXT = { near: 'Looking for someone in your area. You can keep playing.', any: 'Looking for someone in any area you have been to. You can keep playing.', code: 'Waiting for your friend. He types the same code.' };
const pickOne = l => l[Math.floor(Math.random() * l.length)];
async function getScout(alive) { // the line we ask over
  if (party.scout && !party.scout.destroyed && !party.scout.disconnected && !outdated(party.scout)) return party.scout;
  endPeer(party.scout); party.scout = null; const p = await raisePeer(null, alive); if (!alive()) { endPeer(p); return null; } party.scout = p.error ? null : p; return party.scout;
}
async function seekCoop(mode, raw = '') {
  const code = cleanCode(raw).slice(0, 8); stopSeeking(); if (mode === 'code' && !code) { party.note = 'Type a room code first.'; syncPartyUi(); return; }
  touchAltar(); const gen = party.seekGen, alive = () => gen === party.seekGen; Object.assign(party, { seeking: mode, code, note: SEEK_TEXT[mode] }); syncPartyUi();
  while (alive()) {
    if (party.sign && (party.sign.peer.destroyed || outdated(party.sign.peer))) { endPeer(party.sign.peer); party.sign = null; }
    const door = await openDoor(); if (!alive()) return;
    if (!party.sign && door) {
      const names = coopSigns(code), first = Math.floor(Math.random() * names.length);
      for (let n = 0; n < names.length; n++) { const name = names[(first + n) % names.length], p = await raisePeer(name, alive, wayOf(door)); if (!alive()) { endPeer(p); return; } if (p.taken) continue; if (p.error) break; party.sign = { peer: p, name }; holdSign(p, 'friend'); break; }
    }
    const scout = await getScout(alive); if (!alive()) return;
    if (!scout || !door) { party.note = NO_SERVER; syncPartyUi(); await wait(3000); continue; }
    if (canTravel()) {
      const r = await askSigns(scout, coopSigns(code).filter(n => n !== party.sign?.name), 'friend', myCard(mode)); if (!alive()) return;
      if (r.yes.length && canTravel()) {
        const to = pickOne(r.yes).m; // one at random (user's rule)
        if (await travel(scout, to, gen) || !alive()) return; r.busy = true;
      }
      party.note = r.old ? 'Someone is here with a different game version. Both of you: reload the page.' : r.blocked ? `Found a player, but ${BLOCKED}` : r.busy ? 'Found a player who is busy right now. Trying again.' : SEEK_TEXT[mode]; syncPartyUi();
    }
    await wait(2500 + Math.random() * 1500); // never in step with the other one
  }
}
async function seekWorld() {
  stopSeeking(); touchAltar(); const gen = party.seekGen, alive = () => gen === party.seekGen; Object.assign(party, { seeking: 'foe', code: '', note: 'Looking for a world to invade...' }); syncPartyUi();
  while (alive()) {
    const scout = await getScout(alive); if (!alive()) return;
    if (!scout) { party.note = NO_SERVER; syncPartyUi(); await wait(3000); continue; }
    if (canTravel()) {
      const r = await askSigns(scout, hauntSigns(), 'foe', myCard('foe')); if (!alive()) return;
      if (r.yes.length && canTravel()) { if (await travel(scout, pickOne(r.yes).m, gen) || !alive()) return; r.busy = true; }
      party.note = r.old ? 'Someone is here with a different game version. Both of you: reload the page.' : r.busy ? 'Found a world that cannot take you just now. Trying again.' : 'No open world found yet. Still looking, you can keep playing.'; syncPartyUi();
    }
    await wait(5000);
  }
}
// Join or Invade pressed on one row of Browse Rooms
async function pickWorld(sign, role) {
  stopSeeking(); const gen = party.seekGen, alive = () => gen === party.seekGen; Object.assign(party, { seeking: role === 'foe' ? 'foe' : 'any', code: '', note: 'Travelling...' }); syncPartyUi();
  const scout = await getScout(alive); if (!alive()) return;
  const r = scout && canTravel() ? await askSigns(scout, [sign], role, myCard('pick')) : null; if (!alive()) return;
  if (r && r.yes.length && await travel(scout, r.yes[0].m, gen)) return; if (!alive()) return;
  stopSeeking(); party.note = !canTravel() ? 'You cannot travel right now.' : 'That world cannot take you any more.'; syncPartyUi(); setPartyMenuOpen(true);
}
async function travel(peer, to, gen) {
  party.note = 'Found! Travelling...'; party.travelling = true; syncPartyUi();
  try {
    const res = await knock(peer, to.at, { key: to.key }); if (gen !== party.seekGen) { if (res && res.conn) try { res.conn.close(); } catch (_) {} return false; }
    if (!res || !res.m || res.m.t !== 'welcome' || !canTravel()) { if (res && res.conn) try { res.conn.close(); } catch (_) {} return false; }
    party.at = to.at; party.up = res.conn; if (!beginVisit(res.m, res.conn, peer)) return false; hearFrom(res.conn, party.visitGen); return true;
  } finally { party.travelling = false; }
}
// Keeps our name among the worlds that can be invaded, for as long as the switch is on and this world is open
async function guardWorld() {
  const want = invasionsOn() && playing() && !visiting() && !couch.on; // from the first step of a new character (user's rule)
  if (!want) { if (party.haunt) { endPeer(party.haunt.peer); party.haunt = null; } return; }
  if (party.haunting || (party.haunt && !party.haunt.peer.destroyed && !outdated(party.haunt.peer))) return; if (party.haunt) endPeer(party.haunt.peer); party.haunt = null; party.haunting = true;
  try {
    const still = () => invasionsOn() && playing() && !visiting() && !couch.on, first = Math.floor(Math.random() * WORLD_NET.haunts); if (!await openDoor()) return;
    for (let n = 0; n < WORLD_NET.haunts && still(); n++) { const name = signName('foe', '', (first + n) % WORLD_NET.haunts), p = await raisePeer(name, still, wayOf(party.door)); if (p.taken) continue; if (p.error) break; party.haunt = { peer: p, name }; holdSign(p, 'foe'); logNet(`World: open to invaders (${p.online ? 'Colyseus' : 'P2P'})`); break; }
  } finally { party.haunting = false; }
}
setInterval(() => { // runs in a hidden tab too, where frames stop
  if (gameMode === 'story' && !playing() && (party.seeking || hosting())) { leaveParty(); return; }
  guardWorld(); syncLock(); if (hosting() && (!party.door || party.door.destroyed)) openDoor(); if (!party.seeking && !party.haunt && !party.haunting && !partyLive() && party.door && !party.tickets.size) { endPeer(party.door); party.door = null; party.doorId = ''; }
  const now = Date.now(), ping = { t: 'ping', hidden: document.hidden };
  if (party.lastBeat && now - party.lastBeat > 4000) { party.rx = now; party.links.forEach(l => { l.rx = now; }); } party.lastBeat = now; // this device was asleep, not the others
  if (hosting()) party.links.forEach(l => {
    post(l.conn, ping); if (!l.lost && !l.leaving && now - l.rx > (l.hidden ? WORLD_NET.staleHidden : WORLD_NET.stale)) { l.lost = now; l.fig.away = true; }
    if (l.lost && now - l.lost > WORLD_NET.hold) dropGuest(l, l.role === 'foe' ? 'THE INVADER HAS LEFT' : 'YOUR PARTNER HAS LOST CONNECTION');
  });
  else if (visiting()) { post(party.up, ping); if (!party.down && now - party.rx > (party.hidden ? WORLD_NET.staleHidden : WORLD_NET.stale)) { try { party.up.close(); } catch (_) {} redialHost(); } }
}, WORLD_NET.beat);
window.addEventListener('pagehide', () => { if (visiting()) post(party.up, { t: 'bye' }); else party.links.forEach(l => post(l.conn, { t: 'over', why: 'closed' })); [party.sign?.peer, party.haunt?.peer, party.door, party.scout, party.caller].forEach(endPeer); });

// ---- The menu at the shrine ---------------------------------------------------------------------------------------
const partyModal = document.getElementById('partyModal'), partyCodeInput = document.getElementById('partyCodeInput'), partyTag = document.getElementById('partyTag');
const btnPartyNear = document.getElementById('btnPartyNear'), btnPartyAny = document.getElementById('btnPartyAny'), btnPartyCode = document.getElementById('btnPartyCode'), btnPartyInvade = document.getElementById('btnPartyInvade'), chkInvasions = document.getElementById('chkInvasions');
let partyOpenedAt = -1e9; // on a phone the tap that opens the menu ends on whatever button is now under the finger: not meant
partyModal.addEventListener('click', e => { if (performance.now() - partyOpenedAt < 450) { e.preventDefault(); e.stopPropagation(); } }, true);
const partyMenuOpen = () => !partyModal.classList.contains('hidden');
// At a shrine; and anywhere while you are searching or not alone, so there is always a way out
const canOpenPartyMenu = () => gameMode === 'story' && player.state !== 'death' && !scene && (activeInteractTarget?.kind === 'bonfire' || partyLive() || Boolean(party.seeking));
function setPartyMenuOpen(open) { if (open === partyMenuOpen()) return; partyModal.classList.toggle('hidden', !open); if (open && mobileGfx) partyOpenedAt = performance.now(); if (open) { AUDIO.playWorld('menu_open'); for (const k in keys) keys[k] = false; syncPartyUi(); } else { partyCodeInput.blur(); showBrowse(false); } syncGameFlow(); }
function partySummary() {
  if (couch.on) return 'Two players are on this screen. Online play is off until player 2 leaves.';
  if (party.down) return 'Connection dropped. Trying to get you back in...';
  if (party.role === 'friend') return 'You are helping in another world. Loot you pick up is yours. Bosses and shrines count for both of you.';
  if (party.role === 'foe') return 'You are invading. Defeat the host. The creatures here leave you alone.';
  if (party.role === 'host') { const f = countRole('friend'), i = countRole('foe'); return `In your world: ${[f && 'your partner', i && (i > 1 ? '2 invaders' : '1 invader')].filter(Boolean).join(' and ') || 'nobody'}.${party.note ? ' ' + party.note : ''}`; }
  return party.note || 'You are alone in your world.';
}
function syncPartyUi() {
  const foe = party.seeking === 'foe', v = visiting(), friend = hosting() && countRole('friend') > 0;
  document.getElementById('partyStatus').textContent = partySummary(); chkInvasions.checked = invasionsAllowed;
  [[btnPartyNear, 'near', 'Join Nearby'], [btnPartyAny, 'any', 'Join Anywhere'], [btnPartyCode, 'code', 'Join Code']].forEach(([b, mode, label]) => {
    const on = party.seeking === mode; b.textContent = on ? 'Stop Looking' : label; b.classList.toggle('pvp-cancel', on); b.disabled = v || friend || couch.on;
  });
  btnPartyInvade.textContent = foe ? 'Stop Searching' : 'Invade a World'; btnPartyInvade.classList.toggle('pvp-cancel', foe); btnPartyInvade.disabled = v || hosting() || couch.on;
  partyCodeInput.disabled = v || friend || party.seeking === 'code' || couch.on; couchButtons.forEach(b => { b.disabled = partyLive(); });
  document.getElementById('btnPartyLeave').classList.toggle('hidden', !partyLive()); document.getElementById('btnPartyLeave').textContent = v ? 'Return to Your World' : 'Send Everyone Home';
  syncDisconnect();
  const foes = countRole('foe'), tag = party.down ? 'RECONNECTING...' : party.role === 'friend' ? 'CO-OP' : party.role === 'foe' ? 'INVADING' : hosting() ? [friend && 'CO-OP', foes && 'INVADED'].filter(Boolean).join(' + ') : party.seeking === 'near' ? 'LOOKING NEARBY' : party.seeking === 'any' ? 'LOOKING ANYWHERE' : party.seeking === 'code' ? `WAITING: CODE ${party.code}` : foe ? 'SEARCHING FOR A WORLD' : '';
  partyTag.textContent = tag; partyTag.classList.toggle('hidden', !tag); partyTag.classList.toggle('foe', invading() || foes > 0);
}
// Next to Options while others are here. The first press asks, the second one goes
const btnDisconnect = document.getElementById('btnDisconnect'); let sureTimer = 0;
function syncDisconnect() { const on = partyLive() || Boolean(bout.on); btnDisconnect.classList.toggle('hidden', !on); if (!on) { clearTimeout(sureTimer); sureTimer = 0; } btnDisconnect.textContent = sureTimer ? 'Sure?' : 'Disconnect'; btnDisconnect.classList.toggle('active', Boolean(sureTimer)); }
btnDisconnect.addEventListener('click', () => {
  btnDisconnect.blur(); if (!partyLive() && !bout.on) return;
  if (!sureTimer) { sureTimer = setTimeout(() => { sureTimer = 0; syncDisconnect(); }, 3000); syncDisconnect(); return; }
  clearTimeout(sureTimer); sureTimer = 0; if (bout.on) { leaveBrawl(); return; } const host = hosting(); setPartyMenuOpen(false); leaveParty(); syncDisconnect(); if (host) showWorldToast('YOU ARE ALONE IN YOUR WORLD AGAIN', 2600);
});
[[btnPartyNear, 'near'], [btnPartyAny, 'any'], [btnPartyCode, 'code']].forEach(([b, mode]) => b.addEventListener('click', () => { AUDIO.unlock(); if (party.seeking === mode) stopSeeking(); else seekCoop(mode, mode === 'code' ? partyCodeInput.value : ''); }));
btnPartyInvade.addEventListener('click', () => { AUDIO.unlock(); if (party.seeking === 'foe') stopSeeking(); else seekWorld(); });
chkInvasions.addEventListener('change', () => setInvasions(chkInvasions.checked));
document.getElementById('btnPartyLeave').addEventListener('click', () => { setPartyMenuOpen(false); leaveParty(); });
document.getElementById('btnPartyClose').addEventListener('click', () => setPartyMenuOpen(false));
partyTag.addEventListener('click', () => { if (canOpenPartyMenu() && !isModalBlockingInput()) setPartyMenuOpen(true); });
partyCodeInput.addEventListener('keydown', e => { if (e.code !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); partyCodeInput.blur(); seekCoop('code', partyCodeInput.value); } }); // typing a code must not open the bag

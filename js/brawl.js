'use strict';

// BRAWL: a lobby of up to 4 players in the Sandbox Arena, 2v2 or free for all, best of 5. Over our own server only
// (server/src/rooms/BrawlRoom.ts); the 1v1 duel (js/net-p2p.js) is separate and keeps its own packets.
//
// USER'S RULES: the host starts the match. Without four players it is a free for all, whatever was picked, or he waits. 30 seconds to pick
//   gear, once, at the start of a match; after that it is locked. 2v2: the round ends when both of a team are down. First to 3 rounds wins.
// WHO DECIDES WHAT: the server owns the lobby, teams, clock, who is standing and the rounds won; sync() follows its state. Every game moves
//   its own player and decides alone what hits him, as in js/net-world.js, whose figures and packets are used here too (newFigure(),
//   myState(), hearEvent()). Every packet carries the round, so nothing left over from the last one counts.
//   But once a blow lands, the SERVER has the word on the body it moves, and nobody's positions are read until he is on his own feet again:
//   see "Held, thrown and knocked about" below.
// HOW IT HOOKS IN: while bout.on, partyHere() and rivalsHere() give the people in the arena, and tellEveryone() and tellRival() talk to them.
//   partyLive() stays false: nothing of the story (saves, altars, enemies) may notice. The training dummy is away.
const bout = { room: null, on: false, me: '', figs: new Map(), turn: -1, phase: '', round: 0, endsAt: 0, lastSend: 0, dummy: true, big: '', bigT: 0, count: 0, beat: 0, ack: 0, flung: false };
const BRAWL_SEATS = 4, BRAWL_COLORS = ['229,181,103', '214,72,58', '104,166,226', '124,196,120'], BRAWL_TEAMS = [['GOLD', '229,181,103'], ['RED', '214,72,58']];
const BRAWL_MODES = { ffa: 'Free for All', '2v2': '2v2 Teams' };

const brawlState = () => (bout.room && bout.room.state && bout.room.state.fighters ? bout.room.state : null);
const brawlMe = () => { const s = brawlState(); return s ? s.fighters.get(bout.me) : null; };
const brawlTeams = () => { const s = brawlState(); return Boolean(s) && (bout.on ? s.playing : s.mode) === '2v2'; };
const brawlList = () => { const l = [], s = brawlState(); if (s) s.fighters.forEach((f, id) => l.push([id, f])); return l.sort((a, b) => a[1].slot - b[1].slot); };
const brawlFighting = () => bout.on && bout.phase === 'fight';
const brawlLocked = () => bout.on && bout.phase !== 'gear'; // gear is picked once, at the start
const brawlHold = () => bout.on && bout.phase === 'ready'; // everybody stands still for the count
const brawlHere = () => [...bout.figs.values()].filter(a => a.here);
const brawlColor = (id, f) => (brawlTeams() ? BRAWL_TEAMS[f.team] : ['', BRAWL_COLORS[f.slot % 4]])[1];
// Whom a fighter's skeletons and skulls go for, as seen here. Only to look at
const brawlFoesOf = own => [player, ...brawlHere()].filter(o => o !== own && o.hp > 0 && !(brawlTeams() && own && own !== player && (o === player ? own.role !== 'foe' : o.role === own.role)));
const nearestRival = x => rivalsHere().sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] || null;
// Down, and the round goes on: watch somebody who still stands, your partner first
function brawlWatch() {
  if (!bout.on || player.hp > 0) return null; const up = brawlHere().filter(a => a.hp > 0 && !a.away);
  return up.find(a => a.role !== 'foe') || up.sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0] || null;
}

// ---- Packets ----
function brawlSay(ev, to) {
  const r = bout.room; if (!r || !bout.on) return; if (ev.t === 's' && lineLoad(r).bufferedAmount > 12000) return; // a position a moment later is better than a queue of old ones
  try { r.send('say', { n: bout.round, ...(to ? { to } : {}), m: ev }); } catch (_) {}
}
// Still going where a blow has sent me. After the stagger I may be in the air or sliding yet: that is over once I stand still, steer or strike
function underWay() {
  if (player.hp <= 0) return false; if (player.toss || FLUNG.test(player.state)) return true;
  if ((player.onGround ? !['idle', 'crouch'].includes(player.state) || Math.abs(player.vx) < 30 : player.state !== 'jump') || ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].some(k => keys[k])) bout.flung = false; return bout.flung;
}
function sendBrawlState() {
  bout.lastSend = performance.now(); const s = myState(); s.l = bout.ack; s.fl = underWay() ? 1 : 0; // l: the last launch I have heard of, fl: still under way from it
  if (player.hp > 0 && heldBody(player)) { delete s.x; delete s.y; delete s.vx; delete s.vy; } // I am where my attacker is: everybody knows that better than I do
  brawlSay({ t: 's', s });
}
function hearBrawl(p) {
  const a = p && bout.figs.get(p.from), m = p && p.m; if (!a || !m || !bout.on || p.n !== bout.round) return;
  if (m.t === 's') { if (!m.s || typeof m.s !== 'object') return; applyFigure(a, ownWay(a, m.s)); a.here = true; syncFigure(p.from); return; }
  if (m.k === 'blow' && m.kind === 'hit') { brawlStruck(m, a); return; }
  if (['blow', 'fx', 'burst'].includes(m.k)) hearEvent(m, a);
}
// Called by killPlayer(). True: no death screen, the round decides when you are back
function brawlFell(explode, dir) {
  if (!bout.on) return false; letLoose(player); if (explode) tellEveryone({ k: 'burst', dir }); sendBrawlState(); brawlShout('YOU HAVE FALLEN', 1.6); AUDIO.playWorld('you_died'); return true;
}

// ---- Held, thrown and knocked about ----
// GRABBED: the blow reaches the victim's game, which alone knows of his dodge or parry, and it says so ('grab'). The server sets `grabbedBy`.
//   While that stands every game hangs him on the attacker as it sees him (holdOnBlade(), maceHeld()); he himself cannot move and sends no position.
//   The attacker's game does not wait for the server: it holds him at once (`guess`), and lets him be again if he got away ('miss').
// THROWN: the attacker's game says when, and which way out ('release'). The server clears `grabbedBy` and sends one 'launch' with the velocity, and every game
//   flies that curve by itself. The attacker's game has begun already, with the same numbers (`letGo`): server/src/game/throws.ts.
// KNOCKED: the push of every other blow (knockback, launchers, trips, the spear's drag) goes the same way: the victim moves at once and sends 'knock',
//   the server passes it on as a 'launch'.
// WHEN IS HE HIS OWN AGAIN: once he has heard of the last launch (`l` has caught up with `seq`) and it is over for him (`fl` is 0).
// On a body: gripAt: when the server last said he is held.  fly { t, toss, knock }: he follows a launch.  mend: how far he still is from the true curve.
const BRAWL_GRABS = new Set(['skewer', 'hook', 'roll']), WAY_OUT = { gs_lift: 'lift', ga_burst: 'charge', ga_charge: 'charge', drk_grab: 'jaws' };
const FLUNG = /^(hurt_|parried|tumble|flat|skewered|reeled)/, GRIP = { guess: 900, mine: 1500, lost: 300, launch: 1500 }; // ms without a word from the server before a game helps itself
const heldBody = b => Boolean(b.skewer || b.reel || b.rolled), brawlBody = id => (id === bout.me ? player : bout.figs.get(id));
const waitsForWord = by => bout.on && by !== player; // from holdOnBlade() and maceHeld(): only the attacker's game may end a hold by itself
function letLoose(b) { b.skewer = b.reel = b.rolled = null; b.spin = 0; }
function toFeet(a) { letLoose(a); a.fly = a.toss = a.mend = null; a.letGo = ''; a.guess = false; } // back to following his own positions
const brawlTell = (type, m) => { const r = bout.room; if (r && bout.on) try { r.send(type, { n: bout.round, ...m }); } catch (_) {} };

// A rival's blow: what it did to me, and the server hears of it
function brawlStruck(m, a) {
  if (!brawlFighting()) { return; }
  const held = heldBody(player), { vx, vy, toss: T } = player; hearEvent(m, a); const now = heldBody(player);
  if (BRAWL_GRABS.has(m.fate)) { const took = now && !held; if (took) player.gripAt = performance.now(); brawlTell('grab', { by: a.pid, took }); }
  if (now || player.hp <= 0 || (player.vx === vx && player.vy === vy && player.toss === T)) return;
  player.mend = null; bout.flung = true; brawlTell('knock', { by: a.pid, x: r1(player.x), y: r1(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy), toss: Boolean(player.toss), dmg: player.toss ? player.toss.dmg : 0, hang: r2(clamp(hitstop, 0, 0.3)) });
}
// My own blow takes hold of somebody: from applyDamageToOpponent(), once it is clear that he neither blocks nor rolls
function brawlGrab(a, fate) {
  if (!BRAWL_GRABS.has(fate) || heldBody(a)) return; suffer(a, fate, player); if (!heldBody(a)) return;
  a.fly = a.toss = a.mend = null; a.letGo = ''; a.guess = true; a.gripAt = performance.now();
}
// What the server says about who holds whom. Every frame: it also catches what a dropped line has swallowed
function brawlGrips(now) {
  brawlState()?.fighters.forEach((f, id) => {
    const b = brawlBody(id); if (!b) return;
    if (f.grabbedBy) {
      b.gripAt = now; b.guess = false; const by = brawlBody(f.grabbedBy);
      if (!heldBody(b) && !b.letGo && b.hp > 0 && by && by !== b) { b.fly = b.toss = b.mend = null; suffer(b, f.grabHow, by); }
    } else if (heldBody(b) && now - (b.gripAt || 0) > (b === player ? GRIP.mine : b.guess ? GRIP.guess : GRIP.lost)) { if (b === player) { letLoose(b); toss(b, 0, 0, { by: b }); } else toFeet(b); }
  });
}
function holdFigure(a, dt) {
  const blade = Boolean(a.skewer), by = (a.skewer || a.reel || a.rolled).by, x = r1(a.x), y = r1(a.y), rope = Boolean(a.reel); let how = '';
  if (blade) { if (!holdOnBlade(a, dt)) { letLoose(a); how = WAY_OUT[player.state] || 'drop'; if (near(a.x)) AUDIO.playWorld('blade_out'); if (!throwOff(a, player)) { how = 'drop'; toss(a, 0, 0, { by: player }); } } }
  else { maceHeld(a, dt); if (!heldBody(a)) how = rope ? 'hook' : 'roll'; }
  if (how) a.y = Math.min(a.y, groundY); /* the boulder had him half in the ground */ a.stateTime += dt; a.tx = a.x; a.ty = a.y; if (!how || by !== player) return;
  a.letGo = how; a.letGoAt = performance.now(); a.guess = false; a.fly = { t: 0, toss: Boolean(a.toss) };
  brawlTell('release', { id: a.pid, how, f: how === 'roll' ? (a.vx < 0 ? -1 : 1) : player.facing, x, y });
}
function hearLaunch(p) {
  if (!p) return; const me = p.id === bout.me, b = brawlBody(p.id); if (me) bout.ack = p.q; else if (b) b.seq = p.q; // counted even when it no longer matters
  if (!b || !bout.on || p.n !== bout.round || (me && p.how === 'knock')) return; // my own push: I am on my way already
  const begun = !me && b.letGo && b.letGo === p.how; if (!me) { b.letGo = ''; b.guess = false; } if (begun) return; // thrown by me: he is in the air here
  const by = brawlBody(p.by) || b, hung = Boolean(b.skewer); letLoose(b); if (b.hp <= 0) return; if (hung && near(b.x)) AUDIO.playWorld('blade_out');
  const vx = fin(p.vx, -1200, 1200), vy = fin(p.vy, -1200, 1200);
  if (p.how === 'hook') { Object.assign(b, { toss: null, state: 'idle', stateTime: 0, parried: false, dazeRest: 0 }); daze(b, by); b.vx = vx; b.vy = 0; b.onGround = true; b.y = groundY; }
  else if (p.toss) { toss(b, vx, vy, { dmg: fin(p.dmg, 0, 100), by }); if (me && p.how === 'roll') player.invuln = Math.max(player.invuln, 0.4); }
  else Object.assign(b, { toss: null, vx, vy, onGround: vy >= 0 && fin(p.y, -4000, 8000, groundY) >= groundY - 2 });
  b.mend = Number.isFinite(p.x) ? { x: clamp(p.x, 70, W - 70) - b.x, y: b.onGround ? 0 : Math.min(groundY, fin(p.y, -4000, 8000)) - b.y } : null;
  if (me) bout.flung = true; else b.fly = { t: 0, toss: Boolean(b.toss), knock: p.how === 'knock', hang: fin(p.hang, 0, 0.3), ramp: p.hang > 0 ? 0 : 1 };
}
// He got away before my blow reached him
function hearMiss(p) { const a = p && bout.figs.get(p.id); if (a && p.n === bout.round && (a.guess || a.letGo)) toFeet(a); }
// Not every game saw him in quite the same place when it began: the difference is worked off in the air instead of in a jump
function mendBody(b, dt) {
  const M = b.mend, most = 1300 * dt; if (!M) return; const k = 1 - Math.exp(-14 * dt), dx = clamp(M.x * k, -most, most), dy = b.onGround ? 0 : clamp(M.y * k, -most, most); b.x += dx; b.y += dy; M.x -= dx; M.y -= dy;
  if (Math.abs(M.x) < 0.5 && (b.onGround || Math.abs(M.y) < 0.5)) b.mend = null;
}
// The same steps as tossStep() and updatePlayer() take with the victim himself
function flyFigure(a, dt) {
  const F = a.fly, x0 = a.x; F.t += dt; mendBody(a, dt);
  if (F.hang > 0) { F.hang -= dt; dt *= 0.015; } else if (F.ramp < 1) { F.ramp = Math.min(1, F.ramp + dt / 0.07); dt *= lerp(0.35, 1, F.ramp); } // the blow froze his game for a moment, as tick() does it: wait for him, or this one runs ahead
  if (!a.onGround) {
    a.vy += 1450 * dt; a.x += a.vx * dt; a.y += a.vy * dt;
    if (a.vy > 0 && a.y >= groundY) { if (!a.toss) { a.y = groundY; a.vy = 0; a.onGround = true; } else if (a.toss.by === player) landTossed(a, groundY); else quietly(() => landTossed(a, groundY)); a.toss = null; }
  } else { a.vx *= Math.pow(a.state === 'flat' ? 0.004 : a.state === 'idle' ? 0.0005 : 0.001, dt); a.x += a.vx * dt; a.y = groundY; }
  if (!a.toss && a.state !== 'flat' && !slipsBy(a)) [player, ...brawlHere()].forEach(o => { // a push ends at the next body, as holdAtRival() ends it for him. Somebody thrown flies past
    const room = BODY.player * 2, side = Math.sign(x0 - o.x); if (o === a || slipsBy(o) || Math.abs(o.y - a.y) > BODY.tall || Math.abs(x0 - o.x) < room - RIVAL.slack || (a.x - o.x) * side >= room) return;
    a.x = o.x + side * Math.min(room, Math.abs(x0 - o.x)); a.vx = 0;
  });
  a.x = clamp(a.x, 70, W - 70); a.tx = a.x; a.ty = a.y; a.stateTime += dt;
  if (a.state === 'flat' && a.stateTime >= ANIMS.flat.dur) { a.state = 'idle'; a.stateTime = 0; }
  if (F.t > 4 || (a.letGo && performance.now() - a.letGoAt > GRIP.launch)) toFeet(a);
}
// What he says of himself, with everything taken out of it that the server has decided
function ownWay(a, s) {
  if (!(s.hp > 0)) { toFeet(a); return s; }
  const stale = (s.l | 0) < (a.seq | 0), held = heldBody(a); if (!held && !a.fly && !stale) return Number.isFinite(s.x) ? s : { ...s, x: a.x, y: a.y, vx: 0, vy: 0 };
  if (!held && !stale && a.fly && !a.mend && !a.letGo && !s.fl) { toFeet(a); return s; }
  const mine = held || a.letGo || (a.fly ? a.fly.toss || (stale && !a.fly.knock) : stale); // a push leaves the staggering to him
  return { ...s, x: a.x, y: a.y, vx: a.vx, vy: a.vy, g: a.onGround ? 1 : 0, ...(mine ? { f: a.facing, st: a.state, tm: a.stateTime } : {}) };
}

// ---- Following the server ----
function syncFigure(id) {
  const a = bout.figs.get(id), f = brawlState()?.fighters.get(id), me = brawlMe(); if (!a || !f || !me) return;
  a.name = f.name; a.away = !f.connected; a.color = brawlColor(id, f); a.role = brawlTeams() && f.team === me.team ? 'friend' : 'foe';
}
function syncBrawl() {
  const s = brawlState(); if (!s) return; bout.round = s.round;
  const turned = s.turn !== bout.turn; if (turned) { bout.turn = s.turn; bout.phase = s.phase; bout.endsAt = s.ms ? performance.now() + s.ms : 0; bout.count = 0; bout.on = s.phase !== 'waiting'; }
  if (bout.on) {
    brawlList().forEach(([id]) => { if (id === bout.me) return; if (!bout.figs.has(id)) bout.figs.set(id, newFigure(id, 'foe')); syncFigure(id); });
    bout.figs.forEach((a, id) => { if (s.fighters.get(id)) return; if (a.here) spawnParticles(a.x, a.y - 90, '#8d8478', 22, 170); bout.figs.delete(id); });
  }
  if (turned) brawlPhase(s);
  const me = brawlMe(); if (!turned && brawlFighting() && me && !me.alive && player.hp > 0) killPlayer(false, -player.facing); // your line was down too long: the round went on without you
  renderBrawl();
}
function brawlSideName(s) {
  if (!s.winner) return ''; if (s.winner.startsWith('team')) return `TEAM ${BRAWL_TEAMS[s.winner === 'team1' ? 1 : 0][0]}`;
  const f = s.fighters.get(s.winner); return f ? f.name.toUpperCase() : 'NOBODY';
}
const brawlMine = s => s.winner === bout.me || Boolean(s.winner) && s.winner === `team${brawlMe()?.team}`;
function brawlPhase(s) {
  if (s.phase === 'waiting') { brawlArenaOff(); setBrawlOpen(true); return; }
  setBrawlOpen(false);
  if (s.phase === 'gear') {
    closePlayMenus(); enemy.enabled = false; timeScale = 1; inspectAnim = null; syncDummyUi(); brawlStand(); openBag(0);
  } else if (s.phase === 'ready') { closePlayMenus(); brawlStand(); brawlShout(`ROUND ${s.round}`, 1.1); AUDIO.playWorld('menu_open'); }
  else if (s.phase === 'fight') brawlShout('FIGHT', 1.1);
  else if (s.phase === 'rest') brawlShout(s.winner ? `${brawlMine(s) ? (brawlTeams() ? 'YOUR TEAM' : 'YOU') : brawlSideName(s)} ${brawlMine(s) && !brawlTeams() ? 'WIN' : 'WINS'} THE ROUND` : 'A DRAW. NOBODY SCORES', 3.4);
  else if (s.phase === 'over') brawlShout(brawlMine(s) ? 'VICTORY' : `${brawlSideName(s)} WINS THE MATCH`, 6.4);
}
// Everybody fresh at his own place, nothing left of the last round
function brawlStand() {
  const list = brawlList(), at = Math.max(0, list.findIndex(([id]) => id === bout.me)), place = i => brawlPlace(i, list.length);
  clearHeldKeys(); freshBody(player); letLoose(player); player.mend = null; for (const k in player.buffs) player.buffs[k] = 0;
  Object.assign(player, { ...place(at), y: groundY, vx: 0, vy: 0, onGround: true, jumpsRemaining: 2, airCut: false, struck: null, hitApplied: false, comboQueued: false, parried: false, invuln: 0, ice: 0, grip: 0, vineTimer: 0, chillTimer: 0, burnTimer: 0, dazeRest: 0, colWas: null, artRest: {}, bladeBlood: 0 });
  projectiles.length = quakeWaves.length = allies.length = 0; activeBoomerang = null; clearGhosts(); localHistory.length = 0;
  list.forEach(([id], i) => { const a = bout.figs.get(id); if (!a) return; Object.assign(a, { ...place(i), y: groundY, vx: 0, vy: 0, hp: a.maxHp, state: 'idle', stateTime: 0, exploded: false, onGround: true, burnTimer: 0, ice: 0, pet: null, rival: null }); toFeet(a); a.tx = a.x; a.ty = a.y; });
  cameraX = clamp(player.x - viewW * 0.5, 0, Math.max(0, WORLD_W - viewW)); sendBrawlState();
}
// In slot order from left to right: a team stands side by side
function brawlPlace(i, n) {
  const mid = WORLD_W * 0.5, x = brawlTeams() ? mid + [-560, -400, 400, 560][i] : mid + (i - (n - 1) / 2) * (n > 2 ? 620 : 760);
  return { x: Math.round(x), facing: x < mid || (x === mid && i % 2) ? 1 : -1 };
}
function brawlArenaOff() {
  bout.on = false; bout.big = ''; if (bout.figs.size || !enemy.enabled) { bout.figs.clear(); clearGhosts(); enemy.enabled = bout.dummy; }
  if (gameMode !== 'story' && (player.state === 'death' || player.hp <= 0)) { freshBody(player); player.onGround = true; player.y = groundY; }
  syncDummyUi(); renderBrawl();
}

// ---- Coming and going ----
function enterBrawl(room) {
  if (gameMode === 'story') { room.leave().catch(() => {}); setPvpUi('error', 'PVP: SANDBOX ONLY', 'Lobbies are played in the Sandbox Arena (Main Menu)'); showWorldToast('LOBBIES ARE PLAYED IN THE SANDBOX ARENA'); return; }
  Object.assign(bout, { room, me: room.sessionId, turn: -1, phase: 'waiting', round: 0, dummy: enemy.enabled, on: false, ack: 0 }); bout.figs.clear(); const mine = f => (...a) => { if (bout.room === room) f(...a); };
  room.onMessage('say', mine(hearBrawl)); room.onMessage('launch', mine(hearLaunch)); room.onMessage('miss', mine(hearMiss));
  room.onStateChange(mine(syncBrawl));
  room.onDrop(mine(() => { if (bout.on) brawlShout('CONNECTION LOST. TRYING AGAIN', 30); else room.reconnection.enabled = false; }));
  room.onReconnect(mine(() => { bout.big = ''; syncBrawl(); }));
  room.onLeave(mine(() => { closeBrawl(); showWorldToast('THE LOBBY HAS CLOSED'); }));
  room.onError((code, text) => logNet(`Lobby: ${text || code}`));
  logNet(`Colyseus: in lobby ${room.roomId}`); closePlayMenus(); setOptionsOpen(false); setBrawlOpen(true);
  clearInterval(bout.beat); bout.beat = setInterval(() => { if (bout.on) sendBrawlState(); }, 1000); // a game in the background draws no frames, but still has to answer for its health
  if (brawlState()) syncBrawl(); else renderBrawl();
}
function closeBrawl() { const r = bout.room; if (!r) return null; bout.room = null; clearInterval(bout.beat); const was = bout.on; if (inventoryOpen && was) setInventoryOpen(false); brawlArenaOff(); bout.phase = ''; setBrawlOpen(false); syncDisconnect(); return r; }
function leaveBrawl() { const r = closeBrawl(); if (r) r.leave().catch(() => {}); }
window.addEventListener('pagehide', leaveBrawl);

// ---- Every frame ----
function updateBrawl(now, rawDt, dt) {
  brawlGrips(now); if (player.mend) { if (player.hp > 0) { mendBody(player, dt); player.x = clamp(player.x, 70, W - 70); player.y = Math.min(player.y, groundY); } else player.mend = null; }
  brawlHere().forEach(a => {
    if (heldBody(a)) { holdFigure(a, dt); return; } if (a.fly) { flyFigure(a, dt); return; }
    const old = now - a.seenAt, lead = Math.min(0.12, Math.max(0, old / 1000)), k = Math.min(1, rawDt * 18);
    a.x = lerp(a.x, clamp(a.tx + (a.away ? 0 : a.vx * lead), 70, WORLD_W - 70), k); a.y = Math.min(groundY, lerp(a.y, a.onGround ? a.ty : a.ty + a.vy * lead, k)); if (old < 1500 && !a.away) a.stateTime += dt;
  });
  if (now - bout.lastSend > (heldBody(player) ? 200 : 40)) sendBrawlState();
}
function drawBrawlers(dt) { brawlHere().forEach(a => { if (a.x > cameraX - 300 && a.x < cameraX + viewW + 300) renderCharacter(a, animateCharacter(a, dt), debugMode, groundY, a.state === 'run'); }); }
// Names and health over their heads, and an arrow at the edge of the screen for those out of sight
function drawBrawlMarks() {
  const half = viewW * 0.5 / camZoom, mid = cameraX + viewW * 0.5; let n = 0;
  brawlHere().forEach(a => {
    if (a.hp <= 0 || (a.buffs.invisible > 0 && hostile(a))) return; const col = `rgb(${a.color})`; ctx.save(); ctx.textAlign = 'center'; ctx.font = '600 17px Georgia, serif'; ctx.fillStyle = col;
    if (Math.abs(a.x - mid) < half + 30) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(a.x - 36, a.y - 182, 72, 7); ctx.fillStyle = col; ctx.fillRect(a.x - 35, a.y - 181, 70 * clamp(a.hp / a.maxHp, 0, 1), 5);
      ctx.shadowColor = '#000'; ctx.shadowBlur = 5; ctx.fillText(a.away ? `${a.name} ...` : a.name, a.x, a.y - 191);
    } else {
      const side = a.x > mid ? 1 : -1, x = mid + side * (half - 46 / camZoom), y = cameraY + VIRTUAL_H * 0.42 + n++ * 62; ctx.globalAlpha = 0.85; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(x + side * 20, y); ctx.lineTo(x - side * 8, y - 14); ctx.lineTo(x - side * 8, y + 14); ctx.closePath(); ctx.fill(); ctx.textAlign = side > 0 ? 'right' : 'left'; ctx.fillText(a.name, x + side * 16, y - 22);
    }
    ctx.restore();
  });
}

// ---- The lobby window, the score and the count -----------------------------------------------------------------------
const brawlEl = id => document.getElementById(id), brawlModal = brawlEl('brawlModal'), brawlTag = brawlEl('brawlTag'), brawlHud = brawlEl('brawlHud'), brawlBig = brawlEl('brawlBig');
const BRAWL_LOCKS = ['btnNewCharacter', 'btnHead', 'btnShield', 'btnWeight']; // other ways to change gear: shut once it is locked
function setBrawlOpen(open) { const on = Boolean(open && bout.room && !bout.on); brawlModal.classList.toggle('hidden', !on); if (on) { closePlayMenus(); setOptionsOpen(false); } brawlTag.classList.toggle('hidden', !bout.room || bout.on || on); }
function brawlShout(text, sec) { bout.big = text; bout.bigT = performance.now() + sec * 1000; }
function renderBrawl() {
  const s = brawlState(), list = brawlList(), host = Boolean(s) && s.hostId === bout.me, teams = brawlTeams(), make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  BRAWL_LOCKS.forEach(id => { brawlEl(id).disabled = brawlLocked(); }); ['btnSpeed', 'btnDummy'].forEach(id => { brawlEl(id).disabled = bout.on; }); syncDisconnect();
  brawlHud.classList.toggle('hidden', !bout.on); brawlTag.textContent = `LOBBY ${list.length}/${BRAWL_SEATS}`;
  if (!s) return;
  if (bout.on) { // the score: one plate for each side
    const sides = teams ? [0, 1].map(t => [BRAWL_TEAMS[t][0], BRAWL_TEAMS[t][1], list.filter(([, f]) => f.team === t)]).filter(q => q[2].length) : list.map(([id, f]) => [id === bout.me ? `${f.name} (you)` : f.name, brawlColor(id, f), [[id, f]]]);
    brawlEl('brawlSides').style.display = bout.phase === 'gear' ? 'none' : ''; // the bag is open there
    brawlEl('brawlSides').replaceChildren(...sides.map(([name, rgb, folk]) => {
      const e = make('div', `brawl-side${folk.every(([, f]) => !f.alive) ? ' down' : ''}`), pips = make('span', 'brawl-pips'), wins = folk[0][1].wins; e.style.setProperty('--side', `rgb(${rgb})`);
      for (let i = 0; i < s.toWin; i++) pips.append(make('i', i < wins ? 'won' : '')); pips.setAttribute('aria-label', `${wins} rounds won`); e.append(make('b', '', teams && folk.some(([id]) => id === bout.me) ? `${name} (you)` : name), pips); return e;
    }));
    return;
  }
  brawlEl('brawlName').textContent = s.name.toUpperCase(); brawlEl('brawlCode').textContent = bout.room.roomId;
  document.querySelectorAll('#brawlModes button').forEach(b => { b.classList.toggle('active', b.dataset.mode === s.mode); b.disabled = !host; });
  brawlEl('brawlPlayers').replaceChildren(...Array.from({ length: BRAWL_SEATS }, (_, i) => {
    const row = make('div', 'save-slot brawl-row'), got = list[i]; if (!got) { row.classList.add('empty'); row.append(make('span', '', 'Waiting for a player...')); return row; }
    const [id, f] = got; row.append(make('span', 'save-slot-title', f.name + (id === bout.me ? ' (you)' : ''))); if (id === s.hostId) row.append(make('span', 'brawl-host', 'HOST'));
    if (teams) { const t = make(id === bout.me ? 'button' : 'span', id === bout.me ? 'btn brawl-team' : 'brawl-team', `Team ${BRAWL_TEAMS[f.team][0]}`); t.style.color = `rgb(${BRAWL_TEAMS[f.team][1]})`; if (id === bout.me) { t.type = 'button'; t.disabled = list.filter(([, q]) => q.team !== f.team).length >= 2; t.title = 'Change team'; t.addEventListener('click', () => bout.room.send('team', { team: f.team ? 0 : 1 })); } row.append(t); }
    return row;
  }));
  const n = list.length, start = brawlEl('btnBrawlStart'), ffa = s.mode === 'ffa' || n < BRAWL_SEATS;
  start.classList.toggle('hidden', !host); start.disabled = n < 2; start.textContent = n < 2 ? 'Need 2 Players' : ffa ? `Start Free for All (${n})` : 'Start 2v2';
  brawlEl('btnBrawlMix').classList.toggle('hidden', !host || !teams || n < BRAWL_SEATS);
  brawlEl('brawlNote').textContent = `${s.mode === '2v2' && n < BRAWL_SEATS ? (host ? `2v2 needs 4 players. Wait, or start now as a free for all. ` : 'Waiting for 4 players. The host can start sooner as a free for all. ') : host ? '' : 'Waiting for the host to start. '}Best of 5: first to ${s.toWin} rounds. 30 seconds to choose gear.`;
}
// The clock, and the big words in the middle. From tick()
function brawlClock(now) {
  if (!bout.on) { if (!brawlBig.hidden) brawlBig.hidden = true; return; }
  const left = bout.endsAt ? Math.max(0, Math.ceil((bout.endsAt - now) / 1000)) : 0, s = brawlState(); if (!s) return;
  setHudText('brawlPhase', bout.phase === 'gear' ? `${s.playing === '2v2' ? '2V2' : 'FREE FOR ALL'}  •  CHOOSE YOUR GEAR: ${left}` : bout.phase === 'over' ? 'MATCH OVER' : `ROUND ${s.round}  •  BEST OF 5`);
  if (left !== bout.count) { bout.count = left; if (left > 0 && left <= 3 && bout.phase === 'ready') brawlShout(String(left), 0.9); if (left > 0 && left <= 5 && bout.phase === 'gear') AUDIO.playWorld('menu_click'); }
  const show = now < bout.bigT && Boolean(bout.big); if (brawlBig.hidden === show) brawlBig.hidden = !show; if (show) setHudText('brawlBig', bout.big);
}
brawlTag.addEventListener('click', () => setBrawlOpen(true));
brawlEl('btnBrawlHide').addEventListener('click', () => setBrawlOpen(false));
brawlEl('btnBrawlLeave').addEventListener('click', leaveBrawl);
brawlEl('btnBrawlStart').addEventListener('click', () => { AUDIO.unlock(); if (bout.room) bout.room.send('start'); });
brawlEl('btnBrawlMix').addEventListener('click', () => { if (bout.room) bout.room.send('mix'); });
brawlEl('brawlModes').addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (b && bout.room) bout.room.send('settings', { mode: b.dataset.mode }); });

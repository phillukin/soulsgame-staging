'use strict';

// COLLISION: bodies in the way of bodies, in story mode and (softer, at the end of this file) in PvP. Floors, cliffs and gates are elsewhere (js/main.js, holdAtGate()).
// The player cannot walk, run or lunge through a living enemy. Rolling goes through everybody, and a jump goes over.
// Bats fly, so they are never in the way; the dragon's chest has its own stop (js/dragon.js); the dead are no obstacle.
const BODY = { player: 26, rig: 32, tall: 100, ease: 260, mob: 60 }; // half widths, height, and how fast an overlap opens up (px/s)
const bodyHalf = e => e.kind ? e.girth : BODY.rig * (e.renderScale || 1);
const bodyTall = e => BODY.tall * (e.kind ? 1.1 * e.size : e.renderScale || 1); // lower than they look, so a jump clears them
const isSolidBody = e => e.hp > 0 && !e.skewer && !e.toss && !e.rolled && !e.reel && e.state !== 'flat' && !slipsAway(e) && e.kind !== 'dragon' && !(e.kind && CREATURES[e.kind].flies) && sameLevel(e);
// Not while a scene moves people about, nor in the cave-in chase, where a body in the tunnel would mean certain death
const bodiesCollide = () => gameMode === 'story' && !invading() && !scene && !player.puppet && !caveIn.on && !gateWalk() && player.state !== 'death' && player.state !== 'roll';
const inTheWay = e => player.y > e.y - bodyTall(e) && player.y - BODY.tall < e.y;

// After the player's step from `fromX`. Goes by the side you came from, so no speed or frame rate gets through.
function holdAtBodies(fromX, dt) {
  if (!bodiesCollide()) return;
  const stop = e => {
    if (!isSolidBody(e) || !inTheWay(e)) return;
    const room = bodyHalf(e) + (drakeOn(player) ? DRAKE.half : BODY.player), side = fromX === e.x ? -player.facing : Math.sign(fromX - e.x), gap = Math.abs(fromX - e.x);
    // Already inside (a roll that ended there, a landing on top): slide out, never snap
    const least = Math.min(room, gap + BODY.ease * dt);
    if ((player.x - e.x) * side >= least) return;
    player.x = e.x + side * least; if (player.vx * side < 0) player.vx = 0;
  };
  roomEnemies.forEach(stop); regionBosses.forEach(b => { if (inArena(b)) stop(b); });
}

// ---- Walls of houses: `walls: [{ x1, x2, y, h }]` in a region, y: the floor they stand on, h: how high. A low one (a railing) can be jumped.
// Nobody walks, rolls or is thrown through one (user's rule), and nothing on the other side is hit. Enemies stay on their side by their minX and maxX.
const wallsNear = (x, reach) => (gameMode === 'story' && activeRegion.walls || []).filter(w => x > w.x1 - reach && x < w.x2 + reach);
const inWall = (x, y) => wallsNear(x, 0).some(w => w.h > 120 && y > w.y - w.h && y < w.y);
const wallBetween = (a, b) => apart(a, b) || columnBetween(a, b) || shutBarriers().some(q => (a.x - q.x) * (b.x - q.x) < 0 && Math.abs(a.y - q.y) < 200 && Math.abs(b.y - q.y) < 200) || gameMode === 'story' && !inPassage() && (activeRegion.walls || []).some(w => w.h > 120 && (a.x - (w.x1 + w.x2) / 2) * (b.x - (w.x1 + w.x2) / 2) < 0 && Math.min(a.y, b.y) - 60 < w.y && Math.max(a.y, b.y) > w.y - w.h && Math.abs(a.y - b.y) < 170);
// Goes by where he was at the end of the last frame, so whatever moved him since is covered. A longer way than any step is a teleport
function holdAtWalls(dt) {
  const was = player.wallAt, from = was && was.r === activeRegion && Math.abs(player.x - was.x) < 170 && Math.abs(player.y - was.y) < 170 ? was.x : player.x, half = drakeOn(player) ? 150 : 42; // room for the weapon in his hand too
  if (gameMode === 'story' && !inPassage()) wallsNear(player.x, 260).forEach(w => {
    if (w.house && w.house !== player.indoors) return; // he passes in front of the house
    if (player.y <= w.y - w.h || player.y - BODY.tall >= w.y) return;
    const side = from < (w.x1 + w.x2) / 2 ? -1 : 1, face = side < 0 ? w.x1 : w.x2, least = Math.min(half, (from - face) * side + BODY.ease * dt); // came up through the floor right beside it: slides out, never snaps
    if ((player.x - face) * side < least) { player.x = face + side * least; if (player.vx * side < 0) player.vx = 0; }
  });
  player.wallAt = { x: player.x, y: player.y, r: activeRegion };
}

// ---- Houses: inside or outside. The only way in and out is the doorway (user's rule), for enemies as for players. `ch.indoors`: the house he is in, or null.
// Outside he is drawn in front of all of it (houseBehind(), js/forest.js), and only its steps, porch and boughs carry him: a platform with `room` is there for nobody but who is in that house.
// Inside he stands behind the door's near post, and blows go neither way through the walls (apart()). Everybody works it out alone from where a body is, so nothing is sent online.
const housesHere = () => (gameMode === 'story' && activeRegion.forest ? activeRegion.forest.houses : []);
const footing = (p, ch) => !p.room || p.room === ch.indoors, STAIR = 46; // the highest step he takes without a jump
function houseStep(ch) {
  if (mounted(ch)) { ch.indoors = ch.trod = ch.houseAt = null; return; } // a ridden dragon never goes in: he passes in front of the house, whole (js/forest.js)
  const was = ch.houseAt, x0 = was ? was.x : ch.x, all = housesHere(); ch.houseAt = { x: ch.x, y: ch.y, r: activeRegion };
  if (!all.length) { ch.indoors = null; return; }
  if (!was || was.r !== activeRegion || Math.abs(ch.x - x0) > 170 || Math.abs(ch.y - was.y) > 170) { ch.indoors = all.find(h => ch.x >= h.in[0] && ch.x <= h.in[1] + 10 && ch.y > h.y - 300 && ch.y < h.y + 8) || null; ch.trod = null; return; } // put here: a spawn, a save, a teleport
  const h = ch.indoors; if (h) { if (ch.x < h.in[0] || ch.y > h.y + 70) { ch.indoors = null; ch.trod = h; } return; }
  const on = ch.onGround !== false && activeRegion.platforms.find(p => p.porch && ch.x >= p.x - 16 && ch.x <= p.x + p.w + 16 && Math.abs((ch.stepOn ? ch.stepY : ch.def ? ch.baseY ?? ch.y : ch.y) - p.y) < 8);
  if (on) { ch.trod = on.porch; const d = on.porch; if (ch.x >= d.in[0] && ch.x <= d.in[1] && (on.room || (on.step && on.y < d.y + 45 && ch.x >= x0))) ch.indoors = d; } // over the threshold
  else if (ch.onGround !== false) ch.trod = null;
  else if (ch.trod && !ch.hop && x0 < ch.trod.in[0] && ch.x >= ch.trod.in[0] && ch.y > ch.trod.y - 240 && ch.y < ch.trod.y + 30) ch.indoors = ch.trod; // jumped in from its own steps
}
const apart = (a, b) => 'indoors' in a && 'indoors' in b && a.indoors !== b.indoors && ![a.indoors, b.indoors].some(h => h && [a, b].every(c => Math.abs(c.x - h.in[0]) < 150 && Math.abs(c.y - h.y) < 130)); // through the open door they reach each other
// Up and down the steps on foot: up only towards the door, down either way, without a jump and without a jerk. Off them he walks past in front; [W] or a jump takes him onto the first. True: he stands on them
function onStairs(ch, dt, up) {
  if (!ch.onGround || ch.vy < 0 || !housesHere().length) { ch.stepOn = false; return false; }
  const near = activeRegion.platforms.filter(p => p.step && footing(p, ch) && ch.x >= p.x - 14 && ch.x <= p.x + p.w + 14), least = l => l.sort((a, b) => a.y - b.y)[0];
  if (!ch.stepOn) { const p = near.find(q => Math.abs(q.y - ch.y) < 3) || (up && least(near.filter(q => q.y < ch.y && q.y > ch.y - STAIR))); if (!p) return false; ch.stepOn = true; ch.stepY = p.y; }
  const y = ch.stepY, higher = ch.vx > 20 && least(near.filter(q => q.y < y - 2 && q.y > y - STAIR)), p = higher || near.find(q => Math.abs(q.y - y) < 2) || least(near.filter(q => q.y > y && q.y < y + STAIR));
  if (p) ch.stepY = p.y; else { // off the end: down to the ground, if that is no deeper than a step
    const g = groundUnder(ch.x, y, q => q.step); if (!g || g.y > y + STAIR) { ch.stepOn = false; return false; }
    ch.stepY = g.y; if (Math.abs(ch.y - g.y) < 1) { ch.y = g.y; ch.stepOn = false; return false; }
  }
  const v = Math.max(300, Math.abs(ch.vx) * 1.4) * dt; ch.y += clamp(ch.stepY - ch.y, -v, v); ch.vy = 0; ch.jumpsRemaining = 2; return true;
}

// After the enemies' step: they make room for you and for each other, softly, and never leave their own ground.
// Of two in a heap the one nearer to you steps in. Pushing the far one back would keep it out of reach, walking on the spot.
const canShuffle = e => ['idle', 'walk', 'run'].includes(e.state) && e.onGround;
function spreadBodies(dt) {
  if (!bodiesCollide() || visiting()) return; // guests: the host moves the enemies
  const solid = roomEnemies.filter(isSolidBody), move = (e, d) => { e.x = clamp(e.x + d, Math.min(e.x, e.minX), Math.max(e.x, e.maxX)); };
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j], over = bodyHalf(a) + bodyHalf(b) - Math.abs(a.x - b.x);
    if (over <= 0.5 || Math.abs(a.y - b.y) > 90) continue;
    const near = Math.abs(a.x - player.x) <= Math.abs(b.x - player.x) ? a : b, far = near === a ? b : a;
    const toYou = Math.sign(player.x - near.x), away = near.x === far.x ? toYou : Math.sign(near.x - far.x);
    if (away !== toYou || !canShuffle(near)) continue;
    const free = Math.abs(player.x - near.x) - bodyHalf(near) - BODY.player - 16;
    if (free > 0) move(near, toYou * Math.min(over, free, BODY.mob * dt));
  }
  solid.forEach(e => {
    const over = bodyHalf(e) + BODY.player - Math.abs(e.x - player.x);
    if (over > 0 && inTheWay(e)) move(e, (e.x >= player.x ? 1 : -1) * Math.min(over, BODY.ease * 0.5 * dt));
  });
}

// PvP. Your opponent is seen a moment late, so each game moves only its own fighter and sends nothing extra: walking up to him you stop,
// and where lag has put you inside each other both slide apart. A few px of overlap are left alone, or lag would make you tremble.
// Which side of him you are on is remembered: at a sprint, lag can show him behind you before he was ever seen to touch you.
const RIVAL = { slack: 8, ease: 130, patience: 0.4 };
const newRival = () => ({ side: 0, sure: false, over: 0 }), pvpRival = newRival(); // over: how long you have been inside each other
const slipsBy = c => ['roll', ...TOSSED].includes(c.state) || c.state === 'death' || c.hp <= 0 || c.exploded;
function holdAtRival(fromX, dt, r = pvp.remote, rival = pvpRival, live = pvp.mode === 'matched' && !pvp.linkDown, first = pvp.role === 'p1') {
  const room = BODY.player * 2;
  // An invisible opponent is not solid: bumping into him would give him away
  if (!live || slipsBy(player) || slipsBy(r) || (r.buffs && r.buffs.invisible > 0) || !inTheWay(r) || r.state === 'ga_portal' || player.state === 'ga_portal') { rival.side = 0; /* stepping through a portal changes sides: remembering the old one would push him back in front */ rival.over = 0; return; }
  if (!rival.side) { rival.side = Math.sign(fromX - (r.tx ?? r.x)) || -player.facing; rival.sure = Math.abs(fromX - (r.tx ?? r.x)) >= room - RIVAL.slack; }
  const gap = (fromX - r.x) * rival.side; // below 0: past each other
  if (gap >= room - RIVAL.slack) {
    rival.over = 0; rival.sure = true; const least = Math.min(room, gap);
    if ((player.x - r.x) * rival.side < least) { player.x = r.x + rival.side * least; if (player.vx * rival.side < 0) player.vx = 0; }
    return;
  }
  // Both may believe they are on the left (a roll that ended inside him), and would drift off together: then the host goes left, the guest right
  rival.over += dt; if (rival.over > RIVAL.patience * (rival.sure ? 4 : 1)) { rival.side = first ? -1 : 1; rival.sure = false; }
  const step = (RIVAL.ease + 3 * Math.max(0, -gap)) * dt;
  player.x = fromX + rival.side * Math.max((player.x - fromX) * rival.side, step); if (player.vx * rival.side < 0) player.vx = 0;
}
// The same against invaders, or as one, in story mode, and against everybody in a brawl
function holdAtRivals(fromX, dt) {
  if ((partyLive() || bout.on || duel()) && !player.puppet) rivalsHere().forEach(r => {
    if (Math.abs(r.x - player.x) > 300) { r.rival = null; return; } // which side you are on is only worth remembering up close: people arrive and are moved here
    holdAtRival(fromX, dt, r, r.rival || (r.rival = newRival()), !r.away, (bout.on ? bout.me : duel() ? player.pid : party.pid) < r.pid);
  });
}

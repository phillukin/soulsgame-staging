'use strict';

// MACE ARTS: the Q move of each of the 15 maces (user's list), what they do to a victim, and the dragonling.
//
// HOW IT WORKS: the same engine as js/greatsword-arts.js (read its header first).
//   ART_LIST gets a line per mace (46-60, in sheet order). The body does a state `ma_*`, stepped by maceStep(). What is left in the world is an entry in ART_KINDS.
//   Held moves (beam, dome, fire, ice) are seen by others from the state alone: maceSprays() and drawMaceArts(). Nothing is sent for them.
//   On a fighter: buffs `grow`, `mirror` (seconds left) and `blood` (0: off, 1 to 11: how full).  On a victim: `muck` (acid), `lame` (broken leg), both in seconds, and
//   `frost` (0 to 3: how long the ice has blown on him). hobble() turns these into a slower walk.
//   What a blow does to him is a fate, like the greatswords': slime, cripple, quake, hook, roll. It is decided where he lives (maceFate()), so online play needs nothing more.
//   MACE_FX is what goes along in the state packets.
// LIMITS: mana and a little stamina, and the mirror shield (rests 30 s, user's rule). Giants take the damage and slow down, but are not rolled up; bosses cannot be frozen.
// Fire and the holy beam are live, never a picture (user's rule for fire).
// Art: effects/mace-arts.webp and effects/dragonling.webp, cut with `python3 tools/cut-sprites.py maces`.

Object.assign(ART_LIST, {
  46: { name: 'Acid Swing', cost: 0.25, go: 'ma_acid' },
  47: { name: 'Leg Breaker', cost: 0.28, go: 'ma_break' },
  48: { name: 'Holy Beam (hold)', cost: 0.12, go: 'ma_beam' },
  49: { name: 'Harpoon', cost: 0.32, go: 'ma_hook' },
  50: { name: 'Titan Mace (20s)', cost: 0.35, go: 'ma_grow' },
  51: { name: 'Earth Shift', cost: 0.36, go: 'ma_shift' },
  52: { name: 'Rolling Boulder', cost: 0.40, go: 'ma_roll' },
  53: { name: 'Lion Dome (hold)', cost: 0.06, go: 'ma_dome' },
  54: { name: 'Blood Harvest', cost: 0.25, go: 'ma_blood' },
  55: { name: 'Summon Dragonling', cost: 0.50, go: 'ma_call' },
  56: { name: 'Mirror Shield (10s)', cost: 0.30, go: 'ma_mirror', rest: 30 },
  57: { name: 'Earth Pillar (heavy topples it)', cost: 0.32, go: 'ma_pillar' },
  58: { name: 'Cursed Skull', cost: 0.24, go: 'ma_skulls' },
  59: { name: 'Flamethrower (hold)', cost: 0.10, go: 'ma_flame' },
  60: { name: 'Icethrower (hold)', cost: 0.10, go: 'ma_frost' }
});
// Numbers worth tuning. Damage, seconds, px. `drain`: mana a second while held
const MACE = {
  acid: { dmg: 16, slow: 6, tick: 3, puddle: 4 }, leg: { dmg: 30, long: 12 }, beam: { dmg: 7, every: 0.16, reach: 900, drain: 15 }, hook: { dmg: 20, reach: 720, out: 1350, back: 1000 },
  grow: { long: 20, size: 1.95, dmg: 1.5 }, shift: { dmg: 24, side: 5, gap: 112 }, boulder: { r0: 34, r1: 112, grow: 900, speed: 440, dmg: 18, more: 20, end: 26, reach: 1500 },
  dome: { push: 640 }, blood: { dmg: 95, r: 290 }, mirror: { long: 10, dmg: 26 }, pillar: { long: 14, h: 298, half: 60, dmg: 28, fall: 44, knocks: 5 }, skull: { dmg: 24, r: 110, life: 6 },
  flame: { dmg: 7, every: 0.18, reach: 330, drain: 14 }, frost: { dmg: 3, every: 0.2, reach: 350, drain: 13, full: 3, ice: 6 }, whelp: { hp: 140, bite: 15, dive: 28, fire: 5, leash: 620 }
};

// ---- What goes along in the packets, after the greatswords' ----
const MACE_FX = c => [c.buffs.grow, c.buffs.mirror, c.buffs.blood, c.muck, c.lame, c.frost];
function readMaceFx(c, v) { Object.assign(c.buffs, { grow: v(10), mirror: v(11), blood: v(12) }); c.muck = v(13); c.lame = v(14); c.frost = Math.min(3, v(15)); }
const petPacket = p => (p.pet ? [Math.round(p.pet.x), Math.round(p.pet.y), p.pet.facing, WHELP_STATES.indexOf(p.pet.state), Math.round(p.pet.stateTime * 100) / 100, Math.round(p.pet.hp)] : 0);
function readPet(c, s, dx = 0, dy = 0) { // somebody else's dragonling: only to look at, and for the enemies to go after
  if (!Array.isArray(s) || !s.every(Number.isFinite)) { c.pet = null; return; }
  const q = c.pet || (c.pet = newWhelp(c, s[0] + dx, s[1] + dy)), st = WHELP_STATES[s[3]] || 'fly'; q.tx = clamp(s[0] + dx, -500, 60000); q.ty = clamp(s[1] + dy, -3000, 12000); q.facing = s[2] < 0 ? -1 : 1; q.hp = clamp(s[5], 0, q.maxHp);
  if (st !== q.state || s[4] < q.stateTime - 0.25) { q.state = st; q.stateTime = clamp(s[4], 0, 99); } if (Math.hypot(q.tx - q.x, q.ty - q.y) > 420) { q.x = q.tx; q.y = q.ty; }
}

// =========================================================================
// ANIMATIONS
// =========================================================================
const liftMace = (dur, at = 0.42) => ({ dur, frames: [
  arc(0.00, IDLE_KF, 1.30, 56, -0.70),
  arc(0.16, IDLE_KF, 0.60, 58, -1.10, { hipY: -86, torsoLean: 0.16, bgHandX: 44, bgHandY: -112 }),
  arc(at, IDLE_KF, -1.42, 68, -1.52, { hipX: 0, hipY: -101, torsoLean: -0.10, headPitch: -0.20, fgFootX: -30, bgFootX: 32, bgHandX: 40, bgHandY: -118 }),
  arc(0.74, IDLE_KF, -1.42, 67, -1.50, { hipX: 0, hipY: -101, torsoLean: -0.08, headPitch: -0.18, fgFootX: -30, bgFootX: 32, bgHandX: 40, bgHandY: -118 }),
  arc(1.00, IDLE_KF, 1.30, 56, -0.70)
] });
const redo = (a, o, f = q => q) => ({ ...a, ...o, frames: a.frames.map(q => f({ ...q })) });
// Held out in front, both feet planted, trembling with the force of what comes out of it
const aimMace = (kick, lean) => (ch, t) => {
  const k = smoothstep(t / 0.26), hold = t > 0.34 ? 1 : 0, up = { ...IDLE_KF, usePolarArm: 0, hipX: 4 - kick * hold, hipY: -82 + Math.sin(t * 6) * 1.2, torsoLean: lean, twist: 0.7, headPitch: -0.12, fgFootX: -46, bgFootX: 46, bgHandX: 22, bgHandY: -104, shieldAng: -0.2, fgHandX: 70 - kick * hold + Math.sin(t * 49) * 1.4 * hold, fgHandY: -122 + Math.sin(t * 41) * 1.4 * hold, swordAng: 0.02 + Math.sin(t * 37) * 0.012 * hold };
  return blendPose(t < 0.12 ? { ...IDLE_KF, usePolarArm: 0, fgHandX: 6, fgHandY: -104, swordAng: -1.0 } : IDLE_KF, up, k);
};
Object.assign(ANIMS, {
  ma_acid: redo(ANIMS.mc_bat, { dur: 0.78 }), ma_roll: redo(ANIMS.mc_bat, { dur: 0.86 }),
  ma_break: redo(ANIMS.mc_bat, { dur: 0.86, hand: batArm(0.42) }, q => (q.t > 0.1 && q.t < 0.9 ? { ...q, hipY: q.hipY + 22, torsoLean: q.torsoLean + 0.22, fgHandY: q.fgHandY + 44, swordAng: q.swordAng + (q.t > 0.3 && q.t < 0.55 ? 0.30 : 0) } : q)), // the same swing, down at the shins
  ma_beam: { dur: 9, frames: [], pose: (ch, t) => ({ ...aimMace(3, 0.0)(ch, t), hipY: -96, fgHandY: lerp(-104, -166 + Math.sin(t * 41) * 0.5, smoothstep(t / 0.26)), headPitch: -0.04 }) }, ma_flame: { dur: 9, frames: [], pose: aimMace(4, 0.14) }, ma_frost: { dur: 9, frames: [], pose: aimMace(4, 0.14) },
  ma_hook: { dur: 9, frames: [], pose: (ch, t) => {
    const back = { ...IDLE_KF, usePolarArm: 0, hipX: -14, hipY: -84, torsoLean: 0.02, twist: -1, fgHandX: -26, fgHandY: -112, swordAng: -0.10, fgFootX: -40, bgFootX: 30, bgHandX: 54, bgHandY: -118 };
    const out = { ...IDLE_KF, usePolarArm: 0, hipX: 26, hipY: -80, torsoLean: 0.32, twist: 0.9, headPitch: -0.20, fgHandX: 88, fgHandY: -114, swordAng: 0.0, fgFootX: -44, bgFootX: 62, bgHandX: 18, bgHandY: -106 };
    return t < 0.22 ? blendPose(IDLE_KF, back, smoothstep(t / 0.18)) : blendPose(back, out, smoothstep((t - 0.22) / 0.09)); } },
  ma_haul: { dur: 0.62, frames: [ // hauled in hand over hand, the weight thrown back
    line(0.00, IDLE_KF, 88, -114, 0.0, { hipX: 24, hipY: -80, torsoLean: 0.30, twist: 0.9, headPitch: -0.20, fgFootX: -44, bgFootX: 60, bgHandX: 40, bgHandY: -112 }),
    line(0.40, IDLE_KF, -18, -118, -0.12, { hipX: -26, hipY: -78, torsoLean: -0.26, twist: -1, headPitch: 0.06, fgFootX: -48, bgFootX: 46, bgHandX: 48, bgHandY: -120 }),
    line(0.72, IDLE_KF, -20, -116, -0.16, { hipX: -26, hipY: -80, torsoLean: -0.22, twist: -0.9, headPitch: 0.04, fgFootX: -48, bgFootX: 44, bgHandX: 48, bgHandY: -120 }),
    line(1.00, IDLE_KF, 6, -98, -0.70)
  ] },
  ma_grow: liftMace(0.72), ma_blood: liftMace(0.70), ma_mirror: liftMace(0.62, 0.34), ma_call: liftMace(0.84, 0.34), ma_skulls: liftMace(0.80, 0.32),
  ma_shift: redo(ANIMS.heavy, { dur: 0.98 }), ma_pillar: redo(ANIMS.heavy, { dur: 0.94 }), ma_gore: redo(ANIMS.heavy, { dur: 1.16 }),
  ma_dome: { dur: 9, frames: [], pose: (ch, t) => blendPose(IDLE_KF, { ...IDLE_KF, usePolarArm: 0, hipX: 0, hipY: -80 + Math.sin(t * 3) * 1.2, torsoLean: 0.08, headPitch: -0.10, fgHandX: 34, fgHandY: -152, swordAng: -1.42 + Math.sin(t * 40) * 0.01, fgFootX: -40, bgFootX: 40, bgHandX: 46, bgHandY: -118, shieldAng: 0.02 }, smoothstep(t / 0.14)) },
  reeled: { dur: 9, frames: [], pose: (ch, t) => ({ ...IDLE_KF, usePolarArm: 0, hipX: 10, hipY: -84, torsoLean: 0.52, headPitch: 0.30, fgHandX: 44, fgHandY: -92, swordAng: 0.9, bgHandX: 54, bgHandY: -100, fgFootX: -36 + Math.sin(t * 24) * 6, bgFootX: 30 - Math.sin(t * 24) * 6, fgFootAng: 0.4 }) }
});
Object.keys(ANIMS).filter(k => /^ma_/.test(k)).forEach(k => { if (ANIMS[k].frames.length) compileFlow(ANIMS[k]); compileHand(ANIMS[k]); MOVES[k] = { art: true }; SWING_STATES.add(k); });
TOSSED.push('reeled'); ['slime', 'cripple', 'quake', 'hook', 'roll', 'frost'].forEach(k => FATES.add(k));
Object.assign(GS_CUES, {
  ma_acid: [['acid_swing', 0.23]], ma_break: [['swing', 0.22, 0.9]], ma_roll: [['swing', 0.20, 0.86]], ma_hook: [['harpoon_throw', 0.22]], ma_haul: [['wrench_out', 0.06, 1.1]], ma_shift: [['swing', 0.38, 0.88]], ma_pillar: [['swing', 0.36, 0.9]], ma_gore: [['swing', 0.42, 0.74]],
  ma_grow: [['titan_grow', 0.06]], ma_mirror: [['mirror_up', 0.10]], ma_dome: [['dome_up', 0.04]], ma_skulls: [['hand_rise', 0.12, 1.2]]
});

// =========================================================================
// WHAT BECOMES OF THE VICTIM
// =========================================================================
const hobble = e => Math.min(e.muck > 0 ? 0.42 : 1, e.lame > 0 ? (isBossBody(e) || e.title ? 0.65 : 0.40) : 1, 1 - 0.55 * clamp((e.frost || 0) / MACE.frost.full, 0, 1));
const isHim = e => e === player || heroBodies().includes(e);
function maceFate(e, fate, by) { // from suffer(). True: dealt with
  const him = isHim(e), lord = isBossBody(e) || Boolean(e.title), small = canToss(e);
  if (fate === 'slime') { e.muck = Math.max(e.muck || 0, him ? 3.5 : MACE.acid.slow); return true; }
  if (fate === 'cripple') { e.lame = Math.max(e.lame || 0, him ? 5 : MACE.leg.long); if (small) toss(e, by.facing * 90, -190, { dmg: 0, by }); return true; }
  if (fate === 'quake') { if (small) toss(e, by.facing * 60, -300, { dmg: 0, by }); else daze(e, by); return true; }
  if (fate === 'frost') { chill(e, MACE.frost.every); return true; }
  if (fate === 'hook') { // nobody holds on against it: small and big ones are hauled all the way, bosses only stumble towards you
    if (isBossBody(e)) { e.vx = Math.sign(by.x - e.x) * 620; daze(e, by); return true; }
    e.toss = null; e.skewer = null; e.reel = { by, t: 0 }; if (e.telegraphTimer > 0) e.telegraphTimer = 0; startAction(e, e.kind ? 'hurt_heavy' : 'reeled'); if (e.kind) e.stagger = 2; e.facing = by.x >= e.x ? 1 : -1; if (lord) e.poise = 0; return true;
  }
  if (fate === 'roll') { if (!small) return true; e.toss = null; e.skewer = null; e.rolled = { by, t: 0, a: null, him: him || Boolean(e.pid) }; startAction(e, e.kind ? 'hurt_heavy' : 'tumble'); if (e.kind) e.stagger = 4; return true; }
  return false;
}
function chill(e, sec) {
  if (e.ice > 0 || e.hp <= 0 || e.kind === 'dragon') return; e.frost = Math.min(MACE.frost.full, (e.frost || 0) + sec); e.frostAt = fxClock;
  if (!isHim(e) && !isBossBody(e) && !e.title) { e.aiTimer = Math.max(e.aiTimer || 0, 0.45); if (e.slipWait < 0.5) e.slipWait = 0.5; } // too stiff to strike while it blows on him
  if (e.frost >= MACE.frost.full - 0.01 && canFreeze(e)) { e.frost = 0; holdBody(e, 'ice', MACE.frost.ice); }
}
// Once a frame for everybody: the leg heals, the acid dries, the frost melts
function ailStep(e, dt) {
  if (e.hp <= 0 || e.state === 'death') { e.muck = e.lame = e.frost = 0; return; }
  if (e.lame > 0) { e.lame = Math.max(0, e.lame - dt); if (!e.kind && Math.random() < dt * 5 && artInSight(e.x)) spurt([e.x + e.facing * 6, e.y - 26], e.facing * 0.2, 1, 60); }
  if (e.muck > 0) { e.muck = Math.max(0, e.muck - dt); if (Math.random() < dt * 9 && artInSight(e.x)) particles.push({ kind: 'spark', x: e.x + (Math.random() - 0.5) * 34, y: e.y - 50 - Math.random() * 70, vx: 0, vy: 20, life: 0.45, maxLife: 0.5, size: 3 + Math.random() * 2, color: Math.random() < 0.5 ? '#a6e22e' : '#5fa81c', floor: 1e9 }); }
  if (e.frost > 0 && fxClock - (e.frostAt || 0) > 0.6) e.frost = Math.max(0, e.frost - dt * 0.8);
}
// He may be brought somewhere he would never walk to: his ground grows with him, or he would snap back
const stretchGround = e => { if (typeof e.minX === 'number' && !isBossBody(e)) { e.minX = Math.min(e.minX, e.x); e.maxX = Math.max(e.maxX, e.x); } };
// From tossStep(): on the rope, or stuck to the boulder. True: nothing else moves him this frame
function maceHeld(e, dt) {
  if (!e.reel && !e.rolled) return false; const him = e === player;
  if (e.hp <= 0) { e.reel = e.rolled = null; e.spin = 0; return false; }
  if (e.reel) {
    const R = e.reel, by = R.by, side = Math.sign(e.x - by.x) || 1, goal = by.x + side * (92 + (e.girth || 0) * 0.6), left = Math.abs(e.x - goal), step = Math.min(left, MACE.hook.back * dt); R.t += dt;
    const nx = e.x + Math.sign(goal - e.x) * step, blocked = inRock(nx, e.y - 60) || (gameMode === 'story' && wallBetween(e, { x: nx, y: e.y })), g = floorBy(nx, e.y, 90, 400), done = (left < 6 || R.t > 1.3 || blocked || by.hp <= 0) && !waitsForWord(by);
    if (e.kind) { e.stateTime = 0.08; e.stagger = 1; } else if (e.state !== 'reeled') startAction(e, 'reeled');
    if (!blocked) { e.x = nx; if (g && !(e.kind && CREATURES[e.kind].flies)) { e.y = lerp(e.y, g.y, 1 - Math.exp(-12 * dt)); e.baseY = typeof e.baseY === 'number' ? g.y : e.baseY; } if (!him) stretchGround(e); if (Math.random() < 0.5) spawnDust(e.x, g ? g.y : e.y, side, 1, 1); }
    e.vx = e.vy = 0; e.onGround = true;
    if (done) { e.reel = null; if (g && !(e.kind && CREATURES[e.kind].flies)) e.y = g.y; if (!e.title) e.dazeRest = 0; e.state = 'idle'; e.parried = false; daze(e, by); if (e.state === 'idle') startAction(e, 'hurt_heavy'); }
    return true;
  }
  const Q = e.rolled, B = arts.find(a => a.k === 'boulder' && a.owner === Q.by && !a.over); Q.t += dt;
  if (!B && waitsForWord(Q.by)) return true;
  if (!B || (Q.him && Q.t > 1.5 && !waitsForWord(Q.by))) { const d = B ? B.d : Q.d || Q.by.facing; e.rolled = null; e.spin = 0; if (him) player.invuln = Math.max(player.invuln, 0.4); else stretchGround(e); toss(e, d * 430, -340, { dmg: 20, by: Q.by }); return true; }
  Q.d = B.d; if (Q.a === null) Q.a = Math.atan2(-0.2, (e.x - B.x)) - B.turn; const a = Q.a + B.turn, c = Math.cos(a) * B.r * 0.82, s = Math.sin(a) * B.r * 0.82;
  e.x = B.x + c; e.y = Math.min(B.y - 54, B.y - B.r + s) + 92; e.spin = a; /* lies along the stone, and is pressed flat where it touches the ground */ e.vx = e.vy = 0; e.onGround = false; if (e.kind) { e.stateTime = 0.08; e.stagger = 1; } else { if (e.state !== 'tumble') startAction(e, 'tumble'); e.stateTime = Math.min(e.stateTime, 0.3); }
  return true;
}

// =========================================================================
// THINGS LEFT IN THE WORLD
// =========================================================================
const mart = (n, x, y, w, o = {}) => { const k = 'art_m' + n; if (!spriteParts['mart_' + n]) return; spriteParts[k] = spriteParts['mart_' + n]; artPic('m' + n, x, y, w, o); };
const stonesFly = (x, y, n, v = 420) => { for (let i = 0; i < (mobileGfx ? n >> 1 : n); i++) particles.push({ kind: 'chip', x: x + (Math.random() - 0.5) * 70, y: y - Math.random() * 40, vx: (Math.random() - 0.5) * v * 1.4, vy: -120 - Math.random() * v, life: 0.6 + Math.random() * 0.6, maxLife: 1.2, size: 3 + Math.random() * 8, color: ['#3b3128', '#6a5946', '#8d7a62'][i % 3], floor: y + 4 }); };
const splashAcid = (x, y, n = 16) => { for (let i = 0; i < n; i++) particles.push({ kind: 'spark', x, y, vx: (Math.random() - 0.5) * 460, vy: -60 - Math.random() * 300, life: 0.3 + Math.random() * 0.35, maxLife: 0.65, size: 2 + Math.random() * 4, color: Math.random() < 0.5 ? '#a6e22e' : '#5fa81c', floor: 1e9 }); };
const standing = a => a.k === 'column' && !a.gone && a.t > 0.10 && a.t < MACE.pillar.long;
const columnsUp = () => (arts.length ? arts.filter(standing) : []);
const inColumn = (x, y) => arts.length > 0 && arts.some(a => standing(a) && Math.abs(x - a.x) < MACE.pillar.half && y > a.y - MACE.pillar.h * columnUp(a) && y < a.y + 4);
const columnBetween = (a, b) => arts.length > 0 && arts.some(c => standing(c) && (a.x - c.x) * (b.x - c.x) < 0 && Math.min(a.y, b.y) - 60 < c.y && Math.max(a.y, b.y) > c.y - MACE.pillar.h);
const columnUp = a => easeOutCubic(clamp(a.t / 0.34, 0, 1));
function breakColumn(a) { if (a.gone) return; a.gone = true; a.t = Math.max(a.t, MACE.pillar.long); }

Object.assign(ART_KINDS, {
  // ---- 1: acid off the mace, in an arc ----
  slime: { long: 1.6, begin(a) { a.vy = -150; }, tick(a, dt) { if (a.over) return; a.x += a.d * 640 * dt; a.vy += 620 * dt; a.y += a.vy * dt; if (Math.random() < 0.5) splashAcid(a.x - a.d * 30, a.y, 1); }, step(a) {
    if (smite(a.x - 34, a.y - 30, a.x + 34, a.y + 30, a.got, MACE.acid.dmg, false, () => ({ color: '#a6e22e', kbMult: 0.6, fate: 'slime' }), () => a.got.length > 0)) { castArt({ k: 'acidhit', x: a.x, y: a.y }); return true; }
    const g = floorBy(a.x, a.y, 40, 30); if (g && a.y > g.y - 14) { castArt({ k: 'puddle', x: a.x, y: g.y }); return true; } if (wall(a)) { castArt({ k: 'acidhit', x: a.x, y: a.y }); return true; }
  }, draw(a) { if (!a.mine && arts.some(q => q !== a && q.owner === a.owner && ['acidhit', 'puddle'].includes(q.k) && q.t < a.t)) return; mart(1, a.x - a.d * 26, a.y, 150, { d: a.d, rot: Math.atan2(a.vy, 640) * a.d }); } },
  acidhit: { long: 0.35, begin(a) { splashAcid(a.x, a.y, 22); if (near(a.x)) AUDIO.playWorld('acid_splash'); }, draw(a) { const u = a.t / 0.35; mart(2, a.x, a.y + 10, 70 + 90 * easeOutCubic(u), { a: 1 - u }); } },
  puddle: { long: MACE.acid.puddle, begin(a) { splashAcid(a.x, a.y - 6, 16); }, step(a) {
    const n = Math.floor(a.t / 0.5); if (n === a.n) return; a.n = n; preyList().forEach(t => { if (t.onGround === false || (t.kind && t.kind !== 'dragon' && CREATURES[t.kind].flies) || !boxTouch(t, a.x - 74, a.y - 24, a.x + 74, a.y + 12)) return; strike(t, MACE.acid.tick, false, { color: '#a6e22e', kbMult: 0.05, fate: 'slime' }); });
  }, floor(a) { const w = 190 * (0.5 + 0.5 * easeOutCubic(clamp(a.t / 0.2, 0, 1))), g = floorBy(a.x, a.y); mart(3, a.x, a.y - w * 0.06, w, { sy: 0.62, rot: Math.atan(g ? g.slope : 0), a: gone(a.t, MACE.acid.puddle - 0.7, MACE.acid.puddle) }); } },
  // ---- 2 ----
  snap: { long: 0.3, begin(a) { if (near(a.x)) { AUDIO.playGs('leg_break'); AUDIO.playHit('heavy'); shake = Math.max(shake, 12); } spurt([a.x, a.y], a.d, 26, 420); for (let i = 0; i < 9; i++) particles.push({ kind: 'chip', x: a.x, y: a.y, vx: a.d * (80 + Math.random() * 320), vy: -80 - Math.random() * 260, life: 0.6, maxLife: 0.7, size: 2 + Math.random() * 3, color: '#e9dcc0', floor: a.y + 26 }); } },
  // ---- 3: where the beam bites ----
  // ---- 4: out, and back again with whoever is on it ----
  hook: { long: 4, begin(a) { a.way = 0; a.back = false; }, tick(a, dt) {
    const o = a.owner, tip = maceTip(o); if (!a.back) { const s = MACE.hook.out * dt; a.x += a.d * s; a.way += s; if (a.way > MACE.hook.reach || wall(a)) a.back = true; }
    else { const v = a.on && a.on.reel ? null : MACE.hook.back; if (v === null) { a.x = a.on.x - a.d * 8; a.y = lerp(a.y, a.on.y - 100, 0.3); } else { const dx = tip.x - a.x, dy = tip.y - a.y, L = Math.hypot(dx, dy), s = Math.min(L, (v + 300) * dt); if (L < 40 || a.t > 3.4) { a.over = true; a.t = 99; return; } a.x += dx / L * s; a.y += dy / L * s; } }
  }, step(a) {
    if (a.over) return true; if (a.back || a.on) return;
    const x = a.x - a.d * 40; smite(x, a.y - 20, a.x + a.d * 40, a.y + 20, a.got, MACE.hook.dmg, false, () => ({ color: '#c92a2a', kbMult: 0.1, fate: 'hook' }), () => a.got.length > 0); if (a.got.length) { a.on = a.got[0]; a.back = true; castArt({ k: 'caught', x: a.x, y: a.y, d: a.d, id: artId(a.on) }); }
  }, draw(a) { const t = maceTip(a.owner), L = 150, rx = a.x - a.d * L * 0.40; ropeLine(t.x, t.y, rx, a.y, a.back ? 2 : 16 * (1 - clamp(a.way / 500, 0, 1))); mart(6, a.x, a.y, L * 1.06, { d: a.d }); } },
  caught: { long: 0.2, begin(a) { const h = arts.find(q => q.k === 'hook' && q.owner === a.owner && !q.over); if (h) { h.back = true; h.on = h.on || bodyById(a.id); } if (near(a.x)) { AUDIO.playGs('harpoon_hit'); shake = Math.max(shake, 8); } spurt([a.x, a.y], a.d, 12, 260); } },
  // ---- 6: the ground heaves, wave after wave, away from him on both sides ----
  shift: { long: 1.5, begin(a) {
    a.segs = [{ x: a.x, y: a.y, at: 0, d: a.d }]; for (const d of [1, -1]) { let y = a.y; for (let i = 1; i <= MACE.shift.side; i++) { const x = a.x + d * i * MACE.shift.gap, g = floorBy(x, y, 60, 60); if (!g || inRock(x, y - 40)) break; y = g.y; a.segs.push({ x, y, at: i * 0.085, slope: g.slope, d }); } }
    if (near(a.x)) { AUDIO.playGs('slam', 0.94); AUDIO.playGs('rumble', 1.1); shake = Math.max(shake, 20); kickCamera(0, 11, 0.013); }
  }, step(a) { a.segs.forEach(q => { if (a.t >= q.at && a.t < q.at + 0.22) smite(q.x - 72, q.y - 60, q.x + 72, q.y + 12, a.got, MACE.shift.dmg, true, () => ({ color: '#d4a373', kbMult: 0.2, fate: 'quake' }), t => t.onGround === false); }); },
  tick(a) { a.segs.forEach(q => { if (!q.on && a.t >= q.at) { q.on = 1; spawnDust(q.x, q.y, q.d, 4, 1.5); stonesFly(q.x, q.y, 5, 300); if (near(a.x)) shake = Math.max(shake, 13); } }); },
  draw(a) { a.segs.forEach((q, i) => { const t = a.t - q.at; if (t <= 0 || t >= 0.95) return; const up = Math.sin(clamp(t / 0.24, 0, 1) * Math.PI / 2) * (1 - smoothstep((t - 0.55) / 0.4)), w = [250, 215, 235, 200, 225][i % 5]; ctx.save(); ctx.beginPath(); ctx.rect(q.x - w, q.y - w, w * 2, w + 9); ctx.clip(); mart(8, q.x, q.y - w * 0.36 + (1 - up) * w * 0.55, w, { d: q.d, rot: Math.atan(q.slope || 0) * q.d, a: gone(t, 0.8, 0.95) }); ctx.restore(); }); } },
  // ---- 7: rolls by itself on every screen. a.way: how far; bigger all the time ----
  boulder: { long: 6, begin(a) { Object.assign(a, { r: MACE.boulder.r0, vy: 0, way: 0, turn: 0, over: false }); spawnDust(a.x, a.y, a.d, 8, 1.4); if (near(a.x)) { AUDIO.playGs('slam', 1.2); AUDIO.playGs('rumble', 1.2); } }, tick(a, dt) {
    if (a.over) return; const M = MACE.boulder, n = Math.max(1, Math.ceil(M.speed * dt / 12)), h = dt / n;
    for (let i = 0; i < n && !a.over; i++) {
      const y0 = a.y; a.x += a.d * M.speed * h; a.way += M.speed * h; a.turn += a.d * M.speed * h / a.r; const g = groundUnder0(a.x, y0 - 46);
      if (g && a.vy >= 0 && a.y + a.vy * h >= g.y - 26) { a.y = g.y; a.vy = 0; } else { a.vy += 1500 * h; a.y += a.vy * h; if (g && a.y > g.y) { a.y = g.y; a.vy = 0; if (near(a.x)) shake = Math.max(shake, 12); } }
      a.r = lerp(M.r0, M.r1, smoothstep(a.way / M.grow)); if (inRock(a.x + a.d * a.r * 0.8, a.y - a.r) || wall({ x: a.x + a.d * a.r * 0.8, y: a.y - a.r }) || a.way > M.reach || a.vy > 1100) a.over = true;
    }
    if (near(a.x)) shake = Math.max(shake, 2 + a.r * 0.045); if (Math.random() < 0.7) spawnDust(a.x - a.d * a.r * 0.5, a.y, -a.d, 1, 1 + a.r / 90); if (Math.random() < 0.35) stonesFly(a.x + a.d * a.r * 0.7, a.y, 2, 180);
    if (a.over) { stonesFly(a.x, a.y - a.r * 0.6, 34, 620); spawnDust(a.x, a.y, 1, 12, 2); spawnDust(a.x, a.y, -1, 12, 2); if (near(a.x)) { AUDIO.playGs('boom', 0.9); shake = Math.max(shake, 20); kickCamera(a.d * 7, 6, 0.012); } if (!a.mine) a.t = 99; }
  }, step(a) {
    const M = MACE.boulder; if (a.over) { smite(a.x - a.r - 70, a.y - a.r * 2 - 30, a.x + a.r + 70, a.y + 12, [], M.end, true, t => ({ color: '#d4a373', kbUp: canToss(t) ? 300 : 0, vx: a.d * 420 }), t => Boolean(t.rolled)); castArt({ k: 'rubble', x: a.x, y: a.y, s: a.r / 100 }); return true; }
    smite(a.x - a.r * 0.9, a.y - a.r * 1.9, a.x + a.r * 0.9, a.y + 6, a.got, Math.round(M.dmg + M.more * smoothstep(a.way / M.grow)), true, t => { if (isBossBody(t) || t.title) a.over = true; return canToss(t) ? { color: '#d4a373', kbMult: 0, fate: 'roll' } : { color: '#d4a373', vx: a.d * 480 }; }, t => Boolean(t.rolled));
    if (a.over) { stonesFly(a.x, a.y - a.r, 30, 600); if (near(a.x)) { AUDIO.playGs('boom', 0.9); shake = Math.max(shake, 20); } castArt({ k: 'rubble', x: a.x, y: a.y, s: a.r / 100 }); return true; }
  }, draw(a) {
    if (a.over) return; const q = smoothstep((a.way - 180) / 420), y = a.y - a.r + 3; if (q < 1) mart(9, a.x, y, a.r * 2 / 0.56, { rot: a.turn }); if (q > 0) mart(10, a.x, y, a.r * 2 / 0.80, { rot: a.turn, a: q });
  } },
  rubble: { long: 2.4, begin(a) { const b = arts.find(q => q.k === 'boulder' && q.owner === a.owner && !q.mine); if (b) { b.over = true; b.t = 99; } }, floor(a) { const w = 250 * clamp(a.s, 0.5, 1.2); mart(15, a.x, a.y - w * 0.29, w, { a: gone(a.t, 1.5, 2.4) }); } },
  // ---- 9: everything he has drunk, at once ----
  gore: { long: 1.25, begin(a) { for (const d of [1, -1]) spawnBloodBurst(a.x, a.y - 50, d, mobileGfx ? 45 : 110); spurt([a.x, a.y - 30], 1, 40, 900); spurt([a.x, a.y - 30], -1, 40, 900); if (near(a.x)) { AUDIO.playGs('blood_smash'); AUDIO.playGs('slam', 0.86); shake = Math.max(shake, 28); kickCamera(0, 14, 0.018); } groundStrike(a.x, a.y, a.d, 1.8); for (let i = 0; i < 9; i++) bloodDecals.push({ drop: true, x: a.x + (Math.random() - 0.5) * 520, y: a.y + (Math.random() - 0.5) * 8, w: 40 + Math.random() * 110, h: 10 + Math.random() * 12, life: 8, maxLife: 8, grow: 0.2 }); },
  draw(a) { const u = a.t / 1.25, up = easeOutCubic(clamp(u / 0.22, 0, 1)), w = 640 * (0.55 + 0.45 * up), sink = smoothstep((u - 0.35) / 0.65) * 170; ctx.save(); ctx.beginPath(); ctx.rect(a.x - 420, a.y - 700, 840, 712); ctx.clip(); mart(13, a.x, a.y - w * 0.40 + sink, w, { a: gone(u, 0.6, 1) }); mart(13, a.x + a.d * 40, a.y - w * 0.34 + sink * 1.2, w * 0.8, { d: -1, a: gone(u, 0.4, 0.9) }); ctx.restore(); } },
  // ---- 11: something of theirs on its way back. s 1: acid, 2: a rock ----
  returned: { long: 2.2, begin(a) { a.on = bodyById(a.id); }, tick(a, dt) {
    const q = a.on && a.on.hp > 0 ? a.on : null, b = q && hurtboxes(q)[0], tx = b ? (b.a[0] + b.b[0]) / 2 : a.x + a.d * 500, ty = b ? (b.a[1] + b.b[1]) / 2 : a.y, L = Math.hypot(tx - a.x, ty - a.y) || 1; a.vx = (tx - a.x) / L * 820; a.vy = (ty - a.y) / L * 820; a.x += a.vx * dt; a.y += a.vy * dt; if (Math.random() < 0.6) embers(a.x, a.y, a.s > 1.5 ? '#dfe7ee' : '#a6e22e', 1, 20, 40);
  }, step(a) { if (smite(a.x - 30, a.y - 30, a.x + 30, a.y + 30, a.got, MACE.mirror.dmg, true, () => ({ color: a.s > 1.5 ? '#d4a373' : '#a6e22e', vx: Math.sign(a.vx) * 300, fate: a.s > 1.5 ? '' : 'slime' }), () => a.got.length > 0)) { if (a.s < 1.5) castArt({ k: 'acidhit', x: a.x, y: a.y }); else stonesFly(a.x, a.y, 14, 360); return true; } return inRock(a.x, a.y); },
  draw(a) { if (a.s > 1.5) mart(9, a.x, a.y, 130, { rot: a.t * 9 }); else mart(1, a.x, a.y, 120, { rot: Math.atan2(a.vy, a.vx) }); } },
  // ---- 12: stands there like rock until its time is up, or somebody knocks it over ----
  column: { long: MACE.pillar.long + 0.5, /* hurt: 1 when struck, dies away: it shudders */ begin(a) { spawnDust(a.x, a.y, 1, 12, 2); spawnDust(a.x, a.y, -1, 12, 2); stonesFly(a.x, a.y, 22, 520); if (near(a.x)) { AUDIO.playGs('pillar_rise'); shake = Math.max(shake, 18); kickCamera(0, 9, 0.012); } }, tick(a, dt) { if (a.hurt > 0) a.hurt = Math.max(0, a.hurt - dt * 4); if (a.t >= MACE.pillar.long && !a.fell && !a.tipped) { a.fell = true; a.gone = true; stonesFly(a.x, a.y - 120, 40, 420); spawnDust(a.x, a.y, 1, 12, 2.2); spawnDust(a.x, a.y, -1, 12, 2.2); if (near(a.x)) AUDIO.playGs('rumble', 1.2); } }, step(a) {
    if (a.t < 0.34) smite(a.x - 74, a.y - MACE.pillar.h * columnUp(a), a.x + 74, a.y + 10, a.got, MACE.pillar.dmg, true, t => ({ color: '#d4a373', kbUp: canToss(t) ? 620 : 0, ...away(a.x, 320)(t) }));
  }, floor(a) { /* behind the player, so he is seen striking it */ if (a.tipped || a.fell) return; const w = 340, up = columnUp(a), jig = a.t < 0.34 ? Math.sin(a.t * 90) * 3 : a.hurt > 0 ? Math.sin(a.t * 95) * 9 * a.hurt * (a.hurtS || 1) : 0; ctx.save(); ctx.beginPath(); ctx.rect(a.x - w, a.y - w * 1.2, w * 2, w * 1.2 + 10); ctx.clip(); mart(14, a.x + jig, a.y - w * 0.445 + (1 - up) * w * 0.92, w); if (a.knocks > 0) drawCracks(a, jig); ctx.restore(); } },
  // A blow on it: slabs and stones burst out of the side that was struck. Made on every screen by columnBlows(), never sent. d: which way they fly, s: how hard
  rockhit: { long: 0.55, begin(a) {
    const n = Math.round((mobileGfx ? 9 : 18) * a.s); for (let i = 0; i < n; i++) particles.push({ kind: 'chip', x: a.x, y: a.y + (Math.random() - 0.5) * 50 * a.s, vx: a.d * (60 + Math.random() * 480) * a.s, vy: -60 - Math.random() * 400 * a.s, life: 0.6 + Math.random() * 0.7, maxLife: 1.3, size: 3 + Math.random() * 8 * a.s, color: ['#3b3128', '#6a5946', '#8d7a62', '#a8957a'][i % 4], floor: a.floor });
    for (let i = 0; i < 5; i++) particles.push({ kind: 'dust', x: a.x, y: a.y + (Math.random() - 0.5) * 40, vx: a.d * (80 + Math.random() * 260) * a.s, vy: (Math.random() - 0.6) * 160, life: 0.5 + Math.random() * 0.4, maxLife: 0.9, size: (14 + Math.random() * 16) * a.s, color: '#8d7a62', floor: 1e9 });
    spawnSparks(a.x, a.y, a.d, -0.4, Math.round(7 * a.s), '#ffd9a0'); if (near(a.x)) { AUDIO.playGs('ground_stab', 1.15 - 0.2 * a.s); if (a.s > 1) AUDIO.playGs('boom', 1.1); shake = Math.max(shake, 7 * a.s); }
  }, floor(a) { /* the slabs behind whoever struck it, the loose stones in front */ const u = a.t / 0.55, w = (120 + 90 * easeOutCubic(clamp(u * 2.4, 0, 1))) * a.s; ctx.save(); ctx.translate(a.x, a.y); for (const [r, k] of [[0.95, 1], [0.15, 0.8], [1.75, 0.8]]) { ctx.save(); ctx.rotate(a.d * r); mart(8, 0, -w * k * 0.34, w * k, { d: a.d, a: gone(u, 0.3, 1) }); ctx.restore(); } ctx.restore(); } },
  topple: { long: 2.6, begin(a) { const c = arts.find(q => standing(q) && Math.abs(q.x - a.x) < 12); if (c) { c.tipped = true; breakColumn(c); } rockBurst(a.x - a.d * 14, a.y - 122, -a.d, 1.5, a.y); if (near(a.x)) { AUDIO.playGs('pillar_fall'); shake = Math.max(shake, 10); } stonesFly(a.x, a.y - 100, 14, 300); }, tick(a) {
    if (a.t >= 0.62 && !a.down) { a.down = true; const x = a.x + a.d * 170, g = floorBy(x, a.y) || a; spawnDust(x, g.y, 1, 14, 2.4); spawnDust(x, g.y, -1, 14, 2.4); stonesFly(x, g.y, 40, 560); groundStrike(x, g.y, a.d, 1.8); if (near(a.x)) { AUDIO.playGs('boom', 0.85); AUDIO.playGs('slam', 0.9); shake = Math.max(shake, 26); kickCamera(0, 13, 0.016); } }
      if (a.s > 1.5 && a.t >= 0.56 && !a.fellOn) { a.fellOn = true; const x = a.x + a.d * (MACE.pillar.h + 40); eachHero(() => { if (touchesPlayer(Math.min(a.x, x), a.y - 150, Math.max(a.x, x), a.y + 14)) creatureStrikes(null, a.x - a.d * 30, 26, true, true); }); } // s 2: an enemy knocked it over: it falls on you. Every game judges its own player
  }, step(a) { if (a.s < 1.5 && a.t >= 0.56 && !a.hit) { a.hit = true; smite(a.x + a.d * 10, a.y - 150, a.x + a.d * (MACE.pillar.h + 40), a.y + 14, a.got, MACE.pillar.fall, true, t => { if (!isBossBody(t) && !t.title) t.dazeRest = 0; return { color: '#d4a373', kbMult: 0.2, fate: 'daze' }; }); } },
  floor(a) {
    const w = 340, u = clamp(a.t / 0.62, 0, 1), r = a.d * (u * u * u) * Math.PI / 2; if (a.t < 0.70) { ctx.save(); ctx.beginPath(); ctx.rect(a.x - 700, a.y - 700, 1400, 710); ctx.clip(); ctx.translate(a.x + a.d * MACE.pillar.half * 0.8 * u, a.y); ctx.rotate(r); mart(14, -a.d * MACE.pillar.half * 0.8 * u, -w * 0.445, w); ctx.restore(); }
    if (a.t < 0.62) return; const f = gone(a.t, 1.9, 2.6); for (const [d, k] of [[95, 0.8], [215, 1]]) { const x = a.x + a.d * d, g = floorBy(x, a.y) || a; mart(15, x, g.y - 210 * k * 0.29, 210 * k, { d: d > 100 ? 1 : -1, a: f }); } } },
  // ---- 13: one at a time; whoever rolls through it is rid of it (user's rules): it flies on and goes out ----
  skull: { long: MACE.skull.life, begin(a) { a.n = Math.round(a.s); a.vx = a.d * (60 + a.n * 40); a.vy = -170 + a.n * 40; if (near(a.x)) AUDIO.playGs('skull'); embers(a.x, a.y, '#ff9a3c', 10, 40, 120); }, tick(a, dt) {
    const wait = 0.45 + a.n * 0.22, foes = a.mine ? preyList() : hostileTo(a.owner), q = a.t > wait && !a.lost ? foes.filter(t => Math.hypot(t.x - a.x, (t.y - 90 - a.y) * 1.3) < 900).sort((p, r) => Math.abs(p.x - a.x) - Math.abs(r.x - a.x))[0] : null;
    if (!a.lost && a.t > 0.3 && foes.some(e => (e.state === 'roll' || slipping(e)) && Math.abs(e.x - a.x) < 62 && Math.abs(e.y - 80 - a.y) < 90)) { a.lost = true; a.t = Math.max(a.t, MACE.skull.life - 0.9); a.vx = (Math.sign(a.vx) || a.d) * 430; }
    if (a.lost) { a.x += a.vx * dt; a.y += a.vy * 0.3 * dt; if (Math.random() < 0.6) embers(a.x - a.d * 14, a.y - 10, '#ff8a2a', 1, 26, 90); return; }
    let tx, ty, v; if (q) { const b = hurtboxes(q)[0]; tx = (b.a[0] + b.b[0]) / 2; ty = (b.a[1] + b.b[1]) / 2; v = 430; } else { const o = a.owner; tx = o.x + o.facing * (70 + 60 * a.n) + Math.sin(a.t * 2 + a.n * 2) * 20; ty = o.y - 190 - (a.n % 2) * 45 + Math.sin(a.t * 3 + a.n) * 14; v = 260; }
    const dx = tx - a.x, dy = ty - a.y, L = Math.hypot(dx, dy) || 1, k = 1 - Math.exp(-(q ? 4.5 : 3) * dt), s = q ? v : Math.min(v, L * 3); a.vx = lerp(a.vx, dx / L * s, k); a.vy = lerp(a.vy, dy / L * s, k); a.x += a.vx * dt; a.y += a.vy * dt + Math.sin(a.t * 9 + a.n) * 0.5; if (q || Math.abs(a.vx) > 40) a.d = a.vx < 0 ? -1 : 1; if (Math.random() < 0.6) embers(a.x - a.d * 14, a.y - 10, '#ff8a2a', 1, 26, 90);
  }, step(a) {
    if (a.lost && a.t < MACE.skull.life - 0.1 && !inRock(a.x, a.y)) return false; const rolls = t => dodging(t) || t.state === 'roll';
    let hit = a.t > MACE.skull.life - 0.1 || (a.t > 0.6 && inRock(a.x, a.y)); if (!hit && a.t > 0.3) hit = preyList().some(t => !rolls(t) && boxTouch(t, a.x - 20, a.y - 22, a.x + 20, a.y + 22)); if (!hit) return false;
    const R = MACE.skull.r; castArt({ k: 'skullburst', x: a.x, y: a.y, d: a.d }); smite(a.x - R, a.y - R, a.x + R, a.y + R, a.got, MACE.skull.dmg, true, t => ({ color: '#ff7a1a', ...away(a.x, 260)(t) }), rolls); a.got.forEach(t => { if (t.hp > 0) strike(t, 3, false, { dot: true, color: FIRE_RED }); }); return true;
  }, draw(a) { const w = 92; flameTuft(a.x - a.d * 6, a.y + 6, 1, a.t + a.n * 3, -a.vx * 0.0016); mart(17, a.x, a.y, w, { d: a.d, rot: clamp(a.vy / 900, -0.4, 0.4) * a.d }); lightMote2(a.x, a.y, 70, 0.5 + 0.15 * Math.sin(a.t * 19)); } },
  skullburst: { long: 0.6, begin(a) { const g = arts.filter(q => q.k === 'skull' && q.owner === a.owner && !q.mine).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0]; if (g) g.t = 99; embers(a.x, a.y, '#ff9a3c', 26, 60, 320); if (near(a.x)) { AUDIO.playGs('boom', 1.25); shake = Math.max(shake, 11); }
    if (artInSight(a.x)) { const B = setBlaze(a.x, a.y + 60); B.hot = 0.8; for (let i = 0; i < 14; i++) { const q = Math.random() * 7, v = 200 + Math.random() * 420; jet(B, a.x, a.y, Math.cos(q) * v, Math.sin(q) * v - 60, 9 + Math.random() * 12, 0.14 + Math.random() * 0.24); } } }, draw(a) { const u = a.t / 0.6, w = 100 + 130 * easeOutCubic(u); mart(18, a.x, a.y, w, { d: a.d, a: gone(u, 0.15, 0.7) }); lightMote2(a.x, a.y, 190 * (1 - u), 1 - u); } },
  // ---- 10: comes, or goes ----
  whelpin: { long: 0.6, begin(a) { embers(a.x, a.y, '#ff8a3c', 30, 110, 260); for (let i = 0; i < 8; i++) particles.push({ kind: 'dust', x: a.x, y: a.y, vx: (Math.random() - 0.5) * 420, vy: (Math.random() - 0.5) * 300, life: 0.6, maxLife: 0.7, size: 16 + Math.random() * 16, color: '#555', floor: 1e9 }); if (near(a.x)) AUDIO.playUnique('q9'); }, draw(a) { const u = a.t / 0.6; lightMote2(a.x, a.y, 40 + 170 * easeOutCubic(u), 1 - u); } }
});
const groundUnder0 = (x, y) => (gameMode === 'story' ? groundUnder(x, y) : { y: groundY, slope: 0 }), hostileTo = o => duel() ? heroBodies().filter(b => b !== o) : bout.on ? brawlFoesOf(o) : (o && o.role === 'foe') || o === pvp.remote ? [player] : gameMode === 'story' ? roomEnemies.filter(e => e.hp > 0) : [enemy];

// The end of the mace in the world, wherever the arm is just now
function maceTip(ch) {
  const S = ch.rig && ch.rig.segs, g = S && S.length ? S[S.length - 1] : null; if (g && Math.abs(g.tx - ch.x) < 420) { ch.tipWas = { x: g.tx - ch.x, y: g.ty - ch.y, f: ch.facing }; return { x: g.tx, y: g.ty }; }
  const w = ch.tipWas && ch.tipWas.f === ch.facing ? ch.tipWas : { x: ch.facing * 170, y: -118 }; return { x: ch.x + w.x, y: ch.y + w.y };
}
// The beam: a thin line at head height, over anybody who crouches (user's rule). A crouching body ends at 152, a standing one at 184
const BEAM = { y: 168, half: 7 }, beamY = ch => ch.y - BEAM.y;
// How far a stream gets before rock, a wall or a pillar stops it
function sprayRoom(ch, m, reach) { const f = ch.facing; for (let d = 0; d <= reach; d += 20) { const x = m.x + f * d; if (wall({ x, y: m.y }) || (gameMode === 'story' && wallBetween({ x: ch.x, y: m.y + 60 }, { x, y: m.y + 60 }))) return Math.max(0, d - 14); } return reach; }
const SPRAY = { ma_beam: 0.36, ma_flame: 0.32, ma_frost: 0.32 }, spraying = ch => SPRAY[ch.state] > 0 && ch.stateTime > SPRAY[ch.state];
const domed = ch => Boolean(ch) && ch.state === 'ma_dome' && ch.stateTime > 0.08, mirrored = ch => onHim(ch, 'mirror');
const maceSize = ch => { const g = ch && ch.buffs && ch.buffs.grow; if (!(g > 0)) return 1; return lerp(1, MACE.grow.size, easeOutCubic(clamp(Math.min((MACE.grow.long - g) / 0.5, g / 0.45), 0, 1))); };
const bloodFill = ch => clamp(((ch.buffs && ch.buffs.blood || 0) - 1) / 10, 0, 1), bloodReady = ch => ch.buffs.blood >= 10.99 && ch.gear.sword === 54;

// =========================================================================
// THE MOVES
// =========================================================================
function maceArt() { // Q with a mace in hand
  const id = player.gear.sword, A = ART_LIST[id]; if (!A || player.state === 'death' || !player.onGround || !STANDING.includes(player.state)) return;
  if (bloodReady(player)) { goreSmash(); return; }
  const wait = (player.artRest && player.artRest[id]) || 0, on = { 50: onHim(player, 'grow'), 54: onHim(player, 'blood'), 55: Boolean(player.pet && player.pet.hp > 0), 58: arts.some(q => q.k === 'skull' && q.mine && q.owner === player), 56: mirrored(player) }[id];
  if (wait > 0 || on) { showWorldToast(wait > 0 ? `${A.name.replace(/ \(.*/, '').toUpperCase()}: ${Math.ceil(wait)}s` : id === 54 ? `BLOOD ${Math.round(bloodFill(player) * 100)}%` : 'ALREADY ACTIVE', 900); return; }
  if (!payArt(id)) return; player.sprayAt = 0; beginMove2(A.go, true); player.artHits = []; if (id === 55) AUDIO.loadWyrm();
}
function goreSmash() { beginMove2('ma_gore', true); player.artHits = []; castSkillSound(9); }
// From artStep(): one frame of a mace's move
function maceStep(dt, st, t, once, drive, moveDir) {
  const f = player.facing, a = ANIMS[st], u = t / a.dur, hits = player.artHits || (player.artHits = []); let driven = false; const run = (v, stop) => { driven = true; drive(v, stop); };
  const held = Boolean(keys.KeyQ) && !isModalBlockingInput(), drain = (n, stamina = 4) => drainArt(n, stamina, dt), front = (d, y = player.y) => { const x = player.x + f * d, g = floorBy(x, y, 70, 120); return { x, y: g && !inRock(x, g.y - 40) ? g.y : y }; };
  if (st === 'ma_acid') {
    if (u > 0.20 && u < 0.42) run(240, 110); if (once('throw', a.dur * 0.40)) castArt({ k: 'slime', x: player.x + f * 120, y: player.y - 118 });
    if (u > 0.36 && u < 0.52) smite(player.x + f * 10, player.y - 170, player.x + f * 175, player.y - 40, hits, MACE.acid.dmg, true, () => ({ color: '#a6e22e', kbMult: 0.5, fate: 'slime' }));
  } else if (st === 'ma_break') {
    if (u > 0.16 && u < 0.44) run(330, 96);
    if (u > 0.36 && u < 0.52) { const n = hits.length; smite(player.x + f * 10, player.y - 96, player.x + f * 185, player.y - 4, hits, MACE.leg.dmg, true, () => ({ kbMult: 0.4, fate: 'cripple' })); if (hits.length > n) { const e = hits[n]; castArt({ k: 'snap', x: e.kind === 'dragon' ? player.x + f * 150 : e.x, y: player.y - 30 }); hitstop = Math.max(hitstop, 0.14); } }
  } else if (st === 'ma_beam' || st === 'ma_flame' || st === 'ma_frost') {
    const M = MACE[st.slice(3)]; if (moveDir) player.facing = moveDir;
    if (t > SPRAY[st]) {
      drain(M.drain); shake = Math.max(shake, st === 'ma_beam' ? 3 : 2); if (once('blast', SPRAY[st])) { shake = Math.max(shake, 8); kickCamera(-f * 6, 0, 0.008); }
      if (t >= (player.sprayAt || 0)) {
        player.sprayAt = t + M.every; const m = maceTip(player), room = sprayRoom(player, m, M.reach), tall = st === 'ma_beam' ? BEAM.half : 92; /* fire and ice spread upwards, so a bat overhead is caught too */ const n = Math.round(t / M.every), gust = n % 5 === 0;
        if (room > 10) { const y = st === 'ma_beam' ? beamY(player) : m.y; smite(player.x + f * 40, y - tall, m.x + f * room, y + (st === 'ma_beam' ? tall : 96), [], M.dmg, false, () => ({ bolt: 'ray', ...(st === 'ma_beam' ? (gust ? { color: '#ffe9a0', kbMult: 1.1 } : { dot: true, color: '#ffe066' }) : st === 'ma_flame' ? (gust ? { color: FIRE_RED, vx: f * 260 } : { dot: true, color: FIRE_RED }) : { dot: true, color: '#bfeaff', fate: 'frost' }) })); }
      }
    }
    if ((t > SPRAY[st] + 0.25 && !held) || artSpent()) { neutral(); return; }
  } else if (st === 'ma_hook') {
    if (once('shoot', 0.29)) { castArt({ k: 'hook', x: player.x + f * 190, y: player.y - 114 }); player.vx = -f * 120; shake = Math.max(shake, 5); }
    const h = arts.find(q => q.k === 'hook' && q.mine && q.owner === player); if (t > 0.34 && (!h || h.back)) { beginMove2('ma_haul', true); player.artHits = []; return; }
  } else if (st === 'ma_haul') { if (u > 0.9 && arts.some(q => q.k === 'hook' && q.mine && q.owner === player) && t < 1.4) player.stateTime = a.dur * 0.72; if (Math.random() < 0.25) spawnDust(player.x - f * 30, player.y, -f, 1, 0.8); }
  else if (st === 'ma_grow') { if (once('up', a.dur * 0.40)) { player.buffs.grow = MACE.grow.long; castParticles(player.x + f * 10, player.y - 230, '#ffd98a', 30, 260); shake = Math.max(shake, 9); kickCamera(0, -6, 0.01); AUDIO.playAttack('charged'); } }
  else if (st === 'ma_shift' || st === 'ma_pillar') {
    if (u > 0.36 && u < 0.52) run(160); if (u > 0.46 && u < 0.62) smite(player.x + f * 10, player.y - 170, player.x + f * 170, player.y + 10, hits, 16, true, () => ({ kbMult: 0.2 }));
    if (once('split', a.dur * a.ground)) {
      if (st === 'ma_shift') { const p = front(100); groundSmash(p.x, p.y, f, 220, true); castArt({ k: 'shift', x: p.x, y: p.y }); }
      else { // under whoever is nearest in front of him, never so close that it shuts him in
        const q = inFront(520, -70), p = front(q && q.kind !== 'dragon' ? clamp((q.x - player.x) * f, 150, 520) : 230), mine = arts.filter(c => standing(c) && c.owner === player); if (mine.length >= 3) breakColumn(mine[0]); shake = Math.max(shake, 12); if (!inRock(p.x, p.y - 60)) castArt({ k: 'column', x: p.x, y: p.y });
      }
    }
  } else if (st === 'ma_roll') { if (u > 0.2 && u < 0.4) run(140); if (once('roll', a.dur * 0.40)) { const p = front(118); castArt({ k: 'boulder', x: p.x, y: p.y }); player.vx = -f * 90; } }
  else if (st === 'ma_dome') {
    if (moveDir) player.facing = moveDir; drain(5, BLOCK_COST.hold); if ((t > 0.2 && !held) || artSpent()) { if (artSpent()) { embers(player.x, player.y - 90, '#ffe9a0', 26, 220, 240); AUDIO.playUnique('q8'); } neutral(); return; }
  } else if (st === 'ma_blood') { if (once('up', a.dur * 0.40)) { player.buffs.blood = 1; castSkillSound(9); castParticles(player.x + f * 10, player.y - 220, '#d01822', 30, 240); } }
  else if (st === 'ma_gore') {
    if (u > 0.30 && u < 0.52) run(300, 120); if (once('smash', a.dur * a.ground)) { player.buffs.blood = 0; const p = front(120), R = MACE.blood.r; castArt({ k: 'gore', x: p.x, y: p.y }); smite(p.x - R, p.y - 260, p.x + R, p.y + 14, hits, MACE.blood.dmg, true, q => ({ color: '#d01822', kbUp: canToss(q) ? 520 : 0, ...away(p.x, 520)(q) })); hitstop = Math.max(hitstop, 0.12); }
  } else if (st === 'ma_call') { if (once('call', a.dur * 0.36)) { const x = player.x + f * 90, y = player.y - 150; player.pet = newWhelp(player, inRock(x, y) ? player.x : x, y); castArt({ k: 'whelpin', x: player.pet.x, y }); AUDIO.playVoice('whelp_call'); } }
  else if (st === 'ma_mirror') { if (once('up', a.dur * 0.32)) { player.buffs.mirror = MACE.mirror.long; player.mirrorAt = fxClock; castParticles(player.x + f * 40, player.y - 100, '#e8f2f6', 26, 220); } }
  else if (st === 'ma_skulls') { if (once('call', a.dur * 0.34)) castArt({ k: 'skull', x: player.x + f * 40, y: player.y - 210, s: 0 }); }
  if (!driven && player.onGround) player.vx *= Math.pow(0.001, dt);
  if (t >= a.dur) neutral();
}
// Over goes a pillar, away from whoever struck it. From knockStone()
function tipColumn(c, d, by) {
  castArt({ k: 'topple', x: c.x, y: c.y, d });
  const struck = by.struck || (by.struck = []); preyList().forEach(t => { if ((t.x - c.x) * d > 0) struck.push(t); }); // the swing ends in the stone: whoever stands behind it is left to the stone (asked only now: while it stood, it hid them)
  hitstop = Math.max(hitstop, 0.10); spawnSparks(c.x - d * 50, by.y - 110, -d, -0.4, 14);
}

// ---- For `player`, from updateArts() ----
function maceBuffs(dt) {
  const b = player.buffs, id = player.gear.sword, rest = player.artRest || (player.artRest = {}); ailStep(player, dt);
  if (player.state === 'death' || player.hp <= 0) { b.grow = b.mirror = b.blood = 0; player.reel = player.rolled = null; player.spin = 0; if (player.pet) player.pet = null; return; }
  if (b.grow > 0) { b.grow = Math.max(0, b.grow - dt); if (id !== 50) b.grow = 0; }
  if (b.mirror > 0) { b.mirror = Math.max(0, b.mirror - dt); mirrorStep(); if (!(b.mirror > 0)) rest[56] = ART_LIST[56].rest; } // he may change weapons and keep it
  if (b.blood > 0) { if (id !== 54) b.blood = 0; else drinkBlood(dt); }
  if (domed(player)) holdWard(dt);
  if (player.pet) { if (id !== 55) { castArt({ k: 'whelpin', x: player.pet.x, y: player.pet.y }); player.pet = null; } else whelpStep(player.pet, dt); } // gone when he takes another weapon (user's rule)
}
// A blow on the dome: costs what it would on a shield, and throws back whoever dealt it. From wardFlash()
function domeHit(heavy) { spendGuard(heavy); if (!(fxClock - (player.wardRang || -9) < 0.12)) { player.wardRang = fxClock; AUDIO.playGs('dome_hit', heavy ? 0.9 : 1.05); } kickCamera(-player.facing * 4, 0, 0.006); embers(player.x, player.y - 100, '#ffe9a0', 14, 240, 160); }
function domeThrows(e) { const d = e.x >= player.x ? 1 : -1; if (canToss(e)) toss(e, d * MACE.dome.push, -240, { dmg: 0, by: player }); else { e.vx = d * 380; if (!isBossBody(e) && !e.title) startAction(e, 'hurt_heavy'); } }
function mirrorFlash(x, y) { player.mirrorAt = fxClock; spawnSparks(x, y, Math.sign(x - player.x) || 1, -0.3, 18, '#eef6fa'); if (!(fxClock - (player.mirrorRang || -9) < 0.1)) { player.mirrorRang = fxClock; AUDIO.playAttack('parry_success'); } shake = Math.max(shake, 5); }
const slipping = e => Boolean(e.kind || e.def) && !e.pid && inSlip(e) && slipPhase(e).moving;
const FLYING = new Set(['wave', 'vine', 'lava', 'ice', 'boomerang', 'arrow', 'spear']);
function mirrorStep() {
  const cy = player.y - 95, foeAt = () => { const q = preyList().filter(t => Math.abs(t.x - player.x) < 1500).sort((p, r) => Math.abs(p.x - player.x) - Math.abs(r.x - player.x))[0]; return q ? artId(q) : ''; };
  for (let i = acidShots.length - 1; i >= 0; i--) { const s = acidShots[i]; if (s.turned || Math.hypot(s.x - player.x, s.y - cy) > 135) continue; acidShots.splice(i, 1); mirrorFlash(s.x, s.y); castArt({ k: 'returned', x: s.x, y: s.y, d: Math.sign(-s.vx) || 1, s: 1, id: s.by && findFoe(s.by) && findFoe(s.by).hp > 0 ? s.by : foeAt() }); }
  const w = gameMode === 'story' && theWyrm(); if (w && w.rocks) for (let i = w.rocks.length - 1; i >= 0; i--) { const r = w.rocks[i]; if (r.t < 0 || Math.hypot(r.x - player.x, r.y - cy) > 150) continue; w.rocks.splice(i, 1); mirrorFlash(r.x, r.y); castArt({ k: 'returned', x: r.x, y: r.y, d: 1, s: 2, id: w.id }); }
}
// Everything that flies, the special moves of every weapon included, goes back to whoever sent it (user's rule). From takeRivalBlow(): his game says it reached you, yours sends
// a real one of your own the other way, so it can miss, be blocked or be turned again. `ev.bolt`: the kind of art it was, or 'ray' for a beam, fire or icy breath
const BOLTS = new Set(['blast', 'goldblast', 'spike', 'icicle', 'meteor', 'slime', 'hook', 'boulder', 'skull', 'returned']);
const isFlying = ev => Boolean(ev.bolt || ev.shot || FLYING.has(ev.hitKind));
function sendBack(ev, foe) {
  const d = foe.x >= player.x ? 1 : -1, x = player.x + d * 78, dmg = clamp(Number(ev.dmg) || 10, 0, 90), plain = o => { const f = player.facing; player.facing = d; strike(foe, dmg, Boolean(ev.heavy), { target: foe, special: true, hitKind: 'mirrored', kbMult: 1, ...o }); player.facing = f; };
  if (ev.bolt !== 'ray' || fxClock - (player.mirrorAt || -9) > 0.18) mirrorFlash(player.x + d * 78, player.y - 105);
  if (ev.bolt === 'ray') { plain({ dot: Boolean(ev.dot), color: ev.color, fate: ev.fate === 'frost' ? 'frost' : '', hitKind: 'light1' }); return; }
  if (BOLTS.has(ev.bolt)) {
    const g = arts.filter(q => q.k === ev.bolt && !q.mine && q.owner === foe && q.t < 90).sort((p, q) => Math.abs(p.x - player.x) - Math.abs(q.x - player.x))[0]; if (g) g.t = 99; const s = clamp(Number(ev.bs) || 0, 0, 3);
    if (ev.bolt === 'meteor') { const q = floorBy(foe.x, foe.y, 70, 200) || { y: player.y }; castArt({ k: 'meteor', x: foe.x, y: q.y, d, s: clamp(s, 0.25, 1) }); } else castArt({ k: ev.bolt, x, y: ev.bolt === 'boulder' ? player.y : player.y - 114, d, s, id: artId(foe) }); return;
  }
  const near1 = ghosts.shots.filter(q => (q.kind === ev.hitKind || (ev.shot && isMissile(q))) && !q.stuck).sort((p, q) => Math.abs(p.x - player.x) - Math.abs(q.x - player.x))[0]; if (near1) ghosts.shots.splice(ghosts.shots.indexOf(near1), 1);
  if (!near1 || near1.kind === 'gsword' || near1.kind === 'vine') { plain({}); return; }
  castShot({ kind: near1.kind, x, y: near1.kind === 'wave' ? player.y - 24 : player.y - 112, vx: d * Math.max(420, Math.abs(near1.vx)), vy: near1.kind === 'lava' ? -240 : 0, gravity: near1.gravity, life: near1.kind === 'lava' ? 1.7 : 1.4, maxLife: 1.4, r: near1.r, color: near1.color, dmg, heavy: Boolean(ev.heavy), ...(isMissile(near1) ? { w: near1.w } : {}) });
}
// ---- 9: all the blood in sight runs to the mace ----
const gore = []; // { x, y, vx, vy, w: size, v: worth, to: whose mace }
function drinkBlood(dt) {
  const b = player.buffs, x0 = cameraX - 60, x1 = cameraX + viewW + 60, take = mobileGfx ? 2 : 4;
  if (!bloodReady(player)) {
    for (let n = 0, i = bloodDecals.length - 1; i >= 0 && n < take && gore.length < 140; i--) {
      const d = bloodDecals[i]; if (d.x < x0 || d.x > x1 || Math.abs(d.y - player.y) > 620 || d.maxLife - d.life < 0.25) continue; bloodDecals.splice(i, 1); n++; const k = d.drop && d.w < 40 ? 1 : Math.ceil(d.w / 22);
      for (let q = 0; q < k; q++) gore.push({ x: d.x + (Math.random() - 0.5) * d.w, y: d.y, vx: (Math.random() - 0.5) * 120, vy: -120 - Math.random() * 160, w: 3 + Math.random() * 4, v: d.drop && d.w < 40 ? 0.0018 : 0.005, to: player, t: 0 });
    }
    for (const p of particles) if ((p.kind === 'blood' || p.isBlood) && !p.drunk && p.x > x0 && p.x < x1 && p.maxLife - p.life > 0.12 && gore.length < 140) { p.drunk = true; p.life = 0; gore.push({ x: p.x, y: p.y, vx: p.vx * 0.6, vy: p.vy * 0.6, w: p.size, v: 0.0014, to: player, t: 0 }); }
  } else if (!player.bloodRang) { player.bloodRang = true; chargeFlash(player); castSkillSound(9); showWorldToast('THE MACE IS FULL OF BLOOD. ATTACK!', 1800); }
  if (!bloodReady(player)) player.bloodRang = false; if (b.blood > 1.2 && Math.random() < 0.3) { const m = maceTip(player); embers(m.x, m.y, '#ff2a34', 1, 40, 60); }
}
function goreStep(dt) {
  for (let i = gore.length - 1; i >= 0; i--) {
    const g = gore[i], o = g.to, on = o.buffs && o.buffs.blood > 0 && o.hp > 0; g.t += dt; if (!on || g.t > 3) { gore.splice(i, 1); continue; }
    const m = maceTip(o), dx = m.x - g.x, dy = m.y - g.y, L = Math.hypot(dx, dy) || 1, v = 300 + g.t * 1500, k = 1 - Math.exp(-(3 + g.t * 9) * dt); g.vx = lerp(g.vx, dx / L * v, k); g.vy = lerp(g.vy, dy / L * v, k); g.x += g.vx * dt; g.y += g.vy * dt;
    if (L < 34 + v * dt) { o.buffs.blood = Math.min(11, o.buffs.blood + g.v * 10); gore.splice(i, 1); }
  }
}

// =========================================================================
// THE DRAGONLING: one at a time, fights by himself, can be killed, goes when another weapon is taken in hand (user's rules)
// He lives in his owner's game. Everybody else gets his place, state and health in the state packets (petPacket()) and lets the enemies go after him.
// =========================================================================
const WHELP_STATES = ['fly', 'bite', 'fire', 'dive', 'hurt', 'dead'], WHELP = { w: 232, ground: 0.853 };
const newWhelp = (owner, x, y) => ({ owner, x, y, tx: x, ty: y, vx: 0, vy: 0, facing: owner.facing, state: 'fly', stateTime: 0, hp: MACE.whelp.hp, maxHp: MACE.whelp.hp, onGround: true, rest: 0.8, clock: Math.random() * 9, invuln: 0, girth: 30, buffs: {}, gear: null, isPet: true });
const petUp = c => Boolean(c && c.pet && c.pet.hp > 0 && c.pet.state !== 'dead');
const petBoxes = q => q.minion ? allyBoxes(q) : [{ a: [q.x - q.facing * 40, q.y + 8], b: [q.x + q.facing * 46, q.y - 8], r: 26 }];
const petGo = (q, st) => { q.state = st; q.stateTime = 0; q.did = false; q.n = 0; };
const petSpot = t => { const b = hurtboxes(t), h = b[t.kind === 'dragon' ? 1 : 0]; return { x: (h.a[0] + h.b[0]) / 2, y: (h.a[1] + h.b[1]) / 2 }; };
function petBlow(q, x0, y0, x1, y1, dmg, heavy, o) { let n = 0; const f = player.facing; player.facing = q.facing; preyList().forEach(t => { if (t.skewer || t.rolled || t.reel) return; const at = boxTouch(t, Math.min(x0, x1), y0, Math.max(x0, x1), y1); if (at) { n++; strike(t, dmg, heavy, { spot: at, special: !heavy ? false : true, hitKind: 'light1', ...o }); } }); player.facing = f; return n; }
function whelpStep(q, dt) { // for the owner
  const o = player, M = MACE.whelp; q.stateTime += dt; q.clock += dt; if (q.invuln > 0) q.invuln -= dt; const t = q.stateTime;
  if (q.state === 'dead') { const g = floorBy(q.x, q.y, 60, 900), fl = g ? g.y - 30 : q.y + 9; if (q.y < fl) { q.vy += 1300 * dt; q.y = Math.min(fl, q.y + q.vy * dt); q.x += q.vx * dt; if (q.y >= fl) { spawnDust(q.x, fl + 30, 1, 6, 1.2); AUDIO.playHit('heavy', { dry: true }); shake = Math.max(shake, 5); } } if (t > 3.2) o.pet = null; return; }
  petDanger(q); if (q.state === 'dead' || !o.pet) return;
  if (Math.hypot(q.x - o.x, q.y - o.y) > 1000) { castArt({ k: 'whelpin', x: q.x, y: q.y }); q.x = o.x - o.facing * 70; q.y = o.y - 170; q.vx = q.vy = 0; petGo(q, 'fly'); castArt({ k: 'whelpin', x: q.x, y: q.y }); return; }
  const foe = preyList().filter(e => Math.abs(e.x - o.x) < M.leash + (e.kind === 'dragon' ? 700 : 0) && Math.abs(e.y - o.y) < 340 && !(gameMode === 'story' && wallBetween(o, e)) && (e.awake !== false || Math.abs(e.x - o.x) < 420)).sort((a, b) => Math.abs(a.x - q.x) - Math.abs(b.x - q.x))[0] || null, P = foe && petSpot(foe);
  const steer = (tx, ty, v, k = 5) => { const dx = tx - q.x, dy = ty - q.y, L = Math.hypot(dx, dy) || 1, s = Math.min(v, L * 4), e = 1 - Math.exp(-k * dt); q.vx = lerp(q.vx, dx / L * s, e); q.vy = lerp(q.vy, dy / L * s, e); };
  if (q.state === 'fly') {
    if (foe) {
      q.facing = P.x >= q.x ? 1 : -1; const side = q.x < P.x ? -1 : 1, far = 185 + (foe.girth || 0); steer(P.x + side * far, Math.min(P.y - 34, o.y - 90) + Math.sin(q.clock * 2.3) * 16, 420);
      q.rest -= dt; if (q.rest <= 0 && Math.abs(P.x - q.x) < far + 130 && Math.abs(P.y - q.y) < 200) { const r = Math.random(); petGo(q, r < 0.42 ? 'bite' : r < 0.72 ? 'fire' : 'dive'); q.aim = { x: P.x, y: P.y }; if (q.state === 'fire') AUDIO.playWyrm('fire_charge', 1.9, 0.4); }
    } else { if (Math.abs(q.vx) > 60) q.facing = q.vx > 0 ? 1 : -1; else q.facing = o.facing; steer(o.x - o.facing * 88, o.y - 172 + Math.sin(q.clock * 2) * 14, Math.max(300, Math.hypot(q.x - o.x, q.y - o.y) * 2.4), 4); q.rest = Math.max(q.rest, 0.35); }
  } else if (q.state === 'bite') {
    if (foe && t < 0.40) { q.facing = P.x >= q.x ? 1 : -1; q.aim = P; } if (t < 0.20) steer(q.x - q.facing * 60, q.y - 20, 160, 9); else if (t < 0.46) steer(q.aim.x - q.facing * 78, q.aim.y - 6, 1100, 16); else steer(q.x - q.facing * 120, q.y - 40, 260, 6);
    if (t > 0.34 && !q.did && petBlow(q, q.x, q.y - 46, q.x + q.facing * 112, q.y + 50, M.bite, false, { kbMult: 0.6 })) { q.did = true; AUDIO.playVoice('whelp_bite', 1.08); } if (t > 0.74) { petGo(q, 'fly'); q.rest = 0.7 + Math.random() * 0.6; }
  } else if (q.state === 'fire') {
    if (foe) steer(P.x - q.facing * (190 + (foe.girth || 0)), P.y - 54, 240, 6); else steer(q.x, q.y, 60); if (t > 0.42 && !q.did) { q.did = true; AUDIO.playWyrm('fire_breath', 1.6, 0.4); }
    if (t > 0.42 && t < 1.45 && Math.floor((t - 0.42) / 0.2) >= q.n) { q.n++; petBlow(q, q.x + q.facing * 50, q.y - 40, q.x + q.facing * 280, q.y + 130, M.fire, false, { dot: true, color: FIRE_RED }); } if (t > 1.6) { petGo(q, 'fly'); q.rest = 0.9 + Math.random() * 0.7; }
  } else if (q.state === 'dive') {
    if (foe && t < 0.42) { q.facing = P.x >= q.x ? 1 : -1; q.aim = P; } if (t < 0.42) steer(q.aim.x - q.facing * 170, q.aim.y - 190, 640, 8); else if (t < 0.86) { const dx = q.aim.x - q.x, dy = q.aim.y + 10 - q.y, L = Math.hypot(dx, dy) || 1; if (!q.did && L > 26) { q.vx = dx / L * 980; q.vy = dy / L * 980; } } else steer(q.x + q.facing * 90, q.y - 130, 420, 6);
    if (t > 0.44 && !q.did && petBlow(q, q.x - 50, q.y - 44, q.x + q.facing * 90, q.y + 56, M.dive, true, { kbMult: 1.2 })) { q.did = true; q.vx *= 0.2; q.vy = -240; shake = Math.max(shake, 7); AUDIO.playWyrm('claw_slam', 1.6, 0.5); } if (t > 1.1) { petGo(q, 'fly'); q.rest = 1.0 + Math.random() * 0.7; }
  } else if (q.state === 'hurt') { q.vx *= Math.pow(0.02, dt); q.vy *= Math.pow(0.02, dt); if (t > 0.34) petGo(q, 'fly'); }
  const nx = q.x + q.vx * dt, ny = q.y + q.vy * dt, shut = (x, y) => inRock(x, y) || (gameMode === 'story' && wallBetween({ x: q.x, y: q.y + 60 }, { x, y: y + 60 })); if (!shut(nx, q.y)) q.x = clamp(nx, 40, getActiveWorldW() - 40); else q.vx = 0; if (!shut(q.x, ny)) q.y = ny; else q.vy = 0; // rock and walls stop him too
  const g = floorBy(q.x, q.y, 90, 260); if (g && q.y > g.y - 52) { q.y = g.y - 52; q.vy = Math.min(0, q.vy); }
}
function hurtPet(q, dmg, dir) {
  if (q.minion) { allyHurt(q, dmg, dir); return; } // js/bow-arts.js
  if (q.invuln > 0 || q.hp <= 0) return; q.hp = Math.max(0, q.hp - (coopHard() ? Math.round(dmg * HARD.blow) : dmg)); q.invuln = 0.45; AUDIO.playHit('light1'); spurt([q.x, q.y], dir, 10, 260); shake = Math.max(shake, 3);
  if (q.hp <= 0) { petGo(q, 'dead'); q.vx = dir * 150; q.vy = -160; AUDIO.playVoice('whelp_death', 1.08); showWorldToast('YOUR DRAGONLING HAS FALLEN', 1600); } else { AUDIO.playVoice('whelp_hurt', 1.08); petGo(q, 'hurt'); q.vx = dir * 300; q.vy = -60; }
}
// Whose swing reaches him just now. Like every blow, judged in the game he belongs to
function petDanger(q) {
  if (q.invuln > 0) return; const box = [q.x - 48, q.y - 34, q.x + 48, q.y + 36];
  if (pvpOn() || ((gameMode === 'story' || bout.on || duel()) && rivalsHere().length)) for (const r of pvpOn() ? [pvp.remote] : rivalsHere()) if (r.hp > 0 && SWING_STATES.has(r.state) && r.rig && r.rig.active && r.petHit !== r.state + r.facing + Math.floor(r.stateTime * 1.2) && bladeTouch(r, q)) { r.petHit = r.state + r.facing + Math.floor(r.stateTime * 1.2); hurtPet(q, 22, r.facing); return; }
  if (gameMode === 'story' && !invading()) for (const e of [...roomEnemies, dungeonBoss]) {
    if (!e || e.hp <= 0 || Boolean(e.deep) !== inPassage(q.owner) || isStunned(e)) continue;
    if (e.kind === 'dragon') { const m = e.awake && ['claw', 'bite', 'breath', 'quake'].includes(e.state) && e.stateTime > 0.85 && e.stateTime < 1.05; if (m && q.x > e.x - 620 && e.petAt !== e.state) { e.petAt = e.state; hurtPet(q, 30, -1); return; } if (!m) e.petAt = ''; continue; }
    if (Math.abs(e.x - q.x) > 260 * (e.size || e.renderScale || 1)) continue; const m = e.kind && creatureMove(e), a = ANIMS[e.state], reach = 170 * (e.size || e.renderScale || 1);
    if (e.kind) { if (!m || !m.hit || e.stateTime < m.hit.t0 || e.petAt === e.state) { if (!m) e.petAt = ''; continue; } if ((q.x - e.x) * e.facing > -40 && Math.abs(e.x - q.x) < reach) { e.petAt = e.state; hurtPet(q, Math.round((m.hit.dmg || 16) * (e.power || 1)), e.facing); return; } }
    else if (a && a.contact && (['light1', 'light2', 'light3', 'heavy'].includes(e.state) || MOB_DMG[e.state]) && e.petAt !== e.state && e.rig && e.rig.active && bladeTouch(e, q)) { e.petAt = e.state; hurtPet(q, Math.round((MOB_DMG[e.state] || (e.state === 'heavy' ? 28 : 15)) * (e.power || 1)), e.facing); return; } else if (!a || !a.contact) e.petAt = '';
  } else if (gameMode !== 'story' && !pvpOn() && enemy.enabled && enemy.hp > 0 && enemy.rig && enemy.rig.active && enemy.petAt !== enemy.state && bladeTouch(enemy, q)) { enemy.petAt = enemy.state; hurtPet(q, 18, enemy.facing); return; } else if (enemy.state !== 'light1') enemy.petAt = '';
  for (let i = acidShots.length - 1; i >= 0; i--) { const s = acidShots[i]; if (s.x > box[0] && s.x < box[2] && s.y > box[1] && s.y < box[3]) { acidShots.splice(i, 1); if (s.arrow) arrowLands(s, null); else acidLands(s.x, s.y, false); hurtPet(q, s.dmg, Math.sign(s.vx) || 1); return; } }
}
// From aimAt(): an enemy who has the dragonling closer in front of him goes for that one. Bosses and champions do not let themselves be led away
function petPrey(e, folk) {
  if (isBossBody(e) || e.title) return null; let best = null, near = 1e9;
  for (const c of folk) for (const q of [c.pet, ...alliesOf(c)]) if (q && q.hp > 0 && q.state !== 'dead' && inPassage(c) === Boolean(e.deep)) { const d = Math.abs(q.x - e.x) + (e.petMind === q ? -120 : 40), g = q.owner && Math.abs(c.x - e.x); if (d < g && d < near && Math.abs(q.y - e.y) < 330) { near = d; best = q; } }
  e.petMind = best; return best;
}
// For the brains he stands on the ground under him: they compare heights
const petQuarry = q => { const g = floorBy(q.x, q.y, 60, 330), P = q.prey || (q.prey = { isPet: true, buffs: {}, state: 'idle', stateTime: 0, gear: { shield: 'none' } }); return Object.assign(P, { x: q.x, y: g ? g.y : q.y + 90, vx: q.vx, vy: 0, hp: q.hp, onGround: true, facing: q.facing }); };

// =========================================================================
// ONCE A FRAME, for everybody in sight. From updateGhostArts()
// =========================================================================
function maceWorld(dt) {
  goreStep(dt); if ([58, 59].includes(player.gear.sword) || (player.gear.sword === 55 && player.pet)) readyBlazes(); const still = isModalBlockingInput() && !bodyKeepsMoving();
  if (!still) {
    if (gameMode === 'story') [...roomEnemies, ...regionBosses].forEach(e => ailStep(e, dt)); else ailStep(enemy, dt);
    [...(duel() ? [] : partyHere()), ...(pvpOn() ? [pvp.remote] : [])].forEach(c => { const q = c.pet; if (!q) return; q.stateTime += dt; q.clock += dt; const k = 1 - Math.exp(-14 * dt); q.x = lerp(q.x, q.tx, k); q.y = lerp(q.y, q.ty, k); if (c.hp <= 0) c.pet = null; });
    pushFromColumns(dt); columnBlows(); maceSprays(dt);
  }
}
// Nobody walks through a pillar, neither side. Goes by which side of it he was on
function columnSide(e, c) { const m = e.colWas || (e.colWas = new Map()), k = c; let s = m.get(k); if (!s) { s = e.x >= c.x ? 1 : -1; m.set(k, s); if (m.size > 6) m.delete(m.keys().next().value); } return s; }
function keepOut(e, half, tall) { let shut = null; // the pillar he is pressed against
  for (const c of columnsUp()) {
    const room = MACE.pillar.half + half, by = e.y > c.y - MACE.pillar.h * columnUp(c) && e.y - tall < c.y - 2; if (!by || Math.abs(e.x - c.x) > room + 60) { if (e.colWas) e.colWas.delete(c); continue; }
    const s = columnSide(e, c); if ((e.x - c.x) * s < room) { const want = c.x + s * room, step = c.t < 0.4 ? 26 : 1e9; e.x += clamp(want - e.x, -step, step); if (e.vx * s < 0) e.vx = 0; }
    if ((e.x - c.x) * s < room + 8) shut = c;
  }
  return shut;
}
function pushFromColumns(dt) {
  if (!arts.length || visiting()) return; const lord = gameMode === 'story' && dungeonBoss && dungeonBoss.kind !== 'dragon' && inArena(dungeonBoss) ? [dungeonBoss] : [], list = gameMode === 'story' ? [...roomEnemies, ...lord] : pvpOn() || bout.on || duel() ? [] : [enemy];
  list.forEach(e => { if (e.hp <= 0 || e.reel || e.rolled || (e.kind && CREATURES[e.kind].flies)) return; const c = keepOut(e, bodyHalf(e) * 0.8, bodyTall(e)); if (c && e.onGround !== false && (c.x - e.x) * e.facing > 0) hackAt(e, dt); });
}
// It stands between him and you: he hacks at it until it comes down (user's rule)
function hackAt(e, dt) {
  if (!['idle', 'walk', 'run'].includes(e.state) || e.telegraphTimer > 0 || player.state === 'death') return; e.hack = (e.hack ?? 0.35) - dt; if (e.hack > 0) return; e.hack = 0.55; const f = e.facing;
  if (e.kind) { const hack = CREATURES[e.kind].hack || 'stab'; if (!CREATURE_MOVES[e.kind][hack]) return; beginMove(e, hack); e.facing = f; if (hack === 'stab') AUDIO.playAttack('light2'); return; }
  if (armsOf(e)) { mobAttack(e, false); e.facing = f; return; }
  const st = e === enemy || Math.random() < 0.5 ? 'light1' : 'heavy'; startAction(e, st); e.vx = 0; AUDIO.playAttack(st);
}
// Steel on a pillar, whoever swings it: goes by the blade that is seen, so every screen shows it by itself. Once a swing
function rockBurst(x, y, d, s, floor) { const a = { k: 'rockhit', x, y, d, s, floor, t: 0, owner: player, mine: false, got: [], id: '' }; arts.push(a); artBegins(a); }
// His own pillar goes over at the first heavy blow; for everybody else it takes MACE.pillar.knocks (a light blow counts 1, a heavy one 2, a boss's double) (user's rule).
// Every screen counts, for the cracks; the one who strikes, or for enemies the host, decides that it falls
const HEAVY_BLOW = /heavy|sprint|mc_(bat|dive|bull|ram|whirl|upper)|gs_(lift|rise|leap|crash|drag)|sp_(dash|light3)|^[gm]a_/;
function knockStone(c, e, side, n) {
  c.hurt = 1; c.hurtS = c.hurtS || 1; const him = isHim(e); if (c.owner === e) { if (n > 1 && !/^[gm]a_/.test(e.state) && him) tipColumn(c, -side, e); return; }
  c.knocks = (c.knocks || 0) + n * (!him && (isBossBody(e) || e.title) ? 2 : 1); if (c.knocks < MACE.pillar.knocks) return;
  if (him) tipColumn(c, -side, e); else if (!e.pid && e !== pvp.remote && !visiting()) castArt({ k: 'topple', x: c.x, y: c.y, d: -side, s: 2 });
}
function drawCracks(a, jig) { // more with every blow
  const n = Math.min(6, a.knocks + 1), x0 = a.x + jig, top = a.y - 250; ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { let x = x0 + (rnd() - 0.5) * 80, y = top + rnd() * 170; const dir = rnd() < 0.5 ? -1 : 1, p = [[x, y]]; for (let j = 0; j < 5; j++) { x = clamp(x + dir * (4 + rnd() * 15) * (rnd() < 0.25 ? -1 : 1), x0 - 50, x0 + 50); y += 7 + rnd() * 16; p.push([x, y]); } for (const [col, w, o] of [['rgba(205,180,145,0.45)', 2, 2], ['rgba(16,11,8,0.92)', 4.5, 0]]) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); p.forEach(([u, v], j) => ctx[j ? 'lineTo' : 'moveTo'](u + o, v)); ctx.stroke(); } }
  ctx.restore();
}
function columnBlows() {
  const up = columnsUp(); if (!up.length) return;
  for (const e of [...artBodies(), ...(gameMode === 'story' ? [...roomEnemies, dungeonBoss] : pvpOn() || bout.on || duel() ? [] : [enemy])]) {
    if (e && e.kind && e.kind !== 'dragon' && e.hp > 0) { // a creature: goes by the timing of its move
      const m = creatureMove(e), live = m && m.hit && e.stateTime >= m.hit.t0 && e.stateTime < m.hit.t0 + 0.2; if (!live) { e.rockSwing = ''; continue; } if (e.rockSwing || CREATURES[e.kind].flies) continue;
      const c = up.find(q => (q.x - e.x) * e.facing > 0 && Math.abs(q.x - e.x) < 235 * e.size && Math.abs(q.y - e.y) < 120); if (!c) continue; e.rockSwing = e.state; const side = e.x < c.x ? -1 : 1; rockBurst(c.x + side * 30, c.y - 90, side, 1.15, c.y); knockStone(c, e, side, 2); continue;
    }
    if (!e || e.kind || !e.rig) continue; const on = e.hp > 0 && e.rig.active && SWING_STATES.has(e.state); if (!on || e.rockSwing !== e.state) e.rockSwing = ''; if (!on || e.rockSwing) continue;
    const k = e.renderScale || 1, h = MACE.pillar.half * 0.8; let hit = null;
    for (const c of up) { if (hit || Math.abs(c.x - e.x) > 460 * k || Math.abs(c.y - e.y) > 420) continue; const top = c.y - MACE.pillar.h * columnUp(c), side = e.x < c.x ? -1 : 1;
      for (const g of e.rig.segs) { for (let i = 0; i <= 4 && !hit; i++) { const x = e.x + (lerp(g.bx, g.tx, i / 4) - e.x) * k, y = e.y + (lerp(g.by, g.ty, i / 4) - e.y) * k; if (Math.abs(x - c.x) < h && y > top && y < c.y) hit = { c, side, y: clamp(y, top + 20, c.y - 24) }; } if (hit) break; } }
    if (!hit) continue; e.rockSwing = e.state; const s = /light|poke|kick|bonk|crouch_l/.test(e.state) ? 0.75 : 1.15; hit.c.hurt = 1; hit.c.hurtS = s; const g = e.rig.segs[e.rig.segs.length - 1], tx = e.x + (g.tx - e.x) * k, ty = e.y + (g.ty - e.y) * k; rockBurst(clamp(tx, hit.c.x - h, hit.c.x + h) + (Math.abs(tx - hit.c.x) > h ? 0 : hit.side * 12), clamp(lerp(hit.y, ty, 0.6), hit.c.y - MACE.pillar.h + 40, hit.c.y - 30), hit.side, s, hit.c.y); // where the head of the weapon is if (isHim(e)) { holdHit(s > 1 ? 0.10 : 0.06); kickCamera(-hit.side * 6 * s, 0, 0.006 * s); }
    knockStone(hit.c, e, hit.side, HEAVY_BLOW.test(e.state) ? 2 : 1);
  }
}
const holdAtColumns = () => { if (arts.length && player.state !== 'death' && !player.rolled) keepOut(player, 24, BODY.tall); }; // from updatePlayer(), after the walls
// What streams out of a held mace: the fire burns live, the ice is puffs of it, the beam is drawn in drawMaceArts()
const puffs = [];
function maceSprays(dt) {
  for (const ch of artBodies()) {
    const on = ch.hp > 0 && spraying(ch); if (!on) continue; if (!artInSight(ch.x)) continue; const f = ch.facing, m = maceTip(ch), st = ch.state;
    if (st === 'ma_flame') {
      const room = sprayRoom(ch, m, MACE.flame.reach); if (room < 14) continue; const B = setBlaze(ch.x + f * 268, ch.y + 6); B.hot = Math.max(B.hot, 0.5); stoke(B, m.x, m.y, 11, 1);
      for (let i = 0; i < (mobileGfx ? 3 : 5); i++) { const v = 820 + Math.random() * 380, a = (Math.random() - 0.5) * 0.30, life = Math.min(0.5, room / 640) * (0.65 + 0.35 * Math.random()); jet(B, m.x + f * (Math.random() * 14 - 4), m.y + (Math.random() - 0.5) * 9, f * v * Math.cos(a), v * Math.sin(a) + 30, 10 + Math.random() * 12, life); } if (Math.random() < 0.5) embers(m.x + f * Math.random() * room, m.y, '#ffae42', 2, 40, 140);
    } else if (st === 'ma_frost') {
      const room = sprayRoom(ch, m, MACE.frost.reach); if (room > 14 && puffs.length < 60) for (let i = 0; i < (mobileGfx ? 1 : 2); i++) puffs.push({ x: m.x, y: m.y, vx: f * (560 + Math.random() * 260), vy: (Math.random() - 0.5) * 130, t: 0, long: Math.min(0.62, room / 560) * (0.75 + Math.random() * 0.25), a: Math.random() * 6, r: 0.6 + Math.random() * 0.6, d: f });
      if (Math.random() < 0.8) particles.push({ kind: 'spark', x: m.x, y: m.y, vx: f * (500 + Math.random() * 300), vy: (Math.random() - 0.5) * 160, life: 0.45, maxLife: 0.5, size: 1.5 + Math.random() * 2, color: Math.random() < 0.5 ? '#e9f8ff' : '#a9dff2', floor: 1e9 });
    }
  }
  for (const c of artBodies()) if (petUp(c) && c.pet.state === 'fire' && c.pet.stateTime > 0.42 && c.pet.stateTime < 1.45 && artInSight(c.pet.x)) {
    const q = c.pet, f = q.facing, B = setBlaze(Math.round((q.x + f * 130) / 70) * 70, Math.round((q.y + 170) / 60) * 60); B.hot = Math.max(B.hot, 0.35); for (let i = 0; i < 3; i++) { const v = 620 + Math.random() * 300, a = 0.30 + (Math.random() - 0.5) * 0.3; jet(B, q.x + f * 92, q.y - 18, f * v * Math.cos(a), v * Math.sin(a), 6 + Math.random() * 8, 0.24 + Math.random() * 0.14); }
  }
  for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.35, dt); if (p.t >= p.long || inRock(p.x, p.y)) puffs.splice(i, 1); }
}

// =========================================================================
// DRAWING
// =========================================================================
function ropeLine(x0, y0, x1, y1, sag) { // the painted rope laid along a slack line
  const img = spriteParts.mart_7, L = Math.hypot(x1 - x0, y1 - y0); if (!img || L < 4) return; const n = Math.max(1, Math.ceil(L / 46)), sw = img.width * 0.62, sx = img.width * 0.28, sy = img.height * 0.455, sh = img.height * 0.09, at = u => [lerp(x0, x1, u), lerp(y0, y1, u) + Math.sin(u * Math.PI) * sag];
  for (let i = 0; i < n; i++) { const [ax, ay] = at(i / n), [bx, by] = at((i + 1) / n), l = Math.hypot(bx - ax, by - ay), part = ((i % 4) / 4) * sw; ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(by - ay, bx - ax)); ctx.drawImage(img, sx + part, sy, sw / 4, sh, -0.5, -4.5, l + 1, 9); ctx.restore(); }
}
const warmMote = () => stamp('warmmote', 64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,214,150,0.9)'); g.addColorStop(0.35, 'rgba(255,130,40,0.45)'); g.addColorStop(1, 'rgba(255,70,10,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const redMote = () => stamp('redmote', 64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); [[0, 'rgba(255,90,80,0.95)', 'rgba(150,140,180,0.8)'], [0.35, 'rgba(220,16,24,0.5)', 'rgba(74,66,100,0.5)'], [1, 'rgba(160,0,10,0)', 'rgba(30,26,44,0)']].forEach(([q, a, b]) => g.addColorStop(q, noBlood ? b : a)); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const goldMote = () => stamp('goldmote', 64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,252,232,1)'); g.addColorStop(0.3, 'rgba(255,226,130,0.6)'); g.addColorStop(1, 'rgba(255,196,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
function moteOf(img, x, y, r, a) { if (a <= 0.01 || r < 1) return; ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(img, x - r, y - r, r * 2, r * 2); ctx.restore(); }
const lightMote2 = (x, y, r, a) => moteOf(warmMote(), x, y, r, a);
// Fire round something that flies: tongues that rise, bend with the flight and never look the same twice
function flameTuft(x, y, k, t, bend) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; const n = mobileGfx ? 9 : 15;
  for (let i = 0; i < n; i++) { const p = (t * (1.5 + (i % 4) * 0.22) + i * 0.618) % 1, w = (1 - p) * (24 + (i % 3) * 7) * k, sx = Math.sin(i * 2.4 + t * 7) * (20 - 12 * p) * k; ctx.globalAlpha = 0.75 * Math.sin(Math.min(1, p * 1.3 + 0.1) * Math.PI); ctx.drawImage(warmMote(), x + sx + bend * 60 * p - w, y - p * 74 * k - w * 1.3, w * 2, w * 2.6); }
  ctx.restore();
}
// The beam: a white-hot core in gold light, streaks running along it, and a star where it bites
function drawBeam(ch) {
  const t = ch.stateTime - SPRAY.ma_beam, f = ch.facing, tip = maceTip(ch), m = { x: tip.x, y: beamY(ch) }; let room = sprayRoom(ch, m, MACE.beam.reach); for (const e of hostileSeen(ch)) if (mirrored(e) && (e.x - m.x) * f > 0 && Math.abs(e.y - ch.y) < 90) room = Math.min(room, Math.max(8, Math.abs(e.x - m.x) - 70)); const on = clamp(t / 0.12, 0, 1); if (room < 6) return; const now = performance.now() / 1000, h = (13 + Math.sin(now * 31) * 1.2 + Math.sin(now * 53)) * on;
  const strip = stamp('beam', 8, 64, x => { const g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(255,190,60,0)'); g.addColorStop(0.28, 'rgba(255,206,90,0.35)'); g.addColorStop(0.42, 'rgba(255,240,180,0.95)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(0.58, 'rgba(255,240,180,0.95)'); g.addColorStop(0.72, 'rgba(255,206,90,0.35)'); g.addColorStop(1, 'rgba(255,190,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 8, 64); });
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(m.x, m.y); ctx.scale(f, 1); ctx.globalAlpha = 0.45; ctx.drawImage(strip, 0, -h * 1.5, room, h * 3); ctx.globalAlpha = 1; ctx.drawImage(strip, 0, -h * 0.62, room, h * 1.24);
  for (let i = 0; i < (mobileGfx ? 8 : 16); i++) { const p = (now * (1.6 + (i % 5) * 0.3) + i * 0.618) % 1, y = Math.sin(i * 5.1 + now * 6) * h * 0.55, l = 50 + (i % 4) * 26; ctx.globalAlpha = 0.6 * Math.sin(p * Math.PI); ctx.drawImage(goldMote(), p * room - l / 2, y - 3, Math.min(l, room), 6); }
  ctx.restore(); moteOf(goldMote(), m.x, m.y, 34 + Math.sin(now * 40) * 4, on); if (room < MACE.beam.reach - 24) mart(5, m.x + f * room, m.y, 96 + Math.sin(now * 37) * 10, { rot: now * 2, a: on, add: true });
  for (const e of hostileSeen(ch)) { const at = boxTouch(e, Math.min(m.x, m.x + f * room), m.y - BEAM.half, Math.max(m.x, m.x + f * room), m.y + BEAM.half); if (at) mart(5, clamp(e.x, Math.min(m.x, m.x + f * room), Math.max(m.x, m.x + f * room)), m.y, 84 + Math.sin(now * 41 + e.x) * 10, { rot: -now * 3, a: 0.9 * on, add: true }); }
  if (Math.random() < 0.7) embers(m.x + f * Math.random() * room, m.y, '#ffe9a0', 1, 30, 40);
}
const hostileSeen = ch => (isHim(ch) ? preyList() : hostileTo(ch));
function drawWhelp(c) {
  const q = c.pet; if (!q || !artInSight(q.x) || (q.state === 'dead' && q.stateTime > 3)) return; const t = q.stateTime, st = q.state, W = WHELP.w; let n = 1, turn = 0, dy = 0;
  if (st === 'fly') { const p = (q.clock * 2.1) % 1; n = p < 0.26 ? 1 : p < 0.42 ? 2 : p < 0.72 ? 3 : 4; dy = Math.cos(p * Math.PI * 2) * 7; turn = clamp(q.vx * q.facing / 2600, -0.10, 0.16) + clamp(q.vy / 1800, -0.14, 0.18); }
  else if (st === 'bite') n = t < 0.20 ? 5 : t < 0.40 ? 6 : t < 0.54 ? 7 : 8; else if (st === 'fire') { n = t < 0.40 ? 9 : 10; if (t > 0.42) turn = 0.06 + Math.sin(t * 38) * 0.012; }
  else if (st === 'dive') { n = t < 0.42 ? 1 : t < 0.52 ? 11 : t < 0.86 ? 12 : 2; if (t < 0.42) n = [1, 2, 3, 4][Math.floor(q.clock * 9) % 4]; } else if (st === 'hurt') n = 13; else if (st === 'dead') n = Math.abs(q.vy) > 5 && t < 0.9 && !(floorBy(q.x, q.y, 60, 900) && q.y >= floorBy(q.x, q.y, 60, 900).y - 31) ? 14 : 15;
  const img = spriteParts['whelp_' + n]; if (!img) return; const lie = n === 15, fade = st === 'dead' ? gone(t, 2.4, 3.0) : 1, born = c === player || !c.pet.seen ? 1 : 1, k = Math.min(1, 0.4 + q.clock) * born;
  if (st !== 'dead') { const g = floorBy(q.x, q.y, 60, 420); if (g) { ctx.save(); ctx.globalAlpha = 0.34 * clamp(1 - (g.y - q.y) / 420, 0, 1); ctx.translate(q.x, g.y + 1); ctx.scale(1, 0.16); ctx.drawImage(sootStamp(), -80, -80, 160, 160); ctx.restore(); } }
  ctx.save(); ctx.globalAlpha *= fade; ctx.translate(q.x, q.y + dy); ctx.scale(q.facing, 1); ctx.rotate(turn); ctx.imageSmoothingQuality = 'high'; if (lie) ctx.drawImage(img, -W * 0.5, 30 - W * 0.822, W, W); else ctx.drawImage(img, -W * 0.52 * k, -W * 0.52 * k, W * k, W * k);
  if (st === 'hurt' && t < 0.1) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; ctx.drawImage(img, -W * 0.52, -W * 0.52, W, W); } ctx.restore();
  if (st === 'fire' && t > 0.2 && t < 1.45) lightMote2(q.x + q.facing * 92, q.y - 18, 36 + Math.random() * 10, 0.8);
  if (q.hp > 0 && q.hp < q.maxHp) { ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(q.x - 27, q.y - 92, 54, 6); ctx.fillStyle = '#d98a3a'; ctx.fillRect(q.x - 26, q.y - 91, 52 * q.hp / q.maxHp, 4); }
}
function drawMaceArts() { // from drawArts(), over the fighters
  const now = performance.now() / 1000;
  for (const p of puffs) { const u = p.t / p.long, w = (50 + 170 * u) * p.r; mart(19, p.x, p.y, w * 1.25, { d: p.d, rot: Math.sin(p.a) * 0.25, a: 0.62 * Math.sin(Math.min(1, u * 1.15 + 0.08) * Math.PI) }); }
  if (gore.length) { ctx.save(); ctx.lineCap = 'round'; for (const g of gore) { const s = Math.hypot(g.vx, g.vy) || 1, l = Math.min(34, s * 0.035); ctx.strokeStyle = noBlood ? '#0d0c12' : '#8c0d12'; ctx.lineWidth = g.w * (noBlood ? 1.8 : 1); ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.x - g.vx / s * l, g.y - g.vy / s * l); ctx.stroke(); ctx.strokeStyle = noBlood ? '#2a2733' : '#d8242c'; ctx.lineWidth = g.w * 0.4; ctx.stroke(); } ctx.restore(); }
  artBodies().forEach(ch => {
    if (!ch || !artInSight(ch.x)) return; if (ch.pet) drawWhelp(ch); if (ch.hp <= 0) return;
    if (ch.state === 'ma_beam' && spraying(ch)) drawBeam(ch);
    if (ch.state === 'ma_dome') { const hit = clamp(1 - (fxClock - (ch.wardAt ?? -9)) / 0.3, 0, 1), k = easeOutCubic(clamp(ch.stateTime / 0.16, 0, 1)), w = (380 + Math.sin(now * 4) * 5 + hit * 18) * (0.5 + 0.5 * k); mart(11, ch.x, ch.y - w * 0.325, w, { a: 0.34 * k }); mart(11, ch.x, ch.y - w * 0.325, w * 1.01, { a: (0.30 + 0.08 * Math.sin(now * 5) + hit * 0.8) * k, add: true }); }
    if (mirrored(ch)) { const hit = clamp(1 - (fxClock - (ch.mirrorAt ?? -9)) / 0.35, 0, 1), left = ch.buffs.mirror, k = Math.min(1, left / 0.4, (MACE.mirror.long + 0.1 - left) / 0.3) * (left < 2 ? 0.7 + 0.3 * Math.sin(now * 20) : 1), w = 205 + hit * 20, x = ch.x + ch.facing * 78, y = ch.y - 98 + Math.sin(now * 2.6) * 5; mart(16, x, y, w, { d: -ch.facing, a: 0.86 * k, sx: 0.72 }); if (hit > 0) mart(16, x, y, w * 1.05, { d: -ch.facing, a: hit, add: true, sx: 0.72 }); }
    const b = ch.buffs && ch.buffs.blood || 0; if (b > 0) { const q = bloodFill(ch), m = maceTip(ch), full = q >= 0.999, w = 56 + 66 * q + (full ? 22 + Math.sin(now * 12) * 10 : 0); moteOf(redMote(), m.x - ch.facing * 14, m.y, 46 + 90 * q + (full ? Math.sin(now * 12) * 14 : 0), 0.35 + 0.5 * q); mart(12, m.x - ch.facing * 14, m.y, w, { rot: now * (3 + 5 * q), a: 0.35 + 0.3 * q }); }
  });
}
// The steel itself takes the color. From drawFigure(), over the held weapon, in the figure's own space
const redMace = { img: null, c: null };
function redHead(img) { if (redMace.img === img) return redMace.c; const c = makeCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = noBlood ? 'rgba(96,84,130,0.85)' : 'rgba(235,14,24,0.85)'; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'destination-in'; const g = x.createLinearGradient(img.width * 0.35, 0, img.width * 0.62, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); redMace.img = img; redMace.c = c; return c; }
function drawBloodMace(ch, key, x, y, ang, len) { if (!(ch.buffs && ch.buffs.blood > 0) || !spriteParts[key]) return; const q = bloodFill(ch); ctx.save(); ctx.globalCompositeOperation = 'lighter'; if (!mobileGfx) { ctx.shadowColor = noBlood ? '#6a5c94' : '#ff1a24'; ctx.shadowBlur = 8 + 24 * q; } drawBigWeapon(redHead(spriteParts[key]), key, x, y, ang, len, 0.15 + 0.75 * q); ctx.restore(); }

// ---- 2: the broken leg. The shin is drawn in two halves with an angle between them, any armor, and the user's wound over the break ----
const LAME = { at: 0.46, bend: 0.62 };
function drawBrokenShin(ch, img, leg, boot) {
  const L = Math.hypot(leg.ex - leg.jx, leg.ey - leg.jy) || 40, bx = lerp(leg.jx, leg.ex, LAME.at), by = lerp(leg.jy, leg.ey, LAME.at), k = LAME.bend * Math.min(1, ch.lame / 0.4), a = Math.atan2(leg.ey - leg.jy, leg.ex - leg.jx), cut = low => { ctx.beginPath(); ctx.save(); ctx.translate(bx, by); ctx.rotate(a - Math.PI / 2); ctx.rect(-90, low ? -3 : -150, 180, low ? 160 : 153); ctx.restore(); ctx.clip(); };
  ctx.save(); ctx.translate(bx, by); ctx.rotate(-k); ctx.translate(-bx, -by); boot(); cut(true); drawPartWithFit(img, 'shin_fg', leg.jx, leg.jy, leg.lowerAngle); ctx.restore(); // the lower half goes where no shin goes
  ctx.save(); cut(false); drawPartWithFit(img, 'shin_fg', leg.jx, leg.jy, leg.lowerAngle); ctx.restore();
  const w = spriteParts.mart_4; if (!w) { requestPacks(['maces']); return; } const S = L * 2.0; ctx.save(); ctx.translate(bx, by); ctx.rotate(a - 0.74 - k * 0.4); ctx.drawImage(w, -S * 0.632, -S * 0.594, S, S); ctx.restore();
}
// ---- Acid and frost on a body: on the figure's own layer, so only he takes it. From paintCharacter() ----
function ailWash(ch, off, M, ox, oy) {
  const acid = clamp((ch.muck || 0) / 0.6, 0, 1), cold = clamp((ch.frost || 0) / MACE.frost.full, 0, 1); if (acid <= 0 && cold <= 0.02) return; const k = ch.kind ? ch.size || 1 : 1, wide = ch.kind === 'spider' || ch.kind === 'bear' ? 1.9 : 1;
  off.setTransform(M.a, M.b, M.c, M.d, M.e - ox, M.f - oy); if (!ch.kind) unscale(off, ch); const R = ch.renderScale || k, H = 190 * R; off.globalCompositeOperation = 'source-atop';
  if (acid > 0) { off.globalAlpha = 0.24 * acid; off.fillStyle = '#7fc322'; off.fillRect(ch.x - 200 * R, ch.y - 230 * R, 400 * R, 250 * R); }
  if (cold > 0) { off.globalAlpha = 0.5 * cold; off.fillStyle = '#a9dcf2'; off.fillRect(ch.x - 200 * R, ch.y - 230 * R, 400 * R, 250 * R); const img = spriteParts.mart_20; if (img) { off.globalAlpha = Math.min(1, cold * 1.5); for (const d of [0, -26, 24]) off.drawImage(img, ch.x - H * 0.62 * wide + d * R, ch.y - H * 1.02 + Math.abs(d) * 0.5, H * 1.24 * wide, H * 1.12); } }
  off.globalCompositeOperation = 'source-over'; if (acid > 0) { const img = spriteParts.mart_2, hb = !ch.kind && hurtboxes(ch)[0], x = hb ? (hb.a[0] + hb.b[0]) / 2 : ch.x, y = hb ? (hb.a[1] + hb.b[1]) / 2 : ch.y - 70 * k; if (img) { off.globalAlpha = 0.94 * acid; const w = 118 * R * (ch.kind === 'spider' ? 1.3 : 1); off.drawImage(img, x - w * 0.5, y - w * 0.44, w, w * 1.06); } }
  off.globalAlpha = 1;
}
const maceTags = one => [['grow', 'TITAN MACE'], ['mirror', 'MIRROR SHIELD']].filter(([k]) => one.buffs[k] > 0).map(([k, n]) => `${n} ${Math.ceil(one.buffs[k])}s`).concat(one.buffs.blood > 0 ? [bloodReady(one) ? 'BLOOD FULL: ATTACK' : `BLOOD ${Math.round(bloodFill(one) * 100)}%`] : [], petUp(one) ? [`DRAGONLING ${Math.ceil(one.pet.hp)} HP`] : [], one.lame > 0 ? ['BROKEN LEG'] : [], one.muck > 0 ? ['ACID'] : []);

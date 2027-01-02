'use strict';

// GREATSWORD ARTS: the Q move of each of the 15 greatswords (user's list), and the dragon the second one turns you into.
//
// HOW IT WORKS
//   ART_LIST: one line per greatsword, by its number in the sheet: what it costs (mana, as a share of 100) and the move it starts.
//   The body does an ordinary move (ANIMS + MOVES with `art: true`), stepped by artStep(). What it leaves in the world (blasts, cracks, lava...) is an
//   entry in `arts`, made with castArt() and described in ART_KINDS: step() moves it and hurts, for its owner only; draw() is all others ever see of it.
//   What is ON a fighter for a while sits in his `buffs` (ward, green, roar, drake: seconds left) and goes along in the state packets.
//   What is done to a victim: e.ice and e.grip (seconds held, heldStep()), fates 'freeze' and 'squeeze'; bleeding and lava are blows with `dot`: they hurt, never stagger.
// LIMITS (user's rules): mana and a little stamina (payArt() in js/stats.js), and the holy shield and the green blade, which rest as well. Giants (canToss() says no) take the damage but are
//   never carried or squeezed; only bosses and champions cannot be frozen (canFreeze()). No other player is held for more than 1.5 s.
// Art: effects/greatsword-arts.webp and effects/dragon-form.webp, cut with `python3 tools/cut-sprites.py arts`.

const ART_LIST = {
  16: { name: 'Crimson Gale Thrusts', cost: 0.30, go: 'ga_thrust1' },
  17: { name: 'Dragon Form (20s)', cost: 0.50, go: 'ga_morph' },
  18: { name: 'Holy Ward (5s)', cost: 0.35, go: 'ga_ward', rest: 10 },
  19: { name: 'Vaulting Double Slam', cost: 0.40, go: 'ga_slam' },
  20: { name: 'Emerald Edge (10s)', cost: 0.30, go: 'ga_green', rest: 15 },
  21: { name: 'Hemorrhage', cost: 0.35, go: 'ga_impale' },
  22: { name: 'War Shout', cost: 0.30, go: 'ga_shout' },
  23: { name: 'Celestial Tornado (hold)', cost: 0.25, go: 'ga_nado' },
  24: { name: 'Impaling Charge', cost: 0.40, go: 'ga_charge' },
  25: { name: 'Portal Step', cost: 0.30, go: 'ga_portal' },
  26: { name: 'Concussive Aura', cost: 0.30, go: 'ga_aura' },
  27: { name: 'Earthquake', cost: 0.45, go: 'ga_quake' },
  28: { name: 'Grave Grasp', cost: 0.45, go: 'ga_hand' },
  29: { name: 'Meteor', cost: 0.50, go: 'ga_meteor' },
  30: { name: 'Ice Missile', cost: 0.35, go: 'ga_ice' }
};
// Numbers worth tuning. Damage, seconds, px
const ART = {
  thrust: [16, 18, 34], ward: 5, green: 10, blast: 22, gold: 34, bleed: { hit: 20, push: 900, tick: 6, every: 1, long: 8 }, roar: { long: 5, range: 460, soft: 0.7 },
  nado: { full: 3, drain: 5, dmg: [24, 66] }, charge: { long: 0.72, speed: 760, dmg: 14, burst: 30 }, portal: { range: 720 }, aura: { dmg: 26, r: 240, push: 820 },
  quake: { crack: 10, dmg: 46, up: 620, wait: 1.0, side: 4, gap: 150 }, hand: { grab: 12, dmg: 48, hold: 1.5, range: 640 }, meteor: { dmg: 58, r: 165, range: 760, lava: 6, burn: 5 }, slam: [20, 54],
  ice: { dmg: 14, long: 10, shatter: 26 }, drake: 20, held: 1.5 // held: the most a player may be frozen or gripped
};
const onHim = (ch, b) => Boolean(ch && ch.buffs && ch.buffs[b] > 0);
const drakeOn = ch => onHim(ch, 'drake') || Boolean(ch) && (ch.state === 'drk_back' || ch.state === 'drk_morph'), warded = ch => onHim(ch, 'ward') || domed(ch); // domed(): js/mace-arts.js
const softened = (d, rival = false, split = null) => { if (!rival && coopHard()) d = Math.round(d * HARD.blow); d = armored(d, split); /* split: blunt, piercing, slashing (js/stats.js) */ return onHim(player, 'roar') ? Math.max(1, Math.round(d * ART.roar.soft)) : d; }; // every wound of the player's goes through this

// =========================================================================
// ANIMATIONS
// =========================================================================
// Light 3's arm, one hand on the grip while it goes in (js/combat-ik.js). on: another thrust follows, so it is drawn straight back to the hip. from: it comes out of one, or out of the charge
const HIP = [1.42, 56, -0.02], GS_IN = [[0.23, 0.16], [0.30, 0.25], [0.37, 0.34], [0.45, 0.43], [0.64, 0.66], [1, 1]];
const thrustMove = (dur, deep, { from = false, on = false } = {}) => { const body = { ...TWO, hipX: 10, hipY: -88, torsoLean: 0.20, twist: 0, headPitch: -0.12, bgFootX: 44 }, frames = freeHand([
  line(0.00, IDLE_KF, 30, -112, -0.20, { ...TWO, hipX: 6, hipY: -90, torsoLean: 0.16 }),
  line(0.24, IDLE_KF, -28, -112, -0.04, { ...TWO, hipX: -12, hipY: -84, torsoLean: 0.06, twist: -1, headPitch: -0.04, fgFootX: -36, bgFootX: 26, bgFootY: GROUND - 10 }),
  line(0.40, IDLE_KF, 86, -112, 0.0, { ...TWO, hipX: 32 + deep, hipY: -78 - deep * 0.2, torsoLean: 0.38, twist: 0.8, headPitch: -0.24, fgFootX: -46, fgFootY: GROUND - 5, fgFootAng: 0.46, bgFootX: 72, hitbox: true }),
  line(0.60, IDLE_KF, 98, -110, 0.02, { ...TWO, hipX: 40 + deep, hipY: -73 - deep * 0.2, torsoLean: 0.46, twist: 1, headPitch: -0.30, fgFootX: -46, fgFootY: GROUND - 8, fgFootAng: 0.58, bgFootX: 76, hitbox: true }),
  on ? line(1.00, IDLE_KF, 36, -110, -0.16, body) : carried(1.00, IDLE_KF, body)
]); return { dur, contact: 0.40, step: 0.38, frames, hand: thrustArm(GS_IN, frames, { lead: [[0, ...(from ? HIP : [1.10, 50, -0.50])]], tail: on ? [[0.78, 1.02, 63, 0], [1, ...HIP]] : BACK_UP(0.80), two: [from ? 0 : 1, on ? 0 : 1], near: true }) }; };
// The sword raised high in both hands, held, and brought down again
const raiseMove = (dur, at = 0.42) => ({ dur, frames: [
  carried(0.00, IDLE_KF, TWO),
  line(0.16, IDLE_KF, 44, -120, -1.50, { ...TWO, hipY: -88, torsoLean: 0.12 }),
  line(at, IDLE_KF, 30, -164, -1.58, { ...TWO, hipX: 2, hipY: -101, torsoLean: -0.10, headPitch: -0.20, fgFootX: -30, bgFootX: 32 }),
  line(0.72, IDLE_KF, 30, -162, -1.56, { ...TWO, hipX: 2, hipY: -101, torsoLean: -0.08, headPitch: -0.18, fgFootX: -30, bgFootX: 32 }),
  carried(1.00, IDLE_KF, TWO)
] });
const twoHanded2 = (a, o) => ({ ...a, ...o, frames: a.frames.map(f => ({ ...f, twoHand: 1 })) });
Object.assign(ANIMS, {
  ga_thrust1: thrustMove(0.40, 0, { on: true }), ga_thrust2: thrustMove(0.38, 6, { from: true, on: true }), ga_thrust3: thrustMove(0.66, 14, { from: true }),
  ga_morph: raiseMove(0.60, 0.50), ga_ward: raiseMove(0.62, 0.30), ga_green: raiseMove(0.70, 0.40), ga_hand: raiseMove(0.80, 0.30), ga_meteor: raiseMove(0.90, 0.34),
  ga_slam: twoHanded2(ANIMS.heavy, { dur: 0.62 }), ga_quake: twoHanded2(ANIMS.heavy, { dur: 0.96 }),
  ga_crash: { dur: 0.80, frames: [ // lands with the blade already in the ground, sinks in behind it, and stays there a moment
    arc(0.00, CROUCH_KF, 0.80, 69, 0.52, { ...TWO, hard: 1, hipX: 28, hipY: -56, torsoLean: 0.64, twist: 1, headPitch: -0.38, fgFootX: -42, fgFootAng: 0.46, bgFootX: 56 }),
    arc(0.10, CROUCH_KF, 0.86, 69, 0.54, { ...TWO, hard: 1, hipX: 32, hipY: -48, torsoLean: 0.70, twist: 1, headPitch: -0.42, fgFootX: -42, fgFootAng: 0.50, bgFootX: 56 }),
    arc(0.62, CROUCH_KF, 0.80, 68, 0.50, { ...TWO, hipX: 28, hipY: -54, torsoLean: 0.62, twist: 0.95, headPitch: -0.36, fgFootX: -42, fgFootAng: 0.44, bgFootX: 55 }),
    line(1.00, IDLE_KF, 26, -112, -2.00, { ...TWO, hipX: 6, hipY: -92, torsoLean: 0.14 })
  ] },
  ga_impale: { dur: 1.32, contact: 0.34, step: 0.33, frames: [ // coiled, straight through and let go, then the empty hands go up and the next sword grows out of them
    carried(0.00, IDLE_KF, TWO),
    line(0.08, IDLE_KF, 50, -124, -1.40, { ...TWO, hipX: -2, hipY: -93, torsoLean: 0.08, headPitch: -0.04 }),
    line(0.18, IDLE_KF, -26, -94, -0.22, { ...TWO, hipX: -20, hipY: -72, torsoLean: 0.10, twist: -1, headPitch: -0.08, fgFootX: -44, bgFootX: 26 }),
    line(0.28, IDLE_KF, -30, -92, -0.12, { ...TWO, hipX: -18, hipY: -70, torsoLean: 0.14, twist: -1.1, headPitch: -0.10, fgFootX: -46, bgFootX: 34, bgFootY: GROUND - 12 }),
    line(0.345, IDLE_KF, 88, -112, -0.04, { ...TWO, hipX: 38, hipY: -75, torsoLean: 0.44, twist: 0.8, headPitch: -0.28, fgFootX: -48, fgFootY: GROUND - 5, fgFootAng: 0.48, bgFootX: 78, hitbox: true }),
    line(0.45, IDLE_KF, 104, -112, -0.02, { ...TWO, hipX: 48, hipY: -69, torsoLean: 0.52, twist: 1, headPitch: -0.34, fgFootX: -48, fgFootY: GROUND - 9, fgFootAng: 0.62, bgFootX: 82, hitbox: true }),
    line(0.56, IDLE_KF, 52, -122, -1.10, { ...TWO, hipX: 6, hipY: -88, torsoLean: 0.06, twist: 0, headPitch: -0.12, fgFootX: -36, bgFootX: 40 }),
    line(0.80, IDLE_KF, 46, -134, -1.30, { ...TWO, hipX: 0, hipY: -99, torsoLean: -0.10, twist: 0, headPitch: -0.16, fgFootX: -34, bgFootX: 36 }),
    line(0.88, IDLE_KF, 46, -132, -1.28, { ...TWO, hipX: 0, hipY: -97, torsoLean: -0.06, twist: 0, headPitch: -0.12, fgFootX: -34, bgFootX: 36 }),
    carried(1.00, IDLE_KF, TWO)
  ] },
  ga_loose: thrustMove(0.62, 10), ga_burst: thrustMove(0.62, 12), ga_ice: thrustMove(0.62, 4),
  ga_shout: { dur: 1.00, frames: [
    carried(0.00, IDLE_KF, TWO),
    line(0.18, IDLE_KF, 34, -118, 1.30, { ...TWO, hipX: -4, hipY: -84, torsoLean: 0.26, headPitch: 0.16 }),
    line(0.30, IDLE_KF, 30, -116, 1.42, { ...TWO, hipX: -10, hipY: -92, torsoLean: -0.24, headPitch: 0.30, fgFootX: -36, bgFootX: 34 }),
    line(0.42, IDLE_KF, 40, -106, 1.42, { ...TWO, hipX: 8, hipY: -84, torsoLean: 0.34, headPitch: -0.46, fgFootX: -40, bgFootX: 44 }),
    line(0.80, IDLE_KF, 40, -106, 1.40, { ...TWO, hipX: 8, hipY: -84, torsoLean: 0.32, headPitch: -0.44, fgFootX: -40, bgFootX: 44 }),
    carried(1.00, IDLE_KF, TWO)
  ] },
  ga_aura: { dur: 0.78, frames: [
    line(0.00, CROUCH_KF, 30, -86, 1.36, { ...TWO, hipY: -70 }),
    line(0.34, CROUCH_KF, 30, -78, 1.46, { ...TWO, hipX: 0, hipY: -56, torsoLean: 0.52, headPitch: 0.10, fgFootX: -34, bgFootX: 38 }),
    line(0.44, IDLE_KF, 34, -118, 1.50, { ...TWO, hipX: 0, hipY: -101, torsoLean: -0.18, headPitch: 0.10, fgFootX: -40, bgFootX: 42 }),
    line(0.70, IDLE_KF, 34, -116, 1.48, { ...TWO, hipX: 0, hipY: -99, torsoLean: -0.12, headPitch: 0.06, fgFootX: -40, bgFootX: 42 }),
    carried(1.00, IDLE_KF, TWO)
  ] },
  // Over once, the blade far back over his head, and down with it on the last stretch: it reaches the ground together with his feet (the user noticed it stayed up)
  ga_flip: { dur: 9, frames: [], pose: (ch, t) => {
    const up = getFloorYAt(ch.x, ch.y) - ch.y, down = ch.vy > 0 ? smoothstep((135 - up) / 125) : 0, back = smoothstep(t / 0.16);
    return { ...JUMP_KF, ...TWO, usePolarArm: 1, bodyRoll: Math.PI * 2 * smoothstep((t - 0.08) / 0.40), hipX: lerp(-6, 26, down), hipY: lerp(-104, -64, down), torsoLean: lerp(lerp(0.3, -0.36, back), 0.62, down), twist: lerp(-1, 1, down), headPitch: lerp(0.16, -0.36, down), fgFootX: lerp(-30, -42, down), fgFootY: lerp(-62, GROUND, down), fgFootAng: lerp(0.6, 0.46, down), bgFootX: lerp(28, 56, down), bgFootY: lerp(-70, GROUND, down), bgFootAng: lerp(0.2, 0, down),
      armAng: lerp(lerp(-1.5, -2.1, back), 0.80, down), armReach: 68, wristOff: lerp(-0.7, -0.28, down), hitbox: down > 0.05 }; } },
  ga_nado: { dur: 9, frames: [], pose: (ch, t) => { // the blade held up in front of him, shaking more the longer it lasts
    const k = smoothstep(t / 0.22), n = clamp(t / ART.nado.full, 0, 1), up = { ...IDLE_KF, ...TWO, usePolarArm: 0, hipX: -6, hipY: -84 + Math.sin(t * 5) * 1.5, torsoLean: 0.02 - n * 0.10, headPitch: -0.10, fgFootX: -42, bgFootX: 40, fgHandX: 40 + Math.sin(t * 47) * n * 2, fgHandY: -126 + Math.sin(t * 39) * n * 2, swordAng: -1.22 + Math.sin(t * 43) * n * 0.03 };
    return blendPose({ ...IDLE_KF, ...TWO, ...onShoulder(IDLE_KF, 1) }, up, k); } },
  ga_charge: { dur: 9, frames: [], pose: (ch, t) => { const p = makeRunPose(t * 2.9), k = smoothstep(t / 0.12); const arm = lerp(1.42, 0.68, k); return { ...p, twoHand: 1 - k, usePolarArm: 1, hipX: 8, torsoLean: 0.62, headPitch: -0.40, twist: 0.6, armAng: arm, armReach: lerp(56, 69.5, k), wristOff: lerp(-0.3, 0, k) - arm, bgHandX: 30, bgHandY: -104 }; } }, // the thrust of Light 3, held out at a run
  ga_portal: { dur: 0.80, frames: [], pose: (ch, t) => { const p = t < 0.36 ? makeRunPose(t * 1.6) : IDLE_KF; return { ...p, ...TWO, usePolarArm: 0, ...onShoulder(p, 1) }; } },
  frozen: { dur: 99, frames: [], pose: () => ({ ...IDLE_KF, usePolarArm: 0, hipY: -90, torsoLean: -0.16, headPitch: 0.24, fgHandX: 34, fgHandY: -120, swordAng: -0.70, bgHandX: 46, bgHandY: -134 }) }
});
ANIMS.ga_impale.frames = freeHand(ANIMS.ga_impale.frames).map(f => (f.t < 0.5 || f.t > 0.9 ? f : { ...f, bgHandX: 46, bgHandY: -120 }));
ANIMS.ga_impale.hand = { ...thrustArm([[0.23, 0.18], [0.30, 0.28], [0.37, 0.325], [0.45, 0.375], [0.54, 0.44], [1, 0.9]], ANIMS.ga_impale.frames, { two: [1, 1], near: true, tail: ANIMS.ga_impale.frames.filter(f => f.t > 0.5 && f.t < 1).map(armKey) }), grip: [[0, 1], [0.16, 0], [0.46, 0], [0.60, 1], [1, 1]] };
Object.keys(ANIMS).filter(k => /^ga_/.test(k) && ANIMS[k].frames.length).forEach(k => { compileFlow(ANIMS[k]); compileHand(ANIMS[k]); });
// WHAT IS HEARD, for the swings of everybody in sight: [sound, seconds into the move, pitch]. gsSounds() reads it from the state alone, so a move that is
// broken off stays silent, a hit-stop holds the sound back too, and others hear it without packets. What a blast or a rock sounds like is in ART_KINDS.
const GS_CUES = {
  gs_light1: [['thrust', 0.25]], gs_light2: [['swing', 0.20]], gs_light3: [['thrust', 0.12, 0.82]], gs_heavy: [['thrust', 0.38, 0.88]], gs_lift: [['swing', 0.60, 0.88]],
  gs_low: [['swing', 0.14, 1.12]], gs_rise: [['swing', 0.32, 0.94]], gs_spin: [['swing', 0, 1.12], ['swing', 0.38, 1.04]], gs_hurl: [['swing', 0.18, 0.92]], gs_wrench: [['wrench_out', 0.24]],
  gs_drag: [['drag', 0.03], ['swing', 0.32, 0.94]], gs_leap: [['swing', 0.10, 0.84]], gs_crash: [['slam', 0]],
  ga_thrust1: [['wind_thrust', 0.09]], ga_thrust2: [['wind_thrust', 0.08, 1.08]], ga_thrust3: [['wind_thrust', 0.18, 0.86]], ga_morph: [['dragon_roar', 0.02]], ga_portal: [['portal_step', 0.05]],
  ga_slam: [['swing', 0.15]], ga_flip: [['swing', 0.34, 0.88]], ga_crash: [['slam', 0], ['boom', 0]], ga_impale: [['thrust', 0.34, 0.88]], ga_loose: [['thrust', 0.16, 0.9]],
  ga_charge: [['charge_rush', 0]], ga_quake: [['swing', 0.38, 0.84]], ga_ice: [['thrust', 0.16, 1.1]],
  drk_claw: [['rex_claw', 0.10]], drk_tail: [['rex_tail', 0.18]], drk_crash: [['slam', 0, 0.9]]
};
// Sounds that last as long as something is held: after how many seconds the next take starts, over the end of the one before (their files fade in and out)
const HUMS = { tornado_hold: 9.3, flame: 2.65, frost: 2.65, holy_beam: 2.65, blood_drink: 2.65, lava: 2.65, boulder_roll: 2.65 };
const ART_HUMS = { lava: a => a.t < ART.meteor.lava - 0.7 && 'lava', boulder: a => !a.over && 'boulder_roll' }, humming = new Set(); // things in the world that sound as long as they are there
function keepHum(q, name) { // q.hum: what sounds now, or null
  if (q.hum && q.hum.name !== name) { q.hum.on.forEach(n => n.pause()); q.hum = null; }
  if (name && (!q.hum || fxClock - q.hum.at > HUMS[name])) { const n = AUDIO.playGs(name); q.hum = { name, at: fxClock, on: [...(q.hum ? q.hum.on.slice(-1) : []), ...(n ? [n] : [])] }; }
}
function artHums(still) {
  arts.forEach(a => { if (ART_HUMS[a.k]) humming.add(a); });
  humming.forEach(a => { const on = arts.includes(a); keepHum(a, on && !still && near(a.x) && AUDIO.isSfxOn() && ART_HUMS[a.k](a) || null); if (!on) humming.delete(a); });
}
function humOf(ch, q) {
  if (ch.state === 'ga_nado') return 'tornado_hold'; if (spraying(ch)) return { ma_flame: 'flame', ma_frost: 'frost', ma_beam: 'holy_beam' }[ch.state];
  if (gore.some(g => g.to === ch)) q.sip = fxClock; return fxClock - (q.sip ?? -9) < 0.25 ? 'blood_drink' : null; // blood on its way to his mace
}
const gsHeard = new Map(); // body -> { st, t: how far into it he was heard, hum: what sounds while he holds it }
function gsSounds() { // once a frame, from updateGhostArts()
  const all = artBodies(), still = isModalBlockingInput() && !bodyKeepsMoving(); if (all.some(ch => ch.gear && (holds(ch) === 'greatsword' || holds(ch) === 'mace'))) AUDIO.loadGs();
  artHums(still); for (const [ch, q] of gsHeard) if (!all.includes(ch)) { if (q.hum) q.hum.on.forEach(n => n.pause()); gsHeard.delete(ch); }
  for (const ch of all) {
    const q = gsHeard.get(ch) || { st: '', t: -1, hum: null }, t = ch.stateTime || 0, close = near(ch.x); gsHeard.set(ch, q);
    if (q.st !== ch.state || t < q.t - 0.15) { q.st = ch.state; q.t = -1; } // the packets set a clock back a little now and then: that is no new move
    if (close) for (const [name, at, rate = 1] of GS_CUES[ch.state] || []) if (at > q.t && t >= at && t < at + 0.25) AUDIO.playGs(name, rate * (0.97 + Math.random() * 0.06));
    q.t = Math.max(q.t, t); const hum = close && !still && AUDIO.isSfxOn() ? humOf(ch, q) : null;
    keepHum(q, hum);
  }
}
const DRAKE_MOVES = { drk_bite: 0.56, drk_claw: 0.50, drk_grab: 1.42, drk_fire: 9, drk_ember: 0.34, drk_tail: 0.80, drk_slam: 1.10, drk_dive: 9, drk_crash: 0.55, drk_morph: 1.02, drk_back: 0.48 };
Object.entries(DRAKE_MOVES).forEach(([k, dur]) => { ANIMS[k] = { dur, frames: [], pose: () => ({ ...IDLE_KF }) }; }); // his own pictures move him: DRAKE_PLAY

['thrust1', 'thrust2', 'thrust3', 'morph', 'ward', 'green', 'slam', 'flip', 'crash', 'impale', 'shout', 'nado', 'loose', 'charge', 'burst', 'portal', 'aura', 'quake', 'hand', 'meteor', 'ice'].forEach(k => { MOVES['ga_' + k] = { art: true }; });
Object.assign(MOVES, {
  drk_bite: { art: true, cost: 16, snd: 'light1' }, drk_claw: { art: true, cost: 14 }, drk_grab: { art: true, cost: 32 }, drk_fire: { art: true }, drk_ember: { art: true },
  drk_tail: { art: true, cost: 20 }, drk_slam: { art: true, cost: 34 }, drk_dive: { art: true, cost: 28, snd: 'jump_heavy' }, drk_crash: { art: true }, drk_morph: { art: true }, drk_back: { art: true }
});
Object.keys(MOVES).filter(k => /^ga_/.test(k)).forEach(k => SWING_STATES.add(k));
TOSSED.push('frozen'); FATES.add('freeze'); FATES.add('squeeze');

// =========================================================================
// THINGS LEFT IN THE WORLD
// =========================================================================
const arts = []; let artsPlace = null;
const ART_SENT = ['k', 'x', 'y', 'd', 's', 'id'];
function castArt(o) {
  const a = { d: player.facing, s: 1, id: '', ...o, t: 0, owner: player, mine: true, got: [] }; arts.push(a);
  tellFx('art', Object.fromEntries(ART_SENT.map(k => [k, a[k]]))); artBegins(a); return a;
}
function receiveArt(m, who, N) { // from receiveFx(): only to look at
  if (!m || !Object.prototype.hasOwnProperty.call(ART_KINDS, m.k) || arts.length > 40) return;
  const a = { k: m.k, x: N(m.x, -20000, 60000), y: N(m.y, -20000, 20000), d: m.d < 0 ? -1 : 1, s: N(m.s, 0, 3, 1), id: String(m.id || '').slice(0, 60), t: 0, owner: who, mine: false, got: [] };
  arts.push(a); artBegins(a);
}
function artBegins(a) { const K = ART_KINDS[a.k]; if (K.begin) K.begin(a); }
// Who is meant by an id in a packet
const artId = t => (t === pvp.remote ? 'foe' : t === enemy ? 'dummy' : t.pid || t.id || '');
function bodyById(id) {
  if (!id) return null; if (id === 'foe') return player; if (id === 'dummy') return enemy;
  if (bout.on && id === bout.me) return player;
  if ((partyLive() && id === party.pid) || (hosting() && id === 'h')) return player;
  return (duel() ? heroBodies() : partyHere()).find(p => p.pid === id) || findFoe(id);
}
const artBodies = () => [...heroBodies(), ...(duel() ? [] : partyHere()), ...(pvpOn() ? [pvp.remote] : [])];
const floorBy = (x, y, up = 70, down = 110) => { const g = groundUnder(x, y - up); return g && g.y - y < down ? g : null; };
const roofOver = (x, y) => { let h = 0; while (h < 640) { h += 40; if (inRock(x, y - h) || (inPassage() && y - h < passageRoof(x) + 30)) break; } return h; }; // how much air there is above a spot
// Hurts everybody in a box, each once per `got`. more(t): further options for the blow
function smite(x0, y0, x1, y1, got, dmg, heavy, more = () => ({}), skip = null) {
  let n = 0; const a = Math.min(x0, x1), b = Math.max(x0, x1);
  preyList().forEach(t => { if (got.includes(t) || t.skewer || (skip && skip(t))) return; const at = boxTouch(t, a, y0, b, y1); if (!at) return; got.push(t); n++; strike(t, dmg, heavy, { spot: at, special: true, ...more(t) }); });
  return n;
}
const away = (x, v) => t => ({ vx: (t.x >= x ? 1 : -1) * v * (canToss(t) ? 1 : 0.4) });
const wall = o => inRock(o.x, o.y) || o.x < 30 || o.x > getActiveWorldW() - 30;
const embers = (x, y, col, n, spread = 60, up = 200) => { for (let i = 0; i < (mobileGfx ? n >> 1 : n); i++) particles.push({ kind: 'spark', x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread * 0.6, vx: (Math.random() - 0.5) * 240, vy: -40 - Math.random() * up, life: 0.3 + Math.random() * 0.4, maxLife: 0.7, size: 1.5 + Math.random() * 2.5, color: col, floor: 1e9 }); };

// One picture of the effects sheet with its middle at x, y
function artPic(n, x, y, w, o = {}) {
  const img = spriteParts['art_' + n], a = o.a ?? 1; if (!img || a <= 0.01) return; const h = w * (o.sy ?? 1);
  ctx.save(); ctx.globalAlpha *= Math.min(1, a); if (o.add) ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); if (o.rot) ctx.rotate(o.rot); ctx.scale((o.d || 1) * (o.sx ?? 1), o.up || 1);
  ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
}
// The green energy blast (picture 4) with gold laid over it
function goldPic(x, y, w, o) {
  const src = spriteParts.art_4; if (!src) return;
  if (goldPic.src !== src) { const c = makeCanvas(src.width, src.height), g = c.getContext('2d'); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'color'; g.fillStyle = '#ffc21a'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(src, 0, 0); goldPic.src = src; spriteParts.art_gold = c; }
  artPic('gold', x, y, w, o);
}
const spun = t => ((t * 15) | 0) & 1 ? -1 : 1; // a whirl turned over again and again looks as if it were spinning
const gone = (t, from, to) => clamp((to - t) / (to - from), 0, 1);

// The ground bursts: burning lumps fly out of it, the rest boils up as one ball, rolls over into smoke, and little fires go on where it was
function burstOpen(a, back) {
  const B = setBlaze(a.x, a.y, back), s = a.s, n = mobileGfx ? 15 : 22; B.back = back; B.hot = 1;
  for (let i = 0; i < n; i++) { const q = (i + 0.5) / n * 2 - 1 + (Math.random() - 0.5) * 0.12, up = 1 - Math.abs(q) * 0.75, v = (560 + Math.random() * 520) * s; jet(B, a.x + q * 46 * s, a.y - 8, q * v * 0.95, -v * up * (0.7 + Math.random() * 0.6), (9 + 13 * up * Math.random()) * s, 0.16 + Math.random() * 0.30); }
  for (let i = 0; i < 9; i++) soot(B, a.x + (Math.random() - 0.5) * 120 * s, a.y - 60 - Math.random() * 70, (Math.random() - 0.5) * 120, -110 - Math.random() * 190, 26 + Math.random() * 22, 0.8 + Math.random() * 0.8);
  for (let i = 0; i < (mobileGfx ? 9 : 18); i++) particles.push({ kind: 'chip', x: a.x + (Math.random() - 0.5) * 80, y: a.y - 8, vx: (Math.random() - 0.5) * 760 * s, vy: -180 - Math.random() * 560, life: 0.7 + Math.random() * 0.6, maxLife: 1.3, size: 3 + Math.random() * 7, color: ['#2b211c', '#443429', '#5a4636'][i % 3], floor: a.y });
}
const G0 = a => Math.abs(a.x * 7 | 0) & 127; // no two fires stand alike
function burnLow(a, dt) {
  if (!artInSight(a.x)) return; const B = setBlaze(a.x, a.y, a.k === 'slam'), u = a.t / 1.15, s = a.s;
  if (a.t < 0.26) for (let i = 0; i < 5; i++) { const h = Math.random() ** 1.3 * clamp(a.t / 0.07, 0.3, 1); stoke(B, a.x + (Math.random() - 0.5) * 150 * (1 - h * 0.75) * s, a.y - 14 - h * 175 * s, (27 - 12 * h + Math.random() * 11) * s, 0.8 + Math.random() * 0.35); } // widest at the foot
  for (let i = 0; i < 9; i++) { const k = noiseAt(a.t * 60 + i * 31, i * 17), odd = noiseAt(i * 53, i * 29 + G0(a)), x = a.x + ((i - 4) * 23 * (1 - 0.35 * u) + (odd - 0.5) * 70) * s; if (k > 0.25 + 0.40 * u + 0.25 * odd) stoke(B, x, a.y - 6, (5 + 22 * k * (1.2 - odd)) * (1.1 - 0.6 * u) * s, 1.05 - 0.35 * u); }
}
// The stone out of the middle of the painted meteor; the fire round it is live
function meteorRock(x, y, turn, a) {
  const img = spriteParts.art_17; if (!img) return; const rock = stamp('meteor', 160, 160, c => { const r = img.width * 0.20; c.drawImage(img, img.width * 0.675 - r, img.height * 0.635 - r, r * 2, r * 2, 0, 0, 160, 160); c.globalCompositeOperation = 'destination-in'; const g = c.createRadialGradient(80, 80, 40, 80, 80, 78); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 160, 160); });
  ctx.save(); ctx.globalAlpha *= a; ctx.translate(x, y); ctx.rotate(turn); ctx.drawImage(rock, -56, -56, 112, 112); ctx.restore();
}

const ART_KINDS = {
  // ---- 1: the wind round each thrust ----
  wind: { long: 0.36, draw(a) {
    const o = a.owner, u = a.t / 0.36, w = (190 + 70 * u) * a.s, x = o.x + o.facing * (100 + 80 * easeOutCubic(clamp(u * 2, 0, 1)) * a.s), f = clamp(u / 0.12, 0, 1) * gone(u, 0.55, 1);
    artPic(1, x, o.y - 84, w, { d: o.facing, up: spun(a.t), a: f, add: true }); artPic(1, x + o.facing * 22, o.y - 84, w * 0.72, { d: o.facing, up: -spun(a.t + 0.03), a: f * 0.8 });
  } },
  // ---- 4: the second smash ----
  // Real fire (setBlaze() in js/blade-aura.js), never a picture of it: the user noticed that a painted blast does not move
  boom: { long: 1.15, begin(a) { shake = Math.max(shake, 18); embers(a.x, a.y - 40, '#ff9a3c', 26, 120, 380); if (artInSight(a.x)) burstOpen(a, false); }, tick(a, dt) { burnLow(a, dt); } },
  // The same behind him, so that the blade in the ground stays in sight
  slam: { long: 1.15, begin(a) { shake = Math.max(shake, 18); embers(a.x, a.y - 40, '#ff9a3c', 26, 120, 380); if (artInSight(a.x)) burstOpen(a, true); }, tick(a, dt) { burnLow(a, dt); } },
  // ---- 5: from the green blade ----
  blast: { long: 0.9, step(a, dt) {
    a.x += a.d * 860 * dt; if (smite(a.x - 50, a.y - 46, a.x + 50, a.y + 46, a.got, ART.blast, false, () => ({ color: '#39ff7a', vx: a.d * 220 }))) { castArt({ k: 'flash', x: a.x, y: a.y, d: a.d }); return true; }
    return wall(a);
  }, glide: 860, draw(a) { artPic(4, a.x - a.d * 14, a.y, 172 + Math.sin(a.t * 40) * 8, { d: a.d, up: spun(a.t * 0.7), a: clamp(a.t / 0.05, 0, 1) * gone(a.t, 0.7, 0.9), add: true }); if (Math.random() < 0.5) embers(a.x - a.d * 50, a.y, '#5dff97', 1, 40, 30); } },
  flash: { long: 0.24, begin(a) { spawnSparks(a.x, a.y, a.d, -0.4, 12, '#a8ffc4'); }, draw(a) { const u = a.t / 0.24; artPic(4, a.x, a.y, 150 + 130 * u, { d: a.d, a: 1 - u, add: true }); } },
  // ---- The High-Elf Blade (sword 3): the same blast with gold laid over it (user's choice, instead of a beam) ----
  goldblast: { long: 0.9, step(a, dt) {
    a.x += a.d * 860 * dt; if (smite(a.x - 50, a.y - 66, a.x + 50, a.y + 46, a.got, ART.gold, true, () => ({ color: '#ffe066', vx: a.d * 220 }))) { castArt({ k: 'goldflash', x: a.x, y: a.y, d: a.d }); return true; }
    return wall(a);
  }, glide: 860, draw(a) { goldPic(a.x - a.d * 14, a.y, 172 + Math.sin(a.t * 40) * 8, { d: a.d, up: spun(a.t * 0.7), a: clamp(a.t / 0.05, 0, 1) * gone(a.t, 0.7, 0.9), add: true }); if (Math.random() < 0.5) embers(a.x - a.d * 50, a.y, '#ffe066', 1, 40, 30); } },
  goldflash: { long: 0.24, begin(a) { spawnSparks(a.x, a.y, a.d, -0.4, 12, '#fff0b0'); }, draw(a) { const u = a.t / 0.24; goldPic(a.x, a.y, 150 + 130 * u, { d: a.d, a: 1 - u, add: true }); } },
  // ---- 6: a greatsword left in somebody, and what runs out of him ----
  // The sword is drawn by renderCharacter() behind his body, so that it goes through him (user's rule): stuckBlade(), woundWash()
  stuck: { long: ART.bleed.long + 0.5, begin(a) { a.on = a.on || bodyById(a.id); a.n = 0; if (a.on) { a.side = a.d * (a.on.facing || 1); const w = woundOf(a); spurt(w.out, w.dir, 16, 420); spurt(w.in, -w.dir, 9, 240); } }, step(a) {
    const e = a.on; if (e && e.hp > 0 && a.t >= (a.n + 1) * ART.bleed.every && a.n < ART.bleed.long / ART.bleed.every) { a.n++; strike(e, ART.bleed.tick, false, { dot: true, color: '#c4141c' }); }
  }, tick(a, dt) {
    const e = a.on; if (!e || e.hp <= 0 || e.state === 'death') { a.t = Math.max(a.t, ART.bleed.long); return; } if (a.t > ART.bleed.long || !artInSight(e.x) || e.exploded) return;
    const beat = Math.floor(a.t / ART.bleed.every); if (beat !== (a.beat || 0)) { a.beat = beat; AUDIO.playGs('bleed_tick', 0.92 + Math.random() * 0.16); }
    if (Math.random() < dt * (mobileGfx ? 9 : 20)) { const w = woundOf(a), back = Math.random() < 0.6; spurt(back ? w.out : w.in, (back ? 1 : -1) * w.dir * 0.25, 1, 70); } // runs out of both holes all the while
  }, draw(a) {
    const e = a.on; if (!e || e.exploded) return; const w = woundOf(a), beat = a.t % ART.bleed.every; if (e.kind === 'dragon') stuckBlade(a);
    if (beat < 0.34 && a.t < ART.bleed.long && e.hp > 0) { const k = gone(beat, 0.16, 0.34); artPic(5, w.out[0] + w.dir * 46, w.out[1] + 6, 118 + 70 * beat, { d: w.dir, rot: w.dir * 0.22, a: k }); artPic(5, w.in[0] - w.dir * 26, w.in[1] + 10, 70 + 40 * beat, { d: -w.dir, rot: -w.dir * 0.35, a: k * 0.9 }); }
  } },
  // A new sword is there: made on every screen by drawForged(), never sent
  forge: { long: 0.55, begin(a) { embers(a.x, a.y, '#c79bff', 26, 110, 260); embers(a.x, a.y, '#f1e6ff', 16, 150, 200); shake = Math.max(shake, 6); }, draw(a) {
    const u = a.t / 0.55, f = 1 - u, w = 120 + 300 * easeOutCubic(u); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = f * 0.9; ctx.translate(a.x, a.y); ctx.rotate(u * 1.4); ctx.drawImage(runeRing(), -w / 2, -w / 2, w, w); ctx.restore(); artPic(11, a.x, a.y, w * 1.15, { a: f * 0.8, add: true }); lightMote(a.x, a.y, 170 * f + 30, f);
  } },
  // ---- 7 ----
  shout: { long: 0.95, begin(a) { if (near(a.x)) AUDIO.playGs('war_shout'); shake = Math.max(shake, 12); spawnDust(a.x, a.y, 1, 8, 1.4); spawnDust(a.x, a.y, -1, 8, 1.4); }, draw(a) {
    for (const d of [1, -1]) for (let i = 0; i < 3; i++) { const u = (a.t - i * 0.17) / 0.55; if (u <= 0 || u >= 1) continue; const w = 130 + 300 * u; artPic(6, a.x + d * (40 + 300 * easeOutCubic(u)), a.y - 118, w, { d, a: 0.95 * gone(u, 0.35, 1) * clamp(u / 0.1, 0, 1), add: true }); }
  } },
  // ---- 8: s is the charge, 0 to 1 ----
  spike: { long: 1.05, begin(a) { if (near(a.x)) AUDIO.playGs('tornado_launch', 1.15 - 0.2 * a.s); }, step(a, dt) {
    a.x += a.d * 900 * dt; const r = 34 + 62 * a.s; smite(a.x - 70 - 60 * a.s, a.y - r - 28, a.x + 90 + 90 * a.s, a.y + r, a.got, Math.round(lerp(...ART.nado.dmg, a.s)), a.s > 0.35, () => ({ color: '#bcd4ff', vx: a.d * lerp(260, 760, a.s), kbUp: a.s > 0.7 ? 260 : 0 })); return a.t > 0.55 + 0.5 * a.s || wall(a);
  }, glide: 900, draw(a) {
    const w = 190 + 270 * a.s, end = 0.55 + 0.5 * a.s, f = clamp(a.t / 0.05, 0, 1) * gone(a.t, end - 0.14, end); artPic(8, a.x, a.y, w, { d: a.d, up: spun(a.t), a: f }); artPic(8, a.x - a.d * w * 0.12, a.y, w * 1.12, { d: a.d, up: -spun(a.t), a: f * 0.45, add: true }); if (Math.random() < 0.7) embers(a.x - a.d * w * 0.3, a.y, Math.random() < 0.5 ? '#ffe9a8' : '#cfe0ff', 1, w * 0.4, 50);
  } },
  // ---- 9 ----
  mist: { long: 0.75, begin(a) { if (near(a.x)) AUDIO.playGs('boom', 1.05); shake = Math.max(shake, 15); embers(a.x, a.y, '#ff3b3b', 24, 90, 260); for (let i = 0; i < 8; i++) particles.push({ kind: 'mist', x: a.x, y: a.y, vx: (Math.random() - 0.5) * 460, vy: (Math.random() - 0.5) * 300, life: 0.7, maxLife: 0.9, size: 22 + Math.random() * 22, color: '#a81414', floor: 1e9 }); }, draw(a) {
    const u = a.t / 0.75, w = 150 + 300 * easeOutCubic(u); artPic(9, a.x, a.y, w, { rot: u * 0.8, a: gone(u, 0.35, 1) }); artPic(9, a.x, a.y, w * 0.8, { rot: -u * 1.2, a: gone(u, 0.1, 0.7), add: true });
  } },
  // ---- 10 ----
  portal: { long: 0.80, begin(a) { embers(a.x, a.y - 95, '#b46bff', 18, 90, 160); }, draw(a) {
    const u = a.t / 0.80, open = easeOutCubic(clamp(u / 0.22, 0, 1)) * easeOutCubic(gone(u, 0.72, 1)), w = 262 + Math.sin(a.t * 26) * 5; artPic(10, a.x, a.y - 100, w, { sx: open * 0.95, sy: 0.96, a: 1 }); artPic(10, a.x, a.y - 100, w * 1.05, { sx: open, up: -1, a: 0.45, add: true });
  } },
  // ---- 11 ----
  ring: { long: 0.50, begin(a) { if (near(a.x)) AUDIO.playGs('wave'); shake = Math.max(shake, 14); kickCamera(0, 6, 0.012); for (const d of [1, -1]) spawnDust(a.x + d * 50, a.y, d, 12, 1.6); }, draw(a) {
    const u = a.t / 0.50, w = 130 + 560 * easeOutCubic(u), f = gone(u, 0.35, 1); artPic(11, a.x, a.y - 74, w, { a: f, add: true }); artPic(11, a.x, a.y - 74, w * 0.72, { a: f * 0.8, add: true }); artPic(11, a.x, a.y - 14, w * 1.05, { sy: 0.5, a: f * 0.7, add: true });
  } },
  // ---- 12: cracks run out both ways, then all of it goes up ----
  quake: { long: 2.1, begin(a) {
    a.segs = [{ x: a.x, y: a.y, at: 0 }]; for (const d of [1, -1]) { let y = a.y; for (let i = 1; i <= ART.quake.side; i++) { const x = a.x + d * i * ART.quake.gap, g = floorBy(x, y, 60, 60); if (!g || inRock(x, y - 40)) break; y = g.y; a.segs.push({ x, y, at: i * 0.09, slope: g.slope }); } } a.light = []; a.loud = 0; if (near(a.x)) { AUDIO.playGs('slam'); AUDIO.playGs('rumble'); }
  }, step(a) {
    a.segs.forEach(q => { if (a.t >= q.at && a.t < ART.quake.wait) smite(q.x - 85, q.y - 34, q.x + 85, q.y + 12, a.light, ART.quake.crack, false, t => ({ color: '#d4a373', kbMult: 0.4 }), t => t.onGround === false); });
    if (a.t >= ART.quake.wait && a.t < ART.quake.wait + 0.25) a.segs.forEach(q => smite(q.x - 95, q.y - 130, q.x + 95, q.y + 12, a.got, ART.quake.dmg, true, t => ({ color: '#d4a373', kbMult: 0.3, kbUp: canToss(t) ? ART.quake.up : 200 }), t => t.onGround === false && !t.kind));
  }, tick(a) { // seen and heard by everybody
    if (a.t < ART.quake.wait) { if (near(a.x)) shake = Math.max(shake, 5 + 6 * a.t); if (Math.random() < 0.25) { const q = a.segs[(Math.random() * a.segs.length) | 0]; if (a.t > q.at) spawnDust(q.x + (Math.random() - 0.5) * 100, q.y, Math.random() < 0.5 ? 1 : -1, 1, 1); } }
    else if (!a.loud) { a.loud = 1; if (near(a.x)) { AUDIO.playGs('erupt'); shake = Math.max(shake, 24); kickCamera(0, 11, 0.014); } a.segs.forEach((q, i) => { if (!mobileGfx || i % 2 === 0) { spawnDust(q.x, q.y, 1, 4, 1.7); embers(q.x, q.y - 20, '#ffb066', 6, 90, 420); } }); }
  }, floor(a) { a.segs.forEach((q, i) => { const u = (a.t - q.at) / 0.16; if (u <= 0) return; artPic(12, q.x, q.y - 27, 250 * (0.5 + 0.5 * easeOutCubic(clamp(u, 0, 1))), { d: i & 1 ? 1 : -1, sy: 0.62, rot: Math.atan(q.slope || 0), a: gone(a.t, 1.45, 2.1) }); }); },
  draw(a) { const t = a.t - ART.quake.wait; if (t < 0) return; a.segs.forEach((q, i) => { const u = (t - (i % 3) * 0.04) / 0.62; if (u <= 0 || u >= 1) return; const w = [300, 230, 265, 205, 250][i % 5] * (0.6 + 0.5 * easeOutCubic(u)); artPic(13, q.x, q.y - w * 0.40, w, { d: i & 1 ? 1 : -1, a: gone(u, 0.5, 1) }); }); } },
  // ---- 13: s 1: somebody is held, 0: too big, or nobody ----
  hand: { long: 2.6, begin(a) { if (near(a.x)) AUDIO.playGs('hand_rise'); }, step(a, dt) {
    if (!a.took && a.t >= 0.34) { a.took = true; const n = smite(a.x - 58, a.y - 190, a.x + 58, a.y + 8, a.grab = [], ART.hand.grab, true, () => ({ color: '#a7e05a', kbMult: 0, fate: 'squeeze' })); if (n) AUDIO.playAttack('block'); }
    if (a.grab && !visiting()) a.grab.forEach(t => { if (t.grip > 0 && t !== player && !t.pid) t.x = lerp(t.x, a.x + a.d * 10, 1 - Math.exp(-14 * dt)); });
    if (!a.blew && a.t >= HAND_BLOWS) { a.blew = true; smite(a.x - 125, a.y - 250, a.x + 125, a.y + 10, a.got, ART.hand.dmg, true, t => ({ color: '#a7e05a', kbUp: canToss(t) ? 300 : 0, ...away(a.x, 420)(t) })); }
  }, tick(a) {
    for (const [n, at, r] of [[1, 0.40, 1], [2, 1.08, 0.86]]) if (a.t >= at && !(a.crush >= n)) { a.crush = n; if (near(a.x)) AUDIO.playGs('hand_squeeze', r); }
    if (!a.up) { a.up = 1; spawnDust(a.x, a.y, 1, 10, 1.6); spawnDust(a.x, a.y, -1, 10, 1.6); if (near(a.x)) shake = Math.max(shake, 8); }
    if (a.t > 0.42 && a.t < HAND_BLOWS && Math.random() < 0.3) embers(a.x, a.y - 150, '#b7f06a', 1, 90, 60);
    if (!a.loud && a.t >= HAND_BLOWS) { a.loud = 1; if (near(a.x)) { AUDIO.playGs('boom', 0.92); shake = Math.max(shake, 17); kickCamera(0, 7, 0.010); } embers(a.x, a.y - 140, '#a7e05a', 26, 130, 320); }
  }, draw(a) {
    const w = 330, rise = easeOutCubic(clamp(a.t / 0.30, 0, 1)), shut = a.t > 0.40, squeeze = shut && a.t < HAND_BLOWS ? Math.sin(a.t * 38) * 2.2 : 0, f = gone(a.t, HAND_BLOWS + 0.05, HAND_BLOWS + 0.30);
    if (f > 0) { ctx.save(); ctx.beginPath(); ctx.rect(a.x - 240, a.y - 420, 480, 432); ctx.clip(); artPic(shut ? 15 : 14, a.x + squeeze, a.y - w * 0.43 + (1 - rise) * w * 0.9, w, { d: a.d, sx: shut ? 1 - Math.max(0, 0.06 - (a.t - 0.40) * 0.3) : 1, a: f }); ctx.restore(); }
    const u = (a.t - HAND_BLOWS) / 0.6; if (u > 0 && u < 1) { const v = 170 + 330 * easeOutCubic(u); artPic(16, a.x, a.y - 145, v, { rot: u * 0.7, a: gone(u, 0.35, 1) }); artPic(16, a.x, a.y - 145, v * 0.75, { rot: -u, a: gone(u, 0.1, 0.8), add: true }); }
  } },
  // ---- 14: s: how high the roof is above the spot, in units of 640 ----
  meteor: { long: 1.25, begin(a) { if (near(a.x)) AUDIO.playGs('meteor_fall'); }, step(a) {
    if (a.hit || a.t < METEOR.lands) return; a.hit = true; const R = ART.meteor.r; smite(a.x - R, a.y - 190, a.x + R, a.y + 14, a.got, ART.meteor.dmg, true, t => ({ color: '#ff7a1a', kbUp: canToss(t) ? 420 : 120, ...away(a.x, 460)(t) })); if (a.t > 90) return true; /* turned back by a mirror */ castArt({ k: 'boom', x: a.x, y: a.y, s: 1.25 }); castArt({ k: 'lava', x: a.x, y: a.y });
  }, tick(a) {
    if (a.t > METEOR.falls && a.t < METEOR.lands) { const [x, y] = meteorAt(a); embers(x, y, '#ffae42', 2, 50, 60); if (artInSight(a.x)) { const B = setBlaze(a.x, a.y), was = a.tail || [x, y]; for (let i = 0; i < 5; i++) stoke(B, lerp(was[0], x, i / 4), lerp(was[1], y, i / 4), 34 + Math.random() * 8, 1); B.hot = Math.max(B.hot, 0.35); a.tail = [x, y]; } if (near(a.x)) shake = Math.max(shake, 5); }
    if (!a.loud && a.t >= METEOR.lands) { a.loud = 1; if (near(a.x)) { AUDIO.playGs('boom', 0.88); AUDIO.playGs('slam', 0.92); shake = Math.max(shake, 26); kickCamera(0, 12, 0.016); } groundStrike(a.x, a.y, a.d, 1.7); }
  }, floor(a) { if (a.t < METEOR.lands) { const k = clamp(a.t / 0.3, 0, 1) * (0.55 + 0.25 * Math.sin(a.t * 22)), r = 150; ctx.save(); ctx.translate(a.x, a.y + 2); ctx.scale(1, 0.18); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(0, 0, 10, 0, 0, r); g.addColorStop(0, `rgba(255,150,40,${0.75 * k})`); g.addColorStop(0.75, `rgba(255,70,10,${0.45 * k})`); g.addColorStop(1, 'rgba(255,60,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.restore(); } },
  draw(a) { if (a.t < METEOR.falls || a.t >= METEOR.lands) return; const [x, y, u] = meteorAt(a); meteorRock(x, y, a.t * 7 * a.d, clamp(u / 0.12, 0, 1)); } },
  lava: { long: ART.meteor.lava, step(a) {
    const n = Math.floor(a.t / 0.5); if (n === a.n) return; a.n = n; if (!n) return;
    preyList().forEach(t => { if (t.onGround === false || (t.kind && t.kind !== 'dragon' && CREATURES[t.kind].flies) || !boxTouch(t, a.x - 112, a.y - 26, a.x + 112, a.y + 14)) return; strike(t, ART.meteor.burn, false, { dot: true, color: '#ff7a1a' }); });
  }, tick(a, dt) {
    if (Math.random() < 0.22) embers(a.x + (Math.random() - 0.5) * 170, a.y, '#ff8a2a', 1, 20, 130);
    if (artInSight(a.x) && a.t < ART.meteor.lava - 0.9) { const B = setBlaze(a.x, a.y); B.hot = Math.max(B.hot, 0.16); for (let i = 0; i < 7; i++) { const k = noiseAt(a.t * 26 + i * 37, i * 19); if (k > 0.42) stoke(B, a.x + (i - 3) * 31 + Math.sin(a.t * 2 + i * 2) * 9, a.y - 5 + (i & 1) * 5, 7 + 10 * k, 0.55 + 0.6 * k); } } // tongues of flame run over it
  },
  floor(a) { const L = ART.meteor.lava, k = clamp(a.t / 0.25, 0, 1), f = gone(a.t, L - 0.9, L), g = floorBy(a.x, a.y); artPic(18, a.x, a.y - 31, 290 * (0.6 + 0.4 * easeOutCubic(k)), { sy: 0.60, rot: Math.atan(g ? g.slope : 0), a: f }); artPic(18, a.x, a.y - 31, 290, { sy: 0.60, rot: Math.atan(g ? g.slope : 0), a: f * (0.18 + 0.14 * Math.sin(a.t * 5)) * k, add: true }); } },
  // ---- 15 ----
  icicle: { long: 1.1, begin(a) { if (near(a.x)) AUDIO.playGs('ice_throw'); }, step(a, dt) {
    a.x += a.d * 980 * dt; if (smite(a.x - 40, a.y - 22, a.x + 66, a.y + 22, a.got, ART.ice.dmg, false, () => ({ color: '#bfeaff', kbMult: 0.3, fate: 'freeze' }), () => a.got.length > 0)) { castArt({ k: 'shards', x: a.x + a.d * 50, y: a.y, d: a.d }); return true; }
    if (wall(a)) { castArt({ k: 'shards', x: a.x, y: a.y, d: a.d }); return true; }
  }, glide: 980, draw(a) { artPic(19, a.x - a.d * 20, a.y, 200, { d: a.d, a: clamp(a.t / 0.05, 0, 1) * gone(a.t, 0.95, 1.1) }); if (Math.random() < 0.7) embers(a.x - a.d * 60, a.y, '#d8f4ff', 1, 40, 20); } },
  shards: { long: 0.3, begin(a) { if (near(a.x)) AUDIO.playGs('ice_shatter'); iceChips(a.x, a.y, 14); }, draw(a) { const u = a.t / 0.3; artPic(19, a.x, a.y, 150 + 90 * u, { d: a.d, a: (1 - u) * 0.8, add: true }); } }
};
const FORGE = { from: 0.70, to: 1.08 }; // s into ga_impale: the new sword takes shape
const HAND_BLOWS = 0.34 + ART.hand.hold, METEOR = { falls: 0.62, lands: 0.98 };
const near = x => Math.abs(x - player.x) < 1500;
const meteorAt = a => { const u = clamp((a.t - METEOR.falls) / (METEOR.lands - METEOR.falls), 0, 1), e = u * u, h = 640 * a.s; return [a.x - a.d * h * 0.75 * (1 - e), a.y - 40 - h * (1 - e), u]; };
function iceChips(x, y, n) { for (let i = 0; i < n; i++) particles.push({ kind: 'chip', x: x + (Math.random() - 0.5) * 50, y: y + (Math.random() - 0.5) * 60, vx: (Math.random() - 0.5) * 520, vy: -60 - Math.random() * 340, life: 0.4 + Math.random() * 0.5, maxLife: 0.9, size: 3 + Math.random() * 6, color: Math.random() < 0.5 ? '#dff6ff' : '#8fd0ee', floor: y + 120 }); }

let boltNow = null; // what is flying while its blow is dealt: a mirror shield sends it back (js/mace-arts.js)
function runArt(a, dt) { // true: over
  const K = ART_KINDS[a.k]; a.t += dt; if (K.tick) K.tick(a, dt);
  if (a.mine) { if (K.step && a.owner.hp > 0) { boltNow = BOLTS.has(a.k) ? a : null; let over; try { over = K.step(a, dt) === true; } finally { boltNow = null; } if (over) return true; } } else if (K.glide) { a.x += a.d * K.glide * dt; if (wall(a)) return true; }
  return a.t >= K.long;
}
function clearArts() { arts.length = puffs.length = gore.length = 0; clearBlazes(); player.allies = null; }
// For `player`, from updateCasts(): what he has cast, and what is on him
function updateArts(dt) {
  if (artsPlace !== activeRegion || (gameMode !== 'story' && arts.some(a => a.on && a.on.id))) { artsPlace = activeRegion; clearArts(); }
  else updateBow(dt);
  if (isModalBlockingInput() && !bodyKeepsMoving()) return;
  const b = player.buffs, was = b.drake, wardWas = b.ward;
  if (player.state === 'death' || player.hp <= 0) { b.ward = b.green = b.roar = b.drake = 0; player.ice = player.grip = 0; }
  for (const k of ['ward', 'green', 'roar', 'drake']) if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
  const rest = player.artRest || (player.artRest = {}); for (const id in rest) if (rest[id] > 0) rest[id] = Math.max(0, rest[id] - dt);
  if (wardWas > 0 && !(b.ward > 0)) rest[18] = ART_LIST[18].rest;
  if (b.green > 0) player.wasGreen = true; else if (player.wasGreen) { player.wasGreen = false; rest[20] = ART_LIST[20].rest; }
  if (b.green > 0 && player.gear.sword !== 20) b.green = 0;
  if (b.drake > 0 && player.gear.sword !== 17) b.drake = 0;
  if (was > 0 && !(b.drake > 0)) drakeEnds();
  if (b.ward > 0) holdWard(dt); maceBuffs(dt);
  if (b.green > 0 && player.state === 'gs_light1') { if (player.stateTime < 0.1) player.blasted = false; else if (!player.blasted && player.stateTime >= ANIMS.gs_light1.dur * ANIMS.gs_light1.contact) { player.blasted = true; castArt({ k: 'blast', x: player.x + player.facing * 150, y: player.y - 112 }); castSkillSound(1); } }
  for (let i = arts.length - 1; i >= 0; i--) { const a = arts[i]; if (a && a.mine && a.owner === player && runArt(a, dt)) { const at = arts.indexOf(a); if (at >= 0) arts.splice(at, 1); } }
}
// Once a frame, from updateSharedFx()
function updateGhostArts(dt) {
  gsSounds(); fighterVoices(); drakeFlames(); mountFlames(); if (player.gear.sword >= 31 && player.gear.sword <= 45) { AUDIO.loadGs(); if ([32, 40, 44].includes(player.gear.sword)) readyBlazes(); } maceWorld(dt); updateBlazes(dt); if ([17, 19, 29].includes(player.gear.sword)) readyBlazes();
  for (let i = arts.length - 1; i >= 0; i--) if (!arts[i].mine && runArt(arts[i], dt)) arts.splice(i, 1);
  if (gameMode !== 'story' && enemy.taunt && enemy.taunt.until > fxClock) enemy.aiTimer = Math.min(enemy.aiTimer, 0.2);
}

// ---- The holy ward: nothing gets through, and what tries is thrown back ----
function wardFlash(x, y, heavy = false) { player.wardAt = fxClock; if (domed(player)) domeHit(heavy); spawnSparks(x, y, Math.sign(x - player.x), -0.4, 16, '#ffe9a0'); if (!(fxClock - (player.wardRang || -9) < 0.12)) { player.wardRang = fxClock; AUDIO.playAttack('block'); } shake = Math.max(shake, 5); }
function holdWard(dt) {
  player.invuln = Math.max(player.invuln, 0.12); player.burnTimer = 0; const cy = player.y - 90;
  if (gameMode === 'story' && !invading()) [...roomEnemies, dungeonBoss].forEach(e => { if (e && e.hp > 0) bounceOff(e, dt); }); else if (gameMode !== 'story' && enemy.enabled && enemy.hp > 0 && !pvpOn()) bounceOff(enemy, dt);
  acidShots.forEach(s => { if (!s.turned && Math.hypot(s.x - player.x, s.y - cy) < 125) { s.turned = true; s.vx = -s.vx; s.vy = -Math.abs(s.vy) * 0.4 - 80; wardFlash(s.x, s.y); } });
  ghosts.shots.forEach(s => { if (!s.turned && !s.stuck && Math.hypot(s.x - player.x, s.y - cy) < 125) { s.turned = true; s.vx = -s.vx; s.vy = -Math.abs(s.vy) * 0.4; wardFlash(s.x, s.y); } });
}
function bounceOff(e, dt) {
  if (e.kind === 'dragon' || Math.abs(e.y - player.y) > 220 || Math.abs(e.x - player.x) > 230 * (e.size || e.renderScale || 1)) return;
  const m = e.kind && creatureMove(e), a = ANIMS[e.state], at = m ? m.hit && m.hit.t0 : ['light1', 'light2', 'light3', 'heavy'].includes(e.state) && a && a.contact ? a.dur * a.contact : 0;
  if (!at || (player.x - e.x) * e.facing < -30 || e.stateTime < at || e.stateTime - dt * 1.5 >= at || fxClock - (e.bounced || -9) < 0.25) return;
  e.bounced = fxClock; const d = e.x >= player.x ? 1 : -1; e.hitApplied = true; wardFlash(player.x + d * 92, e.y - 110, e.state === 'heavy' || Boolean(m && m.hit.heavy));
  if (domed(player)) { if (!visiting()) domeThrows(e); else { const f = player.facing; player.facing = d; strike(e, 1, true, { special: true, kbMult: 1, vx: d * MACE.dome.push }); player.facing = f; } return; }
  if (!visiting()) { e.vx = d * (canToss(e) ? 420 : 140); if (!e.kind && canToss(e)) startAction(e, 'hurt_light'); }
}

// =========================================================================
// WHAT BECOMES OF THE VICTIM
// =========================================================================
const canFreeze = e => e === player || heroBodies().includes(e) || e === enemy || (!isBossBody(e) && !e.title); // everything but bosses (user's rule), spiders too
const heldNow = e => e.ice > 0 || e.grip > 0 || e.root > 0; // root: a bow's roots or bone cage (js/bow-arts.js)
function holdBody(e, how, sec) { // from suffer()
  const him = e === player || heroBodies().includes(e); e.toss = null; e.skewer = null; e.vx = 0; e[how] = him ? Math.min(sec, ART.held) : sec; if (e.telegraphTimer > 0) e.telegraphTimer = 0;
  startAction(e, e.kind ? 'hurt_heavy' : 'frozen'); if (e.kind) e.stagger = sec + 1; if (how === 'ice') { iceChips(e.x, e.y - 90, 10); if (near(e.x)) AUDIO.playGs('ice_freeze'); }
}
// First thing tossStep() asks. True: he is held and nothing else moves him this frame
function heldStep(e, dt) {
  if (!heldNow(e)) return false; if (e.hp <= 0) { e.ice = e.grip = e.root = 0; return false; }
  const grip = e.grip > 0, iced = e.ice > 0, him = e === player; if (e.root > 0) e.root = Math.max(0, e.root - dt); if (e.ice > 0) e.ice = Math.max(0, e.ice - dt); if (e.grip > 0) e.grip = Math.max(0, e.grip - dt); e.vx = 0;
  if (e.kind) { if (!e.state.startsWith('hurt')) startAction(e, 'hurt_heavy'); e.stagger = 1; e.stateTime = 0.06; } else if (e.state !== 'frozen') startAction(e, 'frozen');
  if (!him) {
    const f = floorUnder(e); if (grip) { e.y = lerp(e.y, f - 146, 1 - Math.exp(-14 * dt)); e.vy = 0; e.onGround = false; }
    else if (!(e.kind && CREATURES[e.kind].flies)) { if (e.y < f - 1) { e.vy = (e.vy || 0) + 1380 * dt; e.y = Math.min(f, e.y + e.vy * dt); } else { e.y = f; e.vy = 0; e.onGround = true; } }
  }
  if (!heldNow(e)) { if (iced) iceChips(e.x, e.y - 90, 16); e.state = 'idle'; e.stateTime = 0; if (e.kind) e.stagger = 0; if (!him) e.vy = 0; else e.invuln = Math.max(e.invuln, 0.6); return false; }
  return true;
}
// A blow on somebody in the ice: it bursts. Returns the extra damage
function breakIce(e) { if (!(e.ice > 0)) return 0; e.ice = 0; if (e.kind) e.stagger = 0; iceChips(e.x, e.y - 90, 34); if (near(e.x)) AUDIO.playGs('ice_shatter'); shake = Math.max(shake, 9); return ART.ice.shatter; }
// Bleeding, burning ground: it hurts, but nobody staggers
function drip(e, c = '#c4141c') { for (let i = 0; i < (mobileGfx ? 5 : 10); i++) particles.push({ kind: c === '#c4141c' ? 'blood' : 'spark', isBlood: c === '#c4141c', x: e.x + (Math.random() - 0.5) * 24, y: e.y - 95 + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 260, vy: -60 - Math.random() * 200, life: 0.5, maxLife: 0.6, size: 2 + Math.random() * 2.5, color: c, floor: floorUnder(e) }); }
function dotMob(e, dmg, opts, by) {
  if (opts.color === FIRE_RED) setAlight(e, null, by.facing);
  if (opts.fate !== 'frost') drip(e, opts.color); if (visiting()) { tellHost({ k: 'mob', id: e.id, d: dmg, h: false, ...blowPacket(opts) }); return; }
  e.hp = Math.max(0, e.hp - dmg); if (e.hp <= 0) mobFalls(e, by.facing, false, 0.5); else if (opts.fate) suffer(e, opts.fate, by);
}
function dotPlayer(dmg, color, foe) { if (player.invuln > 0 || player.state === 'death') return; player.hp = Math.max(0, player.hp - softened(dmg, true)); drip(player, color); if (color === FIRE_RED) setAlight(player, null, foe.facing); if (player.hp <= 0) killPlayer(false, foe.facing); }
// Shouted at: whoever is close enough goes for the shouter. The host's game decides it for enemies
function tauntAround(by) { [...roomEnemies, ...regionBosses].forEach(e => { if (e.hp > 0 && !gateShields(e) && Math.abs(e.x - by.x) < ART.roar.range && Math.abs(e.y - by.y) < 260 && Boolean(e.deep) === inPassage(by)) { e.taunt = { by, until: fxClock + ART.roar.long }; if (e.kind !== 'dragon') e.awake = true; } }); }
// From aimAt(): the one who shouted, while it lasts
function tauntedBy(e) {
  const T = e.taunt; if (!T) return null; if (T.until < fxClock || T.by.hp <= 0 || T.by.state === 'death' || (T.by.pid && !T.by.here)) { e.taunt = null; return null; }
  if (!e.title && !isBossBody(e) && e.aiTimer > 0.25) e.aiTimer = 0.25; return T.by; // light blows, one after another; champions and bosses keep their own rhythm
}
const spamsLight = e => Boolean(e.taunt) && !e.title;

// ---- Who throws those on his blade or in his jaws, when, and how ----
const HOLDERS = { gs_lift: ANIMS.gs_lift.dur * 0.655, ga_charge: 99, ga_burst: 0.17, drk_grab: 1.05 };
const heldUntil = by => HOLDERS[by.state];
function throwOff(e, by) { // false: he only drops
  const d = by.facing; if (by.hp <= 0) return false;
  if (by.state === 'gs_lift') toss(e, -d * 640, -300, { dmg: 26, by });
  else if (by.state === 'ga_burst' || by.state === 'ga_charge') toss(e, d * 700, -330, { dmg: ART.charge.burst, by });
  else if (by.state === 'vg_fling') toss(e, d * 640, -330, { dmg: VANGUARD.charge.fling, by }); // js/vanguard.js
  else if (by.state === 'drk_grab') toss(e, d * 940, -360, { dmg: 34, bowl: 22, by });
  else return false; return true;
}

// =========================================================================
// THE MOVES
// =========================================================================
const inFront = (range, back = 60) => preyList().filter(t => { const dx = (t.x - player.x) * player.facing; return dx > -back && dx < range && Math.abs(t.y - player.y) < 260; }).sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0] || null;
function swordArt() { // Q with a greatsword in hand
  const id = player.gear.sword, A = ART_LIST[id]; if (!A || player.state === 'death') return;
  if (drakeOn(player)) { if (STANDING.includes(player.state) && player.buffs.drake < ART.drake - 0.8) player.buffs.drake = 0.001; return; } // back early
  if (!player.onGround || !STANDING.includes(player.state)) return;
  const wait = (player.artRest && player.artRest[id]) || 0; if (wait > 0 || (id === 18 && warded(player)) || (id === 20 && onHim(player, 'green'))) { showWorldToast(wait > 0 ? `${A.name.replace(/ \(.*/, '').toUpperCase()}: ${Math.ceil(wait)}s` : 'ALREADY ACTIVE', 900); return; }
  if (id === 17 && !drakeFits()) { showWorldToast('NOT ENOUGH ROOM HERE', 1200); return; }
  if (!payArt(id)) return; // mana, and a little stamina (js/stats.js)
  beginMove2(A.go, true); player.artHits = [];
  if (id === 17) AUDIO.loadWyrm();
}
const PORTAL = { step: 0.30, jump: 0.40, out: 0.46 };
const veiled = ch => ch.state === 'ga_portal' && ch.stateTime > PORTAL.step + 0.06 && ch.stateTime < PORTAL.out;
// Far enough behind him to be clear of his body, near enough for the next cut (user's wish): 145. Behind him, on his own ground, not in the rock and not through a boss's gate. Null: no such place
function behind(t) {
  for (const d of [-(t.facing || 1), t.facing || 1]) {
    const x = (t.tx ?? t.x) + clamp(t.vx || 0, -300, 300) * 0.08 + d * (145 + (t.girth || 0) * 0.7), g = floorBy(x, t.y, 60, 90); if (!g || x < 80 || x > getActiveWorldW() - 80 || inRock(x, g.y - 60) || (gameMode === 'story' && inPassage({ x, y: g.y - 40 }) !== inPassage())) continue;
    const m = mateUp(); if (m && Math.abs(x - m.x) > leashLong()) continue; return { x, y: g.y, d: t.x >= x ? 1 : -1 };
  }
  return null;
}
function portalOut() {
  const from = player.x, y0 = player.y, f = player.facing, t = preyList().filter(e => e.kind !== 'dragon' && Math.abs(e.x - from) < ART.portal.range && Math.abs(e.y - y0) < 240).sort((a, b) => Math.abs(a.x - from) - Math.abs(b.x - from) + ((b.x - from) * f > 0 ? 200 : 0) - ((a.x - from) * f > 0 ? 200 : 0))[0];
  let to = t && behind(t);
  if (!to) for (let d = 260; d >= 60 && !to; d -= 50) { const x = from + f * d, g = floorBy(x, y0, 60, 90), m = mateUp(); let clear = Boolean(g) && x > 80 && x < getActiveWorldW() - 80 && !(m && Math.abs(x - m.x) > leashLong()); for (let q = 20; q <= d && clear; q += 20) if (inRock(from + f * q, y0 - 70)) clear = false; if (clear) to = { x, y: g.y, d: f }; }
  if (!to) to = { x: from, y: y0, d: f };
  player.x = to.x; player.y = to.y; player.facing = to.d; if (gameMode === 'story') holdAtGate(from); player.vx = player.vy = 0; pvpRival.side = 0; rivalsHere().forEach(r => { r.rival = null; }); castArt({ k: 'portal', x: player.x - player.facing * 6, y: player.y });
}
// One frame of a move from here, for `player`: called by weaponStep()
function artStep(dt, moveDir, m) {
  const st = player.state, a = ANIMS[st], t = player.stateTime, u = t / a.dur, f = player.facing, hits = player.artHits || (player.artHits = []); let driven = false;
  const once = (k, at) => { if (t < at) return false; const s = player.artDone || (player.artDone = {}); if (s.st !== st || s.from > t) player.artDone = { st }; player.artDone.from = t; if (player.artDone[k]) return false; return (player.artDone[k] = true); };
  if (player.artDone && (player.artDone.st !== st || player.artDone.from > t)) player.artDone = null;
  const drive = (v, stop = 120) => { driven = true; player.vx = lerp(player.vx, f * v * lungeRoom(player, stop), 1 - Math.exp(-30 * dt)); };
  const go = next => { beginMove2(next, true); player.artHits = []; };
  if (st.startsWith('drk_')) { drakeStep(dt, st, t, once, drive); return; } if (st.startsWith('ba_')) { bowStep(dt, st, t, once, drive, moveDir); return; } if (st.startsWith('ma_')) { maceStep(dt, st, t, once, drive, moveDir); return; }

  if (st.startsWith('ga_thrust')) {
    const n = Number(st.slice(-1)) - 1; if (t < 0.02 && moveDir && n) player.facing = moveDir;
    if (u > 0.26 && u < 0.62) drive([520, 560, 760][n], 116); if (once('wind', a.dur * 0.34)) { castArt({ k: 'wind', x: player.x, y: player.y, s: [1, 1.08, 1.35][n] }); }
    if (u > 0.38 && u < 0.64) smite(player.x + f * 10, player.y - 158, player.x + f * [236, 244, 290][n], player.y - 58, hits, ART.thrust[n], n === 2, () => ({ color: '#ff3b3b', kbMult: n === 2 ? 2.4 : 0.35 }));
    if (n < 2 && u > 0.92) { go('ga_thrust' + (n + 2)); return; }
  } else if (st === 'ga_morph') {
    if (once('roar', 0.02)) embers(player.x, player.y - 60, '#ff8a3c', 14, 90, 240); if (once('turn', a.dur * 0.62)) { drakeBegins(); return; }
  } else if (st === 'ga_ward') {
    if (once('up', 0.16)) { player.buffs.ward = ART.ward; player.wardAt = fxClock; castGs('holy_ward'); castParticles(player.x, player.y - 90, '#ffe9a0', 28, 240); }
  } else if (st === 'ga_green') {
    if (once('up', a.dur * 0.40)) { player.buffs.green = ART.green; castGs('green_enchant'); castParticles(player.x + f * 30, player.y - 220, '#39ff7a', 30, 240); shake = Math.max(shake, 5); }
  } else if (st === 'ga_slam') {
    if (u > 0.36 && u < 0.55) drive(220); if (u > 0.48 && u < 0.66) smite(player.x + f * 10, player.y - 170, player.x + f * 200, player.y + 10, hits, ART.slam[0], true, () => ({ kbMult: 0.3 }));
    if (once('vault', a.dur * 0.74)) { go('ga_flip'); player.vy = -720; player.vx = f * 330 * Math.max(0.05, lungeRoom(player, 170)); player.onGround = false; player.invuln = Math.max(player.invuln, 0.12); AUDIO.playAttack('jump'); spawnDust(player.x, player.y, -f, 8, 1.3); return; }
  } else if (st === 'ga_flip') { driven = true; player.vx = lerp(player.vx, f * 330 * (inFront(170, 90) ? 0.05 : Math.max(0.05, lungeRoom(player, 170))), dt * 12); if (player.vy > 0) player.vy += 1700 * dt; if (t > 0.05 && player.onGround) { artLands(player.y); return; } }
  else if (st === 'ga_impale') {
    if (t > 0.35 && t < 0.57 && !hits.length) drive(520, 104);
    if (t > 0.44 && t < 0.61 && !hits.length) {
      const got = [], big = q => q.kind === 'dragon' || !canToss(q); smite(player.x + f * 10, player.y - 158, player.x + f * 205, player.y - 50, got, ART.bleed.hit, true, q => ({ vx: f * ART.bleed.push * (big(q) ? 1.3 : 1), kbUp: big(q) ? 0 : 150 }), () => got.length > 0); const e = got[0];
      if (e) { // off the blade's end he goes, sword and all: the next one needs the room (user's wish)
        hits.push(e); arts.forEach(q => { if (q.mine && q.owner === player && q.k === 'stuck') q.t = Math.max(q.t, ART.bleed.long); }); castGs('impale'); kickCamera(f * 12, 0, 0.012); shake = Math.max(shake, 13); spawnDust(e.x, player.y, f, 9, 1.4);
        player.gone = e.hp > 0; if (player.gone) castArt({ k: 'stuck', x: player.x + f * 150, y: player.y - 112, id: artId(e), on: e });
      }
    }
    if (player.gone && t > 0.64) { // whoever does not fly far enough (a boss, a wall behind him, or he comes on again): give ground yourself until there is room
      const e = hits[0], gap = e && e.hp > 0 ? (e.x - player.x) * f - (e.girth || 0) * 0.6 : 999, g = gap < 225 && floorBy(player.x - f * 40, player.y, 60, 60);
      if (g && !inRock(player.x - f * 40, player.y - 60)) { driven = true; player.vx = lerp(player.vx, -f * clamp((235 - gap) * 11, 120, 560), 1 - Math.exp(-22 * dt)); if (once('dust', 0.64)) spawnDust(player.x, player.y, f, 6, 1.1); }
    }
    if (player.gone && once('call', FORGE.from)) castGs('sword_appear');
    if (player.gone && t >= FORGE.to) { player.gone = false; AUDIO.playAttack('charged'); AUDIO.playAttack('swap'); }
  } else if (st === 'ga_shout') {
    if (once('yell', a.dur * 0.38)) { player.buffs.roar = ART.roar.long; castArt({ k: 'shout', x: player.x, y: player.y }); if (visiting()) { if (!invading()) tellHost({ k: 'taunt' }); } else if (gameMode === 'story') tauntAround(player); else if (enemy.enabled) enemy.taunt = { by: player, until: fxClock + ART.roar.long }; }
  } else if (st === 'ga_nado') {
    const n = clamp(t / ART.nado.full, 0, 1); if (moveDir) player.facing = moveDir; drainArt(ART.nado.drain, 4, dt); if (once('full', ART.nado.full)) chargeFlash(player);
    if (t > 0.30 && (!keys.KeyQ || artSpent() || t > ART.nado.full + 6)) { go('ga_loose'); player.charge = n; return; }
  } else if (st === 'ga_loose') {
    if (once('fly', a.dur * 0.38)) { const n = player.charge || 0; castArt({ k: 'spike', x: player.x + f * (120 + 60 * n), y: player.y - 84, s: n }); shake = Math.max(shake, 5 + 10 * n); kickCamera(-f * (4 + 8 * n), 0, 0.006); player.vx = -f * 160 * n; }
  } else if (st === 'ga_charge') {
    driven = true; const x0 = player.artX ?? player.x, slow = t > 0.16 && (player.x - x0) * f < ART.charge.speed * dt * 0.25, edge = player.onGround && !floorBy(player.x + f * 46, player.y, 70, 90); player.artX = player.x;
    if (((t * 16) | 0) !== (((t - dt) * 16) | 0)) spawnDust(player.x - f * 24, player.y, -f, 3, 1); let stop = false;
    if (t > 0.10) smite(player.x, player.y - 150, player.x + f * 210, player.y - 40, hits, ART.charge.dmg, true, q => { const big = !canToss(q) || dodging(q); if (big) stop = true; return { kbMult: big ? 0.5 : 0, fate: big ? '' : 'skewer' }; });
    player.vx = f * ART.charge.speed * smoothstep(t / 0.14); if (stop || slow || edge || !player.onGround || t > ART.charge.long) { const rode = player.artHits; player.artX = undefined; beginMove2('ga_burst', true); player.artHits = rode.filter(q => q.skewer); player.vx = f * 120; return; }
  } else if (st === 'ga_burst') {
    if (once('blow', 0.14)) { const x = player.x + f * 140, y = player.y - 108; castArt({ k: 'mist', x, y }); castSkillSound(9); preyList().forEach(q => { if (!hits.includes(q) && q.skewer) hits.push(q); }); smite(x - 120, y - 110, x + 130, y + 100, hits, ART.charge.burst, true, () => ({ color: '#ff3b3b', vx: f * 620, kbUp: 220 })); player.vx = -f * 170; }
  } else if (st === 'ga_portal') {
    player.invuln = Math.max(player.invuln, 0.10); if (once('open', 0.01)) castArt({ k: 'portal', x: player.x + f * 74, y: player.y });
    if (t < PORTAL.step) { driven = true; player.vx = f * 250; } else if (t < PORTAL.jump) { driven = true; player.vx = 0; } if (once('jump', PORTAL.jump)) portalOut(); if (t > PORTAL.out && t < 0.62) { driven = true; player.vx = player.facing * 90; }
  } else if (st === 'ga_aura') {
    if (once('gather', 0.05)) embers(player.x, player.y - 40, '#cfe4ff', 14, 130, 120);
    if (once('blow', a.dur * 0.42)) { castArt({ k: 'ring', x: player.x, y: player.y }); smite(player.x - ART.aura.r, player.y - 230, player.x + ART.aura.r, player.y + 12, hits, ART.aura.dmg, true, q => ({ color: '#dfeaff', kbUp: canToss(q) ? 180 : 0, ...away(player.x, ART.aura.push)(q) })); }
  } else if (st === 'ga_quake') {
    if (u > 0.36 && u < 0.52) drive(160); if (once('split', a.dur * a.ground)) { const x = player.x + f * 110, g = floorBy(x, player.y) || { y: player.y }; shake = Math.max(shake, 20); kickCamera(0, 9, 0.010); groundSmash(x, g.y, f, 240, true); castArt({ k: 'quake', x, y: g.y }); smite(player.x + f * 10, player.y - 170, player.x + f * 200, player.y + 10, hits, 18, true, () => ({ kbMult: 0.2 })); }
  } else if (st === 'ga_hand') {
    if (once('call', a.dur * 0.30)) { const q = inFront(ART.hand.range) || inFront(ART.hand.range, ART.hand.range), x = q ? (q.kind === 'dragon' ? player.x + f * 330 : q.x) : player.x + f * 230, g = floorBy(x, q && q.kind !== 'dragon' ? floorUnder(q) : player.y, 70, 200) || { y: player.y }; castArt({ k: 'hand', x, y: g.y }); }
  } else if (st === 'ga_meteor') {
    if (once('call', a.dur * 0.30)) { const q = inFront(ART.meteor.range), x = q ? (q.kind === 'dragon' ? player.x + f * 360 : q.x) : player.x + f * 300, g = floorBy(x, q && q.kind !== 'dragon' ? floorUnder(q) : player.y, 70, 200) || { y: player.y }; castArt({ k: 'meteor', x, y: g.y, s: clamp(roofOver(x, g.y) / 640, 0.25, 1) }); }
  } else if (st === 'ga_ice') {
    if (once('throw', a.dur * 0.40)) { castArt({ k: 'icicle', x: player.x + f * 110, y: player.y - 90 }); player.vx = -f * 90; }
  }
  if (!driven && player.onGround) player.vx *= Math.pow(0.001, dt);
  if (t >= a.dur) neutral();
}
// From weaponLands(): true if a dive from here has ended
function artLands(y) {
  const f = player.facing;
  if (player.state === 'ga_flip') {
    beginMove2('ga_crash', true); player.artHits = []; player.vx = f * 60; const x = player.x + f * 125, g = floorBy(x, y) || { y }; groundSmash(x, g.y, f, 260, true); castArt({ k: 'slam', x: x + f * 30, y: g.y, s: 1.1 }); kickCamera(0, 11, 0.014);
    smite(x - 165, g.y - 200, x + 165, g.y + 12, player.artHits, ART.slam[1], true, q => ({ color: '#ff9a3c', kbUp: canToss(q) ? 340 : 0, ...away(x, 420)(q) })); return true;
  }
  if (player.state === 'drk_dive') {
    if (player.stateTime < 0.12) return false; beginMove2('drk_crash', true); player.artHits = []; player.vx = f * 40; const x = player.x + f * 40; shake = Math.max(shake, 20); kickCamera(0, 11, 0.012); groundSmash(x, y, f, 330, true); spawnDust(x, y, 1, 12, 1.8); spawnDust(x, y, -1, 12, 1.8);
    smite(x - 190, y - 160, x + 200, y + 12, player.artHits, 46, true, q => ({ kbUp: canToss(q) ? 360 : 0, ...away(x, 440)(q) })); return true;
  }
  return false;
}
// ---- A sword through somebody: where it goes in and comes out, in the world. It turns and falls with his body
function woundOf(a) {
  const e = a.on, dir = (a.side || a.d) * (e.facing || 1); if (e.kind === 'dragon') return { at: [a.x, e.y - 210], in: [a.x - a.d * 10, e.y - 210], out: [a.x + a.d * 60, e.y - 200], dir: a.d, ang: 0, half: 30 };
  const h = hurtboxes(e)[0], p = !e.kind && !drakeOn(e) && e.rig && e.rig.out, half = h.r * (e.kind ? 1 : 0.80), roll = p ? (p.bodyRoll || 0) * e.facing : 0; let x = lerp(h.a[0], h.b[0], 0.55), y = lerp(h.a[1], h.b[1], 0.55);
  if (roll) { const k = e.renderScale || 1, ox = e.x + e.facing * p.hipX * k, oy = e.y + (p.hipY - 12) * k, c = Math.cos(roll), q = Math.sin(roll), dx = x - ox, dy = y - oy; x = ox + dx * c - dy * q; y = oy + dx * q + dy * c; }
  const ang = 0.10 * dir + (p ? clamp(p.torsoLean, -1.6, 1.6) * e.facing * 0.8 + roll : e.tilt || 0), c = Math.cos(ang) * dir * half, q = Math.sin(ang) * dir * half; return { at: [x, y], in: [x - c, y - q], out: [x + c, y + q], dir, ang, half };
}
function spurt(at, d, n, v) { for (let i = 0; i < (mobileGfx ? Math.ceil(n / 2) : n); i++) particles.push({ kind: 'blood', isBlood: true, x: at[0], y: at[1] + (Math.random() - 0.5) * 10, vx: d * v * (0.3 + Math.random()) + (Math.random() - 0.5) * 50, vy: -Math.random() * v * 0.5, life: 0.7 + Math.random() * 0.4, maxLife: 1.1, size: 2 + Math.random() * 3, color: Math.random() < 0.5 ? '#7d0b0b' : '#a81212', floor: floorUnder2(at) }); }
const floorUnder2 = at => { const g = groundUnder(at[0], at[1]); return g ? g.y : at[1] + 200; };
const stuckIn = ch => (arts.length ? arts.find(a => a.k === 'stuck' && a.on === ch) : null);
// In up to the guard: the hilt on one side of him, most of the blade out of the other, red where it has been through
// Bigger people are drawn with everything scaled up round their feet: take that out again, woundOf() already knows their size
const unscale = (c, e) => { const k = !e.kind && e.renderScale || 1; if (k !== 1) { c.translate(e.x, e.y); c.scale(1 / k, 1 / k); c.translate(-e.x, -e.y); } };
// hilt: only what is still outside on the near side, drawn over his arms and shield
function stuckBlade(a, hilt = false) {
  const key = 'sword_21', img = spriteParts[key], w = woundOf(a); if (!img) return; const L = 212, H = L * img.height / img.width, sink = easeOutCubic(clamp(a.t / 0.10, 0, 1)), at = clamp((57 + w.half) / L, 0.36, 0.60) + (1 - sink) * 0.22;
  ctx.save(); ctx.globalAlpha *= gone(a.t, ART.bleed.long, ART.bleed.long + 0.5); unscale(ctx, a.on); ctx.translate(w.at[0], w.at[1]); ctx.rotate(w.ang); ctx.scale(w.dir, 1); if (hilt) { ctx.beginPath(); ctx.rect(-L, -H, L - w.half * 0.72, H * 2); ctx.clip(); } ctx.drawImage(img, -L * at, -H * gripOf(key).py, L, H); ctx.drawImage(redSteel(img), -L * at, -H * gripOf(key).py, L, H); ctx.restore();
}
const redBlade = { img: null, c: null };
function redSteel(img) { // the same blade running with blood, thickest where it leaves the body
  if (redBlade.img === img) return redBlade.c; const c = makeCanvas(img.width, img.height), x = c.getContext('2d'), W2 = c.width, H2 = c.height, g = x.createLinearGradient(W2 * 0.27, 0, W2, 0); g.addColorStop(0, sooty('rgba(64,4,6,0.70)')); g.addColorStop(0.32, sooty('rgba(70,4,6,0.72)')); g.addColorStop(0.55, sooty('rgba(84,6,8,0.28)')); g.addColorStop(0.8, sooty('rgba(84,6,8,0.05)')); g.addColorStop(1, sooty('rgba(84,6,8,0)')); x.fillStyle = g; x.fillRect(W2 * 0.27, 0, W2, H2);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 70; i++) { x.fillStyle = [sooty('rgba(52,3,4,0.75)'), sooty('rgba(110,9,10,0.6)'), sooty('rgba(76,5,6,0.75)')][i % 3]; x.beginPath(); x.ellipse(W2 * (0.28 + 0.70 * Math.pow(rnd(), 1.9)), H2 * (0.25 + 0.5 * rnd()), W2 * (0.004 + rnd() * 0.035), H2 * (0.01 + rnd() * 0.035), 0, 0, 7); x.fill(); }
  x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, 0); redBlade.img = img; redBlade.c = c; return c;
}
const woundStamp = () => stamp('wound', 96, 150, x => { // seen from the side: no hole, only the soaked cloth where the steel goes through, ragged, and what runs down from it
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, blot = (px, py, rx, ry, c) => { x.fillStyle = c; x.beginPath(); x.ellipse(px, py, rx, ry, (rnd() - 0.5) * 0.8, 0, 7); x.fill(); };
  for (let i = 0; i < 26; i++) { const t = rnd() * 7, d = Math.pow(rnd(), 0.8) * 24; blot(48 + Math.cos(t) * d, 40 + Math.sin(t) * d * 0.9, 4 + rnd() * 9, 4 + rnd() * 8, sooty(`rgba(${58 + rnd() * 34 | 0},4,6,${0.34 + rnd() * 0.3})`)); }
  blot(48, 40, 15, 13, sooty('rgba(44,2,4,0.75)'));
  for (const [px, w, h] of [[34, 4, 50], [43, 6, 92], [54, 5, 70], [63, 3, 38]]) { const q = x.createLinearGradient(0, 40, 0, 42 + h); q.addColorStop(0, sooty('rgba(70,4,6,0.85)')); q.addColorStop(0.8, sooty('rgba(84,5,7,0.65)')); q.addColorStop(1, sooty('rgba(84,5,7,0)')); x.fillStyle = q; x.beginPath(); x.ellipse(px, 42 + h / 2, w / 2, h / 2, 0, 0, 7); x.fill(); }
});
// From renderCharacter(), on the figure's own layer: only his body takes the stain. It spreads while he bleeds
function woundWash(ch, off, M, ox, oy) {
  const a = stuckIn(ch); if (!a) return; const w = woundOf(a), img = woundStamp(), k = 0.55 + 0.45 * clamp(a.t / 3, 0, 1); off.setTransform(M.a, M.b, M.c, M.d, M.e - ox, M.f - oy); unscale(off, ch); off.globalCompositeOperation = 'source-atop'; off.globalAlpha = gone(a.t, ART.bleed.long, ART.bleed.long + 0.5);
  for (const [p, big] of [[w.in, 0.8], [w.out, 1]]) { const s = big * k * clamp(w.half / 19, 0.8, 1.7), x = lerp(p[0], w.at[0], -0.12); off.drawImage(img, x - 26 * s, p[1] - 23 * s, 52 * s, 81 * s); }
  off.globalAlpha = 1; off.globalCompositeOperation = 'source-over';
}
// ---- The next sword, made of light: a ring of runes, motes drawn in from all round, and the blade growing out of the hilt ----
const runeRing = () => stamp('runes', 256, 256, x => {
  x.translate(128, 128); x.lineCap = 'round'; const g = x.createRadialGradient(0, 0, 40, 0, 0, 126); g.addColorStop(0, 'rgba(150,90,255,0)'); g.addColorStop(0.8, 'rgba(150,90,255,0.28)'); g.addColorStop(1, 'rgba(150,90,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(0, 0, 126, 0, 7); x.fill();
  let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (const [r, w, c] of [[108, 5, 'rgba(160,100,255,0.45)'], [108, 1.8, '#efe2ff'], [84, 1.6, '#cfaaff'], [58, 1.2, 'rgba(207,170,255,0.7)']]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); }
  for (let i = 0; i < 14; i++) { x.save(); x.rotate(i / 14 * Math.PI * 2); x.translate(0, -96); x.strokeStyle = '#f3eaff'; x.lineWidth = 2; x.beginPath(); for (let k = 0; k < 3; k++) { x.moveTo((rnd() - 0.5) * 12, (rnd() - 0.5) * 16); x.lineTo((rnd() - 0.5) * 12, (rnd() - 0.5) * 16); } x.moveTo(0, -8); x.lineTo(0, 8); x.stroke(); x.restore(); }
  x.strokeStyle = 'rgba(215,185,255,0.8)'; x.lineWidth = 1.4; for (const o of [0, Math.PI]) { x.beginPath(); for (let i = 0; i < 4; i++) { const t = o + i / 3 * Math.PI * 2; x[i ? 'lineTo' : 'moveTo'](Math.cos(t) * 84, Math.sin(t) * 84); } x.stroke(); }
});
const moteStamp = () => stamp('mote', 64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,250,255,1)'); g.addColorStop(0.18, 'rgba(226,200,255,0.9)'); g.addColorStop(0.5, 'rgba(150,90,255,0.35)'); g.addColorStop(1, 'rgba(120,60,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
function lightMote(x, y, r, a) { if (a <= 0.01) return; ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(moteStamp(), x - r, y - r, r * 2, r * 2); ctx.restore(); }
const lightBlade = { img: null, c: null };
function lightSteel(img) { if (lightBlade.img === img) return lightBlade.c; const c = makeCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(170,110,255,0.94)'); g.addColorStop(0.5, 'rgba(248,240,255,0.94)'); g.addColorStop(1, 'rgba(150,90,255,0.94)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); lightBlade.img = img; lightBlade.c = c; return c; }
// From drawFigure(), in the figure's own space, instead of the sword that is gone
function drawForging(ch, key, x, y, ang, len) {
  ch.forging = true; const img = spriteParts[key], u = (ch.stateTime - FORGE.from) / (FORGE.to - FORGE.from); if (!img || u <= 0) return; const f = fitOf(key), L = f.w * len, k = clamp(u, 0, 1), from = -f.w * f.px - 4, upTo = from + (f.w + 8) * smoothstep(k * 1.08), c = Math.cos(ang), s = Math.sin(ang), at = q => [x + c * q * len, y + s * q * len], mid = at(f.w * 0.30), now = performance.now() / 1000;
  const ring = 250 * easeOutCubic(clamp(k * 2.4, 0, 1)), dim = clamp(k * 5, 0, 1); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.85 * dim; for (const [d, z] of [[1.6, 1], [-2.3, 0.62]]) { ctx.save(); ctx.translate(mid[0], mid[1]); ctx.rotate(now * d); ctx.drawImage(runeRing(), -ring * z / 2, -ring * z / 2, ring * z, ring * z); ctx.restore(); } ctx.restore();
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.rect(from, -60, upTo - from, 120); ctx.clip(); ctx.rotate(-ang); ctx.translate(-x, -y); drawBigWeapon(img, key, x, y, ang, len, 0.25 + 0.6 * k); ctx.globalCompositeOperation = 'lighter'; if (!mobileGfx) { ctx.shadowColor = '#a45cff'; ctx.shadowBlur = 24; } drawBigWeapon(lightSteel(img), key, x, y, ang, len, 1 - 0.25 * k); ctx.restore();
  const n = mobileGfx ? 12 : 22; for (let i = 0; i < n; i++) { const q = (k * 1.7 + i * 0.618) % 1, a0 = i * 2.4 + q * 2.6, r = (150 + (i % 5) * 16) * (1 - q) * (1 - q), e = at(from + (f.w * ((i * 0.37) % 1)) * smoothstep(k * 1.3)); lightMote(e[0] + Math.cos(a0) * r, e[1] + Math.sin(a0) * r * 0.8, 5 + 7 * q + (i % 3) * 2, 0.9 * Math.sin(q * Math.PI) + 0.1); }
  const tip = at(upTo); lightMote(tip[0], tip[1], 34 + 8 * Math.sin(now * 40), 0.95 * dim); lightMote(x, y, 40, 0.6 * dim);
}
// Over the finished sword: one flash, then the light runs out of the steel
function drawForged(ch, key, x, y, ang, len) {
  if (ch.forging) { ch.forging = false; if (ch.state !== 'ga_impale' || ch.stateTime < FORGE.to) return; ch.forgedAt = fxClock; const m = fitOf(key) ? WEAPON_FIT.greatsword.w * 0.30 : 40; arts.push({ k: 'forge', x: ch.x + ch.facing * (x + Math.cos(ang) * m), y: ch.y + y + Math.sin(ang) * m, d: ch.facing, s: 1, t: 0, owner: ch, mine: false, got: [], id: '' }); artBegins(arts[arts.length - 1]); }
  const u = (fxClock - (ch.forgedAt ?? -9)) / 0.9; if (u < 0 || u >= 1 || !spriteParts[key] || !fitOf(key)) return; ctx.save(); ctx.globalCompositeOperation = 'lighter'; if (!mobileGfx) { ctx.shadowColor = '#a45cff'; ctx.shadowBlur = 26 * (1 - u); } drawBigWeapon(lightSteel(spriteParts[key]), key, x, y, ang, len, (1 - u) * (1 - u)); ctx.restore();
}
// The greatsword is in somebody else, and the next one is not here yet
const swordLeft = ch => ch.state === 'ga_impale' && (ch === player || heroBodies().includes(ch) ? Boolean(ch.gone) : arts.some(a => a.k === 'stuck' && a.owner === ch && a.t < 0.72)) && ch.stateTime < FORGE.to;

// =========================================================================
// THE DRAGON
// The user's own frames (effects/dragon-form.webp), evened out in size and set on one ground line, with a few in-between frames made from them. Walking, running, crouching and rolling are his body
// picture on jointed legs, so the feet stay where they are put. Everything here is in art px: 1 art px = DRAKE.k world px, the ground at y = 0, facing right.
// While buffs.drake runs the player keeps his ordinary states (idle, walk, run, crouch, jump, roll); only what is drawn, how wide he is and his attacks change.
// Buttons (user's choice): light = bite, then wing slash. Heavy = grab, shake and throw; HELD = fire breath. Crouch + light = tail, crouch + heavy = wing slam.
//   In the air: hold jump to glide, attack to dive.
// =========================================================================
const DRAKE = { k: 0.70, half: 58, hip: [-45, -170], thigh: 75, shin: 71, sole: 75, ball: 17, fire: { every: 0.2, dmg: 9, reach: 430, drain: 15, long: 3, tap: 0.20 } };
// Where each picture lies on the sheet: x, y, w, h, then the point that sits on the ground (frames) or in the joint (parts), then the next joint. Read by tools/cut-sprites.py too: keep it valid JSON
const DRAKE_ART = {"fire_0": [1765, 2762, 581, 479, 285, 465], "fire_1": [2483, 2266, 508, 489, 290, 477], "fire_2": [1207, 3727, 601, 470, 291, 457], "fire_3": [0, 3727, 601, 473, 289, 460], "fire_4": [3035, 3727, 601, 469, 289, 458], "fire_5": [0, 4202, 601, 469, 289, 458], "fire_6": [1810, 3727, 599, 470, 287, 459], "fire_6h": [563, 2266, 626, 493, 286, 458], "fire_7": [1217, 3247, 582, 476, 286, 465], "foot": [3450, 5581, 76, 94, 23.3, 13.3], "grab_0": [3189, 4673, 616, 444, 305, 432], "grab_1": [1801, 3247, 618, 476, 276, 469], "grab_2": [2411, 3727, 622, 470, 307, 459], "grab_3": [2878, 1748, 549, 499, 331, 488], "grab_4": [2928, 2762, 584, 478, 324, 467], "grab_5": [0, 2266, 561, 494, 331, 484], "grab_6": [1933, 1205, 618, 522, 310, 512], "grab_7": [0, 4673, 618, 462, 324, 452], "heavy_0": [603, 4202, 605, 467, 329, 457], "heavy_1": [1289, 1205, 642, 523, 361, 512], "heavy_2": [2768, 0, 639, 597, 358, 586], "heavy_2h": [3409, 0, 641, 590, 355, 591], "heavy_3": [0, 620, 645, 583, 354, 597], "heavy_4": [1868, 620, 613, 565, 309, 594], "heavy_5": [647, 620, 600, 577, 260, 562], "heavy_6": [0, 3247, 615, 478, 262, 463], "heavy_7": [1298, 5137, 619, 435, 299, 426], "hurt_0": [1782, 1748, 546, 509, 317, 498], "hurt_1": [1214, 1748, 566, 511, 326, 500], "hurt_2": [661, 2762, 559, 482, 292, 470], "hurt_3": [2615, 4673, 572, 449, 297, 438], "idle_0": [1939, 4673, 674, 457, 375, 445], "idle_0a": [2898, 4202, 669, 465, 373, 454], "idle_0b": [3003, 3247, 666, 474, 373, 463], "idle_0c": [0, 2762, 659, 483, 369, 472], "idle_1": [1191, 2266, 662, 492, 374, 481], "idle_1a": [602, 1205, 685, 537, 375, 526], "idle_1b": [3041, 620, 708, 548, 398, 494], "idle_1c": [557, 1748, 655, 513, 377, 502], "idle_2": [2553, 1205, 657, 521, 382, 510], "leap_1": [2023, 0, 743, 599, 442, 587], "leap_2": [0, 0, 719, 618, 394, 590], "leap_3": [620, 4673, 735, 461, 377, 466], "leap_3h": [1919, 5137, 735, 434, 378, 426], "leap_4": [0, 5581, 742, 410, 383, 387], "leap_5": [744, 5581, 742, 397, 366, 378], "leap_6": [0, 5137, 709, 442, 362, 421], "light_0": [2348, 2762, 578, 479, 295, 469], "light_0h": [1210, 4202, 558, 467, 291, 458], "light_1": [1770, 4202, 541, 466, 289, 456], "light_2": [1357, 4673, 580, 459, 266, 450], "light_2h": [1855, 2266, 626, 491, 266, 441], "light_3": [711, 5137, 585, 442, 267, 433], "light_4": [2483, 620, 556, 552, 275, 542], "light_5": [0, 1748, 555, 516, 261, 504], "light_6": [2656, 5137, 565, 420, 260, 409], "light_7": [2313, 4202, 583, 466, 291, 454], "morph_0": [3119, 5581, 257, 298, 177, 297], "morph_1": [2708, 5581, 409, 364, 239, 360], "morph_2": [3223, 5137, 582, 414, 326, 404], "morph_3": [2421, 3247, 580, 475, 306, 465], "morph_4": [0, 1205, 600, 541, 328, 531], "morph_5": [1249, 620, 617, 577, 336, 567], "morph_6": [721, 0, 648, 612, 353, 601], "morph_7": [1371, 0, 650, 611, 349, 601], "run": [2093, 5581, 613, 375, 232.0, 228.2, 13.6, 249.5], "shin": [3528, 5581, 98, 63, 84.3, 16.3, 17.0, 39.7], "tail": [3628, 5581, 169, 60, 155.0, 33.3], "tail_1": [2993, 2266, 551, 484, 323, 472], "tail_2": [3429, 1748, 552, 495, 318, 482], "tail_3": [2330, 1748, 546, 502, 325, 489], "tail_4": [1222, 2762, 541, 480, 314, 469], "tail_5": [3212, 1205, 599, 520, 344, 509], "tail_6": [617, 3247, 598, 477, 339, 466], "tail_7": [603, 3727, 602, 471, 330, 461], "thigh": [3378, 5581, 70, 105, 34.3, 19.0, 46.7, 93.0], "walk": [1488, 5581, 603, 376, 243.7, 249.0, 35.3, 357.0]};
const DEG = Math.PI / 180;
// What each move shows: [second, frame, turn in degrees, forward, down]. Turn and shift glide from one line to the next, so no frame ever stands quite still
const DRAKE_PLAY = {
  drk_bite: [[0, 'light_0', 0, 0, 0], [0.05, 'light_0h', -2, -8, 0], [0.10, 'light_1', -4, -16, 0], [0.225, 'light_2', 3, 20, 4], [0.27, 'light_2h', 5, 34, 6], [0.30, 'light_3', 4, 30, 5], [0.42, 'light_0', 0, 6, 0], [0.56, 'light_7', 0, 0, 0]],
  drk_claw: [[0, 'light_4', -2, 0, 0], [0.12, 'light_5', -4, -10, 0], [0.18, 'light_6', 4, 26, 4], [0.33, 'light_6', 6, 34, 6], [0.38, 'light_7', 2, 14, 0], [0.50, 'light_7', 0, 0, 0]],
  drk_grab: [[0, 'grab_0', 0, 0, 0], [0.10, 'grab_0', -3, -14, 4], [0.24, 'grab_0', -5, -30, 6], [0.35, 'grab_1', 3, 34, 6], [0.44, 'grab_1', 3, 38, 6], [0.47, 'grab_2', 2, 26, 4], [0.58, 'grab_3', -3, 6, 0], [0.68, 'grab_4', 3, 16, 3], [0.79, 'grab_5', -4, 2, 0], [0.89, 'grab_4', 3, 14, 3], [0.98, 'grab_5', -5, -10, 0], [1.05, 'grab_6', 5, 34, 2], [1.22, 'grab_7', 2, 12, 0], [1.42, 'grab_7', 0, 0, 0]],
  drk_fire: [[0, 'fire_0', -1, -4, 0], [0.16, 'fire_1', -4, -14, 0], [0.32, 'fire_1', -6, -20, 0], [0.36, 'fire_2', 3, 18, 3], [0.44, 'fire_3', 5, 14, 3]],
  drk_ember: [[0, 'fire_6', 1, 8, 0], [0.14, 'fire_6h', 0, 4, 0], [0.22, 'fire_7', 0, 0, 0], [0.34, 'fire_7', 0, 0, 0]],
  drk_tail: [[0, 'tail_1', -2, -6, 0], [0.14, 'tail_2', -4, -14, 2], [0.27, 'tail_3', 0, 4, 2], [0.32, 'tail_4', 2, 14, 3], [0.41, 'tail_5', 4, 26, 3], [0.60, 'tail_6', 0, 8, 0], [0.68, 'tail_7', 0, 0, 0], [0.80, 'tail_7', 0, 0, 0]],
  drk_slam: [[0, 'heavy_0', 0, 0, 0], [0.13, 'heavy_1', -3, -8, 0], [0.24, 'heavy_2', -5, -14, 0], [0.38, 'heavy_2h', -5, -12, -14], [0.44, 'heavy_3', -6, -8, -34], [0.52, 'heavy_4', 5, 10, -12], [0.57, 'heavy_5', 2, 14, 8], [0.66, 'heavy_5', 1, 14, 2], [0.86, 'heavy_6', 0, 6, 0], [0.98, 'heavy_7', 0, 0, 0], [1.10, 'heavy_7', 0, 0, 0]],
  drk_dive: [[0, 'leap_2', -10, 0, 0], [0.09, 'leap_5', 6, 0, 0], [0.16, 'leap_6', 7, 0, 0], [0.60, 'leap_6', 11, 0, 0]],
  drk_crash: [[0, 'heavy_5', 4, 10, 10], [0.10, 'heavy_5', 1, 10, 0], [0.32, 'heavy_6', 0, 3, 0], [0.42, 'heavy_7', 0, 0, 0], [0.55, 'heavy_7', 0, 0, 0]],
  drk_morph: [[0, 'morph_0', 0, 0, 0], [0.12, 'morph_1', -2, 0, 0], [0.24, 'morph_2', -3, 0, 0], [0.36, 'morph_3', -3, 0, 0], [0.48, 'morph_4', -4, 0, 0], [0.58, 'morph_5', -6, -8, 0], [0.70, 'morph_6', -2, 10, 0], [0.76, 'morph_7', 0, 14, 0], [1.02, 'morph_7', 0, 0, 0]],
  drk_back: [[0, 'morph_4', 0, 0, 0], [0.08, 'morph_3', 0, 0, 0], [0.17, 'morph_2', 2, 0, 0], [0.27, 'morph_1', 3, 0, 0], [0.37, 'morph_0', 2, 0, 0], [0.48, 'morph_0', 0, 0, 0]],
  hurt: [[0, 'hurt_0', -4, -14, 0], [0.12, 'hurt_1', -6, -26, 0], [0.26, 'hurt_2', -3, -14, 0], [0.42, 'hurt_3', 0, 0, 0], [0.6, 'hurt_3', 0, 0, 0]]
};
const DRAKE_IDLE = ['idle_0', 'idle_0a', 'idle_0b', 'idle_0c', 'idle_1', 'idle_1a', 'idle_1b', 'idle_1c', 'idle_2'], DRAKE_GLIDE = ['leap_3', 'leap_3h', 'leap_4'], DRAKE_BLAZE = ['fire_3', 'fire_4', 'fire_5', 'fire_4'];
// The middle of his jaws, frame by frame, where it matters: what he carries hangs there and the fire comes out there
const DRAKE_JAWS = { grab_0: [250, -195], grab_1: [292, -205], grab_2: [270, -195], grab_3: [195, -435], grab_4: [215, -210], grab_5: [195, -425], grab_6: [270, -345], grab_7: [285, -325], light_2: [290, -295], light_2h: [300, -285], light_3: [315, -280], fire_0: [270, -355], fire_1: [190, -440], fire_2: [285, -290], fire_3: [290, -290], fire_4: [290, -290], fire_5: [290, -290] };

function drakeFits() { // user's rule: no room for him at full size, no transformation. Up to the tips of his horns, and none of him in the rock
  const { x, y } = player, tall = 312;
  for (const d of [-190, -90, 0, 90, 190]) for (const h of [90, 170, 240, tall]) if (inRock(x + d, y - h)) return false;
  if (gameMode !== 'story') return true;
  if (inPassage()) { if ([-150, -75, 0, 75, 150].some(d => y - passageRoof(x + d) < tall || islesAt(passageAt(x), x + d).some(q => { const top = lineAt(q.line, x + d); return top < y - 90 && y - top - q.thick < tall; }))) return false; }
  else if (activeRegion.tunnel && !introEscaped) return false;
  return !(activeRegion.platforms || []).some(p => p.style === 'forest_deck' && Math.abs(p.y - y) < 12 && x > p.x && x < p.x + p.w); // nor under the roof of a tree house
}
function drakeBurst() { spawnDust(player.x, player.y, 1, 16, 2); spawnDust(player.x, player.y, -1, 16, 2); embers(player.x, player.y - 90, '#ff8a3c', 40, 170, 420); castParticles(player.x, player.y - 100, '#ff7a2a', 34, 340); shake = Math.max(shake, 16); }
function drakeBegins() { player.buffs.drake = ART.drake; drakeBurst(); castSkillSound(6); kickCamera(0, 7, 0.012); beginMove2('drk_morph', true); player.artHits = []; player.invuln = Math.max(player.invuln, 1.1); }
function drakeEnds() { player.buffs.drake = 0; AUDIO.hushWyrm(['fire_breath', 'fire_charge']); if (player.state === 'death') return; drakeBurst(); castGs('rex_morph'); player.invuln = Math.max(player.invuln, 0.5); if (player.toss || player.skewer || heldNow(player)) return; if (player.onGround) beginMove2('drk_back', true); else neutral(); }
function drakeButton(which) {
  const now = player.state; if (now === 'drk_bite') { if (which === 'light' && player.stateTime > 0.14) player.queued = 'light'; return; }
  const low = now === 'crouch' || isCrouchingInput(); let st = '';
  if (!player.onGround) { if (now === 'jump' && !player.airCut) st = 'drk_dive'; } else if (STANDING.includes(now)) st = low ? (which === 'light' ? 'drk_tail' : 'drk_slam') : which === 'light' ? 'drk_bite' : 'drk_grab';
  if (!st || !beginMove2(st)) return; player.artHits = []; if (st === 'drk_dive') { player.airCut = true; player.vy = Math.min(player.vy, -260); player.vx = player.facing * 420; AUDIO.playWyrm('claw_raise', 1.2, 0.7); }
}
// Holding jump: the wings carry him. Asked by updatePlayer(), which falls and steers accordingly
const drakeGlides = () => Boolean(keys.Space) && (drakeOn(player) || mounted(player)) && player.state === 'jump' && !player.onGround && player.vy > 0 && !isModalBlockingInput();

const FIRE_RED = '#ff7a2c'; // a blow with `dot` in this color also sets alight: dotMob(), dotPlayer(). Every third one is a gust: it staggers and pushes, so nobody can stand under his chin
// How far the flames get before rock or a house wall stops them
function fireRoom(ch, m) { const f = ch.facing; for (let d = 0; d <= DRAKE.fire.reach; d += 20) if (wall({ x: m.x + f * d, y: Math.min(ch.y - 24, m.y + d * 0.55) }) || wallBetween({ x: ch.x, y: m.y }, { x: m.x + f * d, y: m.y })) return Math.max(0, d - 20); return DRAKE.fire.reach; }
const breathing = ch => ch.state === 'drk_fire' && ch.stateTime > 0.40;
function drakeFlames() { // once a frame, for everybody in sight: from the state alone, so nothing has to be sent. The user wants fire that lives, never a picture of it
  for (const ch of artBodies()) {
    if (!breathing(ch) || !artInSight(ch.x) || (isModalBlockingInput() && !bodyKeepsMoving())) continue; const f = ch.facing, m = drakeMouth(ch), room = fireRoom(ch, m); if (room < 30) continue;
    const B = setBlaze(ch.x + f * 410, ch.y + 6); B.hot = Math.max(B.hot, 0.55); stoke(B, m.x - f * 2, m.y, 13, 1);
    for (let i = 0; i < (mobileGfx ? 3 : 5); i++) { const v = 880 + Math.random() * 420, a = 0.56 + (Math.random() - 0.5) * 0.36, life = Math.min(0.62, room / 620) * (0.65 + 0.35 * Math.random()); jet(B, m.x + f * (Math.random() * 18 - 4), m.y + (Math.random() - 0.5) * 12, f * v * Math.cos(a), v * Math.sin(a) - 40, 13 + Math.random() * 13, life); }
    if (Math.random() < 0.6) embers(m.x + f * Math.random() * room, Math.min(ch.y - 10, m.y + 60 + Math.random() * 100), '#ffae42', 2, 60, 160);
  }
}
function drakeStep(dt, st, t, once, drive) {
  const f = player.facing, hits = player.artHits; let driven = false; const run = (v, stop) => { driven = true; drive(v, stop); }, F = DRAKE.fire;
  if (st === 'drk_bite') {
    if (t > 0.16 && t < 0.32) run(380, 130); if (once('snap', 0.25)) AUDIO.playWyrm('bite_snap', 1.25, 0.7); if (t > 0.225 && t < 0.36) smite(player.x + f * 40, player.y - 265, player.x + f * 262, player.y - 30, hits, 34, true, () => ({ kbMult: 0.7 }));
    if (player.queued && t > 0.38 && !player.exhausted && player.stamina >= MOVES.drk_claw.cost) { beginMove2('drk_claw'); player.artHits = []; return; }
  } else if (st === 'drk_claw') { if (t > 0.10 && t < 0.28) run(300, 90); if (t > 0.17 && t < 0.32) smite(player.x + f * 10, player.y - 215, player.x + f * 222, player.y - 4, hits, 30, true, () => ({ kbMult: 1.4 })); }
  else if (st === 'drk_grab') {
    if (keys.KeyK && t >= F.tap && t < 0.27) { const c = player.artHits; beginMove2('drk_fire', true); player.artHits = c; AUDIO.playWyrm('fire_charge', 1.5, 0.7); return; } // still held: fire instead
    if (t > 0.28 && t < 0.46) run(560, 130); if (once('up', 0.21)) AUDIO.playWyrm('bite_windup', 1.4, 0.6); if (once('snap', 0.38)) AUDIO.playWyrm('bite_snap', 1.05, 0.9);
    if (t > 0.34 && t < 0.50) { let full = hits.some(q => q.skewer); smite(player.x + f * 40, player.y - 250, player.x + f * 280, player.y - 20, hits, 26, true, q => { if (full || !canToss(q) || dodging(q)) return { kbMult: 1.6 }; full = true; return { kbMult: 0, fate: 'skewer' }; }); }
    const held = hits.some(q => q.skewer && q.skewer.by === player); if (held) { if (once('shake1', 0.66) || once('shake2', 0.87)) { AUDIO.playHit('light1'); shake = Math.max(shake, 8); } if (once('fling', 1.03)) { AUDIO.playAttack('whoosh'); shake = Math.max(shake, 10); } }
    else if (t > 0.56 && t < 1.0) player.stateTime = 1.22; // nobody in his jaws: no need to shake them
  } else if (st === 'drk_fire') {
    if (once('blow', 0.38)) { AUDIO.playWyrm('fire_breath', 1.12, 0.8); player.fireAt = 0.42; player.gusts = 0; shake = Math.max(shake, 6); }
    if (t > 0.38) {
      player.stamina = Math.max(0, player.stamina - F.drain * dt); shake = Math.max(shake, 2.5);
      if (t >= player.fireAt) { player.fireAt = t + F.every; const m = drakeMouth(player), room = fireRoom(player, m); if (room > 30) { const gust = (player.gusts = (player.gusts || 0) + 1) % 3 === 1; smite(player.x + f * 60, player.y - 215, m.x + f * room * 0.8, player.y + 4, [], F.dmg, false, () => ({ bolt: 'ray', ...(gust ? { color: FIRE_RED, vx: f * 460, kbMult: 1.5 } : { dot: true, color: FIRE_RED }) })); } }
      if ((t > 0.80 && !keys.KeyK) || t > 0.36 + F.long || player.stamina <= 0.01) { AUDIO.hushWyrm(['fire_breath', 'fire_charge']); beginMove2('drk_ember', true); return; }
    }
  } else if (st === 'drk_tail') { if (t > 0.27 && t < 0.56) { const front = t > 0.32; smite(player.x - f * (front ? 60 : 250), player.y - 110, player.x + f * (front ? 235 : 40), player.y + 8, hits, 26, true, q => ({ kbMult: 1, fate: 'trip', vx: undefined })); if (Math.random() < 0.6) spawnDust(player.x + f * 190, player.y, f, 1, 1.2); } }
  else if (st === 'drk_slam') {
    if (once('up', 0.10)) AUDIO.playWyrm('claw_raise', 1.15, 0.8); if (t > 0.44 && t < 0.57) run(360, 150);
    if (once('down', 0.57)) { const x = player.x + f * 130, g = floorBy(x, player.y) || { y: player.y }; AUDIO.playGs('slam', 0.9); shake = Math.max(shake, 20); kickCamera(0, 11, 0.012); groundSmash(x, g.y, f, 300, true); spawnDust(x, g.y, 1, 12, 1.8); spawnDust(x, g.y, -1, 12, 1.8); smite(player.x - f * 40, player.y - 230, player.x + f * 300, player.y + 12, hits, 54, true, q => ({ kbUp: canToss(q) ? 380 : 0, ...away(x - f * 120, 420)(q) })); }
  } else if (st === 'drk_dive') { driven = true; player.vx = lerp(player.vx, f * 420 * Math.max(0.12, lungeRoom(player, 60)), dt * 6); if (player.vy > 0) player.vy += 1500 * dt; if (t > 0.12 && player.onGround) artLands(player.y); return; }
  else if (st === 'drk_morph') {
    if (once('roar', 0.62)) { AUDIO.playWyrm('roar', 1.1, 1); shake = Math.max(shake, 14); kickCamera(0, -8, 0.014); spawnDust(player.x, player.y, 1, 10, 1.6); spawnDust(player.x, player.y, -1, 10, 1.6); }
    if (t < 0.6 && Math.random() < 0.5) embers(player.x, player.y - 110, '#ff8a3c', 3, 150, 260);
  }
  if (!driven && player.onGround) player.vx *= Math.pow(0.001, dt);
  if (t >= ANIMS[st].dur) neutral();
}

// ---- What is seen of him. Works from the state alone, so another player's looks the same
function drakeRig(ch) {
  const now = performance.now(), fresh = !(ch.drakeRig && now - ch.drakeRig.at < 400), R = fresh ? (ch.drakeRig = { at: now, x: ch.x, y: ch.y, phase: 0, vy: 0, fall: 0, low: 0, sway: 0, tailV: 0, show: '', up: 0 }) : ch.drakeRig;
  const dt = clamp((now - R.at) / 1000, 0, 0.05); if (R.at === now && !fresh) return R; R.at = now; const st = ch.state, go = ch.onGround === false ? 0 : st === 'run' || st === 'roll' ? 1 : st === 'walk' ? 0.5 : 0;
  const went = Math.abs(ch.x - R.x) > 200 ? 0 : (ch.x - R.x) * ch.facing; R.x = ch.x; if (dt > 0) { const v = clamp((ch.y - R.y) / dt, -1500, 1500); R.vy = lerp(R.vy, v, 1 - Math.exp(-22 * dt)); } R.y = ch.y;
  if (go) { const was = R.phase; R.phase += Math.abs(went) / (go === 1 ? 327 : 194); if (Math.floor(was * 2) !== Math.floor(R.phase * 2) && near(ch.x)) { AUDIO.playGs('dragon_step', (go === 1 ? 1 : 0.92) * (0.95 + Math.random() * 0.1)); spawnDust(ch.x, ch.y, -ch.facing, go === 1 ? 4 : 2, 1.2); if (ch === player) shake = Math.max(shake, go === 1 ? 4 : 2); } }
  else if (dt > 0) R.phase = 0.12;
  R.go = go; R.low = lerp(R.low, st === 'crouch' ? 1 : st === 'roll' ? 0.75 : 0, 1 - Math.exp(-15 * dt)); R.fall = ch.onGround === false && R.vy > 15 && R.vy < 190 ? R.fall + dt : 0; R.up = ch.onGround === false ? R.up + dt : 0;
  const want = Math.sin(now / 1000 * (go ? 6.2 : 1.9)) * (go === 1 ? 7 : 4) - clamp(R.vy / 60, -8, 8), steps = 2; for (let i = 0; i < steps; i++) { R.tailV += ((want - R.sway) * 90 - R.tailV * 11) * dt / steps; R.sway += R.tailV * dt / steps; } // the end of the tail trails behind
  return R;
}
// { list: the frames to draw [[name, alpha]], turn, dx, dy } or { legs: body picture }
function drakeShow(ch, R) {
  const st = ch.state, t = ch.stateTime || 0, clock = performance.now() / 1000, hurt = /^hurt|parried|frozen|skewered|tumble|flat/.test(st), play = DRAKE_PLAY[hurt ? 'hurt' : st];
  if (play && !(st === 'drk_fire' && t > 0.5)) {
    let i = 0; while (i < play.length - 1 && t >= play[i + 1][0]) i++; const a = play[i], b = play[Math.min(i + 1, play.length - 1)], u = a === b ? 1 : smoothstep((t - a[0]) / (b[0] - a[0]));
    return { list: [[a[1], 1]], turn: lerp(a[2], b[2], u), dx: lerp(a[3], b[3], u), dy: lerp(a[4], b[4], u) };
  }
  if (st === 'drk_fire') { const q = t * 13; return { list: [[DRAKE_BLAZE[Math.floor(q) % 4], 1]], turn: 5 + Math.sin(t * 5) * 1.6 + Math.sin(t * 41) * 0.4, dx: 12 + Math.sin(t * 37) * 2, dy: 3 }; }
  if (ch.onGround === false) {
    const v = R.vy; if (R.fall > 0.10) { const q = 1 - Math.cos(clock * 2.6), i = Math.min(1, Math.floor(q)), k = smoothstep((q - i - 0.42) / 0.16); return { list: [[DRAKE_GLIDE[i], 1], [DRAKE_GLIDE[i + 1], k]], turn: Math.sin(clock * 2.6) * 2 - 1, dx: 0, dy: Math.sin(clock * 2.6 + 1) * 8 }; }
    const name = v < -400 ? 'leap_1' : v < -60 ? 'leap_2' : v < 330 ? 'leap_4' : 'leap_5'; return { list: [[name, 1]], turn: clamp(v / 90, -7, 9), dx: 0, dy: 0 };
  }
  if (R.go || R.low > 0.03) return { legs: R.go === 1 ? 'run' : 'walk' };
  const q = (1 - Math.cos(clock * 1.75)) * 4, i = Math.min(7, Math.floor(q)), k = smoothstep((q - i - 0.35) / 0.3); return { list: [[DRAKE_IDLE[i], 1], [DRAKE_IDLE[i + 1], k]], turn: 0, dx: 0, dy: 0 };
}
let drakeSkin = 'drk_'; // whose colours: 'drd_' while Sangrath is drawn (js/crimson.js)
const drakePic = (n, x, y, deg, alpha = 1, far = 0) => { let img = spriteParts[drakeSkin + n]; const P = DRAKE_ART[n]; if (!img || !P || alpha < 0.02) return; if (far) img = drakeDark(n, img); const g = ctx.globalAlpha; ctx.save(); ctx.translate(x, y); if (deg) ctx.rotate(deg * DEG); ctx.globalAlpha = g * alpha; ctx.drawImage(img, -P[4], -P[5], P[2], P[3]); ctx.restore(); };
const drakeDarks = new Map(); // the far leg
function drakeDark(n, img) { n = drakeSkin + n; const h = drakeDarks.get(n); if (h && h.img === img) return h.c; const c = makeCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(24,23,28,0.58)'; x.fillRect(0, 0, c.width, c.height); drakeDarks.set(n, { img, c }); return c; }
function drakeWalks(R, body) {
  const run = body === 'run', ph = R.phase, go = R.go ? 1 : 0, bob = go ? Math.cos(ph * Math.PI * 4) * (run ? 9 : 5) : 0, low = R.low, hx = DRAKE.hip[0], hy = DRAKE.hip[1] + bob + low * 46 + (run ? 6 : 0), lean = (go ? Math.sin(ph * Math.PI * 4 + 0.6) * (run ? 1.6 : 0.9) : 0) + low * 5;
  const B = DRAKE_ART[body], c = Math.cos(lean * DEG), s = Math.sin(lean * DEG), tx = hx + (B[6] - B[4]) * c - (B[7] - B[5]) * s, ty = hy + (B[6] - B[4]) * s + (B[7] - B[5]) * c, S = run ? 98 : 72, duty = run ? 0.42 : 0.52, T = DRAKE_ART.thigh, N = DRAKE_ART.shin;
  const ta = Math.atan2(T[7] - T[5], T[6] - T[4]), na = Math.atan2(N[7] - N[5], N[6] - N[4]);
  const leg = far => {
    const p = (ph + (far ? 0.5 : 0)) % 1, ox = hx + (far ? 34 : 0), oy = hy + (far ? 2 : 0), rest = (far ? 28 : -83) - hx; let x, up = 0, tilt = 0; // x: the ball of the foot, from the hip
    if (!go) x = rest; else if (p < duty) { const u = p / duty; x = lerp(S, -S, u); tilt = 38 * smoothstep((u - 0.62) / 0.38); } else { const u = (p - duty) / (1 - duty); x = lerp(-S, S, smoothstep(u)); up = Math.sin(u * Math.PI) * (run ? 50 : 26); tilt = lerp(38, -10, smoothstep(u * 1.3)) + Math.sin(u * Math.PI) * 14; if (u > 0.85) tilt = lerp(-10, 0, (u - 0.85) / 0.15); }
    const bx = hx + x + (far && go ? 14 : 0), by = -up - (far ? 9 : 0) + 4, C = Math.cos(tilt * DEG), Q = Math.sin(tilt * DEG), ax = bx - DRAKE.ball * C + DRAKE.sole * Q, ay = by - DRAKE.ball * Q - DRAKE.sole * C, A = DRAKE.thigh, L = DRAKE.shin;
    const d = clamp(Math.hypot(ax - ox, ay - oy), 42, A + L - 1.5), base = Math.atan2(ay - oy, ax - ox), ka = base - Math.acos(clamp((A * A + d * d - L * L) / (2 * A * d), -1, 1)), kx = ox + Math.cos(ka) * A, ky = oy + Math.sin(ka) * A, ex = ox + Math.cos(base) * d, ey = oy + Math.sin(base) * d;
    drakePic('foot', ex, ey, tilt, 1, far); drakePic('shin', kx, ky, (Math.atan2(ey - ky, ex - kx) - na) / DEG, 1, far); drakePic('thigh', ox, oy, (ka - ta) / DEG, 1, far);
  };
  leg(1); drakePic('tail', tx, ty, lean + R.sway + (run ? 13 : 0)); drakePic(body, hx, hy, lean); leg(0);
  R.jaws = [run ? 325 : 285, hy + (run ? -120 : -155) + low * 14];
}
function drawDrake(ch) { // from drawFigure(), with ctx in the world
  const R = drakeRig(ch), W = drakeShow(ch, R), k = DRAKE.k * (ch.renderScale || 1); ctx.save(); ctx.translate(ch.x + hitShake(ch), ch.y); ctx.scale(ch.facing * k, k); if (onHim(ch, 'invisible')) ctx.globalAlpha = 0.2;
  if (W.legs) { drakeWalks(R, W.legs); R.show = ''; }
  else {
    const name = W.list[0][0]; R.show = name;
    ctx.translate(W.dx, W.dy); ctx.translate(-60, 0); ctx.rotate(W.turn * DEG); ctx.translate(60, 0);
    // One dragon at a time (the user noticed a second head): no afterimage of the last frame, and of two frames the old one goes as the new one comes
    const k2 = W.list[1] ? W.list[1][1] : 0; drakePic(name, 0, 0, 0, 1 - k2);
    if (k2 > 0) { ctx.globalCompositeOperation = 'lighter'; drakePic(W.list[1][0], 0, 0, 0, k2); ctx.globalCompositeOperation = 'source-over'; }
    const q = DRAKE_JAWS[name] || [270, -340], c = Math.cos(W.turn * DEG), s = Math.sin(W.turn * DEG), jx = q[0] + 60; R.jaws = [W.dx - 60 + jx * c - q[1] * s, W.dy + jx * s + q[1] * c];
  }
  if (ch.chillTimer > 0) { ctx.fillStyle = 'rgba(110,210,255,0.18)'; ctx.beginPath(); ctx.ellipse(20, -230, 170, 110, 0, 0, 7); ctx.fill(); }
  ctx.restore();
}
function drakeMouth(ch) { const m = ch.drakeRig && ch.drakeRig.jaws || [280, -320]; return { x: ch.x + ch.facing * m[0] * DRAKE.k, y: ch.y + m[1] * DRAKE.k }; }
function drakeBoxes(ch) { const W = (x, y) => [ch.x + ch.facing * x, ch.y + y], m = drakeMouth(ch), hx = (m.x - ch.x) * ch.facing; return [{ a: W(-70, -150), b: W(70, -165), r: 44 }, { a: W(-45, -120), b: W(-30, -26), r: 26 }, { a: W(85, -190), b: W(hx - 34, m.y - ch.y - 8), r: 24 }]; }
const BOX_DRAKE = { l: 400, r: 400, t: 450, b: 80 };

// =========================================================================
// DRAWING
// =========================================================================
const greenBlade = { img: null, c: null };
function greenSteel(img) { if (greenBlade.img === img) return greenBlade.c; const c = makeCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(40,255,110,0.78)'; x.fillRect(img.width * 0.27, 0, c.width, c.height); x.globalCompositeOperation = 'destination-in'; const g = x.createLinearGradient(img.width * 0.24, 0, img.width * 0.36, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); greenBlade.img = img; greenBlade.c = c; return c; }
// From drawFigure(), over the held blade, in the figure's own space
function drawGreenBlade(ch, key, x, y, ang, len) {
  if (!onHim(ch, 'green') || !spriteParts[key]) return; const f = 0.55 + 0.25 * Math.sin(performance.now() * 0.009), k = Math.min(1, ch.buffs.green / 0.8); ctx.save(); ctx.globalCompositeOperation = 'lighter'; if (!mobileGfx) { ctx.shadowColor = '#2bff77'; ctx.shadowBlur = 26; } drawBigWeapon(greenSteel(spriteParts[key]), key, x, y, ang, len, f * k); ctx.restore();
}
const artInSight = x => x > cameraX - 700 && x < cameraX + viewW + 700;
function drawArtBack() { for (const a of arts) { const K = ART_KINDS[a.k]; if (K.back && artInSight(a.x)) K.back(a); } } // behind everybody: before the first fighter is drawn
function drawArtFloor() { drawBlazes(true); for (const a of arts) { const K = ART_KINDS[a.k]; if (K.floor && artInSight(a.x)) K.floor(a); } } // under the players' feet
function drawArts() {
  for (const a of arts) { const K = ART_KINDS[a.k]; if (K.draw && (artInSight(a.x) || a.on)) K.draw(a); }
  drawBlazes(false); drawMaceArts();
  const now = performance.now() / 1000;
  artBodies().forEach(ch => {
    if (!ch || ch.hp <= 0 || !artInSight(ch.x)) return;
    if (onHim(ch, 'ward')) { const hit = clamp(1 - (fxClock - (ch.wardAt ?? -9)) / 0.3, 0, 1), left = ch.buffs.ward, w = 370 + Math.sin(now * 4) * 5 + hit * 16, k = Math.min(1, left / 0.35) * (left < 1.2 ? 0.65 + 0.35 * Math.sin(now * 22) : 1); artPic(2, ch.x, ch.y - w * 0.32, w, { a: 0.62 * k, add: true }); if (hit > 0) artPic(2, ch.x, ch.y - w * 0.32, w * 1.04, { a: hit, add: true }); }
    if (ch.state === 'ga_nado') { const n = clamp(ch.stateTime / ART.nado.full, 0, 1), k = smoothstep(ch.stateTime / 0.25), w = 120 + 230 * n, x = ch.x + ch.facing * 74, y = ch.y - 190 - 40 * n; artPic(7, x, y, w, { d: spun(ch.stateTime), rot: ch.facing * 0.26, a: 0.95 * k }); artPic(7, x, y, w * 1.12, { d: -spun(ch.stateTime + 0.03), rot: ch.facing * 0.26, a: 0.5 * k, add: true }); if (Math.random() < 0.3 + n * 0.5) embers(x, y, Math.random() < 0.5 ? '#ffe9a8' : '#cfe0ff', 1, w * 0.7, 90); }
    if (onHim(ch, 'roar')) { const k = 0.20 + 0.10 * Math.sin(now * 7); ctx.save(); ctx.globalCompositeOperation = 'lighter'; const r = 120, g = ctx.createRadialGradient(ch.x, ch.y - 90, 8, ch.x, ch.y - 90, r); g.addColorStop(0, `rgba(255,170,60,${k})`); g.addColorStop(1, 'rgba(255,150,40,0)'); ctx.fillStyle = g; ctx.fillRect(ch.x - r, ch.y - 90 - r, r * 2, r * 2); ctx.restore(); }
  });
  [...(gameMode === 'story' ? roomEnemies : pvpOn() || bout.on || duel() ? [] : [enemy]), ...artBodies()].forEach(e => {
    if (!(e.ice > 0) || e.hp <= 0 || !artInSight(e.x)) return; const k = e.kind ? e.size || 1 : e.renderScale || 1, w = 250 * k * (e.kind === 'spider' || e.kind === 'bear' ? 1.45 : 1); artPic(20, e.x, e.y - w * 0.44, w, { a: 0.52 }); artPic(20, e.x, e.y - w * 0.44, w, { a: 0.14 + 0.06 * Math.sin(now * 3), add: true });
  });
}
const artTags = one => [['ward', 'HOLY WARD'], ['green', 'EMERALD EDGE'], ['roar', 'WAR SHOUT'], ['drake', 'DRAGON'], ['ride', 'DRAGON RIDER'], ['blue', 'AZURE QUIVER']].filter(([k]) => one.buffs[k] > 0).map(([k, n]) => `${n} ${Math.ceil(one.buffs[k])}s`).concat(ART_LIST[one.gear.sword] && one.artRest && one.artRest[one.gear.sword] > 0 ? [`Q READY IN ${Math.ceil(one.artRest[one.gear.sword])}s`] : [], maceTags(one));

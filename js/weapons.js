'use strict';

// WEAPONS: greatswords, bows, maces and spears. Swords (ids 0 to 15) are not touched by anything in here (user's rule): they live in
// combat-ik.js, main.js and vfx-special.js.
//
// HOW A WEAPON IS STORED. It is the same number swords use, in the same places (gear.sword, the bag's `swords`, loot with slot 'sword',
// art 'sword_<id>'), so saves, loot, packs and online play need nothing new and older builds still load the save (they show a sword):
//   16-30 greatswords   31-45 bows   46-60 maces   61-75 spears      each in the order of WEAPON_THEMES, the same 15 as the swords
//   gear.alt is the second weapon, or null. swapWeapon() trades the two.
// Art: character/greatswords.webp, bows.webp, maces.webp, spears.webp, cut with `python3 tools/cut-sprites.py weapons`.
//
// THE MOVES (user's list). The Q moves of the greatswords are in js/greatsword-arts.js, those of the maces in js/mace-arts.js; bows and spears have none yet (user's choice).
//   GREATSWORD, two hands   light: lunge, uppercut, shoulder bash    heavy: runs you through, lifts you and throws you behind (bigger enemies: just a hard thrust)
//                           crouch: low sweep that trips | rising launcher    air: spinning attack | sword hurled into the ground, earthquake
//   BOW, two hands          light: hold to shoot further    heavy: kick, and if it lands (user's rule) leap back    crouch: shot diagonally up, hold for distance | uppercut with the bow
//                           air: shot diagonally down | hold: three arrows down. Cannot block or parry
//   MACE, with shield       light: overhead smash, stuns when charged, then a kick    heavy: slam that bounces them off the ground, then a baseball swing that
//                           sends them flying into the others    crouch: uppercut | bull charge    air: quick bonk | dive smash that stuns all around
//   SPEAR, with shield      light: thrust, thrust that drags them in, overhand smash    heavy: hold, then a dashing thrust; longer held, further
//                           crouch: poke | throw    air: poke downward | throw diagonally down. A thrown spear is simply back in the hand
//   SPRINTING, light | heavy (swung from a run, like the swords' own)
//     greatsword: dragged along the ground and ripped up | leap, and the blade splits the ground where he lands
//     bow: a slide on one knee, shooting on the way | somersault over their heads, then two arrows down at whoever is nearest
//     mace: shield in the face, mace across it | whirls round twice, the second turn sends them flying
//     spear: a slide underneath that takes their legs away | vaults on the shaft, both feet first
// Charging: hold the button (keys.KeyJ light, keys.KeyK heavy; mouse, touch and pads set the same two). A `hold` move simply goes on until let go.
//
// ADDING A MOVE: its animation in ANIMS, its line in MOVES, and where it starts in weaponLight()/weaponHeavy() or in `then`.

const WEAPON_THEMES = ['Knight', 'Orcish', 'High-Elf', 'Assassin', 'Brass', 'Templar', 'Executioner', 'Paladin', 'Abyssal', 'Dragonscale', 'Dwarven', 'Mossy Stone', 'Lich Bone', 'Demonic', 'Frost'];
const WEAPON_KINDS = {
  greatsword: { first: 16, title: 'Greatswords', name: 'Greatsword', tag: 'two hands', two: true },
  bow: { first: 31, title: 'Bows', name: 'Bow', tag: 'two hands, no block', two: true },
  mace: { first: 46, title: 'Maces', name: 'Mace', tag: 'with shield' },
  spear: { first: 61, title: 'Spears', name: 'Spear', tag: 'with shield' }
};
const kindOf = id => (id >= 16 && id <= 75 ? ['greatsword', 'bow', 'mace', 'spear'][Math.floor((id - 16) / 15)] : 'sword');
const holds = ch => (ch.gear ? kindOf(ch.gear.sword) : 'sword');
const twoHanded = g => Boolean(g && WEAPON_KINDS[kindOf(g.sword)]?.two); // the shield stays on the back
const WEAPON_ROSTER = Object.entries(WEAPON_KINDS).flatMap(([kind, k]) => WEAPON_THEMES.map((t, i) => ({ id: k.first + i, kind, name: `${t} ${k.name}` })));
const weaponName = id => (WEAPON_ROSTER.find(w => w.id === id) || SWORD_ROSTER.find(s => s.id === id) || SWORD_ROSTER[0]).name;

// How each kind sits in the fist. w: drawn length (a bow: its height). px: where along it the hand closes. gap: how far behind the off hand goes.
// tip, base: the stretch that strikes, from the fist. pad: how thick that is beyond a sword's.
const WEAPON_FIT = {
  greatsword: { w: 212, px: 0.20, gap: 27, tip: 168, base: 34, pad: 7 },
  bow: { w: 142, px: 0.5, gap: 11, tip: 60, base: 10, pad: 0 },
  mace: { w: 142, px: 0.165, gap: 13, tip: 116, base: 62, pad: 13 },
  spear: { w: 236, px: 0.30, gap: 34, tip: 164, base: 70, pad: 2 }
};
const fitOf = key => { const m = /^sword_(\d+)$/.exec(key); return m ? WEAPON_FIT[kindOf(Number(m[1]))] : null; };
PART_FIT.big_weapon = { w: 190, h: 50, px: 0.4, py: 0.5, rotOff: 0, preserveAspect: true }; // torn loose when a body bursts
PART_FIT.big_bow = { w: 46, h: 142, px: 0.5, py: 0.5, rotOff: 0, preserveAspect: true };
// The handle is not always in the middle of the picture (spikes, a hanging strap): find it once
const gripCache = {};
function gripOf(key) {
  const img = spriteParts[key], hit = gripCache[key]; if (hit && hit.img === img) return hit;
  const f = fitOf(key), out = { img, px: f.px, py: 0.5, top: [0.1, 0.02], low: [0.1, 0.98] }, d = img && readAlpha(img); if (!d) return out;
  const w = img.width, h = img.height, solid = (x, y) => d[(y * w + x) * 4 + 3] > 90;
  if (f === WEAPON_FIT.bow) { // the grip at half height, and the two tips the string is tied to
    const mid = (y0, y1) => { let s = 0, n = 0; for (let y = Math.floor(y0 * h); y < y1 * h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) { s += x; n++; } return n ? s / n / w : 0.5; };
    out.px = mid(0.47, 0.53); out.top = [mid(0.015, 0.06), 0.035]; out.low = [mid(0.94, 0.985), 0.965];
  } else {
    let best = 0, y0 = 0; const x = Math.floor(w * f.px); // the longest unbroken stretch there is the handle
    for (let y = 0, run = 0; y <= h; y++) { if (y < h && solid(x, y)) run++; else { if (run > best) { best = run; y0 = y - run; } run = 0; } }
    if (best) out.py = (y0 + best / 2) / h;
  }
  return (gripCache[key] = out);
}
let weaponScale = 1; // the grown mace (js/mace-arts.js); set by drawFigure() while it draws a weapon
function drawBigWeapon(img, key, x, y, ang, len, alpha) {
  const f = fitOf(key), g = gripOf(key), h = f.w * img.height / img.width;
  ctx.save(); if (alpha < 1) ctx.globalAlpha *= alpha; ctx.translate(x, y); ctx.rotate(ang); ctx.scale(len * weaponScale, weaponScale); ctx.drawImage(img, -f.w * g.px, -h * g.py, f.w, h); ctx.restore();
}

// =========================================================================
// ANIMATIONS
// =========================================================================
// Key poses by the second; what runs past the end holds the last one
const keyed = (base, list) => { const dur = list[list.length - 1][0], frames = list.map(([t, o, ease = easeInOutQuad]) => ({ t: t / dur, ease, ...base, ...o })); return t => evalKeyframes(frames, t / dur); };
const TWO = { twoHand: 1 };
// Where the hands go so that the blade lies on the near shoulder, whatever the body is doing: hilt close to the chest, elbows bent back behind him, blade steep (user's choice).
// out: how far in front of the shoulder joint the near fist is. ang: the blade. rise: how far above the joint its middle passes
const TO_SHOULDER = [[0.66, -0.73, 66.5, -2.46], [0.78, -0.40, 52, -2.42], [0.90, 0.50, 33, -2.26], [1, 0.95, 27.5, -2.19]]; // out of an uppercut: in one go down onto the shoulder, ending just as he carries it (onShoulder()), or it jumps there afterwards
const REST = { out: 16, ang: -2.18, rise: 0 };
function carried(t, base, o) { const p = { ...base, ...o }, h = onShoulder(p, 1); return line(t, base, h.fgHandX, h.fgHandY, h.swordAng, o); } // a key pose with the greatsword on the shoulder
Object.assign(ANIMS, {
  // ---- GREATSWORD. Slow to start, and the whole body goes with it ----
  gs_light1: { dur: 0.80, contact: 0.42, step: 0.42, frames: [ // the lunge
    carried(0.00, IDLE_KF, TWO),
    line(0.10, IDLE_KF, 50, -124, -1.40, { ...TWO, hipX: 0, hipY: -93, torsoLean: 0.08, headPitch: -0.04 }), // lifted off the shoulder and round in front of him, clear of his chest and arm
    line(0.20, IDLE_KF, -20, -114, -0.30, { ...TWO, hipX: -14, hipY: -87, torsoLean: 0.02, twist: -1, headPitch: -0.02, fgFootX: -34, bgFootX: 18 }),
    line(0.30, IDLE_KF, -26, -112, -0.04, { ...TWO, hipX: -8, hipY: -85, torsoLean: 0.10, twist: -1, headPitch: -0.06, fgFootX: -36, bgFootX: 30, bgFootY: GROUND - 14 }),
    line(0.42, IDLE_KF, 80, -112, 0.02, { ...TWO, hipX: 32, hipY: -76, torsoLean: 0.38, twist: 0.8, headPitch: -0.24, fgFootX: -46, fgFootY: GROUND - 4, fgFootAng: 0.46, bgFootX: 70, hitbox: true }),
    line(0.54, IDLE_KF, 96, -109, 0.04, { ...TWO, hipX: 42, hipY: -71, torsoLean: 0.46, twist: 1, headPitch: -0.30, fgFootX: -46, fgFootY: GROUND - 8, fgFootAng: 0.58, bgFootX: 74, hitbox: true }),
    line(0.72, IDLE_KF, 86, -106, 0.10, { ...TWO, hipX: 38, hipY: -73, torsoLean: 0.43, twist: 0.9, headPitch: -0.28, fgFootX: -42, fgFootY: GROUND - 5, fgFootAng: 0.42, bgFootX: 70 }),
    carried(1.00, IDLE_KF, { ...TWO, hipX: 14, hipY: -87, torsoLean: 0.26, twist: 0.2, headPitch: -0.14, bgFootX: 46 })
  ] },
  gs_light2: { dur: 0.84, contact: 0.42, step: 0.30, hand: riseArm(RISE_AT, { lead: [[0, 0.72, 60, -0.45]], tail: TO_SHOULDER, near: true }), frames: [ // the uppercut
    arc(0.00, IDLE_KF, 0.72, 60, 0.36, { ...TWO, hipX: 14, hipY: -86, torsoLean: 0.28 }),
    arc(0.20, IDLE_KF, 1.90, 58, 2.42, { ...TWO, hipX: -2, hipY: -78, torsoLean: 0.42, twist: -1, headPitch: -0.12, fgFootX: 14, fgFootY: GROUND - 10, bgFootX: -30 }),
    arc(0.31, IDLE_KF, 2.04, 60, 2.86, { ...TWO, hipX: 14, hipY: -68, torsoLean: 0.52, twist: -1, headPitch: -0.12, fgFootX: 62, bgFootX: -44, bgFootAng: 0.30 }),
    arc(0.42, IDLE_KF, 0.40, 69, 0.52, { ...TWO, hipX: 30, hipY: -82, torsoLean: 0.22, twist: 0.3, headPitch: -0.12, fgFootX: 62, bgFootX: -46, bgFootAng: 0.34, hitbox: true }),
    arc(0.54, IDLE_KF, -1.16, 69, -1.30, { ...TWO, hipX: 30, hipY: -100, torsoLean: -0.16, twist: 0.9, headPitch: 0.04, fgFootX: 58, bgFootX: -42, bgFootY: GROUND - 7, bgFootAng: 0.44, hitbox: true }),
    arc(0.66, IDLE_KF, -1.86, 65, -2.54, { ...TWO, hipX: 24, hipY: -103, torsoLean: -0.28, twist: 1, headPitch: 0.14, fgFootX: 54, bgFootX: -40, bgFootY: GROUND - 6, bgFootAng: 0.38, hitbox: true }),
    arc(0.80, IDLE_KF, -1.90, 63, -2.66, { ...TWO, hipX: 20, hipY: -101, torsoLean: -0.24, twist: 0.85, headPitch: 0.12, fgFootX: 52, bgFootX: -38, bgFootAng: 0.10 }),
    arc(1.00, IDLE_KF, -0.90, 48, -2.62, { ...TWO, hipX: 10, hipY: -97, torsoLean: 0.02, twist: 0.2, fgFootX: 34, bgFootX: -22 })
  ] },
  gs_light3: { dur: 0.66, contact: 0.30, step: 0.36, frames: [ // the shoulder bash: the sword rides on his shoulder, the body is the blow
    carried(0.00, IDLE_KF, TWO),
    carried(0.20, IDLE_KF, { ...TWO, hipX: -18, hipY: -82, torsoLean: -0.06, twist: -1, headPitch: 0.04, fgFootX: -36, bgFootX: 16 }),
    carried(0.36, IDLE_KF, { ...TWO, hipX: 40, hipY: -80, torsoLean: 0.66, twist: 1.1, headPitch: -0.34, fgFootX: -46, fgFootY: GROUND - 6, fgFootAng: 0.54, bgFootX: 74 }),
    carried(0.54, IDLE_KF, { ...TWO, hipX: 48, hipY: -77, torsoLean: 0.70, twist: 1.1, headPitch: -0.36, fgFootX: -46, fgFootY: GROUND - 8, fgFootAng: 0.60, bgFootX: 78 }),
    carried(0.72, IDLE_KF, { ...TWO, hipX: 38, hipY: -82, torsoLean: 0.50, twist: 0.7, headPitch: -0.28, fgFootX: -40, fgFootY: GROUND - 4, fgFootAng: 0.40, bgFootX: 66 }),
    carried(1.00, IDLE_KF, { ...TWO, hipX: 10, hipY: -95, torsoLean: 0.16, bgFootX: 40 })
  ] },
  gs_heavy: { dur: 1.02, contact: 0.46, step: 0.45, frames: [ // low and coiled, then straight through
    carried(0.00, IDLE_KF, TWO),
    line(0.10, IDLE_KF, 50, -124, -1.40, { ...TWO, hipX: -2, hipY: -93, torsoLean: 0.08, headPitch: -0.04 }), // lifted off the shoulder and round in front of him, clear of his chest and arm
    line(0.24, IDLE_KF, -26, -94, -0.22, { ...TWO, hipX: -20, hipY: -72, torsoLean: 0.10, twist: -1, headPitch: -0.08, fgFootX: -44, bgFootX: 26 }),
    line(0.37, IDLE_KF, -30, -92, -0.12, { ...TWO, hipX: -18, hipY: -70, torsoLean: 0.14, twist: -1.1, headPitch: -0.10, fgFootX: -46, bgFootX: 34, bgFootY: GROUND - 12 }),
    line(0.46, IDLE_KF, 86, -112, -0.08, { ...TWO, hipX: 36, hipY: -76, torsoLean: 0.42, twist: 0.8, headPitch: -0.28, fgFootX: -48, fgFootY: GROUND - 5, fgFootAng: 0.48, bgFootX: 76, hitbox: true }),
    line(0.57, IDLE_KF, 102, -112, -0.06, { ...TWO, hipX: 46, hipY: -70, torsoLean: 0.50, twist: 1, headPitch: -0.34, fgFootX: -48, fgFootY: GROUND - 9, fgFootAng: 0.62, bgFootX: 80, hitbox: true }),
    line(0.76, IDLE_KF, 92, -108, 0.02, { ...TWO, hipX: 42, hipY: -72, torsoLean: 0.46, twist: 0.9, headPitch: -0.30, fgFootX: -44, fgFootY: GROUND - 6, fgFootAng: 0.44, bgFootX: 76 }),
    carried(1.00, IDLE_KF, { ...TWO, hipX: 14, hipY: -90, torsoLean: 0.20, twist: 0.2, bgFootX: 46 })
  ] },
  gs_lift: { dur: 1.24, frames: [ // somebody is on the blade: brace, heave him up, and over the shoulder
    arc(0.00, IDLE_KF, 0.66, 69.5, 0, { twoHand: 0, hipX: 44, hipY: -72, torsoLean: 0.46, twist: 0.9, headPitch: -0.30, fgFootX: -46, bgFootX: 76, bgHandX: 24, bgHandY: -102 }), // one hand on it, as the thrust ends; the other takes hold for the heave
    arc(0.16, IDLE_KF, 0.78, 62, -0.16, { ...TWO, hipX: 26, hipY: -68, torsoLean: 0.30, twist: 0.5, headPitch: -0.20, fgFootX: -46, bgFootX: 64 }),
    line(0.40, IDLE_KF, 62, -166, -1.10, { ...TWO, hipX: 14, hipY: -92, torsoLean: -0.10, twist: 0.1, headPitch: -0.16, fgFootX: -42, bgFootX: 52 }),
    line(0.52, IDLE_KF, 44, -184, -1.36, { ...TWO, hipX: 8, hipY: -98, torsoLean: -0.20, twist: -0.2, headPitch: -0.14, fgFootX: -42, bgFootX: 46 }),
    line(0.66, IDLE_KF, -34, -190, -2.70, { ...TWO, hipX: -10, hipY: -94, torsoLean: -0.44, twist: -0.9, headPitch: 0.10, fgFootX: -44, bgFootX: 34 }),
    line(0.78, IDLE_KF, -40, -176, -3.02, { ...TWO, hipX: -14, hipY: -90, torsoLean: -0.42, twist: -1, headPitch: 0.12, fgFootX: -44, bgFootX: 30 }),
    line(1.00, IDLE_KF, 22, -120, -2.62, { ...TWO, hipX: 0, hipY: -98, torsoLean: 0.06, twist: 0 })
  ] },
  gs_low: { dur: 0.72, contact: 0.40, frames: [ // round at ankle height, the blade nearly flat in depth
    line(0.00, CROUCH_KF, 20, -76, -2.70, TWO),
    arc(0.24, CROUCH_KF, 1.86, 58, 2.62, { ...TWO, hipX: -12, hipY: -60, torsoLean: 0.44, twist: -1, headPitch: -0.22, fgFootX: -34, bgFootX: 34, tilt: 0.30 }),
    arc(0.32, CROUCH_KF, 1.92, 60, 2.86, { ...TWO, hipX: -8, hipY: -58, torsoLean: 0.48, twist: -1, headPitch: -0.24, fgFootX: -36, bgFootX: 36, tilt: 0.26 }),
    arc(0.44, CROUCH_KF, 1.12, 64, 1.20, { ...TWO, hipX: 12, hipY: -56, torsoLean: 0.56, twist: 0.3, headPitch: -0.32, fgFootX: -38, bgFootX: 44, tilt: 0.20, hitbox: true }),
    arc(0.56, CROUCH_KF, 0.92, 69, 0.04, { ...TWO, hipX: 24, hipY: -55, torsoLean: 0.60, twist: 1, headPitch: -0.36, fgFootX: -40, bgFootX: 50, tilt: 0.22, hitbox: true }),
    arc(0.72, CROUCH_KF, 0.80, 67, -0.18, { ...TWO, hipX: 22, hipY: -56, torsoLean: 0.56, twist: 0.95, headPitch: -0.34, fgFootX: -40, bgFootX: 50, tilt: 0.4 }),
    line(1.00, CROUCH_KF, 24, -80, -1.90, { ...TWO, hipX: 4, hipY: -64, torsoLean: 0.36, twist: 0.1 })
  ] },
  gs_rise: { ...ANIMS.crouch_heavy, dur: 1.08, hand: riseArm(RISE_AT, { lead: [[0, 1.18, 58, -0.82]], tail: TO_SHOULDER, near: true }), frames: RISING_BODY.map(f => ({ ...f, twoHand: 1 })) },
  // Two full turns, head over heels, the blade held out. `wheel`: the blade's path is turned along with the body
  gs_spin: { dur: 0.80, contact: 0.10, sweep: 0.1, wheel: true, edge: 0, frames: [
    line(0.00, JUMP_KF, 30, -124, -2.20, { ...TWO, bodyRoll: 0 }),
    line(0.12, JUMP_KF, 44, -138, -1.10, { ...TWO, hipY: -100, torsoLean: 0.10, fgFootX: -8, fgFootY: -62, bgFootX: 22, bgFootY: -70, bodyRoll: 0.35 }),
    line(0.45, JUMP_KF, 66, -128, -0.30, { ...TWO, hipY: -98, torsoLean: 0.46, twist: 0.6, headPitch: 0.10, fgFootX: 6, fgFootY: -58, bgFootX: 30, bgFootY: -66, bodyRoll: Math.PI * 1.9, hitbox: true }),
    line(0.86, JUMP_KF, 66, -124, -0.20, { ...TWO, hipY: -98, torsoLean: 0.46, twist: 0.6, headPitch: 0.10, fgFootX: 2, fgFootY: -56, bgFootX: 28, bgFootY: -62, bodyRoll: Math.PI * 4 - 0.25, hitbox: true }),
    line(1.00, JUMP_KF, 48, -112, 0.05, { ...TWO, hipY: -100, torsoLean: 0.26, bodyRoll: Math.PI * 4 })
  ] },
  gs_skid: { dur: 0.40, frames: [ // out of the spin and onto the ground
    line(0.00, CROUCH_KF, 62, -72, 0.26, { ...TWO, hipX: 14, hipY: -56, torsoLean: 0.56, twist: 0.8, headPitch: -0.30, fgFootX: -38, bgFootX: 46 }),
    line(0.45, CROUCH_KF, 56, -72, 0.20, { ...TWO, hipX: 12, hipY: -58, torsoLean: 0.52, twist: 0.7, headPitch: -0.28, fgFootX: -38, bgFootX: 46 }),
    line(1.00, IDLE_KF, 26, -114, -1.90, { ...TWO, hipX: 4, hipY: -90, torsoLean: 0.18 })
  ] },
  gs_hurl: { dur: 9, frames: [], pose: (ch, t) => HURL(t) },
  gs_wrench: { dur: 0.78, frames: [ // landed beside it: both hands on the hilt, and heave
    line(0.00, CROUCH_KF, 58, -92, 1.36, { ...TWO, hipX: 14, hipY: -58, torsoLean: 0.52, twist: 0.4, headPitch: -0.10, fgFootX: -36, bgFootX: 44 }),
    line(0.40, CROUCH_KF, 56, -92, 1.40, { ...TWO, hipX: 10, hipY: -60, torsoLean: 0.48, twist: 0.3, headPitch: -0.06, fgFootX: -36, bgFootX: 42 }),
    line(0.60, IDLE_KF, 50, -132, 1.20, { ...TWO, hipX: 0, hipY: -84, torsoLean: 0.06, twist: 0, headPitch: -0.04, fgFootX: -34, bgFootX: 38 }),
    line(1.00, IDLE_KF, 26, -118, -2.40, { ...TWO, hipY: -96 })
  ] },

  gs_drag: { dur: 1.00, contact: 0.46, step: 0.40, hand: riseArm([[0.31, 0.36], [0.43, 0.47], [0.56, 0.59], [0.72, 0.77], [1, 1]], { lead: [[0, 1.30, 58, -0.10], [0.12, 1.66, 61, 0.24], [0.27, 1.76, 61, 0.26]], tail: TO_SHOULDER, near: true }), frames: [ // the point ploughs along low in front of him, then the run goes into the cut
    arc(0.00, IDLE_KF, 1.90, 58, 2.60, { ...TWO, hipX: 8, hipY: -88, torsoLean: 0.50, twist: -0.8, headPitch: -0.24 }),
    arc(0.16, IDLE_KF, 2.04, 62, 2.74, { ...TWO, hipX: 14, hipY: -82, torsoLean: 0.60, twist: -1, headPitch: -0.30, fgFootX: 52, bgFootX: -44, bgFootY: GROUND - 8, bgFootAng: 0.40 }),
    arc(0.36, IDLE_KF, 2.08, 62, 2.80, { ...TWO, hipX: 16, hipY: -72, torsoLean: 0.60, twist: -1.1, headPitch: -0.30, fgFootX: -40, fgFootAng: 0.30, bgFootX: 62 }),
    arc(0.47, IDLE_KF, 0.44, 69, 0.56, { ...TWO, hipX: 32, hipY: -80, torsoLean: 0.26, twist: 0.3, headPitch: -0.14, fgFootX: -46, fgFootAng: 0.42, bgFootX: 66, hitbox: true }),
    arc(0.58, IDLE_KF, -1.10, 69, -1.24, { ...TWO, hipX: 32, hipY: -101, torsoLean: -0.18, twist: 1, headPitch: 0.04, fgFootX: -40, fgFootY: GROUND - 8, fgFootAng: 0.50, bgFootX: 62, hitbox: true }),
    arc(0.69, IDLE_KF, -1.86, 65, -2.60, { ...TWO, hipX: 26, hipY: -103, torsoLean: -0.30, twist: 1, headPitch: 0.14, fgFootX: -38, fgFootY: GROUND - 6, fgFootAng: 0.40, bgFootX: 58, hitbox: true }),
    arc(0.82, IDLE_KF, -1.88, 63, -2.70, { ...TWO, hipX: 20, hipY: -101, torsoLean: -0.24, twist: 0.8, headPitch: 0.12, bgFootX: 54 }),
    arc(1.00, IDLE_KF, -0.90, 48, -2.62, { ...TWO, hipX: 8, hipY: -97, torsoLean: 0.02, twist: 0.2, bgFootX: 40 })
  ] },
  gs_leap: { dur: 9, frames: [], pose: (ch, t) => leapPose(ch, t) },
  gs_crash: { dur: 0.80, contact: 0.05, sweep: 0.1, frames: [ // down with all of it
    arc(0.00, CROUCH_KF, -0.50, 69, -0.60, { ...TWO, whip: 1, hipX: 18, hipY: -62, torsoLean: 0.36, twist: 0.6, headPitch: -0.20, fgFootX: -40, fgFootAng: 0.40, bgFootX: 52, hitbox: true }),
    arc(0.05, CROUCH_KF, 0.82, 69, 0.52, { ...TWO, hard: 1, hipX: 30, hipY: -50, torsoLean: 0.66, twist: 1, headPitch: -0.40, fgFootX: -42, fgFootAng: 0.50, bgFootX: 56, hitbox: true }),
    arc(0.24, CROUCH_KF, 0.72, 67, 0.38, { ...TWO, hipX: 28, hipY: -54, torsoLean: 0.60, twist: 0.95, headPitch: -0.36, fgFootX: -42, fgFootAng: 0.46, bgFootX: 56 }),
    arc(0.60, CROUCH_KF, 0.78, 66, 0.46, { ...TWO, hipX: 26, hipY: -56, torsoLean: 0.58, twist: 0.9, headPitch: -0.34, fgFootX: -40, fgFootAng: 0.40, bgFootX: 54 }),
    line(1.00, IDLE_KF, 26, -112, -2.00, { ...TWO, hipX: 6, hipY: -92, torsoLean: 0.14 })
  ] },

  // ---- MACE ----
  mc_ram: { dur: 0.86, contact: 0.46, sweep: 0.06, step: 0.44, frames: [
    arc(0.00, IDLE_KF, 1.70, 58, 0.60, { hipX: 6, hipY: -92, torsoLean: 0.42, bgHandX: 52, bgHandY: -112 }),
    arc(0.14, IDLE_KF, 1.90, 58, 1.80, { hipX: 28, hipY: -84, torsoLean: 0.44, twist: -0.6, headPitch: -0.24, fgFootX: -46, fgFootY: GROUND - 5, fgFootAng: 0.46, bgFootX: 62, bgHandX: 104, bgHandY: -140, shieldAng: 0.20, shieldScaleX: 0.98 }),
    arc(0.25, IDLE_KF, -2.10, 60, -2.90, { hipX: 26, hipY: -86, torsoLean: 0.30, twist: -0.9, headPitch: -0.18, fgFootX: -44, bgFootX: 60, bgHandX: 98, bgHandY: -138, shieldAng: 0.26, shieldScaleX: 0.98 }),
    arc(0.37, IDLE_KF, -2.14, 60, -3.10, { hipX: 20, hipY: -88, torsoLean: 0.10, twist: -1, headPitch: -0.04, fgFootX: 30, fgFootY: GROUND - 8, bgFootX: 44, bgHandX: 66, bgHandY: -124, tilt: 0.7 }),
    arc(0.47, IDLE_KF, -0.34, 69, -0.50, { hipX: 32, hipY: -82, torsoLean: 0.30, twist: 0.5, headPitch: -0.18, fgFootX: 74, bgFootX: -34, bgFootAng: 0.34, bgHandX: 24, bgHandY: -110, shieldAng: -0.20, tilt: 0.6, hitbox: true }),
    arc(0.58, IDLE_KF, 0.60, 67, 0.90, { hipX: 38, hipY: -78, torsoLean: 0.40, twist: 1.1, headPitch: -0.24, fgFootX: 74, bgFootX: -36, bgFootY: GROUND - 5, bgFootAng: 0.46, bgHandX: 10, bgHandY: -104, shieldAng: -0.30, tilt: 0.6, hitbox: true }),
    arc(0.74, IDLE_KF, 0.72, 64, 1.10, { hipX: 32, hipY: -82, torsoLean: 0.34, twist: 0.9, headPitch: -0.20, fgFootX: 66, bgFootX: -30, bgFootAng: 0.20, bgHandX: 18, bgHandY: -106, tilt: 0.7 }),
    arc(1.00, IDLE_KF, 1.10, 57, -0.60, { hipX: 8, hipY: -94, torsoLean: 0.16 })
  ] },
  mc_whirl: { dur: 1.18, level: true, round: true, frames: [], pose: (ch, t) => whirlPose(t) },
  mc_charge: { dur: 0.30, frames: [ // drawn back over the shoulder, and held there as long as you like
    arc(0.00, IDLE_KF, 1.18, 58, -0.82), arc(0.50, IDLE_KF, -1.60, 55, -3.02, { hipX: -10, hipY: -95, torsoLean: -0.12, twist: -0.8, headPitch: 0.08, bgHandX: 54, bgHandY: -124 }),
    arc(1.00, IDLE_KF, -2.27, 59.9, -3.93, { hipX: -18, hipY: -90, torsoLean: -0.26, twist: -1, headPitch: 0.16, fgFootX: -40, bgFootX: 26, bgHandX: 58, bgHandY: -122, shieldAng: 0.08 })
  ] },
  mc_smash: { dur: 0.66, sweep: 0.12, contact: 0.20, step: 0.18, hand: heavyArm([[0.42, 0], [0.51, 0.20], [0.59, 0.32], [0.69, 0.45], [1, 1]], { one: true }), frames: [
    arc(0.00, IDLE_KF, -2.16, 60, -3.56, { hipX: -16, hipY: -92, torsoLean: -0.26, twist: -1, headPitch: 0.16, fgFootX: -40, bgFootX: 26, bgHandX: 58, bgHandY: -122 }),
    arc(0.20, IDLE_KF, -0.40, 69, -0.56, { hipX: 20, hipY: -86, torsoLean: 0.28, twist: 0.5, headPitch: -0.16, fgFootX: -40, bgFootX: 52, bgHandX: 26, bgHandY: -112, shieldAng: -0.16, hitbox: true }),
    arc(0.32, IDLE_KF, 0.76, 69, 0.62, { hard: 1, hipX: 28, hipY: -70, torsoLean: 0.56, twist: 1, headPitch: -0.34, fgFootX: -42, fgFootY: GROUND - 5, fgFootAng: 0.46, bgFootX: 54, bgHandX: 14, bgHandY: -100, shieldAng: -0.28, hitbox: true }),
    arc(0.42, IDLE_KF, 0.64, 67, 0.40, { hipX: 26, hipY: -74, torsoLean: 0.50, twist: 0.95, headPitch: -0.30, fgFootX: -42, fgFootY: GROUND - 4, fgFootAng: 0.40, bgFootX: 54, bgHandX: 16, bgHandY: -102 }),
    arc(0.66, IDLE_KF, 0.72, 66, 0.52, { hipX: 25, hipY: -74, torsoLean: 0.48, twist: 0.9, headPitch: -0.28, fgFootX: -40, fgFootAng: 0.30, bgFootX: 54, bgHandX: 20, bgHandY: -104 }),
    arc(1.00, IDLE_KF, 1.00, 56, -0.30, { hipX: 9, hipY: -91, torsoLean: 0.20, twist: 0.2, headPitch: -0.10, bgFootX: 42 })
  ] },
  mc_heavy: { ...ANIMS.heavy, dur: 1.02, frames: ANIMS.heavy.frames.map(f => ({ ...f })) },
  // Feet set, eyes on the body in the air, and through it: a level swing in depth
  mc_bat: { dur: 0.80, level: true, hand: batArm(), sweep: 0.05, contact: 0.40, step: 0.34, frames: [
    line(0.00, IDLE_KF, 30, -96, -0.10, { ...TWO, hipX: 10, hipY: -86, torsoLean: 0.28, twist: 0.4 }),
    line(0.18, IDLE_KF, -26, -136, -2.40, { ...TWO, hipX: -16, hipY: -90, torsoLean: -0.10, twist: -1, headPitch: 0.02, fgFootX: -38, bgFootX: 22, bgHandX: 54, bgHandY: -124, tilt: 0.75 }),
    line(0.27, IDLE_KF, -32, -138, -2.80, { ...TWO, hipX: -14, hipY: -89, torsoLean: -0.10, twist: -1.1, headPitch: 0.02, fgFootX: -38, bgFootX: 34, bgFootY: GROUND - 12, bgHandX: 52, bgHandY: -122, tilt: 0.60 }),
    line(0.37, IDLE_KF, 40, -132, -1.10, { ...TWO, hipX: 20, hipY: -85, torsoLean: 0.12, twist: 0.4, headPitch: -0.08, fgFootX: -42, fgFootAng: 0.30, bgFootX: 56, bgHandX: 34, bgHandY: -114, tilt: 0.44, hitbox: true }),
    line(0.47, IDLE_KF, 74, -128, 0.02, { ...TWO, hipX: 30, hipY: -83, torsoLean: 0.18, twist: 1, headPitch: -0.12, fgFootX: -42, fgFootY: GROUND - 6, fgFootAng: 0.52, bgFootX: 58, tilt: 0.38, hitbox: true }),
    line(0.60, IDLE_KF, 40, -134, 1.30, { ...TWO, hipX: 32, hipY: -84, torsoLean: 0.12, twist: 1.2, headPitch: -0.08, fgFootX: -40, fgFootY: GROUND - 6, fgFootAng: 0.54, bgFootX: 58, tilt: 0.24 }),
    line(1.00, IDLE_KF, 14, -92, -0.70, { hipX: 8, hipY: -94, torsoLean: 0.14, bgFootX: 42 })
  ] },
  mc_upper: { dur: 0.62, contact: 0.40, step: 0.22, hand: riseArm(RISE_AT, { lead: [[0, 1.30, 56, -0.70]], tail: [[1, 0.60, 56, -1.20]], hold: 'one' }), frames: [
    arc(0.00, CROUCH_KF, 1.30, 56, -0.70),
    arc(0.20, CROUCH_KF, 2.00, 58, 2.30, { hipX: -4, hipY: -62, torsoLean: 0.44, twist: -1, headPitch: -0.20, bgHandX: 52, bgHandY: -92 }),
    arc(0.30, CROUCH_KF, 2.10, 60, 2.70, { hipX: 6, hipY: -60, torsoLean: 0.46, twist: -1, headPitch: -0.22, bgFootX: 40, bgHandX: 52, bgHandY: -92 }),
    arc(0.41, IDLE_KF, 0.36, 69, 0.46, { hipX: 24, hipY: -82, torsoLean: 0.18, twist: 0.4, headPitch: -0.10, bgFootX: 52, bgHandX: 28, bgHandY: -106, shieldAng: -0.16, hitbox: true }),
    arc(0.54, IDLE_KF, -1.20, 69, -1.36, { hipX: 26, hipY: -101, torsoLean: -0.16, twist: 1, headPitch: 0.04, fgFootY: GROUND - 6, fgFootAng: 0.36, bgFootX: 50, bgHandX: 18, bgHandY: -118, shieldAng: -0.24, hitbox: true }),
    arc(0.70, IDLE_KF, -1.64, 65, -2.00, { hipX: 22, hipY: -102, torsoLean: -0.20, twist: 0.9, headPitch: 0.10, bgFootX: 48, bgHandX: 24, bgHandY: -118 }),
    arc(1.00, IDLE_KF, 0.60, 56, -0.90, { hipX: 8, hipY: -96, torsoLean: 0.08, twist: 0.2, bgFootX: 38 })
  ] },
  mc_bonk: { ...ANIMS.jump_light, dur: 0.46, frames: ANIMS.jump_light.frames.map(f => ({ ...f })) },
  mc_dive: { ...ANIMS.jump_heavy, frames: ANIMS.jump_heavy.frames.map(f => ({ ...f })) },
  mc_bull: { dur: 9, frames: [], pose: (ch, t) => bullPose(ch, t) },

  // ---- SPEAR ----
  sp_light1: { dur: 0.50, contact: 0.38, step: 0.36, frames: [
    line(0.00, IDLE_KF, 10, -96, -0.90),
    line(0.22, IDLE_KF, -26, -112, -0.04, { hipX: -8, hipY: -90, torsoLean: 0.06, twist: -1, headPitch: -0.04, bgHandX: 56, bgHandY: -120, shieldAng: 0.06 }),
    line(0.38, IDLE_KF, 82, -118, 0.0, { hipX: 24, hipY: -83, torsoLean: 0.28, twist: 0.8, headPitch: -0.18, fgFootX: -40, bgFootX: 54, bgHandX: 24, bgHandY: -112, shieldAng: -0.20, shieldScaleX: 0.74, hitbox: true }),
    line(0.50, IDLE_KF, 96, -117, 0.01, { hipX: 30, hipY: -80, torsoLean: 0.34, twist: 1, headPitch: -0.22, fgFootX: -40, fgFootY: GROUND - 4, fgFootAng: 0.40, bgFootX: 58, bgHandX: 16, bgHandY: -108, shieldAng: -0.26, shieldScaleX: 0.72, hitbox: true }),
    line(0.68, IDLE_KF, 72, -114, 0.02, { hipX: 24, hipY: -84, torsoLean: 0.28, twist: 0.7, headPitch: -0.18, bgFootX: 54, bgHandX: 26, bgHandY: -112 }),
    line(1.00, IDLE_KF, 10, -104, -0.20, { hipX: 8, hipY: -92, torsoLean: 0.14, twist: -0.1, bgFootX: 46 })
  ] },
  // In past the shoulder, a turn of the wrist, and hauled back with whoever is on it
  sp_light2: { dur: 0.74, contact: 0.30, step: 0.28, frames: [
    line(0.00, IDLE_KF, 10, -104, -0.20, { hipX: 8, hipY: -92, torsoLean: 0.14, bgFootX: 46 }),
    line(0.18, IDLE_KF, -30, -110, 0.0, { hipX: -8, hipY: -88, torsoLean: 0.08, twist: -1, headPitch: -0.06, bgFootX: 44, bgHandX: 56, bgHandY: -118 }),
    line(0.30, IDLE_KF, 86, -112, 0.02, { hipX: 30, hipY: -78, torsoLean: 0.36, twist: 0.9, headPitch: -0.22, fgFootX: -42, fgFootAng: 0.36, bgFootX: 66, bgHandX: 20, bgHandY: -108, shieldAng: -0.22, hitbox: true }),
    line(0.40, IDLE_KF, 102, -110, 0.03, { hipX: 38, hipY: -74, torsoLean: 0.44, twist: 1, headPitch: -0.28, fgFootX: -42, fgFootY: GROUND - 6, fgFootAng: 0.50, bgFootX: 70, bgHandX: 12, bgHandY: -104, shieldAng: -0.30, hitbox: true }),
    line(0.62, IDLE_KF, -24, -102, -0.06, { hipX: -20, hipY: -82, torsoLean: -0.12, twist: -1, headPitch: 0.02, fgFootX: -46, bgFootX: 36, bgHandX: 50, bgHandY: -120 }),
    line(0.76, IDLE_KF, -22, -102, -0.10, { hipX: -16, hipY: -84, torsoLean: -0.08, twist: -0.9, fgFootX: -46, bgFootX: 36, bgHandX: 50, bgHandY: -120 }),
    line(1.00, IDLE_KF, 6, -98, -0.70, { hipX: -2, hipY: -95, torsoLean: 0.08, twist: -0.1 })
  ] },
  sp_light3: { dur: 0.84, sweep: 0.10, contact: 0.42, step: 0.40, ground: 0.495, hand: heavyArm([[0, 0], [0.42, 0.33], [0.51, 0.42], [0.59, 0.49], [0.75, 0.66], [1, 1]], { one: true }), frames: [ // the whole shaft comes over the top
    arc(0.00, IDLE_KF, 1.30, 56, -0.70),
    arc(0.24, IDLE_KF, -1.80, 62, -2.10, { hipX: -12, hipY: -98, torsoLean: -0.20, twist: -1, headPitch: 0.12, fgFootX: -36, bgFootX: 22, bgHandX: 54, bgHandY: -126 }),
    arc(0.33, IDLE_KF, -1.92, 62, -2.34, { hipX: -8, hipY: -100, torsoLean: -0.22, twist: -1, headPitch: 0.14, fgFootX: -36, bgFootX: 32, bgFootY: GROUND - 14, bgHandX: 54, bgHandY: -126 }),
    arc(0.42, IDLE_KF, -0.50, 69, -0.50, { hipX: 18, hipY: -88, torsoLean: 0.22, twist: 0.5, headPitch: -0.14, fgFootX: -40, bgFootX: 54, bgHandX: 26, bgHandY: -112, shieldAng: -0.16, hitbox: true }),
    arc(0.49, IDLE_KF, 0.62, 69, 0.36, { hard: 1, hipX: 28, hipY: -73, torsoLean: 0.52, twist: 1, headPitch: -0.32, fgFootX: -42, fgFootY: GROUND - 5, fgFootAng: 0.46, bgFootX: 56, bgHandX: 14, bgHandY: -100, shieldAng: -0.28, hitbox: true }),
    arc(0.58, IDLE_KF, 0.54, 67, 0.22, { hipX: 26, hipY: -76, torsoLean: 0.46, twist: 0.95, headPitch: -0.28, fgFootX: -42, fgFootAng: 0.36, bgFootX: 56, bgHandX: 16, bgHandY: -102 }),
    arc(0.76, IDLE_KF, 0.60, 66, 0.30, { hipX: 25, hipY: -76, torsoLean: 0.45, twist: 0.9, headPitch: -0.27, fgFootX: -40, fgFootAng: 0.28, bgFootX: 56, bgHandX: 20, bgHandY: -104 }),
    arc(1.00, IDLE_KF, 1.10, 56, -0.80, { hipX: 8, hipY: -92, torsoLean: 0.18, twist: 0.2, bgFootX: 42 })
  ] },
  sp_charge: { dur: 0.34, frames: [ // sunk down behind the point
    line(0.00, IDLE_KF, 10, -96, -0.90),
    line(1.00, IDLE_KF, -34, -100, -0.02, { hipX: -22, hipY: -74, torsoLean: 0.20, twist: -1.1, headPitch: -0.10, fgFootX: -54, fgFootAng: 0.10, bgFootX: 34, bgHandX: 56, bgHandY: -112, shieldAng: 0.10 })
  ] },
  sp_dash: { dur: 0.16, contact: 0.05, frames: [ // and holds the last pose for as long as the dash lasts
    line(0.00, IDLE_KF, -34, -100, -0.02, { hipX: -20, hipY: -76, torsoLean: 0.22, twist: -1.1, fgFootX: -54, bgFootX: 34, bgHandX: 56, bgHandY: -112 }),
    line(0.60, IDLE_KF, 84, -112, 0.0, { hipX: 32, hipY: -80, torsoLean: 0.46, twist: 0.9, headPitch: -0.30, fgFootX: -48, fgFootY: GROUND - 8, fgFootAng: 0.60, bgFootX: 60, bgFootY: GROUND - 4, bgHandX: 8, bgHandY: -104, shieldAng: -0.30, hitbox: true }),
    line(1.00, IDLE_KF, 106, -110, 0.01, { hipX: 40, hipY: -76, torsoLean: 0.54, twist: 1, headPitch: -0.36, fgFootX: -50, fgFootY: GROUND - 14, fgFootAng: 0.74, bgFootX: 66, bgFootY: GROUND - 3, bgHandX: 0, bgHandY: -100, shieldAng: -0.36, hitbox: true })
  ] },
  sp_poke: { dur: 0.40, contact: 0.38, frames: [
    line(0.00, CROUCH_KF, 14, -76, -0.40), line(0.20, CROUCH_KF, -22, -84, -0.02, { hipX: -10, hipY: -64, torsoLean: 0.24, twist: -0.9, headPitch: -0.14 }),
    line(0.40, CROUCH_KF, 84, -84, 0.0, { hipX: 16, hipY: -61, torsoLean: 0.40, twist: 0.8, headPitch: -0.28, bgFootX: 38, bgHandX: 26, bgHandY: -84, shieldAng: -0.20, hitbox: true }),
    line(0.54, CROUCH_KF, 90, -84, 0.0, { hipX: 18, hipY: -60, torsoLean: 0.42, twist: 0.9, headPitch: -0.30, bgFootX: 38, bgHandX: 22, bgHandY: -82, shieldAng: -0.24, hitbox: true }),
    line(1.00, CROUCH_KF, 14, -76, -0.40, { hipX: 0, twist: 0 })
  ] },
  sp_airpoke: { dur: 0.50, contact: 0.34, frames: [
    line(0.00, JUMP_KF, 20, -118, 0.20), line(0.20, JUMP_KF, -10, -164, 1.02, { hipX: -6, torsoLean: 0.10, twist: -0.8, headPitch: 0.10, fgFootX: -28, fgFootY: -50, bgFootX: 22, bgFootY: -58 }),
    line(0.36, JUMP_KF, 48, -96, 1.02, { hipX: 8, torsoLean: 0.46, twist: 0.8, headPitch: 0.06, fgFootX: -34, fgFootY: -40, bgFootX: 18, bgFootY: -52, bgHandX: 34, bgHandY: -120, hitbox: true }),
    line(0.62, JUMP_KF, 52, -90, 1.02, { hipX: 10, torsoLean: 0.50, twist: 0.9, headPitch: 0.06, fgFootX: -34, fgFootY: -40, bgFootX: 18, bgFootY: -50, bgHandX: 30, bgHandY: -118, hitbox: true }),
    line(1.00, JUMP_KF, 24, -106, 0.10, { torsoLean: 0.20 })
  ] },
  sp_slide: { dur: 0.80, contact: 0.20, frames: [ // down on one knee at full speed, the point along the floor
    line(0.00, IDLE_KF, 4, -92, -0.10, { hipX: 4, hipY: -88, torsoLean: 0.40 }),
    line(0.12, CROUCH_KF, -18, -66, 0.10, { hipX: -10, hipY: -54, torsoLean: 0.20, twist: -1, headPitch: -0.10, fgFootX: -48, fgFootAng: 0.70, bgFootX: 54, bgFootAng: -0.20, bgHandX: 44, bgHandY: -84 }),
    line(0.22, CROUCH_KF, 72, -64, 0.12, { hipX: -2, hipY: -46, torsoLean: 0.34, twist: 0.8, headPitch: -0.26, fgFootX: -56, fgFootAng: 0.80, bgFootX: 62, bgFootAng: -0.24, bgHandX: 10, bgHandY: -76, shieldAng: -0.24, hitbox: true }),
    line(0.62, CROUCH_KF, 80, -62, 0.10, { hipX: 0, hipY: -44, torsoLean: 0.40, twist: 0.9, headPitch: -0.30, fgFootX: -56, fgFootAng: 0.80, bgFootX: 62, bgFootAng: -0.22, bgHandX: 4, bgHandY: -74, shieldAng: -0.28, hitbox: true }),
    line(1.00, IDLE_KF, 12, -92, -0.70, { hipX: 4, hipY: -88, torsoLean: 0.20 })
  ] },
  sp_vault: { dur: 9, frames: [], pose: (ch, t) => VAULT(t) },
  sp_throw: { dur: 1.02, step: 0.46, frames: throwFrames(IDLE_KF, 0.02) },
  sp_airthrow: { dur: 0.86, frames: throwFrames(JUMP_KF, 0.80) },

  // ---- BOW. Held in the far hand; `shieldAng` turns it, the near hand works the string ----
  bow_draw: { dur: 9, frames: [], pose: (ch, t) => drawPose(ch, t, 0, IDLE_KF) },
  bow_updraw: { dur: 9, frames: [], pose: (ch, t) => drawPose(ch, t, -0.80, CROUCH_KF) },
  bow_airdraw: { dur: 9, frames: [], pose: (ch, t) => drawPose(ch, t, 0.80, JUMP_KF) },   // one arrow, no waiting
  bow_airdraw3: { dur: 9, frames: [], pose: (ch, t) => drawPose(ch, t, 0.95, JUMP_KF) },  // three
  bow_loose: { dur: 0.36, frames: [], pose: (ch, t) => loosePose(ch, t, 0, IDLE_KF) },
  bow_uploose: { dur: 0.36, frames: [], pose: (ch, t) => loosePose(ch, t, -0.80, CROUCH_KF) },
  bow_airloose: { dur: 0.34, frames: [], pose: (ch, t) => loosePose(ch, t, 0.80, JUMP_KF) },
  bow_airloose3: { dur: 0.42, frames: [], pose: (ch, t) => loosePose(ch, t, 0.95, JUMP_KF) },
  bow_slide: { dur: 0.72, frames: [], pose: (ch, t) => slideShot(t) },
  bow_flip: { dur: 9, frames: [], pose: (ch, t) => flipPose(ch, t) },
  bow_kick: { dur: 0.60, step: 0.4, frames: [], pose: (ch, t) => (ch.onGround === false ? KICK_BOW : KICK_BOW_MISS)(t) },
  bow_upper: { dur: 0.80, step: 0.2, frames: [], pose: (ch, t) => BOW_UPPER(t) },
  mc_kick: { dur: 0.58, step: 0.5, frames: [], pose: (ch, t) => KICK_MACE(t) },

  // ---- What the blows do to a body: held on a blade, thrown through the air, flat on the floor and up again ----
  skewered: { dur: 9, frames: [], pose: (ch, t) => ({ ...IDLE_KF, ...LIMP, headPitch: 0.40 + Math.sin(t * 11) * 0.10, fgFootX: -6 + Math.sin(t * 9) * 9, bgFootX: 12 + Math.sin(t * 8 + 1) * 9, fgHandX: 34 + Math.sin(t * 10) * 8 }) },
  tumble: { dur: 9, frames: [], pose: (ch, t) => tumblePose(ch, t) },
  flat: { dur: 1.16, frames: [], pose: (ch, t) => (t < 0.52 ? evalKeyframes(ANIMS.floored.frames, t / 1.0) : evalKeyframes(ANIMS.getup.frames, lerp(0.22, 1, clamp((t - 0.52) / 0.64, 0, 1)))) }
});
// Weight back, arm over, and the whole side follows it through
function throwFrames(base, aim) {
  const air = base === JUMP_KF, legs = (o, a) => (air ? { fgFootX: -28, fgFootY: -46, bgFootX: 24, bgFootY: -54 } : o), up = air ? 0 : 1;
  return [
    line(0.00, base, 10, -96, -0.60, legs({})),
    line(0.26, base, -42, -158, aim - 0.10, { hipX: -16, hipY: -92 - 6 * (1 - up), torsoLean: -0.22, twist: -1.1, headPitch: 0.10, bgHandX: 62, bgHandY: -134, shieldAng: -0.04, ...legs({ fgFootX: -40, bgFootX: 20 }) }),
    line(0.42, base, -46, -162, aim - 0.12, { hipX: -14, hipY: -90 - 6 * (1 - up), torsoLean: -0.26, twist: -1.1, headPitch: 0.12, bgHandX: 62, bgHandY: -134, shieldAng: -0.04, ...legs({ fgFootX: -40, bgFootX: 32, bgFootY: GROUND - 12 }) }),
    line(0.52, base, 62, -150 + aim * 40, aim, { hipX: 24, hipY: -86 - 6 * (1 - up), torsoLean: 0.36, twist: 1, headPitch: -0.18, bgHandX: 10, bgHandY: -108, shieldAng: -0.28, ...legs({ fgFootX: -42, fgFootAng: 0.4, bgFootX: 56 }) }),
    line(0.66, base, 58, -104, 0.50, { hipX: 26, hipY: -82 - 6 * (1 - up), torsoLean: 0.46, twist: 1, headPitch: -0.24, bgHandX: 8, bgHandY: -104, shieldAng: -0.30, ...legs({ fgFootX: -42, fgFootAng: 0.42, bgFootX: 56 }) }),
    line(1.00, base, 10, -96, -0.80, { hipX: 4, hipY: -95 - 6 * (1 - up), torsoLean: 0.12, twist: 0.1, ...legs({}) })
  ];
}
const LIMP = { hipX: -10, hipY: -84, torsoLean: 1.05, fgFootY: -30, fgFootAng: 0.5, bgFootY: -34, bgFootAng: 0.4, fgHandY: -62, swordAng: 1.35, bgHandX: 42, bgHandY: -58, shieldAng: 0.5 };
const HURL = keyed(JUMP_KF, [
  [0, { ...TWO, fgHandX: 26, fgHandY: -124, swordAng: -2.2 }],
  [0.20, { ...TWO, hipX: -8, hipY: -106, torsoLean: -0.32, twist: -0.6, headPitch: 0.24, fgFootX: -30, fgFootY: -58, fgFootAng: 0.6, bgFootX: 18, bgFootY: -66, fgHandX: 6, fgHandY: -212, swordAng: 1.10 }, easeOutCubic], // point down, over his head
  [0.28, { ...TWO, hipX: -10, hipY: -108, torsoLean: -0.36, twist: -0.7, headPitch: 0.26, fgFootX: -32, fgFootY: -60, fgFootAng: 0.6, bgFootX: 16, bgFootY: -68, fgHandX: 2, fgHandY: -214, swordAng: 1.06 }],
  [0.36, { hipX: 12, hipY: -98, torsoLean: 0.62, twist: 0.8, headPitch: -0.10, fgFootX: -40, fgFootY: -52, fgFootAng: 0.7, bgFootX: 10, bgFootY: -62, bgFootAng: 0.4, fgHandX: 60, fgHandY: -92, swordAng: 1.0, bgHandX: 44, bgHandY: -88 }, easeInCubic],
  [0.60, { hipX: 8, hipY: -98, torsoLean: 0.40, twist: 0.4, fgFootX: -34, fgFootY: -40, bgFootX: 20, bgFootY: -50, fgHandX: 44, fgHandY: -104, swordAng: 1.0, bgHandX: 40, bgHandY: -110 }]
]);
const HURL_AT = 0.32;
const BOOT = { hipX: 8, hipY: -96, torsoLean: -0.46, headPitch: 0.30, fgFootX: -26, bgFootX: 88, bgFootY: -86, bgFootAng: -1.25, fgHandX: -34, fgHandY: -100 };
const KICK_MACE = keyed(IDLE_KF, [
  [0, { hipX: 10, hipY: -88, torsoLean: 0.20 }], [0.14, { hipX: -12, hipY: -95, torsoLean: -0.14, headPitch: 0.06, fgFootX: -30, bgFootX: 16, bgFootY: -54, bgFootAng: -0.3, fgHandX: -22, fgHandY: -98, swordAng: 1.2, bgHandX: 30, bgHandY: -124 }, easeOutCubic],
  [0.22, { ...BOOT, swordAng: 1.7, bgHandX: 10, bgHandY: -128 }, easeInCubic], [0.32, { ...BOOT, hipX: 10, swordAng: 1.6, bgHandX: 10, bgHandY: -126 }], [0.58, {}]
]);
const KICK_BOW_MISS = keyed(IDLE_KF, [ // nothing there to push off from: the leg comes down again
  [0, { bgHandX: 46, bgHandY: -104, shieldAng: 0.3, fgHandX: -4, fgHandY: -92 }], [0.12, { hipX: -10, hipY: -94, torsoLean: -0.12, fgFootX: -30, bgFootX: 18, bgFootY: -54, bgFootAng: -0.3, fgHandX: -24, fgHandY: -104, bgHandX: 34, bgHandY: -140, shieldAng: 0.5 }, easeOutCubic],
  [0.20, { ...BOOT, bgHandX: 26, bgHandY: -150, shieldAng: 0.7 }, easeInCubic], [0.30, { ...BOOT, hipX: 10, bgHandX: 26, bgHandY: -150, shieldAng: 0.7 }], [0.60, { bgHandX: 48, bgHandY: -106, shieldAng: 0.34, fgHandX: -6, fgHandY: -92 }]
]);
const KICK_BOW = keyed(IDLE_KF, [
  [0, { bgHandX: 46, bgHandY: -104, shieldAng: 0.3, fgHandX: -4, fgHandY: -92 }], [0.12, { hipX: -10, hipY: -94, torsoLean: -0.12, fgFootX: -30, bgFootX: 18, bgFootY: -54, bgFootAng: -0.3, fgHandX: -24, fgHandY: -104, bgHandX: 34, bgHandY: -140, shieldAng: 0.5 }, easeOutCubic],
  [0.20, { ...BOOT, bgHandX: 26, bgHandY: -150, shieldAng: 0.7 }, easeInCubic], [0.28, { ...BOOT, hipX: 10, bgHandX: 26, bgHandY: -150, shieldAng: 0.7 }],
  [0.40, { hipX: -4, hipY: -100, torsoLean: 0.42, headPitch: -0.20, fgFootX: 4, fgFootY: -44, fgFootAng: -0.2, bgFootX: 34, bgFootY: -50, bgFootAng: -0.4, fgHandX: -20, fgHandY: -120, bgHandX: 58, bgHandY: -112, shieldAng: 0.4 }, easeOutCubic],
  [0.60, { hipY: -98, torsoLean: 0.24, fgFootX: -18, fgFootY: -34, bgFootX: 26, bgFootY: -36, bgHandX: 48, bgHandY: -106, shieldAng: 0.3, fgHandX: -8, fgHandY: -96 }]
]);
const BOW_UPPER = keyed(IDLE_KF, [
  [0, { ...CROUCH_KF, bgHandX: 40, bgHandY: -74, shieldAng: 0.4, fgHandX: -4, fgHandY: -72 }],
  [0.20, { hipX: -10, hipY: -62, torsoLean: 0.50, twist: 0, headPitch: -0.24, fgFootX: -36, bgFootX: 34, bgHandX: 6, bgHandY: -52, shieldAng: 1.9, fgHandX: -14, fgHandY: -74 }, easeOutCubic],
  [0.26, { hipX: 0, hipY: -62, torsoLean: 0.48, headPitch: -0.24, fgFootX: -36, bgFootX: 42, bgHandX: 10, bgHandY: -50, shieldAng: 1.9, fgHandX: -14, fgHandY: -74 }],
  [0.35, { hipX: 26, hipY: -92, torsoLean: 0.02, headPitch: -0.02, fgFootX: -34, fgFootY: GROUND - 6, fgFootAng: 0.4, bgFootX: 52, bgHandX: 88, bgHandY: -132, shieldAng: 0.7, fgHandX: -10, fgHandY: -104 }, easeInCubic],
  [0.44, { hipX: 26, hipY: -103, torsoLean: -0.24, headPitch: 0.10, fgFootX: -32, fgFootY: GROUND - 10, fgFootAng: 0.5, bgFootX: 50, bgHandX: 50, bgHandY: -204, shieldAng: -0.9, fgHandX: -22, fgHandY: -118 }, easeOutCubic],
  [0.56, { hipX: 22, hipY: -101, torsoLean: -0.22, headPitch: 0.10, bgFootX: 48, bgHandX: 42, bgHandY: -200, shieldAng: -1.0, fgHandX: -20, fgHandY: -114 }], [0.80, { bgHandX: 46, bgHandY: -104, shieldAng: 0.3, fgHandX: -4, fgHandY: -92 }]
]);
// ---- Drawing the bow: a hand to the quiver, nock, and back to the cheek. `aim`: up is below 0
const DRAW_FULL = 0.34; // seconds until the string is back
const QUIVER = { fgHandX: -40, fgHandY: -168 };
function aimed(aim, base, pull) { // pull: how far the string is back, 0 to 1
  const lean = 0.06 + aim * 0.34, p = { ...base, hipX: base === IDLE_KF ? -4 : base.hipX, torsoLean: lean, headPitch: aim * 0.55 - lean * 0.4, twist: -0.25 }, up = -p.hipY; // sideways on, shoulders open
  const sx = p.hipX + 10 + Math.sin(lean) * 48, sy = -up - Math.cos(lean) * 44, bx = sx + Math.cos(aim) * 66, by = sy + Math.sin(aim) * 66;
  Object.assign(p, { bgHandX: bx, bgHandY: by, shieldAng: aim, fgHandX: bx - Math.cos(aim) * lerp(14, 84, pull), fgHandY: by - Math.sin(aim) * lerp(14, 84, pull) });
  if (base === IDLE_KF) Object.assign(p, { hipY: -93, fgFootX: -42, bgFootX: 36 });
  return p;
}
function drawPose(ch, t, aim, base) {
  if (t < 0.10) return blendPose({ ...base, ...bowCarry(base) }, { ...aimed(aim, base, 0), ...QUIVER }, t / 0.10);
  if (t < 0.20) return blendPose({ ...aimed(aim, base, 0), ...QUIVER }, aimed(aim, base, 0), (t - 0.10) / 0.10);
  const p = aimed(aim, base, smoothstep((t - 0.20) / (DRAW_FULL - 0.20))), k = clamp((t - 2.4) / 1.5, 0, 1) * 1.6; // a long hold makes the arms shake
  p.fgHandX += Math.sin(t * 47) * k; p.fgHandY += Math.sin(t * 39 + 1) * k; p.bgHandY += Math.sin(t * 43 + 2) * k * 0.6; return p;
}
function loosePose(ch, t, aim, base) {
  const p = aimed(aim, base, 1), open = { ...p, fgHandX: p.fgHandX - 30 * Math.cos(aim), fgHandY: p.fgHandY - 8, twist: -0.6 };
  return t < 0.07 ? blendPose(p, open, t / 0.07) : t < 0.20 ? open : blendPose(open, { ...base, ...bowCarry(base) }, (t - 0.20) / 0.14);
}
const bowCarry = base => ({ bgHandX: 48, bgHandY: base.hipY - 8, shieldAng: 0.34, fgHandX: -6, fgHandY: base.hipY + 6, swordAng: 0 });
// ---- Out of a run ----
const LEAP_AT = 0.13, LEAP_SWING = 0.10; // seconds before he lands
function leapPose(ch, t) {
  if (t < LEAP_AT) return blendPose({ ...IDLE_KF, ...TWO, hipX: 6, hipY: -90, torsoLean: 0.40, fgHandX: 24, fgHandY: -108, swordAng: -2.60 }, { ...CROUCH_KF, ...TWO, hipX: 4, hipY: -62, torsoLean: 0.50, bgFootX: 44, fgHandX: 0, fgHandY: -104, swordAng: -2.85 }, t / LEAP_AT);
  // Hangs with the blade far back however long the fall, and swings only as the ground comes up, so that the cut goes through into gs_crash without a stop (user's rule)
  const g = ch.vy > 0 ? groundUnder(ch.x, ch.y) : null, left = g ? Math.max(0, g.y - ch.y) / (ch.vy + 150) : 1, w = clamp(1 - left / LEAP_SWING, 0, 1), fall = w * w, up = smoothstep((t - LEAP_AT) / 0.16);
  return { ...JUMP_KF, ...TWO, usePolarArm: 1, hipX: lerp(-8, 14, fall), hipY: -106, torsoLean: lerp(lerp(0.3, -0.42, up), 0.30, fall), twist: lerp(-1, 0.4, fall), headPitch: lerp(0.24, -0.16, fall), fgFootX: -36, fgFootY: lerp(-66, -34, fall), fgFootAng: 0.7, bgFootX: lerp(26, 40, fall), bgFootY: lerp(-74, -30, fall), bgFootAng: 0.2,
    armAng: lerp(lerp(-1.5, -2.24, up), -0.8, fall), armReach: 66, wristOff: lerp(-1.4, -0.1, fall), hitbox: fall > 0.12 };
}
// The bat swing's arm, made like the sword's Lights (js/combat-ik.js): the mace sits in the fist as it does in idle, and the arm brings it round. Back over the shoulder, elbow up, then out at full stretch and level.
// The forearm always runs ahead of the haft by about 0.5 to 1.4, as in idle; less, and he holds it the wrong way round (the user noticed)
// [share of the move, arm, reach, blade]. low: how much further down the blow goes
function batArm(low = 0) {
  const keys = [[0.00, 1.18, 58.0, -0.82], [0.06, 0.20, 58.0, -1.72], [0.13, -1.55, 59.2, -3.10], [0.20, -2.18, 60.0, -3.62], [0.26, -2.24, 60.4, -3.70], [0.31, -1.90, 62.5, -3.34], [0.36, -0.95, 67.0, -2.25], [0.41, -0.02, 69.2, -1.05], [0.46, 0.44, 69.6, -0.20],
    [0.52, 0.70, 69.6, 0.32], [0.59, 0.98, 69.2, 0.72], [0.67, 1.16, 67.5, 0.78], [0.76, 1.14, 64.5, 0.25], [0.87, 1.08, 61.5, -0.50], [1.00, 1.10, 59.0, -0.88]];
  return { all: true, cut: [0.34, 0.60], grip: [[0, 0], [0.34, 0], [0.45, 1], [0.68, 1], [0.95, 0]], // the shield stays out in front until the mace comes round, only then that hand takes the grip, as in the sword's second Light
    keys: keys.map(([t, a, r, b]) => { const k = low * smoothstep((t - 0.30) / 0.14) * smoothstep((0.95 - t) / 0.2); return [t, a + k, r, b + k * 0.5]; }) };
}
const WHIRL = { from: 0.18, turn: 0.38 }; // two turns, blade nearly level: it passes in front of him, then behind his back
// a: where the mace points, seen from above. 0 in front, a quarter on at the camera's side, half round behind. He turns with it (`turn`), so the arm only ever works in front of his own chest:
// at full stretch ahead, hanging past the hip on the near side, drawn in with the elbow back on the far side
function whirlArm(a) {
  const s = Math.sin(a), n = Math.max(0, s), f = Math.max(0, -s), swordAng = Math.asin(clamp(s, -1, 1)), armAng = n > 0 ? lerp(0.50, 1.50, n) : lerp(0.50, 0.80, f * f);
  return { usePolarArm: 1, turn: Math.cos(a) < 0 ? -1 : 1, swordAng, armAng, wristOff: swordAng - armAng, armReach: lerp(69, 26, f * f * f) };
}
function whirlPose(t) {
  const u = clamp((t - WHIRL.from - WHIRL.turn * 2) / 0.24, 0, 1), a = -2.9 + clamp((Math.max(t, 0.065) - WHIRL.from) / WHIRL.turn, -1, 2) * Math.PI * 2 + (1 - (1 - u) * (1 - u)) * 2.08, c = Math.cos(a), s = Math.sin(a); // runs straight into the turn, and out of it
  const p = { ...IDLE_KF, ...TWO, hipX: 8 + c * 10, hipY: -82 - Math.abs(s) * 4, torsoLean: 0.04 + c * 0.16, twist: c, headPitch: -0.08, fgFootX: -34 - s * 14, bgFootX: 40 + s * 14, fgFootY: GROUND - Math.max(0, s) * 8, bgFootY: GROUND - Math.max(0, -s) * 8, tilt: 0.30, ...whirlArm(a) }, turn = p.turn;
  if (t < 0.065) return { ...blendPose({ ...IDLE_KF, twist: 0, tilt: 1, hipX: 6, torsoLean: 0.34, usePolarArm: 1, armAng: 1.7, armReach: 62, swordAng: 0.5, wristOff: -1.2, twoHand: 0.2 }, p, t / 0.065), turn };
  if (u > 0 && turn > 0) { const k = (u - 0.35) / 0.65, q = blendPose(p, { ...IDLE_KF, twist: 0, tilt: 1, usePolarArm: 1, armAng: 1.18, armReach: 58, swordAng: -0.82, wristOff: -2.0 }, k); q.turn = 1; return q; }
  p.hitbox = t > WHIRL.from + 0.06 && u === 0; return p;
}
const VAULT_AT = 0.15;
const VAULT = keyed(IDLE_KF, [
  [0, { hipX: 6, hipY: -92, torsoLean: 0.40, fgHandX: 10, fgHandY: -100, swordAng: -0.10 }], [0.10, { hipX: 14, hipY: -78, torsoLean: 0.36, twist: 0.5, fgFootX: -40, bgFootX: 50, fgHandX: 64, fgHandY: -126, swordAng: 0.95 }, easeOutCubic], // planted in front of him
  [0.24, { hipX: 0, hipY: -108, torsoLean: -0.50, twist: 0.3, headPitch: 0.24, fgFootX: 24, fgFootY: -70, fgFootAng: -0.5, bgFootX: 40, bgFootY: -84, bgFootAng: -0.6, fgHandX: 40, fgHandY: -104, swordAng: 1.45, bgHandX: 34, bgHandY: -100 }, easeOutCubic],
  [0.32, { hipX: 10, hipY: -112, torsoLean: -1.02, twist: 0, headPitch: 0.50, fgFootX: 92, fgFootY: -112, fgFootAng: -1.3, bgFootX: 96, bgFootY: -124, bgFootAng: -1.3, fgHandX: -20, fgHandY: -92, swordAng: 1.9, bgHandX: 2, bgHandY: -110, shieldAng: -0.3 }, easeInCubic], // both feet
  [0.50, { hipX: 10, hipY: -110, torsoLean: -0.94, headPitch: 0.46, fgFootX: 88, fgFootY: -104, fgFootAng: -1.2, bgFootX: 94, bgFootY: -118, bgFootAng: -1.2, fgHandX: -20, fgHandY: -90, swordAng: 1.8, bgHandX: 2, bgHandY: -108, shieldAng: -0.3 }],
  [0.72, { hipX: 0, hipY: -101, torsoLean: 0.16, fgFootX: -20, fgFootY: -40, bgFootX: 24, bgFootY: -48, fgHandX: 12, fgHandY: -100, swordAng: -0.5 }]
]);
const SLIDE_KF = { ...CROUCH_KF, hipX: -10, hipY: -48, fgFootX: -56, fgFootAng: 0.80, bgFootX: 60, bgFootAng: -0.24 }, SLIDE_SHOT = 0.30, FLIP = { off: 0.09, over: 0.46, first: 0.56, second: 0.70 };
function slideShot(t) {
  const lying = { ...SLIDE_KF, ...bowCarry(SLIDE_KF) }; if (t < 0.10) return blendPose({ ...IDLE_KF, ...bowCarry(IDLE_KF), torsoLean: 0.40 }, lying, t / 0.10);
  if (t < SLIDE_SHOT) return aimed(-0.04, SLIDE_KF, smoothstep((t - 0.10) / 0.16));
  const p = aimed(-0.04, SLIDE_KF, 1); if (t < SLIDE_SHOT + 0.16) return { ...p, fgHandX: p.fgHandX - 28 * smoothstep((t - SLIDE_SHOT) / 0.06), fgHandY: p.fgHandY - 8 };
  return blendPose(p, { ...IDLE_KF, ...bowCarry(IDLE_KF) }, (t - SLIDE_SHOT - 0.16) / 0.26);
}
function flipPose(ch, t) {
  const tuck = { ...JUMP_KF, ...bowCarry(JUMP_KF), hipY: -100, torsoLean: 0.60, headPitch: 0.30, fgFootX: 4, fgFootY: -72, bgFootX: 24, bgFootY: -78, bgHandX: 40, bgHandY: -100, fgHandX: 20, fgHandY: -86 };
  if (t < FLIP.off) return blendPose({ ...IDLE_KF, ...bowCarry(IDLE_KF), torsoLean: 0.40 }, { ...CROUCH_KF, ...bowCarry(CROUCH_KF), torsoLean: 0.50 }, t / FLIP.off);
  if (t < FLIP.over) return { ...tuck, bodyRoll: Math.PI * 2 * smoothstep((t - FLIP.off) / (FLIP.over - FLIP.off)) };
  const gap = t < FLIP.first ? smoothstep((t - FLIP.over) / 0.08) : t < FLIP.second ? smoothstep((t - FLIP.first - 0.03) / 0.09) : 0; return aimed(ch.aimAt ?? 0.9, JUMP_KF, gap);
}
function bullPose(ch, t) {
  if (t < BULL.coil) { const p = { ...CROUCH_KF, hipX: -16, hipY: -64, torsoLean: 0.50, headPitch: -0.24, fgFootX: -46, bgFootX: 26, fgHandX: -30, fgHandY: -72, swordAng: 0.6, bgHandX: 44, bgHandY: -100, shieldAng: 0.1 }; return blendPose(CROUCH_KF, p, t / (BULL.coil * 0.7)); }
  const p = makeRunPose((t - BULL.coil) * 2.9); // shield and shoulder first, mace trailing
  return { ...p, hipX: 14, hipY: p.hipY + 12, torsoLean: 0.84, headPitch: -0.50, twist: 0.5, bgHandX: 88, bgHandY: -112, shieldAng: 0.16, shieldScaleX: 0.95, fgHandX: -34, fgHandY: -88, swordAng: 2.7 };
}
// Head over heels, limbs flung out; near the floor the turning stops on the back, where `flat` picks it up
function tumblePose(ch, t) {
  const floor = getFloorYAt(ch.x, ch.y), k = ch.vy > 0 ? smoothstep(1 - (floor - ch.y) / 120) : 0, back = Math.sign((ch.vx || 0) * ch.facing) || -1, a = Math.sin(t * 10), b = Math.sin(t * 8 + 1.7), y = lerp(-92, -26, k), sp = ch.toss && ch.toss.bowl ? 15 : 8;
  const roll = wrapPi(back * t * sp) * (1 - k), low = lerp(1, 0, k);
  return { ...IDLE_KF, hipX: 0, hipY: y, bodyRoll: roll, torsoLean: lerp(-0.5, -1.42, k), headPitch: lerp(0.3, -0.10, k) + a * 0.12, fgFootX: lerp(20, 68, k) + b * 14 * low, fgFootY: lerp(y + 64 + a * 12, -46, k), fgFootAng: -0.5, bgFootX: lerp(44, 60, k) - b * 14 * low, bgFootY: lerp(y + 56 - a * 12, -74, k), bgFootAng: -0.8,
    fgHandX: lerp(-58, -72, k) + a * 10, fgHandY: lerp(y - 60, -76, k), swordAng: -0.95 + a * 0.3, bgHandX: lerp(40, -8, k), bgHandY: lerp(y - 72, -102, k), shieldAng: -0.8 };
}
// Every thrust has Light 3's arm (thrustArm() in js/combat-ik.js; user's rule), one hand on the weapon while it goes in (user's choice)
const BACK_UP = at => [[at, 0.66, 58, -0.80], [(at + 1) / 2 + 0.02, 0.72, 42, -1.72]]; // the greatsword, after a thrust: drawn in, tipped up and laid back onto the shoulder
Object.entries({
  gs_light1: [[[0.23, 0.20], [0.30, 0.30], [0.37, 0.38], [0.45, 0.46], [0.64, 0.68], [1, 1]], { two: [1, 1], near: true, tail: BACK_UP(0.80) }],
  gs_heavy: [[[0.23, 0.24], [0.30, 0.36], [0.37, 0.43], [0.45, 0.50], [0.64, 0.72], [1, 1]], { two: [1, 1], near: true, tail: BACK_UP(0.83) }],
  sp_light1: [[[0.23, 0.19], [0.30, 0.26], [0.37, 0.34], [0.45, 0.42], [0.64, 0.64], [1, 1]], { tail: [[0.82, 0.86, 62, -0.38], [1, 1.18, 58, -0.82]] }],
  sp_light2: [[[0.23, 0.13], [0.30, 0.19], [0.37, 0.27], [0.45, 0.34], [0.54, 0.43], [1, 0.9]], { tail: [[0.62, 1.44, 56, -0.05], [0.76, 1.44, 55, -0.10], [1, 1.18, 58, -0.82]] }], // in, and hauled back to the hip
  sp_charge: [[[0.23, 0.60], [1, 4]], { tail: [[1, 1.52, 53, -0.02]] }],
  sp_poke: [[[0.23, 0.14], [0.30, 0.22], [0.37, 0.33], [0.45, 0.42], [0.64, 0.62], [1, 1]], { tail: [[0.82, 0.86, 63, -0.25], [1, 0.95, 58, -0.55]] }],
  sp_airpoke: [[[0.23, 0.16], [0.30, 0.22], [0.37, 0.31], [0.45, 0.39], [0.64, 0.68], [1, 1]], { aim: 0.86, arm: 0.68, tail: [[1, 1.20, 58, -0.20]] }],
  sp_slide: [[[0.23, 0.08], [0.30, 0.13], [0.37, 0.19], [0.45, 0.26], [0.64, 0.66], [1, 1.4]], { aim: 0.06, arm: -0.14, tail: [[1, 1.10, 58, -0.70]] }]
}).forEach(([k, [at, o]]) => { const a = ANIMS[k]; if (o.two) a.frames = freeHand(a.frames); a.hand = thrustArm(at, a.frames, o); });
ANIMS.sp_dash.hand = { all: true, cut: [0, 99], keys: [[0, 1.52, 53, -0.02], [0.30, 1.22, 63, -0.01], [0.62, 0.80, 69, 0], [1, 0.66, 69.6, 0]] };
[...Object.keys(ANIMS)].filter(k => /^(gs|mc|sp)_/.test(k) && ANIMS[k].frames.length).forEach(k => { compileFlow(ANIMS[k]); compileHand(ANIMS[k]); });

function onShoulder(p, two, ang = REST.ang) {
  const s = Math.sin(p.torsoLean), c = Math.cos(p.torsoLean), fo = two ? -11 + 4 * (p.twist || 0) : RIG.fgShoulderX, x = p.hipX + fo * c - RIG.fgShoulderY * s, y = p.hipY + fo * s + RIG.fgShoulderY * c;
  return { fgHandX: x + REST.out, fgHandY: y - REST.rise + REST.out * Math.tan(Math.PI + ang), swordAng: ang };
}
// How the weapon is carried while nothing is being done with it. Swords and maces keep the ordinary poses
const CARRIED = new Set(['idle', 'walk', 'run', 'crouch', 'jump', 'block', 'parry', 'heal']);
function carryWeapon(ch, st, t, p) {
  const kind = holds(ch); if (kind === 'sword' || kind === 'mace' || !CARRIED.has(st)) return p;
  const free = { usePolarArm: 0 };
  if (kind === 'bow') return Object.assign(p, free, { twoHand: 0, bgHandX: p.hipX + (st === 'run' ? 44 : 48), bgHandY: p.hipY - 8 + (st === 'jump' ? -12 : 0), shieldAng: st === 'run' ? 0.62 : 0.34, fgHandX: st === 'heal' ? p.fgHandX : p.hipX - 6 - (st === 'run' ? 10 : 0), fgHandY: st === 'heal' ? p.fgHandY : p.hipY + 6 });
  if (kind === 'spear') {
    if (st === 'run') return Object.assign(p, free, { fgHandX: 4, fgHandY: p.hipY + 4, swordAng: -0.16 });
    if (st === 'idle' || st === 'walk') return Object.assign(p, free, { fgHandX: p.hipX + 10, fgHandY: p.hipY + 4, swordAng: -0.98 });
    if (st === 'block') return Object.assign(p, free, { fgHandX: 2, fgHandY: -96, swordAng: -0.10 });
    return p;
  }
  // Greatsword: laid on the near shoulder, both hands on it; as a guard the flat of it stands in front of him
  if (st === 'block' || st === 'parry') {
    const push = st === 'parry' ? 26 * smoothstep((t - 0.08) / 0.08) * smoothstep((0.42 - t) / 0.2) : 0;
    return Object.assign(p, free, { twoHand: 1, twist: 0, fgHandX: 58 + push, fgHandY: -92 - push * 0.5, swordAng: -1.30 + push * 0.012 });
  }
  if (st === 'heal') return Object.assign(p, free, onShoulder(p, 0));
  return Object.assign(p, free, { twoHand: 1, ...onShoulder(p, 1, REST.ang - (st === 'run' ? 0.16 : 0) + (st === 'idle' ? Math.sin(t * 2.2 - 0.7) * 0.018 : 0)) }); // breathes with him; laid further back at a run
}

// =========================================================================
// WHAT EACH MOVE DOES
// =========================================================================
// Shots and throws cost four times what they first did (user's rule), some more than the whole bar: see staminaFor().
// cost: stamina    dmg: [quick, fully charged] or one number    heavy: staggers and counts as a heavy blow    kb, up: knockback, and up into the air
// fate: what becomes of the body (suffer())    area: [x0, y0, x1, y1, from, to] a blow with the body or the bow, live between two moments (s), instead of the blade's path
// drive: [from, to, speed] shares of the move in which he is carried forward    near: how close a lunge stops    then: what the light or heavy button leads to, and from when
// hold: [button, soonest release, fully charged] in seconds, and what it becomes    snd: its sound (greatswords: GS_CUES in js/greatsword-arts.js)    air: goes on in the air
const MOVES = {
  gs_light1: { cost: 20, dmg: 28, heavy: true, kb: 0.8, drive: [0.28, 0.54, 480], near: 124, then: { light: ['gs_light2', 0.60] } },
  gs_light2: { cost: 20, dmg: 32, heavy: true, kb: 0.5, up: 300, drive: [0.14, 0.44, 260], near: 104, then: { light: ['gs_light3', 0.58] } },
  gs_light3: { cost: 18, dmg: 22, heavy: true, kb: 3.2, area: [14, -165, 104, -30, 0.19, 0.40], drive: [0.20, 0.58, 520], near: 62 },
  gs_heavy: { cost: 32, dmg: 40, heavy: true, kb: 2.8, fate: 'skewer', drive: [0.36, 0.60, 520], near: 118 },
  gs_lift: {},
  gs_low: { cost: 18, dmg: 22, kb: 0.6, fate: 'trip', drive: [0.30, 0.50, 120] },
  gs_rise: { cost: 32, dmg: 44, heavy: true, kb: 1.2, up: 700, drive: [0.12, 0.56, 260], near: 104 },
  gs_spin: { cost: 22, dmg: 19, kb: 1, air: true, again: 0.5 },
  gs_skid: {},
  gs_hurl: { cost: 34, air: true },
  gs_wrench: {},
  gs_drag: { cost: 26, dmg: 38, heavy: true, kb: 1.4, up: 560, drive: [0.02, 0.50, 450], near: 108, run: true },
  gs_leap: { cost: 36, dmg: 48, heavy: true, kb: 2, air: true, run: true },
  gs_crash: { dmg: 48, heavy: true, kb: 2 },
  mc_ram: { cost: 24, dmg: 27, heavy: true, kb: 2.4, bash: [10, -170, 112, -50, 0.06, 0.20, 11], drive: [0.02, 0.56, 420], near: 78, snd: 'roll', run: true },
  mc_whirl: { cost: 34, dmg: 17, heavy: true, kb: 0.4, snd: 'special', run: true },
  sp_slide: { cost: 20, dmg: 26, kb: 0.8, fate: 'trip', near: 112, snd: 'sprint_attack', run: true },
  sp_vault: { cost: 28, dmg: 32, heavy: true, kb: 4.2, area: [6, -160, 116, -50, 0.27, 0.66], air: true, snd: 'jump', run: true },
  bow_slide: { cost: 72, snd: 'roll', run: true },
  bow_flip: { cost: 104, air: true, snd: 'jump', run: true },
  mc_charge: { cost: 16, hold: ['KeyJ', 0.26, 0.95, 'mc_smash'] } /* full in under a second (user's rule) */,
  mc_smash: { dmg: [24, 44], heavy: true, kb: 0.7, fate: 'daze', drive: [0.02, 0.26, 200], then: { light: ['mc_kick', 0.52] }, snd: 'whoosh' },
  mc_kick: { cost: 12, dmg: 14, heavy: true, kb: 3, area: [10, -135, 118, -40, 0.18, 0.32], drive: [0.10, 0.40, 170], near: 80, snd: 'roll' },
  mc_heavy: { cost: 30, dmg: 36, heavy: true, kb: 0.4, fate: 'bounce', drive: [0.36, 0.55, 200], then: { heavy: ['mc_bat', 0.64] }, snd: 'heavy' },
  mc_bat: { cost: 24, dmg: 34, heavy: true, kb: 3.4, fate: 'bowl', drive: [0.22, 0.44, 260], near: 84, snd: 'special' },
  mc_upper: { cost: 16, dmg: 22, heavy: true, kb: 0.5, up: 430, drive: [0.20, 0.44, 200], snd: 'light2' },
  mc_bull: { cost: 30, dmg: 30, heavy: true, kb: 4.4, area: [0, -150, 112, -25, 0.20, 9], snd: 'whoosh' },
  mc_bonk: { cost: 16, dmg: 23, kb: 1, air: true, snd: 'jump_light' },
  mc_dive: { cost: 30, dmg: 34, heavy: true, kb: 1, air: true, snd: 'jump_heavy' },
  sp_light1: { cost: 13, dmg: 17, kb: 0.8, drive: [0.22, 0.44, 210], near: 150, then: { light: ['sp_light2', 0.56] }, snd: 'light3' },
  sp_light2: { cost: 13, dmg: 17, kb: 0, fate: 'drag', drive: [0.14, 0.36, 300], near: 146, then: { light: ['sp_light3', 0.60] }, snd: 'light3' },
  sp_light3: { cost: 17, dmg: 30, heavy: true, kb: 1.5, drive: [0.30, 0.48, 180], near: 110, snd: 'special' },
  sp_charge: { cost: 20, hold: ['KeyK', 0.24, 2.10, 'sp_dash'] },
  sp_dash: { dmg: [24, 50], heavy: true, kb: 2.2, near: 130, snd: 'dash' },
  sp_poke: { cost: 9, dmg: 13, kb: 0.7, drive: [0.24, 0.44, 90], near: 150, snd: 'crouch_light' },
  sp_throw: { cost: 96, shoots: 0.52, snd: 'light2' },
  sp_airpoke: { cost: 13, dmg: 20, kb: 0.7, air: true, snd: 'jump_light' },
  sp_airthrow: { cost: 96, shoots: 0.52, air: true, snd: 'light2' },
  bow_draw: { cost: 36, hold: ['KeyJ', DRAW_FULL, 2.20, 'bow_loose'], snd: 'bow_draw' },
  bow_updraw: { cost: 36, hold: ['KeyJ', DRAW_FULL, 2.20, 'bow_uploose'], snd: 'bow_draw' },
  bow_airdraw: { cost: 52, air: true, hold: ['', 0.24, 0.24, 'bow_airloose'], snd: 'bow_draw' },
  bow_airdraw3: { cost: 104, air: true, hold: ['KeyK', 0.80, 1.60, 'bow_airloose3'], snd: 'bow_draw' },
  bow_loose: {}, bow_uploose: {}, bow_airloose: { air: true }, bow_airloose3: { air: true },
  bow_kick: { cost: 18, dmg: 14, heavy: true, kb: 3.6, area: [10, -135, 118, -40, 0.15, 0.27], near: 70, drive: [0.12, 0.34, 220], snd: 'roll' },
  bow_upper: { cost: 26, dmg: 28, heavy: true, kb: 3, up: 460, area: [14, -225, 124, -40, 0.28, 0.46], drive: [0.30, 0.52, 220], near: 80, snd: 'special' }
};
const SWEEP_REST = 4; // seconds before the greatsword's low sweep (gs_low) can knock anybody down again; until then it only cuts (user's rule)
const BULL = { coil: 0.20, long: 0.62, speed: 640 };
const DASH = { least: 0.10, more: 0.34, speed: 980, rest: 0.34 };
Object.keys(MOVES).forEach(k => SWING_STATES.add(k)); SWING_STATES.add('tumble');
const TOSSED = ['skewered', 'tumble', 'flat'];
const chargeOf = (ch, m = MOVES[ch.state]) => (m && m.hold && m.hold[0] ? clamp((ch.stateTime - m.hold[1]) / (m.hold[2] - m.hold[1]), 0, 1) : 0);
const weaponBusy = () => Boolean(MOVES[player.state]) || TOSSED.includes(player.state);
const noAirJump = () => ['hurt_heavy', 'parried', 'death', 'jump_heavy', 'gs_hurl', 'mc_dive', 'mc_bull', 'gs_leap', 'sp_vault', 'bow_flip', 'ga_flip', 'drk_dive', ...TOSSED].includes(player.state);

// A move may cost more than the whole bar (user's rule): it can still be used, and takes all there is. So none ever asks for more than this share of it
const MOST_ASKED = 0.75, staminaFor = cost => Math.min(cost, player.maxStamina * MOST_ASKED);
function beginMove2(st, free = false) {
  const m = MOVES[st]; if (!free && m.cost && !canSpendStamina(staminaFor(m.cost))) return false;
  if (!free && m.cost) player.stamina = Math.max(0, player.stamina - m.cost);
  player.charge = free ? player.charge || 0 : 0; player.queued = ''; player.shot = player.jumped = false; player.aimAt = 0.9; player.mark = null; player.sent = 0; player.fullAt = 0; player.specialTag = null;
  startAction(player, st); if (m.snd) AUDIO.playAttack(m.snd); return true;
}
const STANDING = ['idle', 'walk', 'run', 'crouch', 'block'];
// The attack buttons, for everything that is not a sword
function weaponButton(which) {
  if (player.state === 'death') return; if (drakeOn(player)) { drakeButton(which); return; } if (mountButton(which)) return; // js/bow-arts.js
  if (bloodReady(player) && player.onGround && STANDING.includes(player.state)) { goreSmash(); return; } // js/mace-arts.js
  const kind = holds(player), light = which === 'light', now = MOVES[player.state];
  if (now) { if (now.then && now.then[which] && player.stateTime > 0.14) player.queued = which; return; }
  if (!player.onGround) {
    if (!(light ? player.state === 'jump' && !player.airCut : player.state === 'jump')) return;
    const st = { greatsword: ['gs_spin', 'gs_hurl'], bow: ['bow_airdraw', 'bow_airdraw3'], mace: ['mc_bonk', 'mc_dive'], spear: ['sp_airpoke', 'sp_airthrow'] }[kind][light ? 0 : 1];
    if (beginMove2(st)) { player.airCut = true; player.slamLanded = false; } return;
  }
  if (!STANDING.includes(player.state)) return;
  if (player.state === 'run' && (keys['ShiftLeft'] || keys['ShiftRight'])) { beginMove2({ greatsword: ['gs_drag', 'gs_leap'], bow: ['bow_slide', 'bow_flip'], mace: ['mc_ram', 'mc_whirl'], spear: ['sp_slide', 'sp_vault'] }[kind][light ? 0 : 1]); return; }
  const low = player.state === 'crouch' || isCrouchingInput();
  beginMove2({
    greatsword: low ? ['gs_low', 'gs_rise'] : ['gs_light1', 'gs_heavy'], bow: low ? ['bow_updraw', 'bow_upper'] : ['bow_draw', 'bow_kick'],
    mace: low ? ['mc_upper', 'mc_bull'] : ['mc_charge', 'mc_heavy'], spear: low ? ['sp_poke', 'sp_throw'] : ['sp_light1', 'sp_charge']
  }[kind][light ? 0 : 1]);
}

// One frame of a move, for `player`. Called by updatePlayer() before gravity and collision.
function weaponStep(dt, moveDir) {
  if (TOSSED.includes(player.state)) { tossStep(player, dt); return; }
  const st = player.state, m = MOVES[st], a = ANIMS[st], t = player.stateTime, u = t / a.dur, dir = player.facing; let driven = false;
  if (m.art) { artStep(dt, moveDir, m); return; } // js/greatsword-arts.js
  const drive = v => { driven = true; player.vx = lerp(player.vx, dir * v * lungeRoom(player, m.near), 1 - Math.exp(-30 * dt)); };
  const go = (next, ms = 0) => { beginMove2(next, true); player.charge = ms; };
  if (m.drive && u > m.drive[0] && u < m.drive[1] && player.onGround) drive(m.drive[2]);

  if (m.hold) {
    const [key, soon, full, next] = m.hold;
    if (player.onGround && moveDir && t < full + 9) player.facing = moveDir; // you may turn while you aim
    if (key && !player.fullAt && t >= full) { player.fullAt = t; chargeFlash(player); }
    if (m.air) { player.vy = Math.min(player.vy, st === 'bow_airdraw3' ? 20 : 170); player.vx *= Math.pow(0.2, dt); if (player.onGround) { player.state = 'bow_draw'; if (t < soon) return; } } // hangs in the air while he aims
    if (t >= soon && (!key || !keys[key] || (m.air && t >= full))) { const c = chargeOf(player, m); go(next, c); if (next.startsWith('bow')) looseArrows(next, c); }
  } else if (st === 'gs_lift') {
    if (t > a.dur * 0.60 && !player.shot) { player.shot = true; shake = Math.max(shake, 6); }
  } else if (st === 'gs_spin') {
    if (u > m.again && !player.shot) { player.shot = true; player.struck = []; } // the second turn cuts again
    player.vx = lerp(player.vx, dir * 300, dt * 5); if (u > 0.1 && u < 0.7) player.vy = Math.min(player.vy, 260);
    if (player.onGround) { startAction(player, 'gs_skid'); player.vx = dir * 210; spawnDust(player.x, player.y, dir, 8, 1.2); return; }
  } else if (st === 'gs_hurl') {
    if (t < HURL_AT) { player.vy = Math.min(player.vy, 60); player.vx *= Math.pow(0.1, dt); }
    else if (!player.shot) { player.shot = true; player.vy = -120; castShot({ kind: 'gsword', w: player.gear.sword, x: player.x + dir * 54, y: player.y - 96, vx: dir * 430, vy: 1500, gravity: 600, life: 3, r: 26, dmg: 30, color: '#d4a373' }); shake = Math.max(shake, 5); }
    else { const s = projectiles.find(p => p.kind === 'gsword'); if (s && s.stuck) player.vx = clamp((s.x - dir * 58 - player.x) * 5, -520, 520); player.vy = Math.max(player.vy, 120); } // comes down beside it
  } else if (st === 'mc_dive') { // like the sword's dive slam: hangs, drops like a stone, and waits for the ground
    if (player.onGround) player.slamLanded = true;
    if (!player.slamLanded) { driven = true; player.vx = lerp(player.vx, dir * 110, dt * 5); if (u > 0.22) player.vy = Math.max(player.vy, 1020); if (u > 0.44) player.stateTime = a.dur * 0.44; return; }
  } else if (st === 'mc_smash') {
    if (u > 0.32 && !player.shot) { player.shot = true; if (player.charge > 0.6) { groundStrike(player.x + dir * 156, player.y, dir, 0.9 + player.charge * 0.35); AUDIO.playAttack('jump_heavy_land'); } }
  } else if (st === 'mc_bull') {
    const end = BULL.coil + BULL.long;
    if (t > BULL.coil && t < end && !player.shot) { drive(BULL.speed); player.vx = dir * Math.max(Math.abs(player.vx), 120); if (((t * 9) | 0) !== (((t - dt) * 9) | 0)) spawnDust(player.x - dir * 20, player.y, -dir, 3, 1); }
    if (t > end || player.shot || !player.onGround) { if (player.shot) player.vx *= Math.pow(0.001, dt); if (t > end || !player.onGround || t - player.hitAtT > 0.16) { neutral(); return; } }
  } else if (st === 'sp_dash') {
    const long = DASH.least + DASH.more * player.charge;
    if (t < long) { drive(DASH.speed); if (((t * 14) | 0) !== (((t - dt) * 14) | 0)) spawnDust(player.x - dir * 30, player.y, -dir, 3, 0.9); }
    if (t > long + DASH.rest) { neutral(); return; }
  } else if (st === 'gs_drag') { // the point strikes sparks off the stones until the cut
    if (u > 0.06 && u < 0.38 && player.onGround && player.rig && player.rig.segs.length) { const g = player.rig.segs[player.rig.segs.length - 1]; spawnSparks(g.tx, player.y - 3, -dir, -0.5, mobileGfx ? 1 : 3); if (Math.random() < 0.3) spawnDust(g.tx, player.y, -dir, 1, 0.8); }
  } else if (st === 'gs_leap') {
    if (t < LEAP_AT) { driven = true; player.vx = dir * 400; }
    else if (!player.shot) { player.shot = true; player.vy = -560; player.vx = dir * 470; player.onGround = false; spawnDust(player.x, player.y, -dir, 7, 1.2); }
    else { player.vx = lerp(player.vx, dir * 470 * Math.max(0.12, lungeRoom(player, 175)), dt * 14); if (player.vy > 0) player.vy += 1500 * dt; } // comes down harder than he went up, and in front of them, not on top
  } else if (st === 'mc_ram') {
    if (t > 0.26 && !player.shot) { player.shot = true; player.struck = []; AUDIO.playAttack('whoosh'); } // the mace hits those the shield has hit
  } else if (st === 'mc_whirl') {
    if (t > 0.05 && t < WHIRL.from + WHIRL.turn * 2) { driven = true; player.vx = lerp(player.vx, dir * (t < WHIRL.from ? 460 : 340) * lungeRoom(player, 92), dt * 12); }
    if (t > WHIRL.from + WHIRL.turn && !player.shot) { player.shot = true; player.struck = []; AUDIO.playAttack('whoosh'); }
  } else if (st === 'sp_slide' || st === 'bow_slide') {
    const long = st === 'sp_slide' ? 0.50 : 0.46; if (t < long) { driven = true; player.vx = dir * lerp(620, 260, t / long) * (st === 'sp_slide' ? lungeRoom(player, m.near) : 1); if (((t * 22) | 0) !== (((t - dt) * 22) | 0)) spawnDust(player.x + dir * 30, player.y, -dir, 3, 0.9); }
    if (st === 'bow_slide' && t > SLIDE_SHOT && !player.shot) { player.shot = true; shootArrow(-0.04, SLIDE_KF, 1300, 520, 24, true); }
  } else if (st === 'sp_vault') {
    if (t < VAULT_AT) { driven = true; player.vx = dir * 380; }
    else if (!player.shot) { player.shot = true; player.vy = -470; player.vx = dir * 620; player.onGround = false; spawnDust(player.x + dir * 90, player.y, dir, 6, 1); }
    else if (player.hitApplied) player.vx *= Math.pow(0.02, dt); // the kick stops him, not them
  } else if (st === 'bow_flip') {
    if (t < FLIP.off) { driven = true; player.vx = dir * 380; }
    else if (!player.jumped) { player.jumped = true; player.vy = -690; player.vx = dir * 520; player.onGround = false; player.invuln = Math.max(player.invuln, 0.22); spawnDust(player.x, player.y, -dir, 6, 1); }
    if (t > FLIP.over) {
      if ((player.sent || 0) < 2) { // follows whoever is nearest until each arrow is gone, turning round as he passes over them
        const near = preyList().filter(e => Math.abs(e.x - player.x) < 460 && Math.abs(e.y - player.y) < 420).sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0]; player.mark = near || null; if (near) { player.facing = near.x >= player.x ? 1 : -1; player.aimAt = clamp(Math.atan2(near.y - 80 - (player.y - 140), Math.max(0, Math.abs(near.x - player.x) - 8)), 0.1, 1.54); }
      }
      player.vx *= Math.pow(0.08, dt); player.vy = Math.min(player.vy, 210); // hangs while he shoots
      for (const [i, at] of [FLIP.first, FLIP.second].entries()) if (t > at && (player.sent || 0) <= i) { player.sent = i + 1; shootArrow(player.aimAt, JUMP_KF, 1350, 500, 17, false, player.mark); }
      if (t > FLIP.second + 0.16) { neutral(); return; }
    }
  } else if (st === 'bow_kick') {
    if (t > 0.27 && !player.shot && player.hitApplied) { player.shot = true; player.vy = -330; player.vx = -dir * 560; player.onGround = false; player.invuln = Math.max(player.invuln, 0.16); spawnDust(player.x, player.y, dir, 6, 1); AUDIO.playAttack('jump'); }
    if (player.shot) driven = true;
  }
  if (m.shoots && u > m.shoots && !player.shot) { player.shot = true; throwSpear(st === 'sp_airthrow'); }
  if (st === 'sp_airthrow' && u < m.shoots) player.vy = Math.min(player.vy, 70);
  if (!driven && player.onGround) player.vx *= Math.pow(0.001, dt);

  const next = player.queued && m.then && m.then[player.queued];
  if (next && u > next[1] && !player.exhausted && player.stamina >= staminaFor(MOVES[next[0]].cost)) { if (moveDir) player.facing = moveDir; beginMove2(next[0]); return; }
  if (st === 'sp_vault' && t > 0.72) { neutral(); return; }
  if (t >= a.dur && !m.hold && !['mc_bull', 'sp_dash'].includes(st)) neutral(); // a held move goes on until it is let go
}
function neutral() { player.state = !player.onGround ? 'jump' : isCrouchingInput() ? 'crouch' : 'idle'; player.stateTime = 0; player.charge = 0; }
function chargeFlash(ch) {
  const x = ch.x + ch.facing * 20, y = ch.y - 150; hitBurst(x, y, ch.facing, 0, false, true); spawnSparks(x, y, 0, -1, 10, '#fff1d6'); AUDIO.playAttack('charged');
}
// Feet on the ground again, however that came about. True if it was the end of a dive
function weaponLands(y) {
  const dir = player.facing; if (artLands(y)) return true;
  if (player.state === 'gs_hurl') {
    const i = projectiles.findIndex(p => p.kind === 'gsword'), s = projectiles[i];
    if (!player.shot || (s && !s.stuck)) { if (s) projectiles.splice(i, 1); swordQuake(player.x + dir * 58, y); } // he got there first: driven in by hand
    else if (s) projectiles.splice(i, 1);
    startAction(player, 'gs_wrench'); player.vx = 0; return true;
  }
  if (player.state === 'gs_leap' && player.shot) { // the blade comes down with him
    const got = player.struck || []; startAction(player, 'gs_crash'); player.struck = got; player.vx = dir * 60; const x = player.x + dir * 135;
    shake = Math.max(shake, 18); groundSmash(x, y, dir, 240, true); spawnDust(x, y, 1, 9, 1.5); spawnDust(x, y, -1, 9, 1.5); spawnSparks(x, y - 4, dir * 0.5, -1, 16); kickCamera(0, 9, 0.010);
    around(x, y, 120, t => { if (!got.includes(t)) { got.push(t); strike(t, Math.abs(t.x - x) < 80 + (t.girth || 0) ? 48 : 30, true, { kbMult: 1.2, kbUp: canToss(t) ? 300 : 0 }); } }); return true;
  }
  if ((player.state === 'sp_vault' && player.shot) || (player.state === 'bow_flip' && player.jumped)) { neutral(); spawnDust(player.x, y, dir, 5, 1); return true; }
  if (player.state !== 'mc_dive') return false;
  AUDIO.playAttack('jump_heavy_land'); player.slamLanded = true; player.vx = dir * 90; if (player.stateTime < ANIMS.mc_dive.dur * 0.48) player.stateTime = ANIMS.mc_dive.dur * 0.48;
  shake = Math.max(shake, 17); groundSmash(player.x + dir * 60, y, dir, 230, true); kickCamera(0, 8, 0.008);
  around(player.x + dir * 50, y, 185, t => strike(t, (player.struck || []).includes(t) ? 0 : 16, true, { kbMult: 0.5, fate: 'daze' })); return true;
}

// ---- Hits ----
const pvpOn = () => pvp.mode === 'matched';
// Everybody `player` can hurt, however far away
function preyList() {
  if (pvpOn()) return pvp.remote.hp > 0 ? [pvp.remote] : []; if (bout.on || duel()) return rivalsHere();
  if (gameMode === 'story') return [...rivalsHere(), ...(invading() ? [] : [...roomEnemies, dungeonBoss])].filter(e => e && e.hp > 0 && !gateShields(e) && !(!e.pid && slipsAway(e)) && (e.pid || sameLevel(e)));
  return enemy.enabled && enemy.hp > 0 && enemy.state !== 'death' ? [enemy] : [];
}
const strike = (target, dmg, heavy, opts) => applyDamageToOpponent(dmg, heavy, pvpOn(), { target, bolt: boltNow ? boltNow.k : '', bs: boltNow ? boltNow.s : 0, color: '#c92a2a', hitKind: heavy ? (holds(player) === 'greatsword' && !drakeOn(player) ? 'gs' : 'heavy') : 'light1', ...opts });
function around(x, y, r, f) { preyList().filter(t => Math.abs(t.x - x) < r + (t.girth || 0) && Math.abs(t.y - y) < 110 && (t.onGround !== false)).forEach(f); }
function boxTouch(tgt, x0, y0, x1, y1) { // the point of contact, or null
  for (const h of hurtboxes(tgt)) for (let i = 0; i <= 6; i++) {
    const x = lerp(h.a[0], h.b[0], i / 6), y = lerp(h.a[1], h.b[1], i / 6), qx = clamp(x, x0, x1), qy = clamp(y, y0, y1);
    if (Math.hypot(x - qx, y - qy) <= h.r) return { x: qx, y: qy, dx: player.facing * 0.9, dy: -0.2 };
  }
  return null;
}
function weaponHits(pose, hasPvpConn) {
  const st = player.state, m = MOVES[st]; if (!m || !m.dmg) return;
  const t = player.stateTime, f = player.facing, bash = m.bash && t < 0.24 ? m.bash : null, A = m.area || bash, last = st === 'mc_whirl' && player.shot; // the shield first, then the mace; the whirl's last turn
  if (A ? t < A[4] || t > A[5] : !pose.hitbox) return;
  const behind = t2 => ANIMS[st].round && (t2.x - player.x) * f < 0, struck = player.struck || (player.struck = []), c = player.charge || 0, dmg = Array.isArray(m.dmg) ? Math.round(lerp(m.dmg[0], m.dmg[1], c)) : bash ? bash[6] : last ? 30 : m.dmg; let lifted = null;
  for (const tgt of meleeTargets(hasPvpConn)) {
    if (struck.includes(tgt) || tgt.skewer || columnBetween(player, tgt) || (last && behind(tgt) && t < WHIRL.from + WHIRL.turn + 0.12)) continue; /* the second turn has not come round to him yet */ // not through a pillar
    const at = A ? boxTouch(tgt, Math.min(player.x + f * A[0], player.x + f * A[2]), player.y + A[1], Math.max(player.x + f * A[0], player.x + f * A[2]), player.y + A[3]) : meleeContact(player, tgt); if (!at) continue;
    struck.push(tgt); player.hitApplied = true; let fate = last ? 'bowl' : m.fate || ''; const big = !canToss(tgt);
    if (fate === 'daze' && c < 0.85) fate = ''; // only a full swing rings the bell
    if (fate === 'skewer' && (big || lifted || dodging(tgt))) fate = '';
    if (fate === 'skewer') lifted = tgt;
    if (st === 'gs_low' && fate && !big) { if (fxClock < (player.sweepRest || 0) && player.sweepHit !== struck) fate = ''; else { player.sweepRest = fxClock + SWEEP_REST; player.sweepHit = struck; } } // one sweep may take several off their feet
    const opts = { contact: at, kbMult: fate === 'skewer' ? 0 : bash ? 0.3 : last ? 3 : m.kb || 0, kbUp: big ? Math.min(m.up || 0, 200) : m.up || 0, fate }; if (st === 'gs_light3') opts.hitKind = 'bash'; if (fate === 'drag') opts.vx = drag(tgt);
    const back = behind(tgt); if (back) player.facing = -f; // struck behind his back: thrown that way, not through him
    try { strike(tgt, fate === 'skewer' ? 18 : dmg, Boolean(m.heavy), opts); } finally { if (back) player.facing = f; }
    if (st === 'mc_bull') { player.shot = true; player.hitAtT = t; AUDIO.playAttack('block'); }
  }
  if (lifted && player.state === 'gs_heavy') { const s = player.struck; startAction(player, 'gs_lift'); player.struck = s; player.shot = false; }
}
const dodging = c => Boolean(c.pid || c === pvp.remote) && (['roll', 'parry'].includes(c.state) || (c.state === 'block' && c.facing !== player.facing));
// Hauled in to just in front of him. Friction eats a push within v / 6.2 px
const drag = t => -player.facing * clamp((Math.abs(t.x - player.x) - 92) * 6.2, 0, 760) * (canToss(t) ? 1 : 0.35);

// =========================================================================
// WHAT BECOMES OF THE ONE WHO IS HIT
// e.skewer { by, t }: on somebody's blade.   e.toss { dmg, bowl, got, dir }: in the air, and what the landing costs.
// The game that owns a body decides this: the host for enemies, every player for himself. Others only see the states go by.
// =========================================================================
const isBossBody = e => e === dungeonBoss || regionBosses.includes(e);
const canToss = e => drakeOn(e) ? false : (e === player || e === enemy || e === pvp.remote || e.pid || heroBodies().includes(e)) ? true : !isBossBody(e) && !e.title && (e.kind ? Boolean(CREATURES[e.kind].flies) && e.size <= 1.05 : (e.renderScale || 1) <= 1.05); // the same size as you, or smaller
function toss(e, vx, vy, o = {}) {
  e.skewer = null; startAction(e, e.kind ? 'hurt_heavy' : 'tumble'); if (e.kind) e.stagger = 9;
  Object.assign(e, { vx, vy, onGround: false, toss: { dmg: 0, bowl: 0, dir: Math.sign(vx) || 1, got: [e], by: null, ...o } });
}
function daze(e, by) {
  const now = fxClock; if (now < (e.dazeRest || 0) || (e.kind === 'bear' && e.state === 'down')) return; e.dazeRest = now + (canToss(e) ? 4 : 9); // never held in it for ever
  if (e.kind) { startAction(e, 'hurt_heavy'); e.parried = true; e.stagger = ANIMS.parried.dur; } else startAction(e, 'parried');
  if (e === player) e.stateTime = 0.6; if (e.telegraphTimer > 0) e.telegraphTimer = 0;
  e.vx = by.facing * 60; e.hitApplied = true; spawnSparks(e.x, e.y - 165, 0, -1, 16, '#bfe0ff');
}
const FATES = new Set(['skewer', 'bounce', 'bowl', 'trip', 'daze', 'drag']);
function suffer(e, fate, by) {
  if (!FATES.has(fate) || e.kind === 'dragon' || e.hp <= 0 || (bout.on && heldBody(e))) return; /* in a brawl one holds him at a time: js/brawl.js */ if (maceFate(e, fate, by)) return; // js/mace-arts.js
  if (bowFate(e, fate)) return; // js/bow-arts.js
  if (fate === 'daze') { daze(e, by); return; }
  if (fate === 'freeze') { if (canFreeze(e)) holdBody(e, 'ice', ART.ice.long); return; }
  if (!canToss(e) || fate === 'drag') return;
  if (fate === 'squeeze') { holdBody(e, 'grip', ART.hand.hold); return; }
  const d = by.facing;
  if (fate === 'skewer') { if (e.toss) e.toss = null; e.skewer = { by, t: 0 }; startAction(e, e.kind ? 'hurt_heavy' : 'skewered'); e.facing = -d; e.onGround = false; e.vx = e.vy = 0; }
  else if (fate === 'bounce') { toss(e, d * 70, -500, { dmg: 6, by }); groundStrike(e.x, floorUnder(e), d, 0.8); }
  else if (fate === 'bowl') toss(e, d * 940, Math.min(e.vy || 0, -230), { dmg: 10, bowl: 24, by });
  else if (fate === 'trip') toss(e, d * 80, -210, { dmg: 0, by });
}
const floorUnder = e => (e.kind || (gameMode === 'story' && typeof e.baseY === 'number') ? mobFloor(e) : gameMode === 'story' ? getFloorYAt(e.x, e.y) : groundY);
// Where on the blade he hangs, in the world
function skewerSpot(by) { if (drakeOn(by)) return drakeMouth(by); const g = by.rig && by.rig.segs.length && (!bout.on || motionFrame - by.rig.frame < 4) ? /* off the screen he is not posed */ by.rig.segs[by.rig.segs.length - 1] : null; const k = by.renderScale || 1; return g ? { x: by.x + (lerp(g.bx, g.tx, 0.42) - by.x) * k, y: by.y + (lerp(g.by, g.ty, 0.42) - by.y) * k } : { x: by.x + by.facing * 120, y: by.y - 112 }; }
function holdOnBlade(e, dt) { // true while he hangs there
  const s = e.skewer; if (!s) return false; s.t += dt; const by = s.by, till = heldUntil(by), done = till ? by.stateTime > till : s.t > 0.3 || by.hp <= 0;
  if ((done || s.t > 1.4) && !waitsForWord(by)) return false;
  const p = skewerSpot(by), k = 1 - Math.exp(-38 * dt); e.x = lerp(e.x, p.x - by.facing * 4, k); e.y = lerp(e.y, Math.min(p.y + 88, by.y + 4), k); e.vx = e.vy = 0; e.onGround = false; e.facing = -by.facing; if (e === player) player.invuln = Math.max(player.invuln, 0.12); // nobody else can hit him up there
  if (e.kind) e.stateTime = 0.1; if (Math.random() < 0.5) sprayBlood({ x: p.x, y: p.y, dx: 0.1, dy: 0.9 }, false, by.y); return true;
}
// Moves a body that is not its own master. True: nothing else may move it this frame.
function tossStep(e, dt) {
  if (heldStep(e, dt)) return true; // in the ice, or in a fist
  if (maceHeld(e, dt)) return true; // on a rope, or rolled up (js/mace-arts.js)
  if (e.skewer) {
    if (holdOnBlade(e, dt)) return true;
    const by = e.skewer.by; e.skewer = null; if (near(e.x)) AUDIO.playWorld('blade_out');
    if (visiting() && e !== player) return true; // the host throws him
    if (!throwOff(e, by)) toss(e, 0, 0, { by });
    return true;
  }
  const T = e.toss;
  if (T) {
    if (e.hp <= 0 || (e.kind ? !e.state.startsWith('hurt') : e.state !== 'tumble')) { e.toss = null; return false; } // struck again on the way
    const x0 = e.x, prevY = e.y; e.vy += 1450 * dt; e.x += e.vx * dt; e.y += e.vy * dt;
    if (e !== player) { if (typeof e.minX === 'number') { const lo = Math.min(x0, e.minX), hi = Math.max(x0, e.maxX); e.x = clamp(e.x, lo, hi); } else e.x = clamp(e.x, 90, W - 90); }
    if (T.bowl && Math.abs(e.vx) > 200) roomEnemies.forEach(o => { if (T.got.includes(o) || o.hp <= 0 || o.skewer || slipsAway(o) || Boolean(o.deep) !== Boolean(e.deep) || Math.abs(o.x - e.x) > 62 + (o.girth || 0) || Math.abs(o.y - e.y) > 130) return; T.got.push(o); const by = T.by || player, f = by.facing; by.facing = T.dir; hurtMob(o, T.bowl, true, { kbMult: 1.6, fate: 'trip', contact: { x: o.x - T.dir * 14, y: o.y - 96, dx: T.dir, dy: -0.3 } }, by); by.facing = f; e.vx *= 0.8; });
    if (e === player) return true; // updatePlayer() finds him his ground and calls landTossed()
    const floor = floorUnder(e); if (e.vy > 0 && e.y >= floor && prevY <= floor + 40) landTossed(e, floor);
    else if (e.y > floor + 700) landTossed(e, floor);
    return true;
  }
  if (e.state === 'flat') {
    e.vx *= Math.pow(0.004, dt); if (e !== player) { e.x = typeof e.minX === 'number' ? clamp(e.x + e.vx * dt, Math.min(e.x, e.minX), Math.max(e.x, e.maxX)) : clamp(e.x + e.vx * dt, 90, W - 90); e.y = floorUnder(e); e.onGround = true; }
    if (e.stateTime >= ANIMS.flat.dur) { e.state = 'idle'; e.stateTime = 0; if (e === player) player.invuln = Math.max(player.invuln, 0.7); else e.aiTimer = Math.max(e.aiTimer || 0, 0.35); }
    return true;
  }
  if (e.state === 'tumble' || e.state === 'skewered') { if (visiting() && e !== player) return false; e.state = 'idle'; e.stateTime = 0; if (e !== player) { e.y = floorUnder(e); e.onGround = true; } } // left over from something
  return false;
}
function landTossed(e, y) {
  const T = e.toss || { dmg: 0, dir: 1 }; e.toss = null; e.y = y; e.vy = 0; e.onGround = true; e.vx *= 0.45;
  spawnDust(e.x, y, T.dir, 9, 1.3); spawnDust(e.x, y, -T.dir, 5, 1.1); if (T.dmg) { AUDIO.playHit('heavy', { ...hitFeel(e), how: 'mace' }); shake = Math.max(shake, 7); kickCamera(0, 5); sprayBlood({ x: e.x, y: y - 20, dx: T.dir * 0.6, dy: -0.5 }, T.dmg > 20, y); if (T.dmg > 20) groundStrike(e.x, y, T.dir, 0.8); }
  if (T.dmg && !visiting() && !e.pid || e === player) e.hp = Math.max(0, e.hp - T.dmg);
  if (e.hp <= 0) {
    if (e === player) killPlayer(true, T.dir); else if (e === enemy) { startAction(enemy, 'death'); explodeCharacter(enemy, T.dir); } else mobFalls(e, T.dir, true, 1);
    return;
  }
  if (e.kind) { startAction(e, 'hurt_heavy'); e.stagger = 0.9; } else startAction(e, 'flat');
}

// =========================================================================
// THINGS THAT FLY: arrows, thrown spears, the hurled greatsword. They are ordinary shots (castShot()), so everybody sees them.
// =========================================================================
const MISSILES = ['arrow', 'spear', 'gsword'], isMissile = p => MISSILES.includes(p.kind);
function looseArrows(st, c) {
  const f = player.facing, up = st === 'bow_uploose', three = st === 'bow_airloose3', down = three || st === 'bow_airloose', aim = up ? -0.80 : three ? 0.95 : down ? 0.80 : -0.05 + (mounted(player) ? 0.24 * c : 0); // from the dragon's back a hard shot is aimed down at them
  const p = aimed(aim, up ? CROUCH_KF : down ? JUMP_KF : IDLE_KF, 1), x = player.x + f * p.bgHandX, y = player.y + p.bgHandY - (mounted(player) ? SADDLE - 64 : 0), v = down ? 1350 : lerp(660, 1620, c), g = down ? 500 : lerp(950, up ? 780 : 420, c);
  player.stamina = Math.max(0, player.stamina - Math.round(c * (three ? 24 : 44))); AUDIO.playAttack('bow_loose');
  (three ? [aim - 0.24, aim, aim + 0.24] : [aim]).forEach(a => castShot({ kind: 'arrow', w: player.gear.sword, x, y, vx: f * Math.cos(a) * v, vy: Math.sin(a) * v, gravity: g, life: 3, r: 6, dmg: three ? 15 : down ? 19 : Math.round(lerp(13, 36, c)), heavy: !down && c > 0.8, color: '#c92a2a' }));
  if (c > 0.8 || down) kickCamera(-f * 3, 0); if (!player.onGround) { player.vy = Math.min(player.vy, -130); player.vx -= f * 60; } // the shot pushes back
}
function shootArrow(aim, base, v, g, dmg, heavy, mark = null) { // one, straight from a move. `mark`: at him, from wherever the bow is
  const f = player.facing, p = aimed(aim, base, 1), x = player.x + f * p.bgHandX, y = player.y + p.bgHandY, a = mark ? Math.atan2(Math.max(20, mark.y - 80 - y), mark.x - x) : Math.atan2(Math.sin(aim), f * Math.cos(aim)); AUDIO.playAttack('bow_loose');
  castShot({ kind: 'arrow', w: player.gear.sword, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gravity: g, life: 3, r: 6, dmg, heavy, color: '#c92a2a' });
}
function throwSpear(air) {
  const f = player.facing, a = air ? 0.80 : -0.04, v = air ? 1500 : 1250; AUDIO.playAttack('sprint_attack');
  castShot({ kind: 'spear', w: player.gear.sword, x: player.x + f * 60, y: player.y - (air ? 120 : 138), vx: f * Math.cos(a) * v, vy: Math.sin(a) * v, gravity: 460, life: 3, r: 10, dmg: air ? 34 : 38, heavy: true, color: '#c92a2a' });
}
// While it is out of the hand
function weaponAway(ch) {
  const st = ch.state, t = ch.stateTime; if (swordLeft(ch)) return true;
  if (st === 'sp_throw' || st === 'sp_airthrow') { const u = t / ANIMS[st].dur; return u > 0.52 && u < 0.86; }
  return st === 'gs_hurl' && t > HURL_AT;
}
function swordQuake(x, y) {
  AUDIO.playGs('slam', 1.05); AUDIO.playGs('ground_stab'); shake = Math.max(shake, 22); castQuakeRing(x, y); groundSmash(x, y, player.facing, 270, true); castParticles(x, y - 6, '#d4a373', 30, 300); spawnDust(x, y, 1, 10, 1.6); spawnDust(x, y, -1, 10, 1.6); kickCamera(0, 10, 0.012);
  around(x, y, 215, t => strike(t, 40, true, { kbMult: 1.4, kbUp: canToss(t) ? 420 : 160 }));
}
const castQuakeRing = (x, y) => castQuake({ x, y, radius: 30, life: 0.55, maxLife: 0.55, hit: true }); // only to look at: swordQuake() does the damage
const inRock = (x, y) => inColumn(x, y) || gameMode === 'story' && (inBarrier(x, y) || (!inPassage() && inWall(x, y)) || (activeRegion.platforms || []).some(pl => pl.solid && pl.fillH > 0 && Boolean(pl.deep) === inPassage() && (pl.deep || !doorAir(x, y)) && x > pl.x + 2 && x < pl.x + pl.w - 2 && y > pl.y + 6 && y < pl.y + pl.fillH));
// Moves one along its way in small steps, so nothing is passed through at any frame rate. True: gone.
function stepMissile(p, dt, mine) {
  if (p.stuck) { p.life -= dt; return p.life <= 0; }
  const n = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy) * dt / 16)), h = dt / n; p.life -= dt; p.got = p.got || [];
  for (let i = 0; i < n; i++) {
    const y0 = p.y; p.vy += (p.gravity || 0) * h; p.x += p.vx * h; p.y += p.vy * h; const L = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / L, uy = p.vy / L, long = p.kind === 'arrow' ? 40 : 90;
    if (mine) for (const t of preyList()) {
      if (p.got.includes(t) || Math.abs(t.x - p.x) > (t.kind === 'dragon' ? 1600 : 260)) continue;
      const hit = hurtboxes(t).map(b => segDist(p.x, p.y, p.x - ux * long, p.y - uy * long, b.a[0], b.a[1], b.b[0], b.b[1]).concat(b.r)).find(q => q[0] <= q[3] + p.r); if (!hit) continue;
      p.got.push(t); const at = { x: hit[1], y: hit[2], dx: ux, dy: uy }; AUDIO.playAttack('arrow_hit'); if (p.blue) bluePop(p, t);
      strike(t, p.dmg, Boolean(p.heavy), { spot: at, shot: true, hitKind: p.kind === 'arrow' ? 'arrow' : 'spear', vx: Math.sign(p.vx) * (p.kind === 'arrow' ? (p.heavy ? 330 : 130) : 420) * (canToss(t) ? 1 : 0.4) });
      if (p.kind !== 'gsword') return true; // the sword goes on into the ground
    }
    const g = gameMode === 'story' ? groundUnder(p.x, y0 - 14) : { y: groundY }, floor = g && p.vy > 0 && p.y >= g.y - 2 && y0 <= g.y + 16;
    if (floor || inRock(p.x, p.y)) {
      if (!floor && inColumn(p.x, p.y)) rockBurst(p.x, p.y, -Math.sign(p.vx) || 1, p.kind === 'arrow' ? 0.45 : 0.8, (columnsUp().find(c => Math.abs(c.x - p.x) < 90) || p).y); // chips fly off a pillar
      if (floor) p.y = g.y + 2; if (mine && p.blue) { bluePop(p); return true; } p.stuck = true; p.ang = Math.atan2(p.vy, p.vx); p.life = p.kind === 'arrow' ? 5 : p.kind === 'gsword' ? 2.5 : 1.1; if (Math.abs(p.x - player.x) < 1500 && !(mine && p.kind === 'gsword')) { if (p.kind === 'gsword') AUDIO.playGs('ground_stab'); else AUDIO.playAttack('arrow_hit'); }
      if (p.kind === 'gsword') { if (mine) swordQuake(p.x, p.y); } else spawnDust(p.x, p.y, Math.sign(p.vx), 3, 0.6); return false;
    }
  }
  return p.life <= 0 || p.x < -80 || p.x > getActiveWorldW() + 80 || p.y > (gameMode === 'story' ? 6000 : 1400);
}
const FLETCH = ['#8d2f26', '#7a6448', '#e8edf2', '#26242a', '#b98a3a', '#b23a32', '#5d4636', '#d9b04a', '#3a1420', '#3c3f4c', '#b0713a', '#6c7a4a', '#cfd3b0', '#e0561c', '#bfe9f2'];
// An arrow with its nock at 0, pointing along +x
function drawArrow(w, len = 86) {
  const i = clamp((w || 31) - 31, 0, 14), hot = i === 13, cold = i === 14; ctx.lineCap = 'round';
  ctx.strokeStyle = '#1d1510'; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len - 8, 0); ctx.stroke(); ctx.strokeStyle = cold ? '#a9dbe6' : i === 12 ? '#cfcaa8' : '#8a6844'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(len - 8, 0); ctx.stroke();
  ctx.fillStyle = hot ? '#ff8a3c' : cold ? '#d6f5fb' : '#b9bfc6'; ctx.strokeStyle = '#15161a'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(len + 4, 0); ctx.lineTo(len - 13, -5.4); ctx.lineTo(len - 9, 0); ctx.lineTo(len - 13, 5.4); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = FLETCH[i]; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(-3, s * 6.5); ctx.lineTo(13, s * 5.2); ctx.lineTo(20, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
}
function drawMissile(p) { // called with ctx saved
  const a = p.stuck ? p.ang : Math.atan2(p.vy, p.vx); ctx.globalAlpha *= p.stuck ? clamp(p.life / 0.5, 0, 1) : 1; ctx.translate(p.x, p.y); ctx.rotate(a);
  if (!p.stuck) { const len = p.kind === 'arrow' ? 150 : 230, g = ctx.createLinearGradient(-len, 0, 0, 0); g.addColorStop(0, 'rgba(230,226,214,0)'); g.addColorStop(1, 'rgba(230,226,214,0.26)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, -3.5); ctx.lineTo(0, 3.5); ctx.fill(); }
  if (p.kind === 'arrow') { ctx.translate(p.stuck ? -74 : -88, 0); if (p.blue) blueGlow(88); const pic = p.fancy && spriteParts['b_arrows_' + (p.w - 30)]; if (pic) ctx.drawImage(pic, -12, -56, 112, 112); else drawArrow(p.w); return; }
  const key = 'sword_' + p.w, img = spriteParts[key]; if (!img) return; const f = fitOf(key) || WEAPON_FIT.spear, h = f.w * img.height / img.width; if (Math.abs(a) > Math.PI / 2) ctx.scale(1, -1);
  ctx.drawImage(img, -f.w + (p.stuck ? f.w * 0.16 : 0), -h * gripOf(key).py, f.w, h);
}
const cleanMissile = (d, N) => ({ w: Math.round(N(d.w, 16, 75, 31)), blue: d.blue ? 1 : 0, fancy: d.fancy ? 1 : 0, got: [] });

// ---- The bow on the figure: the stave behind him, string and arrow in front of his chest ----
const nocked = ch => { const t = ch.stateTime; return bowNocked(ch) || ch.state === 'bow_slide' ? t > 0.10 && t < SLIDE_SHOT : ch.state === 'bow_flip' && ((t > FLIP.over && t < FLIP.first) || (t > FLIP.first + 0.05 && t < FLIP.second)); };
const STRUNG = { bow_draw: 1, bow_updraw: 1, bow_airdraw: 1, bow_airdraw3: 3 };
function bowGeo(ch, key, hx, hy, pose, fistX, fistY) {
  const img = spriteParts[key]; if (!img) return null;
  const f = WEAPON_FIT.bow, g = gripOf(key), h = f.w, w = h * img.width / img.height, n = STRUNG[ch.state], held = n ? ch.stateTime > 0.19 : nocked(ch), pull = held ? clamp((Math.hypot(hx - fistX, hy - fistY) - 14) / 70, 0, 1) : 0;
  const bend = [1 + pull * 0.42, 1 - pull * 0.09], c = Math.cos(pose.shieldAng), s = Math.sin(pose.shieldAng), at = ([u, v]) => { const x = (u - g.px) * w * bend[0], y = (v - 0.5) * h * bend[1]; return [hx + x * c - y * s, hy + x * s + y * c]; };
  return { img, w, h, g, bend, held, n, hx, hy, ang: pose.shieldAng, top: at(g.top), low: at(g.low), nock: held ? [fistX, fistY] : null };
}
function drawBowStave(b, blood) {
  ctx.save(); ctx.translate(b.hx, b.hy); ctx.rotate(b.ang); ctx.scale(b.bend[0], b.bend[1]); ctx.drawImage(b.img, -b.w * b.g.px, -b.h / 2, b.w, b.h); ctx.restore();
}
function drawBowString(b, ch) {
  ctx.save(); ctx.lineCap = 'round'; const t = ch.stateTime, sing = /loose/.test(ch.state) && t < 0.22 ? Math.sin(t * 190) * 5 * (1 - t / 0.22) : 0, mid = b.nock || [(b.top[0] + b.low[0]) / 2 + sing, (b.top[1] + b.low[1]) / 2];
  for (const [col, w] of [['rgba(20,16,14,0.75)', 2.4], ['#d8d0bd', 1.1]]) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(...b.top); if (b.nock) ctx.lineTo(...mid); else ctx.quadraticCurveTo(...mid, ...b.low); ctx.lineTo(...b.low); ctx.stroke(); }
  if (b.held) { const a = Math.atan2(b.hy - mid[1], b.hx - mid[0]); (b.n === 3 ? [-0.10, 0, 0.10] : [0]).forEach(k => { ctx.save(); ctx.translate(...mid); ctx.rotate(a + k); drawArrow(ch.gear.sword, 98); ctx.restore(); }); }
  ctx.restore();
}

// =========================================================================
// TWO WEAPONS
// =========================================================================
let swapAt = -9;
function swapWeapon() {
  const g = player.gear; if (player.state === 'death' || weaponBusy() || drakeOn(player) || ANIMS[player.state] || player.state === 'roll' || fxClock - swapAt < 0.25) return;
  if (!Number.isInteger(g.alt)) { showWorldToast(cap('KeyI') + ' CHOOSE A SECOND WEAPON IN YOUR BAG', 1800); return; }
  swapAt = fxClock; [g.sword, g.alt] = [g.alt, g.sword]; changedWeapon(); AUDIO.playAttack('swap');
  const im = rigOf(player).imp; im.armV -= 7; im.leanV += 2; if (gameMode === 'story' && couch.cur === 0) syncSwapButton();
}
function changedWeapon() { player.buffs.redLightning = 0; player.buffs.fire = 0; player.bladeBlood = 0; if (player.state === 'block' && holds(player) === 'bow') player.state = 'idle'; wantGear(player.gear); syncSwapButton(); }
// slot 0: in the hand. 1: the second one. A weapon that is already in the other slot changes places
function equipWeapon(id, slot) {
  const g = player.gear, at = slot ? 'alt' : 'sword', other = slot ? 'sword' : 'alt', was = g.sword; if (g[at] === id) return;
  if (g[other] === id) { if (g[at] === null || g[at] === undefined) return; g[other] = g[at]; } g[at] = id; if (g.sword !== was) changedWeapon(); else { wantGear(g); syncSwapButton(); }
}
// The touch button shows what you would swap to
function syncSwapButton() {
  const b = document.getElementById('mBtnSwap'); if (!b) return; const g = bodyOf(Math.max(0, keysOwner())).gear, has = Number.isInteger(g.alt), c = b.querySelector('canvas'), key = has ? String(g.alt) : ''; b.classList.toggle('off', !has);
  const src = has && thumbOf('sword_' + (g.alt || 1)); if (b.dataset.shown === key && b.dataset.art === String(Boolean(src))) return; b.dataset.shown = key; b.dataset.art = String(Boolean(src));
  const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); if (!src) return; x.save(); x.translate(c.width / 2, c.height / 2); if (src.width > src.height) x.rotate(-Math.PI / 4); const k = Math.min(c.width * 1.05 / Math.max(src.width, src.height), 1.4); x.drawImage(src, -src.width * k / 2, -src.height * k / 2, src.width * k, src.height * k); x.restore();
}

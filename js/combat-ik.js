'use strict';

// COMBAT-IK: IK solver, animations, blade and hit tests, figure drawing, blood, gibs, particles.

// =========================================================================
// 2. BIOMECHANICAL 2-BONE IK & FULL SOULSLIKE 1V1 ANIMATIONS
// =========================================================================
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOutQuad = t => { t = clamp(t, 0, 1); return t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2)/2; };
const easeInCubic = t => Math.pow(clamp(t, 0, 1), 3);

function solve2BoneIK(hx, hy, tx, ty, L1, L2, bendDir) {
  const dx = tx - hx, dy = ty - hy;
  const dist = clamp(Math.hypot(dx, dy), Math.abs(L1 - L2) + 2, (L1 + L2) * 0.998);
  const baseAngle = Math.atan2(dy, dx);
  const angleA = Math.acos(clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1));
  const upperAngle = baseAngle - bendDir * angleA;
  const jx = hx + Math.cos(upperAngle) * L1, jy = hy + Math.sin(upperAngle) * L1;
  const lowerAngle = Math.atan2(ty - jy, tx - jx);
  return { jx, jy, ex: jx + Math.cos(lowerAngle) * L2, ey: jy + Math.sin(lowerAngle) * L2, upperAngle, lowerAngle };
}

const RIG = {
  ankleHeight: 15, shinLen: 43, thighLen: 44, standHipY: -99.5,
  torsoLen: 52, neckAttachLen: 49, upperArmLen: 36, forearmLen: 34,
  fgHipX: -5, bgHipX: 6, fgShoulderX: -19, fgShoulderY: -46, bgShoulderX: 13, bgShoulderY: -46
};

const PART_FIT = {
  torso: { w: 60, h: 68, px: 0.48, py: 0.84, rotOff: 0 },
  hips: { w: 54, h: 44, px: 0.42, py: 0.22, rotOff: 0 },
  head: { ...ORC_HEAD_FIT },
  head_dead: { ...ORC_DEAD_HEAD_FIT },
  helmet: { ...ORC_HEAD_FIT },
  upper_arm_fg: { w: 34, h: 52, px: 0.55, py: 0.20, rotOff: -Math.PI / 2 - 0.16 },
  forearm_fg: { w: 28, h: 48, px: 0.48, py: 0.16, rotOff: -Math.PI / 2 + 0.05 },
  upper_arm_bg: { w: 34, h: 52, px: 0.46, py: 0.20, rotOff: -Math.PI / 2 + 0.14 },
  forearm_bg: { w: 28, h: 48, px: 0.50, py: 0.16, rotOff: -Math.PI / 2 - 0.02 },
  forearm_block_palm: { w: 46, h: 26, px: 0.16, py: 0.56, rotOff: 0.18, preserveAspect: true },
  thigh_fg: { w: 35, h: 58, px: 0.52, py: 0.14, rotOff: -Math.PI / 2 - 0.06 },
  shin_fg: { w: 30, h: 60, px: 0.52, py: 0.24, rotOff: -Math.PI / 2 + 0.03 },
  boot_fg: { w: 42, h: 32, px: 0.34, py: 0.44, rotOff: 0 },
  thigh_bg: { w: 33, h: 56, px: 0.48, py: 0.14, rotOff: -Math.PI / 2 + 0.08 },
  shin_bg: { w: 28, h: 58, px: 0.50, py: 0.24, rotOff: -Math.PI / 2 + 0.03 },
  boot_bg: { w: 40, h: 31, px: 0.34, py: 0.44, rotOff: 0 },
  sword: { w: 146, h: 34, px: 0.115, py: 0.50, rotOff: 0 },
  shield_kite_inside: { w: 54, h: 70, px: 0.50, py: 0.46, rotOff: 0 },
  shield_buckler_inside: { w: 44, h: 44, px: 0.50, py: 0.50, rotOff: 0 },
  shield_kite: { w: 54, h: 70, px: 0.50, py: 0.46, rotOff: 0 },
  shield_buckler: { w: 44, h: 44, px: 0.50, py: 0.50, rotOff: 0 },
  blood_puddle: { w: 145, h: 36, px: 0.50, py: 0.55, rotOff: 0, preserveAspect: true },
  blood_stain: { w: 46, h: 46, px: 0.50, py: 0.50, rotOff: 0, preserveAspect: true }
};

const GROUND = -RIG.ankleHeight;
const IDLE_SWORD_ANG = -0.68;

function makeNeutralCombatPose(t) {
  const breath = Math.sin(t * 2.2);
  return {
    hipX: 0, hipY: -98.5 + breath * 1.1, torsoLean: 0.10 + breath * 0.010, headPitch: -0.05 - breath * 0.012, bodyRoll: 0,
    // Wide, planted knight stance (58px apart, braced rear leg, poised front knee)
    fgFootX: -28, fgFootY: GROUND, fgFootAng: 0.0, bgFootX: 30, bgFootY: GROUND, bgFootAng: 0.0,
    // Badass Duelist Idle: elbow pulled back, hand low at front hip/belt, blade angled diagonal-up (-47 deg)
    fgHandX: 8, fgHandY: -92 + breath * 1.2, swordAng: -0.82 + breath * 0.022,
    bgHandX: 56, bgHandY: -128 + breath * 1.1, shieldAng: 0.04, shieldScaleX: 0.82,
    usePolarArm: 0, armAng: 1.18, armReach: 58, wristOff: -2.00,
    twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0, twist: 0
  };
}

// Symmetrical, zero-skate walk with low-skimming grounded footsteps (9px lift)
function evalLegWalk(phase, hipCenterX) {
  const p = ((phase % 1) + 1) % 1;
  const strideHalf = 34, swingLift = 9;
  if (p < 0.56) {
    const s = p / 0.56;
    const x = hipCenterX + lerp(strideHalf, -strideHalf, s);
    let ang = 0, yLift = 0;
    if (s < 0.14) { const k = 1 - s / 0.14; ang = -0.20 * k; yLift = 1.2 * k; }
    else if (s > 0.78) { const k = (s - 0.78) / 0.22; ang = 0.32 * k; yLift = 3.0 * k; }
    return { x, y: GROUND - yLift, ang, grounded: true };
  }
  const s = (p - 0.56) / 0.44;
  return {
    x: hipCenterX + lerp(-strideHalf, strideHalf, easeInOutQuad(s)),
    y: GROUND - Math.max(0, Math.sin(s * Math.PI) * swingLift),
    ang: lerp(0.32, -0.20, smoothstep(s)),
    grounded: false
  };
}

function makeWalkPose(phase) {
  const hipX = 2;
  const fg = evalLegWalk(phase, hipX + RIG.fgHipX);
  const bg = evalLegWalk(phase + 0.5, hipX + RIG.bgHipX);
  const passing = Math.cos((phase - 0.30) * Math.PI * 4);
  let hipY = -100.5 - passing * 3.3;
  const maxR = (RIG.thighLen + RIG.shinLen) * 0.996;
  if (fg.grounded) {
    const dx = fg.x - (hipX + RIG.fgHipX);
    const hi = fg.y - Math.sqrt(Math.max(100, maxR * maxR - dx * dx)) - 2;
    if (hipY < hi) hipY = hi;
  }
  if (bg.grounded) {
    const dx = bg.x - (hipX + RIG.bgHipX);
    const hi = bg.y - Math.sqrt(Math.max(100, maxR * maxR - dx * dx)) - 2;
    if (hipY < hi) hipY = hi;
  }
  const swing = Math.sin(phase * Math.PI * 2);
  return {
    hipX, hipY,
    torsoLean: 0.16 + (1 - passing) * 0.015,
    headPitch: -0.10,
    bodyRoll: 0,
    fgFootX: fg.x, fgFootY: fg.y, fgFootAng: fg.ang,
    bgFootX: bg.x, bgFootY: bg.y, bgFootAng: bg.ang,
    // Sword arm pulled back behind the hip with blade angled diagonal-up in a tight duelist grip
    fgHandX: 2 - swing * 6,
    fgHandY: hipY + 7 + Math.abs(swing) * 2.0,
    swordAng: -0.72 - swing * 0.06,
    bgHandX: 54 + swing * 5,
    bgHandY: hipY - 19 - passing * 1.4,
    shieldAng: 0.06 + swing * 0.02,
    shieldScaleX: 0.78,
    usePolarArm: 0, armAng: 1.75, armReach: 56, wristOff: -1.27,
    twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
  };
}

// Symmetrical, zero-skate athletic sprint with low grounded foot clearance (19px lift)
function evalLegRun(phase, hipCenterX) {
  const p = ((phase % 1) + 1) % 1;
  const fX = 36, bX = -44;
  if (p < 0.40) {
    const s = p / 0.40;
    const x = hipCenterX + lerp(fX, bX, s);
    let ang = 0, yLift = 0;
    if (s < 0.16) { const k = 1 - s / 0.16; ang = -0.18 * k; yLift = 1.5 * k; }
    else if (s > 0.72) { const k = (s - 0.72) / 0.28; ang = 0.42 * k; yLift = 4.0 * k; }
    return { x, y: GROUND - yLift, ang, grounded: true };
  }
  const s = (p - 0.40) / 0.60;
  return {
    x: hipCenterX + lerp(bX, fX, easeInOutQuad(s)),
    y: GROUND - Math.sin(s * Math.PI) * 19,
    ang: lerp(0.42, -0.18, smoothstep(s)),
    grounded: false
  };
}

function makeRunPose(phase) {
  const hipX = 6;
  const fg = evalLegRun(phase, hipX + RIG.fgHipX);
  const bg = evalLegRun(phase + 0.5, hipX + RIG.bgHipX);
  const flight = -Math.cos((phase - 0.20) * Math.PI * 4);
  let hipY = -99.5 - flight * 4.2;
  const maxR = (RIG.thighLen + RIG.shinLen) * 0.996;
  if (fg.grounded) {
    const dx = fg.x - (hipX + RIG.fgHipX);
    const hi = fg.y - Math.sqrt(Math.max(100, maxR * maxR - dx * dx)) - 2;
    if (hipY < hi) hipY = hi;
  }
  if (bg.grounded) {
    const dx = bg.x - (hipX + RIG.bgHipX);
    const hi = bg.y - Math.sqrt(Math.max(100, maxR * maxR - dx * dx)) - 2;
    if (hipY < hi) hipY = hi;
  }
  const swing = Math.sin(phase * Math.PI * 2);
  return {
    hipX, hipY,
    // Heavy ~26 deg forward charge lean with head counter-pitched to look straight forward
    torsoLean: 0.46 - flight * 0.025,
    headPitch: -(0.46 - flight * 0.025) * 0.55,
    bodyRoll: 0,
    fgFootX: fg.x, fgFootY: fg.y, fgFootAng: fg.ang,
    bgFootX: bg.x, bgFootY: bg.y, bgFootAng: bg.ang,
    // Extended trailing sword arm behind the forward-leaning torso
    fgHandX: -24 - swing * 8,
    fgHandY: hipY + 9 + Math.abs(swing) * 3,
    swordAng: 0.54 - swing * 0.06,
    bgHandX: 58 + swing * 6,
    bgHandY: hipY - 14 - flight * 1.5,
    shieldAng: 0.14,
    shieldScaleX: 0.76,
    usePolarArm: 0, armAng: 1.95, armReach: 66, wristOff: -1.40,
    twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
  };
}

function blendPose(a, b, t) {
  const k = smoothstep(t), out = {};
  for (const key in a) out[key] = typeof a[key] === 'boolean' ? b[key] : lerp(a[key], b[key], k);
  return out;
}

function evalKeyframes(frames, u) {
  u = clamp(u, 0, 1);
  for (let i = 0; i < frames.length - 1; i++) {
    const f0 = frames[i], f1 = frames[i + 1];
    if (u >= f0.t && u <= f1.t) {
      const eased = f1.ease ? f1.ease((u - f0.t) / Math.max(0.0001, f1.t - f0.t)) : smoothstep((u - f0.t) / Math.max(0.0001, f1.t - f0.t));
      const out = {};
      for (const k in f0) if (k !== 't' && k !== 'ease') out[k] = typeof f0[k] === 'boolean' ? f1[k] : lerp(f0[k], f1[k], eased);
      return out;
    }
  }
  return frames[frames.length - 1];
}

const IDLE_KF = makeNeutralCombatPose(0);
const CROUCH_KF = { ...IDLE_KF, hipX: -2, hipY: -66, torsoLean: 0.30, headPitch: -0.24, fgFootX: -28, fgFootAng: 0.24, bgFootX: 28, fgHandX: 26, fgHandY: -72, swordAng: -1.36, bgHandX: 50, bgHandY: -88, usePolarArm: 0, armAng: 0.65, armReach: 62, wristOff: -2.01, twoHand: 0 };
const JUMP_KF = { ...IDLE_KF, hipY: -101, torsoLean: 0.14, fgFootX: -22, fgFootY: -34, bgFootX: 24, bgFootY: -46, usePolarArm: 0, armAng: 1.18, armReach: 58, wristOff: -2.00, twoHand: 0 };

// Basic sword attacks live in section 2B (Sword Motion System)
const ANIMS = {
  // Q1 & Q9: 2H Piercing Lunge Thrust (Green Spark Thrust / Vampire Thrust)
  q_thrust: {
    dur: 0.58,
    frames: [
      { t: 0.00, ...IDLE_KF, twoHand: 0 },
      { t: 0.26, ease: easeOutCubic, ...IDLE_KF, hipX: -18, hipY: -90, torsoLean: 0.08, headPitch: -0.04, fgFootX: -34, bgFootX: 18, fgHandX: -28, fgHandY: -108, swordAng: 0.02, twoHand: 1 },
      { t: 0.46, ease: easeInCubic,  ...IDLE_KF, hipX: 28,  hipY: -84, torsoLean: 0.36, headPitch: -0.24, fgFootX: -42, fgFootY: GROUND - 4, fgFootAng: 0.46, bgFootX: 50, fgHandX: 86, fgHandY: -110, swordAng: 0.0, twoHand: 1, smear: 1.35, hitbox: true },
      { t: 0.68, ease: easeOutCubic, ...IDLE_KF, hipX: 22,  hipY: -88, torsoLean: 0.26, headPitch: -0.18, fgFootX: -36, fgFootAng: 0.20, bgFootX: 44, fgHandX: 54, fgHandY: -110, swordAng: -0.88, twoHand: 0.9, smear: 0.25 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, twoHand: 0 }
    ]
  },
  // Q2 & Q6: 2H Weapon Enchantment Channel (Red Lightning / Fire Blade)
  q_buff: {
    dur: 0.68,
    frames: [
      { t: 0.00, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00, twoHand: 0 },
      { t: 0.28, ease: easeOutCubic, ...IDLE_KF, hipX: -4, hipY: -97, torsoLean: -0.08, headPitch: -0.12, fgFootX: -26, bgFootX: 26, usePolarArm: 1, armAng: -0.78, armReach: 62, wristOff: -0.52, twoHand: 1 },
      { t: 0.56, ease: easeInOutQuad, ...IDLE_KF, hipX: 2, hipY: -101, torsoLean: -0.14, headPitch: -0.18, fgFootX: -26, bgFootX: 28, usePolarArm: 1, armAng: -1.12, armReach: 66, wristOff: -0.36, twoHand: 1 },
      { t: 0.78, ease: easeOutCubic, ...IDLE_KF, hipX: 4, hipY: -98, torsoLean: 0.04, headPitch: -0.04, usePolarArm: 1, armAng: -0.22, armReach: 60, wristOff: -0.58, twoHand: 0.55 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00, twoHand: 0 }
    ]
  },
  // Q3: 2H braced thrust that looses a golden energy blast
  q_laser: {
    dur: 0.64,
    frames: [
      { t: 0.00, ...IDLE_KF, twoHand: 0 },
      { t: 0.22, ease: easeOutCubic, ...IDLE_KF, hipX: -14, hipY: -92, torsoLean: -0.08, headPitch: 0.04, fgFootX: -32, bgFootX: 24, fgHandX: -12, fgHandY: -114, swordAng: 0.0, twoHand: 1 },
      { t: 0.36, ease: easeInCubic,  ...IDLE_KF, hipX: 16,  hipY: -88, torsoLean: 0.24,  headPitch: -0.16, fgFootX: -36, bgFootX: 40, fgHandX: 68, fgHandY: -112, swordAng: 0.0, twoHand: 1, smear: 0.8 },
      { t: 0.70, ease: easeInOutQuad, ...IDLE_KF, hipX: 10, hipY: -90, torsoLean: 0.16,  headPitch: -0.10, fgFootX: -34, bgFootX: 38, fgHandX: 60, fgHandY: -112, swordAng: 0.0, twoHand: 1 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, twoHand: 0 }
    ]
  },
  // Q4: 5-Slice Fury Combo (full extended polar-arc alternating slashes with clean arm recovery)
  fury_combo: {
    dur: 0.84,
    frames: [
      { t: 0.00, ...IDLE_KF, usePolarArm: 1, armAng: -1.85, armReach: 64, wristOff: -0.22 },
      { t: 0.14, ease: easeInCubic,  ...IDLE_KF, hipX: 14, hipY: -92, torsoLean: 0.24, fgFootX: -30, bgFootX: 36, bgHandX: 26, bgHandY: -114, usePolarArm: 1, armAng: 0.68, armReach: 69, wristOff: 0.12, smear: 1.2, hitbox: true },
      { t: 0.29, ease: easeInCubic,  ...IDLE_KF, hipX: 16, hipY: -99, torsoLean: -0.08, fgFootX: -28, bgFootX: 38, bgHandX: 28, bgHandY: -118, usePolarArm: 1, armAng: -0.88, armReach: 69, wristOff: -0.14, smear: -1.2, hitbox: true },
      { t: 0.45, ease: easeInCubic,  ...IDLE_KF, hipX: 18, hipY: -90, torsoLean: 0.28, fgFootX: -32, bgFootX: 40, bgHandX: 24, bgHandY: -110, usePolarArm: 1, armAng: 0.72, armReach: 69, wristOff: 0.14, smear: 1.25, hitbox: true },
      { t: 0.61, ease: easeInCubic,  ...IDLE_KF, hipX: 20, hipY: -100, torsoLean: -0.10, fgFootX: -28, bgFootX: 40, bgHandX: 26, bgHandY: -120, usePolarArm: 1, armAng: -0.96, armReach: 69, wristOff: -0.16, smear: -1.25, hitbox: true },
      { t: 0.78, ease: easeInCubic,  ...IDLE_KF, hipX: 26, hipY: -86, torsoLean: 0.36, fgFootX: -38, bgFootX: 48, bgHandX: 20, bgHandY: -110, usePolarArm: 1, armAng: 0.18, armReach: 69, wristOff: 0.04, smear: 1.5, hitbox: true },
      { t: 0.90, ease: easeInOutQuad, ...IDLE_KF, hipX: 10, hipY: -94, torsoLean: 0.20, usePolarArm: 1, armAng: -0.08, armReach: 56, wristOff: -0.45 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00 }
    ]
  },
  // Q7: 1H Athletic Boomerang Throw
  q_throw: {
    dur: 0.50,
    frames: [
      { t: 0.00, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00 },
      { t: 0.24, ease: easeOutCubic, ...IDLE_KF, hipX: -14, hipY: -95, torsoLean: -0.24, headPitch: 0.12, fgFootX: -30, bgFootX: 18, bgHandX: 50, bgHandY: -120, usePolarArm: 1, armAng: -2.42, armReach: 65, wristOff: -0.22 },
      { t: 0.48, ease: easeInCubic,  ...IDLE_KF, hipX: 18,  hipY: -90, torsoLean: 0.34, headPitch: -0.18, fgFootX: -34, bgFootX: 40, bgHandX: 24, bgHandY: -112, usePolarArm: 1, armAng: -0.08, armReach: 69, wristOff: 0.06, smear: 0.95 },
      { t: 0.72, ease: easeOutCubic, ...IDLE_KF, hipX: 12,  hipY: -95, torsoLean: 0.20, bgHandX: 40, bgHandY: -116, usePolarArm: 1, armAng: 0.12, armReach: 60, wristOff: -0.32 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00 }
    ]
  },
  // Q12: 2H Vertical Floor Plunge (Vine Snare)
  vine_stab: {
    dur: 0.68,
    frames: [
      { t: 0.00, ...IDLE_KF, twoHand: 0 },
      { t: 0.22, ease: easeOutCubic, ...IDLE_KF, hipX: -4, hipY: -99, torsoLean: -0.06, headPitch: 0.04, fgFootX: -26, bgFootX: 26, fgHandX: 26, fgHandY: -164, swordAng: 1.54, twoHand: 1 },
      { t: 0.38, ease: easeInCubic,  ...CROUCH_KF, hipX: 14, hipY: -64, torsoLean: 0.42, headPitch: -0.26, fgFootX: -30, bgFootX: 34, fgHandX: 44, fgHandY: -76, swordAng: 1.57, twoHand: 1 },
      { t: 0.70, ease: easeInOutQuad, ...CROUCH_KF, hipX: 14, hipY: -64, torsoLean: 0.42, headPitch: -0.26, fgFootX: -30, bgFootX: 34, fgHandX: 44, fgHandY: -74, swordAng: 1.57, twoHand: 1 },
      { t: 0.86, ease: easeInOutQuad, ...IDLE_KF, hipX: 6, hipY: -92, torsoLean: 0.18, headPitch: -0.10, fgHandX: 38, fgHandY: -118, swordAng: 0.32, twoHand: 0.5 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, twoHand: 0 }
    ]
  },
  // Q10, Q13, Q14, Q15: Battlemage Arcane Cast / Projectile Sweep
  q_cast: {
    dur: 0.56,
    frames: [
      { t: 0.00, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00 },
      { t: 0.26, ease: easeOutCubic, ...IDLE_KF, hipX: -10, hipY: -96, torsoLean: -0.16, headPitch: -0.06, fgFootX: -28, bgFootX: 22, bgHandX: 48, bgHandY: -124, usePolarArm: 1, armAng: -1.92, armReach: 65, wristOff: -0.20 },
      { t: 0.48, ease: easeInCubic,  ...IDLE_KF, hipX: 14,  hipY: -92, torsoLean: 0.24,  headPitch: -0.12, fgFootX: -32, bgFootX: 36, bgHandX: 28, bgHandY: -116, usePolarArm: 1, armAng: -0.12, armReach: 69, wristOff: 0.04, smear: 0.9 },
      { t: 0.74, ease: easeOutCubic, ...IDLE_KF, hipX: 10,  hipY: -96, torsoLean: 0.14, usePolarArm: 1, armAng: 0.08, armReach: 60, wristOff: -0.35 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00 }
    ]
  },
  // SPECIAL: 2H Deep Pullback (blade forward +20 deg) -> Low Thrust -> Rising Unique Art!
  special: {
    dur: 0.80,
    frames: [
      { t: 0.00, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00, twoHand: 0 },
      { t: 0.24, ease: easeOutCubic, ...IDLE_KF, hipX: -14, hipY: -78, torsoLean: 0.32, headPitch: -0.20, fgFootX: -32, fgFootAng: 0.18, bgFootX: 26, usePolarArm: 1, armAng: 2.28, armReach: 62, wristOff: -1.94, twoHand: 1 },
      { t: 0.38, ease: easeInCubic,  ...IDLE_KF, hipX: 16,  hipY: -82, torsoLean: 0.34, headPitch: -0.22, fgFootX: -32, fgFootAng: 0.24, bgFootX: 38, usePolarArm: 1, armAng: 0.68, armReach: 69, wristOff: -0.34, twoHand: 1, hitbox: true },
      { t: 0.56, ease: easeInCubic,  ...IDLE_KF, hipX: 22,  hipY: -104, torsoLean: -0.14, headPitch: 0.06, fgFootX: -24, fgFootY: GROUND - 10, fgFootAng: 0.36, bgFootX: 36, bgFootY: GROUND - 5, usePolarArm: 1, armAng: -1.04, armReach: 69, wristOff: -0.16, twoHand: 1, smear: -1.55, hitbox: true },
      { t: 0.74, ease: easeOutCubic, ...IDLE_KF, hipX: 14,  hipY: -94, torsoLean: 0.14, headPitch: -0.10, usePolarArm: 1, armAng: -1.28, armReach: 64, wristOff: -0.20, twoHand: 0.75, smear: 0.18 },
      { t: 0.87, ease: easeInOutQuad, ...IDLE_KF, hipX: 6,  hipY: -98, torsoLean: 0.12, headPitch: -0.06, usePolarArm: 1, armAng: 0.32, armReach: 58, wristOff: -1.20, twoHand: 0.35 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF, usePolarArm: 1, armAng: 1.18, armReach: 58, wristOff: -2.00, twoHand: 0 }
    ]
  },
  // Shield (back hand) wound in against the chest, then punched out and up with a step; the sword stays where it is held at rest
  parry: {
    dur: 0.44,
    frames: [
      { t: 0.00, ...IDLE_KF },
      { t: 0.14, ease: easeOutCubic, ...IDLE_KF, hipX: -15, hipY: -87, torsoLean: 0.02, headPitch: -0.02, fgFootX: -42, bgFootX: 28, fgHandX: -4, fgHandY: -86, bgHandX: 36, bgHandY: -104, shieldAng: -0.34, shieldScaleX: 0.70 },
      { t: 0.34, ease: easeInCubic,  ...IDLE_KF, hipX: 16, hipY: -82, torsoLean: 0.34, headPitch: -0.20, fgFootX: -46, fgFootAng: 0.12, bgFootX: 58, fgHandX: 10, fgHandY: -86, bgHandX: 96, bgHandY: -140, shieldAng: 0.36, shieldScaleX: 0.98, hitbox: true },
      { t: 0.66, ease: easeOutCubic, ...IDLE_KF, hipX: 14, hipY: -83, torsoLean: 0.30, headPitch: -0.18, fgFootX: -46, fgFootAng: 0.10, bgFootX: 58, fgHandX: 12, fgHandY: -86, bgHandX: 90, bgHandY: -142, shieldAng: 0.44, shieldScaleX: 0.96 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF }
    ]
  },
  // Swing turned aside: thrown open, then slumped over the sword, swaying, wide open to punishment. `dur` is how long the stun lasts.
  parried: {
    dur: 1.9,
    frames: [
      { t: 0.00, ...IDLE_KF },
      { t: 0.07, ease: easeOutCubic, ...IDLE_KF, hipX: -20, hipY: -90, torsoLean: -0.42, headPitch: -0.34, fgFootX: -40, bgFootX: 18, fgHandX: -46, fgHandY: -150, swordAng: -2.30, bgHandX: 40, bgHandY: -146, shieldAng: -0.45 },
      { t: 0.22, ease: easeInOutQuad, ...IDLE_KF, hipX: -10, hipY: -74, torsoLean: 0.40, headPitch: 0.26, fgFootX: -40, bgFootX: 30, fgHandX: -4, fgHandY: -62, swordAng: 0.70, bgHandX: 34, bgHandY: -70, shieldAng: 0.40 },
      { t: 0.40, ease: easeInOutQuad, ...IDLE_KF, hipX: -16, hipY: -77, torsoLean: 0.26, headPitch: 0.14, fgFootX: -40, bgFootX: 30, fgHandX: -10, fgHandY: -64, swordAng: 0.78, bgHandX: 28, bgHandY: -74, shieldAng: 0.32 },
      { t: 0.60, ease: easeInOutQuad, ...IDLE_KF, hipX: -7, hipY: -73, torsoLean: 0.44, headPitch: 0.30, fgFootX: -40, bgFootX: 30, fgHandX: 0, fgHandY: -60, swordAng: 0.68, bgHandX: 36, bgHandY: -68, shieldAng: 0.42 },
      { t: 0.80, ease: easeInOutQuad, ...IDLE_KF, hipX: -14, hipY: -78, torsoLean: 0.28, headPitch: 0.12, fgFootX: -38, bgFootX: 30, fgHandX: -6, fgHandY: -68, swordAng: 0.60, bgHandX: 32, bgHandY: -78, shieldAng: 0.30 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF }
    ]
  },
  hurt_light: {
    dur: 0.34,
    frames: [
      { t: 0.00, ...IDLE_KF },
      { t: 0.24, ease: easeOutCubic, ...IDLE_KF, hipX: -11, hipY: -95, torsoLean: -0.22, headPitch: -0.26, bgFootY: GROUND - 3, fgHandX: 16, fgHandY: -100, swordAng: -0.20, bgHandX: 44, bgHandY: -130, shieldAng: -0.22 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF }
    ]
  },
  hurt_heavy: {
    dur: 0.68,
    frames: [
      { t: 0.00, ...IDLE_KF },
      { t: 0.24, ease: easeOutCubic, ...IDLE_KF, hipX: -22, hipY: -88, torsoLean: -0.48, headPitch: -0.40, fgFootX: -36, bgFootX: 12, bgFootY: GROUND - 10, fgHandX: -18, fgHandY: -92, swordAng: 0.75, bgHandX: 34, bgHandY: -142, shieldAng: -0.48 },
      { t: 0.56, ease: easeInOutQuad, ...IDLE_KF, hipX: -14, hipY: -88, torsoLean: -0.20, headPitch: -0.14, fgFootX: -30, fgHandX: 10, fgHandY: -96, swordAng: 0.15 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF }
    ]
  },
  heal: {
    dur: 0.92,
    frames: [
      { t: 0.00, ...IDLE_KF },
      { t: 0.28, ease: easeOutCubic, ...IDLE_KF, hipY: -99, torsoLean: -0.05, headPitch: -0.22, fgHandX: 14, fgHandY: -90, swordAng: 0.22, bgHandX: 32, bgHandY: -146, shieldAng: -0.42, shieldScaleX: 0.62 },
      { t: 0.72, ease: easeInOutQuad, ...IDLE_KF, hipY: -99, torsoLean: -0.08, headPitch: -0.26, fgHandX: 14, fgHandY: -90, swordAng: 0.26, bgHandX: 32, bgHandY: -148, shieldAng: -0.45, shieldScaleX: 0.62 },
      { t: 1.00, ease: easeInOutQuad, ...IDLE_KF }
    ]
  },
  death: {
    dur: 1.25,
    frames: [
      { t: 0.00, ...IDLE_KF, deadLevel: 0, puddleScale: 0 },
      { t: 0.16, ease: easeOutCubic, ...IDLE_KF, hipX: -14, hipY: -94, torsoLean: -0.34, headPitch: -0.30, fgFootX: -26, bgFootX: 16, fgHandX: -10, fgHandY: -92, swordAng: 0.45, bgHandX: 34, bgHandY: -130, shieldAng: -0.30, deadLevel: 0.4, puddleScale: 0 },
      { t: 0.42, ease: easeInOutQuad, ...IDLE_KF, hipX: -18, hipY: -54, torsoLean: -0.42, headPitch: -0.20, bodyRoll: -0.15, fgFootX: -32, bgFootX: 16, fgHandX: -14, fgHandY: -54, swordAng: 1.15, bgHandX: 24, bgHandY: -78, shieldAng: -0.45, deadLevel: 1.0, puddleScale: 0.18 },
      { t: 0.74, ease: easeInCubic, ...IDLE_KF, hipX: -26, hipY: -18, torsoLean: -1.48, headPitch: 0.05, fgFootX: 48, fgFootY: GROUND - 2, fgFootAng: -0.95, bgFootX: 56, bgFootY: GROUND, bgFootAng: -1.15, fgHandX: -36, fgHandY: -12, swordAng: 0.15, bgHandX: -22, bgHandY: -16, shieldAng: -1.35, deadLevel: 1.0, puddleScale: 0.65 },
      { t: 1.00, ease: easeOutCubic, ...IDLE_KF, hipX: -26, hipY: -15, torsoLean: -1.52, headPitch: 0.10, fgFootX: 50, fgFootY: GROUND + 2, fgFootAng: -1.05, bgFootX: 58, bgFootY: GROUND + 2, bgFootAng: -1.25, fgHandX: -34, fgHandY: -10, swordAng: 0.08, bgHandX: -18, bgHandY: -14, shieldAng: -1.45, deadLevel: 1.0, puddleScale: 1.0 }
    ]
  }
};

// Guard: a wide, sunk stance with the weight forward, the shield (back hand) driven up and out, the sword kept where it is held at rest.
function makeBlockPose(t) {
  const p = makeNeutralCombatPose(0), breath = Math.sin(t * 2.6), slam = Math.exp(-t * 11) * Math.cos(t * 16); // thrown up, overshoots, sets
  p.hipX = 2 + slam * 6; p.hipY = -82 + breath * 0.6; p.torsoLean = 0.27 + slam * 0.08 + breath * 0.007; p.headPitch = -0.15; p.twist = -0.35;
  p.fgFootX = -46; p.fgFootAng = 0.05; p.bgFootX = 44;
  p.bgHandX = 76 + slam * 8; p.bgHandY = -122 - slam * 5 + breath * 0.6; p.shieldAng = 0.05 - slam * 0.10; p.shieldScaleX = 0.96;
  p.fgHandX = 14; p.fgHandY = -84 + breath * 0.7; p.swordAng = -0.82;
  return p;
}
// Block and parry art: effects/guard.webp, frames guard_<row>_<column>. Rows: 0 ward rising, 1 ward held (loop), 2 blow caught, 3 parry burst.
const WARD_RISE = 0.20, WARD_HIT = 0.34, WARD_FADE = 0.18, PARRY_STEPS = [0.05, 0.15, 0.27, 0.45], parryBursts = [];
const wardHit = ch => { ch.wardHitAt = fxClock; };
const guardFrame = (row, col, alpha, size) => { const f = spriteParts[`guard_${row}_${col}`]; if (f && alpha > 0.01) { ctx.globalAlpha = Math.min(1, alpha); ctx.drawImage(f, -size / 2, -size / 2, size, size); } };
// The ward of ash in front of a raised shield. It rises, drifts while the guard is held, bursts when a blow lands and thins out when the shield drops.
function drawWard(ch) {
  if (ch.buffs && ch.buffs.invisible > 0) return;
  const up = ch.state === 'block', hitT = fxClock - (ch.wardHitAt ?? -9), hit = hitT >= 0 && hitT < WARD_HIT;
  if (up) ch.wardAt = fxClock;
  const gone = (fxClock - (ch.wardAt ?? -9)) / WARD_FADE; if (gone >= 1 || ch.state === 'death') return;
  const k = 1 - gone, S = 206 * (1 + gone * 0.12), t = up ? ch.stateTime : 9;
  ctx.save(); ctx.translate(ch.x + ch.facing * 70, ch.y - 108); ctx.scale(ch.facing, 1);
  if (hit) { const n = hitT / WARD_HIT * 4; guardFrame(2, Math.floor(n), k, S); if (n > 3) guardFrame(1, 0, k * (n - 3), S); }
  else if (t < WARD_RISE) guardFrame(0, Math.floor(t / WARD_RISE * 4), k, S);
  else { // each held frame melts into the next, so the loop has no steps in it
    const n = fxClock * 5, f = n % 1, sway = Math.sin(fxClock * 2.1); ctx.rotate(sway * 0.012); ctx.scale(1 + sway * 0.012, 1 - sway * 0.018);
    guardFrame(1, Math.floor(n) % 4, k, S); ctx.globalCompositeOperation = 'lighter'; guardFrame(1, Math.floor(n) % 4, k * 0.35 * (1 - f), S); ctx.globalCompositeOperation = 'source-over'; guardFrame(1, (Math.floor(n) + 1) % 4, k * f * 0.6, S);
  }
  ctx.restore();
}
// Every parry attempt: a swipe of ash thrown forward with the shield, breaking up into flecks. Tinted yellow (user's choice); the block ward stays silver.
const SWIPE_TINT = 'rgba(255,180,34,0.80)', swipeArt = {};
function swipeFrame(col, alpha, size) {
  const src = spriteParts[`guard_0_${col}`]; if (!src || alpha <= 0.01) return;
  let a = swipeArt[col];
  if (!a || a.src !== src) { // tinted once, then reused
    const c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = SWIPE_TINT; x.fillRect(0, 0, c.width, c.height); a = swipeArt[col] = { src, c };
  }
  ctx.globalAlpha = Math.min(1, alpha); ctx.drawImage(a.c, -size / 2, -size / 2, size, size);
}
function drawParrySwipe(ch) {
  const t = ch.stateTime - 0.05, u = t / 0.40; if (ch.state !== 'parry' || u <= 0 || u >= 1 || (ch.buffs && ch.buffs.invisible > 0) || parryBursts.some(b => b.who === ch)) return;
  const out = 1 - Math.pow(1 - u, 3), S = 150 + 75 * out, k = smoothstep(u / 0.14) * smoothstep((1 - u) / 0.62);
  ctx.save(); ctx.translate(ch.x + ch.facing * (34 + 52 * out), ch.y - 116 - 6 * out); ctx.scale(ch.facing, 1); ctx.rotate(0.30 - 0.42 * out); // follows the shield: out and up
  swipeFrame(1, k, S); ctx.globalCompositeOperation = 'lighter'; swipeFrame(1, k * 0.9, S);
  ctx.translate(-16 * (1 - u), 0); swipeFrame(1, k * 0.4 * (1 - u), S * 0.86); // trailing edge
  ctx.translate(26 * u, 0); swipeFrame(0, smoothstep(u / 0.3) * smoothstep((1 - u) / 0.4), S * (1 + 0.25 * u));
  ctx.restore();
}
function drawParryBursts() {
  for (let i = parryBursts.length - 1; i >= 0; i--) {
    const b = parryBursts[i], t = fxClock - b.at, n = PARRY_STEPS.findIndex(s => t < s); if (n < 0) { parryBursts.splice(i, 1); continue; }
    ctx.save(); ctx.translate(b.x, b.y); ctx.scale(b.facing, 1); ctx.globalCompositeOperation = 'lighter';
    guardFrame(3, n, n === 3 ? (0.45 - t) / 0.18 : 1, 250 + t * 90); ctx.restore();
  }
}
// Block and parry light for one figure. The plain white crescent below only stands in until the art has loaded
function drawGuardGlow(ch) {
  if (spriteParts.guard_3_3) { drawWard(ch); drawParrySwipe(ch); return; }
  const parry = ch.state === 'parry'; if ((!parry && ch.state !== 'block') || (ch.buffs && ch.buffs.invisible > 0)) return;
  const im = rigOf(ch).imp, t = ch.stateTime, hit = parry ? 0 : clamp(Math.abs(im.guard) / 12, 0, 1), R = 74 + hit * 10;
  const k = parry ? smoothstep((t - 0.06) / 0.08) * smoothstep((0.40 - t) / 0.16) : smoothstep(t / 0.12) * (0.62 + 0.06 * Math.sin(t * 4) + 0.38 * hit); if (k < 0.01) return;
  ctx.save(); ctx.translate(ch.x + ch.facing * (parry ? 56 : 36), ch.y - (parry ? 122 : 104)); ctx.scale(ch.facing, 1); ctx.globalCompositeOperation = 'lighter';
  const halo = ctx.createRadialGradient(58, 0, 0, 58, 0, 78); halo.addColorStop(0, `rgba(225,236,255,${0.30 * k})`); halo.addColorStop(1, 'rgba(225,236,255,0)'); ctx.fillStyle = halo; ctx.fillRect(-20, -78, 156, 156);
  const g = ctx.createRadialGradient(0, 0, R * 0.72, 0, 0, R); g.addColorStop(0, 'rgba(235,242,255,0)'); g.addColorStop(0.86, `rgba(240,246,255,${0.55 * k})`); g.addColorStop(0.95, `rgba(255,255,255,${0.95 * k})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, -0.92, 0.92); ctx.quadraticCurveTo(R * 0.98, 0, R * Math.cos(0.92), -R * Math.sin(0.92)); ctx.fill(); // a crescent, thin at both ends
  ctx.restore();
}
function makeCrouchPose(t) { return { ...CROUCH_KF, hipY: -66 + Math.sin(t * 2.0) }; }
function makeJumpPose(vy) {
  const rising = vy < 0, t = clamp(vy / 540, -1, 1);
  return {
    hipX: 0, hipY: -101, torsoLean: rising ? 0.18 : 0.08, headPitch: rising ? -0.10 : 0.08, bodyRoll: 0,
    fgFootX: lerp(-24, -16, (t + 1) * 0.5), fgFootY: lerp(-42, -16, (t + 1) * 0.5), fgFootAng: lerp(0.44, 0.16, (t + 1) * 0.5),
    bgFootX: lerp(28, 18, (t + 1) * 0.5), bgFootY: lerp(-56, -14, (t + 1) * 0.5), bgFootAng: lerp(0.30, 0.08, (t + 1) * 0.5),
    fgHandX: 24, fgHandY: -106 - t * 14, swordAng: -0.48 - t * 0.22,
    bgHandX: 50, bgHandY: -124 - t * 12, shieldAng: 0.08, shieldScaleX: 0.82,
    usePolarArm: 0, armAng: 1.18, armReach: 58, wristOff: -2.00,
    twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
  };
}
function makeRollPose(u, weight) {
  const uncurlStart = weight === 'heavy' ? 0.70 : 0.76;
  if (u < 0.16) {
    return blendPose(makeNeutralCombatPose(0), {
      hipX: 8, hipY: -62, torsoLean: 0.72, headPitch: 0.35, bodyRoll: 0.35,
      fgFootX: -22, fgFootY: GROUND, fgFootAng: 0.35, bgFootX: 20, bgFootY: GROUND, bgFootAng: 0.15,
      fgHandX: 18, fgHandY: -68, swordAng: 0.8, bgHandX: 40, bgHandY: -80, shieldAng: 0.25, shieldScaleX: 0.80,
      usePolarArm: 0, armAng: 1.0, armReach: 62, wristOff: -0.2,
      twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
    }, u / 0.16);
  } else if (u < uncurlStart) {
    const k = (u - 0.16) / (uncurlStart - 0.16), groundH = weight === 'heavy' ? -42 : -46;
    return {
      hipX: 0, hipY: groundH, torsoLean: 0.55, headPitch: 0.45, bodyRoll: lerp(0.35, Math.PI * 2 - 0.25, easeInOutQuad(k)),
      fgFootX: -14, fgFootY: groundH + 32, fgFootAng: 0.5, bgFootX: 10, bgFootY: groundH + 30, bgFootAng: 0.4,
      fgHandX: 14, fgHandY: groundH - 10, swordAng: 1.2, bgHandX: 30, bgHandY: groundH - 14, shieldAng: 0.2, shieldScaleX: 0.80,
      usePolarArm: 0, armAng: 1.0, armReach: 55, wristOff: 0.2,
      twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
    };
  }
  const k = (u - uncurlStart) / (1 - uncurlStart);
  return blendPose({
    hipX: 4, hipY: weight === 'heavy' ? -62 : -74, torsoLean: 0.38, headPitch: -0.20, bodyRoll: 0,
    fgFootX: -24, fgFootY: GROUND, fgFootAng: 0.18, bgFootX: 26, bgFootY: GROUND, bgFootAng: 0,
    fgHandX: 20, fgHandY: -78, swordAng: -0.35, bgHandX: 48, bgHandY: -98, shieldAng: 0.10, shieldScaleX: 0.82,
    usePolarArm: 0, armAng: 0.9, armReach: 62, wristOff: -1.25,
    twoHand: 0, smear: 0, hitbox: false, deadLevel: 0, puddleScale: 0
  }, makeNeutralCombatPose(0), k);
}

// =========================================================================
// 2B. SWORD MOTION SYSTEM
//   flow curves  -> joints pass THROUGH keys instead of stopping on each one
//   kinetic chain -> hips lead, chest follows, arm follows, blade arrives last
//   inertial blend -> every state change carries momentum, nothing pops
//   blade sampling -> trails, motion blur and hit contact use the blade's real path
// =========================================================================
const BLADE_TIP = 118, BLADE_BASE = 22;
const CHAIN_LEAD = { // seconds each body group runs ahead (+) or behind (-) of the arm
  hipX: 0.020, hipY: 0.016, fgFootX: 0.020, fgFootY: 0.020, fgFootAng: 0.020, bgFootX: 0.020, bgFootY: 0.020, bgFootAng: 0.020,
  twist: 0.014, torsoLean: 0.008, headPitch: -0.012, swordAng: -0.007, bgHandX: -0.010, bgHandY: -0.010, shieldAng: -0.016
};
const SWING_STATES = new Set(['light1', 'light2', 'light3', 'heavy', 'crouch_light', 'crouch_heavy', 'jump_light', 'jump_heavy', 'sprint_attack', 'sprint_heavy', 'q_thrust', 'fury_combo', 'q_cleave', 'q_throw', 'q_cast', 'special']);

// ---- Attack choreography. `sword` is the blade's angle in the world: 0 = forward, -PI/2 = up, -PI = behind, +PI/2 = down.
// arc() swings the hand around the shoulder; line() drives it straight (thrusts).
const arc = (t, base, arm, reach, sword, o = {}) => ({ t, ...base, ...o, usePolarArm: 1, armAng: arm, armReach: reach, wristOff: sword - arm });
const line = (t, base, hx, hy, sword, o = {}) => ({ t, ...base, ...o, usePolarArm: 0, fgHandX: hx, fgHandY: hy, swordAng: sword });
const FWD = { fgFootX: 60, bgFootX: -44 }; // stance while the lunge is planted

Object.assign(ANIMS, {
  // LIGHT COMBO: shoulder cut, rising cut, lunge. The lead leg never changes: advance, gather, lunge.
  // The hand travels and the blade trails it; `tilt` flattens the swing plane (1 = upright, 0.3 = nearly horizontal),
  // so a level cut sweeps through depth and foreshortens instead of windmilling on screen.
  // `steps` are real footfalls: a planted boot stays nailed to the ground until its next step.
  // Hit 1: from the shoulder, arm at full stretch through the target, stopping low with the point still in front.
  light1: { dur: 0.54, sweep: 0.12, contact: 0.42, chain: 0.60, step: 0.38, edge: 1, feet0: { fg: -28, bg: 30 },
    steps: [{ f: 'bg', a: 0.12, b: 0.38, to: 54, lift: 9 }], frames: [
    arc(0.00, IDLE_KF, 1.18, 58, -0.82),
    arc(0.20, IDLE_KF, -2.02, 60, -2.70, { hipX: -10, hipY: -95, torsoLean: -0.10, twist: -1, headPitch: 0.07, bgHandX: 54, bgHandY: -124, shieldAng: 0.04 }),
    arc(0.29, IDLE_KF, -2.06, 60, -2.98, { hipX: -2, hipY: -93, torsoLean: -0.03, twist: -0.9, headPitch: 0.03, bgHandX: 52, bgHandY: -122, shieldAng: 0.03 }),
    arc(0.42, IDLE_KF, -0.34, 69, -0.52, { hipX: 20, hipY: -86, torsoLean: 0.24, twist: 0.7, headPitch: -0.14, bgHandX: 26, bgHandY: -112, shieldAng: -0.16, shieldScaleX: 0.76, hitbox: true }),
    arc(0.54, IDLE_KF, 0.58, 68, 0.50, { hipX: 25, hipY: -82, torsoLean: 0.33, twist: 1, headPitch: -0.20, bgHandX: 16, bgHandY: -108, shieldAng: -0.26, shieldScaleX: 0.72, hitbox: true }),
    arc(0.70, IDLE_KF, 0.66, 66, 0.58, { hipX: 24, hipY: -83, torsoLean: 0.31, twist: 0.95, headPitch: -0.19, bgHandX: 20, bgHandY: -109, shieldAng: -0.22, shieldScaleX: 0.73 }),
    arc(1.00, IDLE_KF, 1.00, 60, -0.15, { hipX: 11, hipY: -92, torsoLean: 0.19, twist: 0.3, headPitch: -0.10, bgHandX: 42, bgHandY: -118 })
  ],
  // The PLAYERS' sword arm, after the poses the user placed by hand in Select Piece: wound far back over the shoulder, the blade trails the hand, drawn in and level at the end, then up into guard.
  // [time, arm, reach, blade], joined by easeThrough(). `cut`: until when it hurts. Bandits and bosses keep the arm of the frames above, and with it their timing
  hand: { cut: [0.29, 0.62], keys: [
    [0.00, 1.18, 58.0, -0.82], [0.08, 0.08, 58.7, -1.77], [0.16, -1.68, 59.7, -3.26], [0.24, -2.05, 60.1, -3.66], [0.31, -1.96, 60.6, -3.56], [0.37, -1.09, 66.1, -2.57], [0.43, -0.22, 69.0, -1.41],
    [0.50, 0.38, 68.4, -0.73], [0.57, 0.94, 67.9, -0.29], [0.64, 1.28, 69.2, -0.17], [0.72, 1.21, 65.3, -0.53], [0.82, 0.97, 64.4, -0.98], [1.00, 0.98, 61.0, -1.10]
  ] } },
  // Hit 2: off-hand joins the hilt as the blade drops past the near hip, then hips and shoulder rip it up across the body on a long arm.
  light2: { dur: 0.60, contact: 0.43, chain: 0.62, step: 0.40, edge: 1, feet0: { fg: -28, bg: 54 },
    steps: [{ f: 'fg', a: 0.02, b: 0.22, to: -24, lift: 6 }, { f: 'bg', a: 0.24, b: 0.40, to: 58, lift: 7 }], frames: [
    arc(0.00, IDLE_KF, 0.66, 66, 0.58, { hipX: 24, hipY: -83, torsoLean: 0.31, twist: 0.95, headPitch: -0.19, bgHandX: 20, bgHandY: -109, shieldAng: -0.22, shieldScaleX: 0.73 }),
    arc(0.21, IDLE_KF, 1.86, 60, 2.30, { twoHand: 1, hipX: 3, hipY: -84, torsoLean: 0.26, twist: -0.9, headPitch: -0.15, bgHandX: 52, bgHandY: -116, shieldAng: 0.05 }),
    arc(0.30, IDLE_KF, 1.90, 60, 2.52, { twoHand: 1, hipX: 9, hipY: -83, torsoLean: 0.27, twist: -0.8, headPitch: -0.16, bgHandX: 52, bgHandY: -115, shieldAng: 0.04 }),
    arc(0.43, IDLE_KF, 0.36, 69, 0.42, { twoHand: 1, hipX: 25, hipY: -85, torsoLean: 0.20, twist: 0.6, headPitch: -0.12, bgHandX: 30, bgHandY: -111, shieldAng: -0.14, shieldScaleX: 0.76, hitbox: true }),
    arc(0.56, IDLE_KF, -0.66, 68, -0.86, { twoHand: 1, hipX: 26, hipY: -90, torsoLean: 0.04, twist: 1, headPitch: -0.02, bgHandX: 20, bgHandY: -114, shieldAng: -0.24, shieldScaleX: 0.73, hitbox: true }),
    arc(0.72, IDLE_KF, -0.76, 66, -1.02, { twoHand: 1, hipX: 24, hipY: -91, torsoLean: 0.03, twist: 0.9, headPitch: -0.01, bgHandX: 24, bgHandY: -115, shieldAng: -0.20, shieldScaleX: 0.74 }),
    arc(1.00, IDLE_KF, 0.40, 58, -0.95, { twoHand: 0.3, hipX: 10, hipY: -95, torsoLean: 0.10, twist: 0.2, headPitch: -0.05, bgHandX: 44, bgHandY: -121 })
  ],
  // Players (see light1): drawn back level to the hip, then ripped up and laid back over the head. The shield stays up in front until the blade rises, only then that hand takes the grip (`grip`):
  // going there any sooner it hangs over the crossguard (the user noticed). `far` turns the far upper arm up to its forearm (user's choice), `dip` takes the shield hand lower past its own shoulder, or the elbow whips up behind the neck
  hand: { cut: [0.33, 0.57], grip: [[0, 0], [0.33, 0], [0.47, 1], [0.74, 1], [1, 0.3]], far: [[0, 0], [0.38, 0], [0.49, -0.35], [0.82, -0.34], [0.94, 0], [1, 0]], dip: [[0, 0], [0.08, 19], [0.20, 0], [1, 0]], keys: [
    [0.00, 0.66, 66.0, -0.96], [0.08, 0.98, 65.5, -0.71], [0.16, 1.64, 64.7, 0.02], [0.24, 1.81, 62.0, 0.20], [0.31, 1.70, 60.5, 0.10], [0.37, 1.15, 67.8, -0.49], [0.43, 0.36, 69.6, -1.21], [0.49, -0.24, 68.8, -1.97],
    [0.56, -0.66, 68.0, -2.38], [0.64, -0.73, 67.1, -2.47], [0.72, -0.76, 66.0, -2.50], [0.82, -0.43, 62.8, -2.42], [0.91, 0.12, 59.5, -1.83], [1.00, 0.40, 58.0, -1.66]
  ],
  // Single frames the user placed in Select Piece, laid over the curves by placeHand(), each for its own 1/60 s: [seconds, hand dx, dy, forearm's turn, blade's turn]
  placed: [[13 / 60, -1.46, 3.64, 0, 0.111], [14 / 60, -3.11, 1.49, 0.3206, 0], [15 / 60, -0.10, -0.06, 0.1411, 0]] } },
  light3: { dur: 0.60, contact: 0.42, step: 0.40, edge: 1, feet0: { fg: -24, bg: 58 },
    steps: [{ f: 'fg', a: 0.00, b: 0.18, to: -20, lift: 6 }, { f: 'bg', a: 0.20, b: 0.40, to: 76, lift: 9 }], frames: [
    line(0.00, IDLE_KF, 80, -178, -1.02, { twoHand: 1, hipX: 24, hipY: -91, torsoLean: 0.03, twist: 0.9, headPitch: -0.01, bgHandX: 24, bgHandY: -115, tilt: 1 }),
    line(0.20, IDLE_KF, -16, -114, 0.06, { hipX: 0, hipY: -87, torsoLean: 0.12, twist: -1, headPitch: -0.08, bgHandX: 56, bgHandY: -120, shieldAng: 0.08, tilt: 0.9 }),
    line(0.29, IDLE_KF, -18, -114, -0.02, { hipX: 7, hipY: -86, torsoLean: 0.15, twist: -1, headPitch: -0.10, bgHandX: 56, bgHandY: -119, shieldAng: 0.08, tilt: 1 }),
    line(0.42, IDLE_KF, 88, -120, 0.0, { hipX: 28, hipY: -80, torsoLean: 0.31, twist: 0.8, headPitch: -0.20, bgHandX: 22, bgHandY: -110, shieldAng: -0.22, shieldScaleX: 0.72, tilt: 1, hitbox: true }),
    line(0.51, IDLE_KF, 104, -118, 0.02, { hipX: 35, hipY: -77, torsoLean: 0.37, twist: 1, headPitch: -0.25, bgHandX: 14, bgHandY: -107, shieldAng: -0.28, shieldScaleX: 0.70, tilt: 1, hitbox: true }),
    line(0.68, IDLE_KF, 99, -116, 0.05, { hipX: 33, hipY: -78, torsoLean: 0.35, twist: 0.95, headPitch: -0.24, bgHandX: 18, bgHandY: -108, shieldAng: -0.25, shieldScaleX: 0.71, tilt: 1 }),
    line(1.00, IDLE_KF, 38, -104, -0.48, { hipX: 12, hipY: -91, torsoLean: 0.18, twist: 0.1, headPitch: -0.10, bgHandX: 46, bgHandY: -118, tilt: 1 })
  ],
  // Players (see light1): from over the head the blade comes round over the top and lies level at the hip, goes straight in from there, low, and is then lifted into guard
  hand: { cut: [0.30, 0.54], far: [[0, -0.35], [0.06, -0.35], [0.17, 0], [1, 0]], keys: [
    [0.00, -0.56, 69.5, -2.23], [0.08, -0.40, 53.0, -2.52], [0.16, 1.02, 45.5, -1.90], [0.23, 1.58, 49.5, -0.20], [0.30, 1.40, 60.0, -0.01], [0.37, 0.87, 69.0, -0.01], [0.45, 0.65, 69.6, 0.00],
    [0.54, 0.67, 69.6, 0.00], [0.64, 0.74, 69.5, -0.02], [0.72, 0.72, 68.0, -0.55], [0.80, 0.72, 61.0, -1.40], [0.90, 0.67, 54.0, -1.50], [1.00, 0.80, 50.8, -1.42]
  ] } },
  // HEAVY: gather, heave it over the shoulder, hang for a beat, bury it in the floor, wrench it free
  heavy: { dur: 0.94, sweep: 0.12, contact: 0.51, step: 0.50, ground: 0.595, frames: [
    arc(0.00, IDLE_KF, 1.18, 58, -0.82, { twoHand: 0 }),
    arc(0.14, IDLE_KF, 0.55, 46, -1.15, { hipX: 2, hipY: -91, torsoLean: 0.17, twist: 0.2, twoHand: 0.9 }),
    arc(0.33, IDLE_KF, -2.12, 58, -3.65, { hipX: -19, hipY: -97, torsoLean: -0.32, twist: -1, headPitch: 0.20, fgFootX: -36, bgFootX: 16, bgFootY: GROUND - 10, bgFootAng: -0.18, twoHand: 1 }),
    arc(0.42, IDLE_KF, -2.26, 60, -3.98, { hipX: -15, hipY: -100, torsoLean: -0.35, twist: -1, headPitch: 0.22, fgFootX: -36, bgFootX: 28, bgFootY: GROUND - 17, bgFootAng: -0.22, twoHand: 1 }),
    arc(0.51, IDLE_KF, -0.42, 69, -0.62, { hipX: 16, hipY: -87, torsoLean: 0.26, twist: 0.5, headPitch: -0.16, fgFootX: -38, fgFootY: GROUND - 3, fgFootAng: 0.30, bgFootX: 52, twoHand: 1, hitbox: true }),
    arc(0.575, IDLE_KF, 0.76, 69, 0.60, { hard: 1, hipX: 28, hipY: -70, torsoLean: 0.58, twist: 1, headPitch: -0.36, fgFootX: -42, fgFootY: GROUND - 6, fgFootAng: 0.50, bgFootX: 54, twoHand: 1, hitbox: true }),
    arc(0.63, IDLE_KF, 0.66, 67, 0.44, { hipX: 26, hipY: -73, torsoLean: 0.53, twist: 0.95, headPitch: -0.30, fgFootX: -42, fgFootY: GROUND - 5, fgFootAng: 0.44, bgFootX: 54, twoHand: 1 }),
    arc(0.78, IDLE_KF, 0.74, 66, 0.56, { hipX: 26, hipY: -72, torsoLean: 0.52, twist: 0.9, headPitch: -0.30, fgFootX: -40, fgFootY: GROUND - 3, fgFootAng: 0.34, bgFootX: 54, twoHand: 1 }),
    arc(1.00, IDLE_KF, 0.92, 54, -0.40, { hipX: 9, hipY: -89, torsoLean: 0.22, twist: 0.2, headPitch: -0.12, bgFootX: 42, twoHand: 0.35 })
  ],
  // The sword arm (see light1), for EVERY grounded overhead smash, on any weapon, for enemies and bosses too (`all`, user's rule): the blade trails the hands over the top, comes down level as he drops on one knee (`sink`, head up: `nod`), rests there a beat, then is lifted into guard while he rises.
  // Moves copied from this one take the arm along; those with times of their own, or one hand, get it through heavyArm(). Not the jumping ones (user's rule)
  hand: { all: true, cut: [0.42, 0.60], far: [[0, 0], [0.43, 0], [0.49, -0.34], [0.53, -0.33], [0.60, 0], [1, 0]],
    sink: [[0, 0], [0.55, 0], [0.61, 26], [0.78, 0], [1, 0]], push: [[0, 0], [0.55, 0], [0.60, 4], [0.68, 0], [1, 0]], nod: [[0, 0], [0.54, 0], [0.61, 0.40], [0.70, 0], [1, 0]], keys: [
    [0.00, 1.18, 58.0, -0.82], [0.07, 0.97, 51.9, -0.93], [0.14, 0.55, 46.0, -1.15], [0.22, -0.58, 50.1, -2.08], [0.30, -1.93, 56.4, -3.40], [0.36, -2.16, 58.9, -3.79], [0.42, -2.27, 59.9, -3.93], [0.48, -1.17, 66.8, -2.48],
    [0.535, 0.02, 69.2, -1.10], [0.59, 1.21, 69.4, 0.03], [0.64, 1.25, 69.6, 0.08], [0.69, 1.26, 67.8, 0.10], [0.75, 0.77, 66.3, -0.75], [0.82, 0.78, 64.7, -0.89], [0.90, 0.85, 58.9, -1.06], [1.00, 0.92, 54.0, -1.10]
  ] } },
  // CROUCH LIGHT: low guard-breaking thrust
  crouch_light: { dur: 0.48, contact: 0.42, frames: [
    { t: 0.00, ...CROUCH_KF },
    line(0.24, CROUCH_KF, -28, -84, -0.10, { hipX: -14, hipY: -63, torsoLean: 0.20, twist: -1, headPitch: -0.12, bgHandX: 50, bgHandY: -90, shieldAng: 0.04 }),
    line(0.42, CROUCH_KF, 86, -86, 0.0, { hipX: 22, hipY: -60, torsoLean: 0.44, twist: 0.8, headPitch: -0.30, fgFootX: -36, fgFootAng: 0.36, bgFootX: 42, bgHandX: 18, bgHandY: -80, shieldAng: -0.26, shieldScaleX: 0.70, hitbox: true }),
    line(0.54, CROUCH_KF, 100, -85, 0.02, { hipX: 28, hipY: -58, torsoLean: 0.50, twist: 1, headPitch: -0.34, fgFootX: -38, fgFootAng: 0.46, bgFootX: 44, bgHandX: 12, bgHandY: -78, shieldAng: -0.32, shieldScaleX: 0.68, hitbox: true }),
    line(0.70, CROUCH_KF, 92, -84, 0.02, { hipX: 24, hipY: -59, torsoLean: 0.47, twist: 0.9, headPitch: -0.32, fgFootX: -38, fgFootAng: 0.42, bgFootX: 44, bgHandX: 16, bgHandY: -79, shieldAng: -0.28, shieldScaleX: 0.70 }),
    line(1.00, CROUCH_KF, 44, -76, -0.80, { hipX: 8, hipY: -64, torsoLean: 0.36, twist: 0.2, bgFootX: 36 })
  ] },
  // CROUCH HEAVY: step in, sink, then the legs throw a two-handed rising cut
  crouch_heavy: { dur: 0.92, contact: 0.45, step: 0.28, frames: [
    arc(0.00, IDLE_KF, 1.18, 58, -0.82, { twoHand: 0 }),
    arc(0.18, IDLE_KF, 1.90, 58, 2.45, { hipX: 0, hipY: -84, torsoLean: 0.32, twist: -1, headPitch: 0.04, fgFootX: 26, fgFootY: GROUND - 14, fgFootAng: 0.10, bgFootX: -34, twoHand: 1 }),
    arc(0.30, IDLE_KF, 2.08, 60, 2.98, { hipX: 14, hipY: -70, torsoLean: 0.50, twist: -1, headPitch: -0.10, fgFootX: 64, bgFootX: -46, bgFootY: GROUND - 3, bgFootAng: 0.34, twoHand: 1 }),
    arc(0.42, IDLE_KF, 0.40, 69, 0.55, { hipX: 28, hipY: -82, torsoLean: 0.24, twist: 0.3, headPitch: -0.12, fgFootX: 64, bgFootX: -46, bgFootY: GROUND - 3, bgFootAng: 0.34, twoHand: 1, hitbox: true }),
    arc(0.53, IDLE_KF, -1.18, 69, -1.30, { hipX: 28, hipY: -100, torsoLean: -0.16, twist: 0.9, headPitch: 0.04, fgFootX: 60, bgFootX: -42, bgFootY: GROUND - 7, bgFootAng: 0.44, twoHand: 1, hitbox: true }),
    arc(0.65, IDLE_KF, -1.88, 65, -2.62, { hipX: 23, hipY: -103, torsoLean: -0.29, twist: 1, headPitch: 0.14, fgFootX: 56, bgFootX: -40, bgFootY: GROUND - 6, bgFootAng: 0.38, twoHand: 1, hitbox: true }),
    arc(0.78, IDLE_KF, -1.92, 63, -2.74, { hipX: 19, hipY: -101, torsoLean: -0.25, twist: 0.85, headPitch: 0.12, fgFootX: 54, bgFootX: -38, bgFootAng: 0.10, twoHand: 1 }),
    arc(1.00, IDLE_KF, -0.20, 56, -1.45, { hipX: 9, hipY: -97, torsoLean: 0.02, twist: 0.2, fgFootX: 40, bgFootX: -24, twoHand: 0.35 })
  ] },
  jump_light: { dur: 0.48, sweep: 0.12, contact: 0.42, frames: [
    arc(0.00, JUMP_KF, 1.18, 58, -0.82),
    arc(0.22, JUMP_KF, -2.18, 58, -3.60, { hipX: -10, torsoLean: -0.16, twist: -1, headPitch: 0.10, fgFootX: -30, fgFootY: -44, fgFootAng: 0.5, bgFootX: 26, bgFootY: -54, bgHandX: 52, bgHandY: -126 }),
    arc(0.42, JUMP_KF, -0.08, 69, -0.26, { hipX: 14, torsoLean: 0.26, twist: 0.5, headPitch: -0.14, fgFootX: -26, fgFootY: -32, fgFootAng: 0.4, bgFootX: 26, bgFootY: -42, bgHandX: 24, bgHandY: -116, shieldAng: -0.22, hitbox: true }),
    arc(0.60, JUMP_KF, 1.36, 62, 1.70, { hipX: 18, torsoLean: 0.42, twist: 1, headPitch: -0.24, fgFootX: -34, fgFootY: -28, fgFootAng: 0.5, bgFootX: 22, bgFootY: -44, bgHandX: 10, bgHandY: -110, shieldAng: -0.32, hitbox: true }),
    arc(0.78, JUMP_KF, 1.40, 60, 1.74, { hipX: 15, torsoLean: 0.34, twist: 0.8, headPitch: -0.18, hitbox: true, bgHandX: 24, bgHandY: -114 }),
    arc(1.00, JUMP_KF, 1.24, 57, 0.10, { hipX: 6, torsoLean: 0.20, twist: 0.2 })
  ] },
  jump_heavy: { dur: 0.92, sweep: 0.12, contact: 0.44, frames: [
    arc(0.00, JUMP_KF, -1.70, 58, -3.00, { hipX: -6, hipY: -106, torsoLean: -0.20, twist: -0.6, headPitch: 0.14, fgFootX: -24, fgFootY: -46, bgFootX: 22, bgFootY: -56, twoHand: 1 }),
    arc(0.24, JUMP_KF, -2.26, 60, -3.98, { hipX: -14, hipY: -110, torsoLean: -0.38, twist: -1, headPitch: 0.24, fgFootX: -34, fgFootY: -56, fgFootAng: 0.6, bgFootX: 18, bgFootY: -66, twoHand: 1 }),
    arc(0.40, JUMP_KF, -1.10, 66, -1.70, { hipX: 8, hipY: -98, torsoLean: 0.08, twist: 0, headPitch: -0.04, fgFootX: -32, fgFootY: -28, bgFootX: 32, bgFootY: -26, twoHand: 1, hitbox: true }),
    arc(0.50, CROUCH_KF, 0.76, 69, 0.58, { hard: 1, hipX: 28, hipY: -52, torsoLean: 0.62, twist: 1, headPitch: -0.38, fgFootX: -40, fgFootAng: 0.46, bgFootX: 46, twoHand: 1, hitbox: true }),
    arc(0.57, CROUCH_KF, 0.62, 67, 0.38, { hipX: 26, hipY: -57, torsoLean: 0.55, twist: 0.95, headPitch: -0.32, fgFootX: -40, fgFootAng: 0.42, bgFootX: 46, twoHand: 1, hitbox: true }),
    arc(0.76, CROUCH_KF, 0.70, 66, 0.50, { hipX: 24, hipY: -57, torsoLean: 0.54, twist: 0.9, headPitch: -0.32, fgFootX: -38, fgFootAng: 0.36, bgFootX: 46, twoHand: 1 }),
    arc(1.00, IDLE_KF, 0.95, 54, -0.40, { hipX: 9, hipY: -86, torsoLean: 0.24, twist: 0.2, headPitch: -0.12, bgFootX: 40, twoHand: 0.35 })
  ] },
  sprint_attack: { dur: 0.60, contact: 0.40, step: 0.40, frames: [
    line(0.00, IDLE_KF, -20, -94, 0.36, { hipX: 4, hipY: -94, torsoLean: 0.38, twist: -0.4, headPitch: -0.14, bgHandX: 54, bgHandY: -114 }),
    line(0.22, IDLE_KF, -40, -116, 0.02, { hipX: -10, hipY: -90, torsoLean: 0.16, twist: -1, headPitch: -0.08, fgFootX: -30, bgFootX: 24, bgFootY: GROUND - 18, bgFootAng: -0.20, bgHandX: 56, bgHandY: -118, shieldAng: 0.08 }),
    line(0.40, IDLE_KF, 92, -112, 0.02, { hipX: 28, hipY: -84, torsoLean: 0.42, twist: 0.8, headPitch: -0.28, fgFootX: -42, fgFootY: GROUND - 4, fgFootAng: 0.44, bgFootX: 56, bgHandX: 14, bgHandY: -108, shieldAng: -0.28, shieldScaleX: 0.70, hitbox: true }),
    line(0.52, IDLE_KF, 110, -110, 0.03, { hipX: 38, hipY: -78, torsoLean: 0.50, twist: 1, headPitch: -0.33, fgFootX: -42, fgFootY: GROUND - 8, fgFootAng: 0.58, bgFootX: 60, bgHandX: 6, bgHandY: -104, shieldAng: -0.34, shieldScaleX: 0.68, hitbox: true }),
    line(0.70, IDLE_KF, 102, -108, 0.08, { hipX: 35, hipY: -78, torsoLean: 0.46, twist: 0.9, headPitch: -0.30, fgFootX: -38, fgFootY: GROUND - 6, fgFootAng: 0.46, bgFootX: 60, bgHandX: 12, bgHandY: -106, shieldAng: -0.28, shieldScaleX: 0.70 }),
    line(1.00, IDLE_KF, 40, -104, -0.45, { hipX: 14, hipY: -90, torsoLean: 0.24, twist: 0.2, bgFootX: 46, bgHandX: 40, bgHandY: -116 })
  ] },
  sprint_heavy: { dur: 0.92, sweep: 0.12, contact: 0.50, step: 0.48, ground: 0.585, frames: [
    arc(0.00, IDLE_KF, 1.75, 62, 0.50, { hipX: 4, hipY: -95, torsoLean: 0.36, twist: -0.3, headPitch: -0.12, twoHand: 0.4 }),
    arc(0.18, IDLE_KF, 0.10, 54, -1.45, { hipX: -2, hipY: -98, torsoLean: 0.06, twist: -0.4, fgFootX: -10, fgFootY: GROUND - 16, bgFootX: 6, twoHand: 1 }),
    arc(0.34, IDLE_KF, -2.16, 60, -3.80, { hipX: -20, hipY: -97, torsoLean: -0.28, twist: -1, headPitch: 0.18, fgFootX: -30, bgFootX: 14, bgFootY: GROUND - 16, bgFootAng: -0.18, twoHand: 1 }),
    arc(0.41, IDLE_KF, -2.28, 60, -4.02, { hipX: -14, hipY: -100, torsoLean: -0.30, twist: -1, headPitch: 0.20, fgFootX: -36, bgFootX: 30, bgFootY: GROUND - 20, bgFootAng: -0.22, twoHand: 1 }),
    arc(0.50, IDLE_KF, -0.42, 69, -0.62, { hipX: 20, hipY: -88, torsoLean: 0.30, twist: 0.5, headPitch: -0.18, fgFootX: -42, fgFootY: GROUND - 5, fgFootAng: 0.40, bgFootX: 56, twoHand: 1, hitbox: true }),
    arc(0.57, IDLE_KF, 0.78, 69, 0.60, { hard: 1, hipX: 34, hipY: -69, torsoLean: 0.62, twist: 1, headPitch: -0.38, fgFootX: -44, fgFootY: GROUND - 8, fgFootAng: 0.58, bgFootX: 58, twoHand: 1, hitbox: true }),
    arc(0.63, IDLE_KF, 0.66, 67, 0.42, { hipX: 31, hipY: -72, torsoLean: 0.56, twist: 0.95, headPitch: -0.33, fgFootX: -44, fgFootY: GROUND - 6, fgFootAng: 0.50, bgFootX: 58, twoHand: 1 }),
    arc(0.79, IDLE_KF, 0.74, 66, 0.55, { hipX: 30, hipY: -72, torsoLean: 0.55, twist: 0.9, headPitch: -0.33, fgFootX: -42, fgFootY: GROUND - 4, fgFootAng: 0.40, bgFootX: 58, twoHand: 1 }),
    arc(1.00, IDLE_KF, 0.95, 54, -0.40, { hipX: 10, hipY: -89, torsoLean: 0.24, twist: 0.2, bgFootX: 44, twoHand: 0.35 })
  ] }
});
// The unique (Q) arts keep their own choreography and just run on the new curves.
ANIMS.q_thrust.contact = 0.40; ANIMS.special.contact = 0.38;
// Another move's arm at times of its own. at: [[time there, time here], ...]; what lies before the first one is left out
function retimed(at) {
  const from = at[0][0], time = x => { let i = 0; while (i < at.length - 2 && x > at[i + 1][0]) i++; const [a, b] = at[i], [c, d] = at[i + 1]; return b + (d - b) * (x - a) / (c - a); };
  return { time, ease: l => { const q = l.filter(z => z[0] > from), was = l.filter(z => z[0] <= from).pop(); return [[0, was[1]], ...q.map(([t, v]) => [time(t), v])]; }, keys: l => l.filter(z => z[0] >= from).map(([t, ...v]) => [time(t), ...v]) };
}
// The Heavy's arm for an overhead smash that runs by times of its own. at: [[time in the Heavy, time in this move], ...], lead: first keys of its own instead, one: one hand, the other stays as the frames have it
function heavyArm(at, { lead = [], one = false } = {}) {
  const H = ANIMS.heavy.hand, { time, ease, keys } = retimed(at);
  return { all: true, cut: H.cut.map(time), ...(one ? {} : { far: ease(H.far) }), sink: ease(H.sink), push: ease(H.push), nod: ease(H.nod), keys: [...lead, ...keys(H.keys)] };
}
// Light 2's arm for EVERY uppercut, on any weapon, for enemies and bosses too (user's rule): drawn back level to the hip, ripped up, laid back over the head. The weapon stays upright in the fist, never in a reverse grip.
// at, lead: as above. tail: last keys of its own, in place of Light 2's from there on. hold: 'shield' the shield hand takes the grip as the blade rises, 'both' two hands throughout, 'one' the shield hand stays as the frames have it.
// out: how much longer the point stays out in front on its way up. near: the weapon stays in front of him all the way, as on the shoulder he carries it on, and never changes sides
function riseArm(at, { lead = [], tail = [], hold = 'both', dip = ANIMS.light2.hand.dip, out = 0, near = false } = {}) {
  const H = ANIMS.light2.hand, { time, ease, keys } = retimed(at), end = tail.length ? tail[0][0] : 2;
  const lag = t => out * (t > 0.34 && t < 0.52 ? (t < 0.40 ? 0.5 : 1) : 0);
  return { all: true, near, cut: [time(0.33), time(0.62)], ...(hold === 'one' ? {} : { far: ease(H.far) }), ...(hold === 'shield' ? { grip: ease(H.grip), dip } : {}), keys: [...lead, ...keys(H.keys.map(([t, a, l, b]) => [t, a, l, b + lag(t)])).filter(z => z[0] < end - 0.02), ...tail] };
}
// Light 3's arm for EVERY thrust, on any weapon, for enemies and bosses too (user's rule): level at the hip, straight in from there, low, held a beat, then lifted into guard. The weapon stays upright in the fist, never in a reverse grip.
// at: as above, from the hip (0.23 in Light 3) on. frames: the move's own; they give the body, when it hurts, and how the arm starts and ends. lead, tail: keys of its own there instead
// aim: turns the whole thrust (down: above 0), arm: the arm by this much only. two: [from, to] hands on the grip before and after; the thrust itself is one-handed (user's choice)
function thrustArm(at, frames, { lead = null, tail = [], aim = 0, arm = aim, two = null, near = false } = {}) {
  const H = ANIMS.light3.hand, { time, keys } = retimed(at), from = at[0][1], hurts = frames.findIndex(f => f.hitbox), ends = frames.map(f => Boolean(f.hitbox)).lastIndexOf(true);
  const first = lead || frames.filter((f, i) => !i || f.t < from - 0.05).map(armKey), last = [...tail, ...(tail.length && tail[tail.length - 1][0] === 1 ? [] : [armKey(frames[frames.length - 1])])];
  return { all: true, near, cut: hurts < 0 ? [2, 2] : [frames[Math.max(0, hurts - 1)].t, frames[ends].t], ...(two ? { grip: [[0, two[0]], [Math.max(0.02, from - 0.02), 0], [Math.min(0.9, time(0.66)), 0], [1, two[1]]] } : {}),
    keys: [...first, ...keys(H.keys).map(([t, a, l, b]) => [t, a + arm, l, b + aim]).filter(z => z[0] < last[0][0] - 0.05), ...last] };
}
const armKey = f => { const p = canonicalPose(f); return [f.t, p.armAng, p.armReach, p.swordAng]; }; // where a key pose has its arm, as a key of `hand`
// The hand that lets go swings against the thrust, as in Light 3: out in front before it, drawn in with it. hit: [from, to] where no key says `hitbox`
const freeHand = (frames, hit = null) => { const on = f => (hit ? f.t >= hit[0] && f.t <= hit[1] : f.hitbox), a = frames.findIndex(on); return frames.map((f, i) => {
  if (!i || i === frames.length - 1) return f; const [x, y, hx, hy, turn, wide] = i < a ? [56, -120, 2, -87, 0.08, 0.8] : i === a ? [22, -110, 28, -80, -0.22, 0.72] : [14, -107, 35, -77, -0.28, 0.70];
  return { ...f, bgHandX: x + f.hipX - hx, bgHandY: y + f.hipY - hy, shieldAng: turn, shieldScaleX: wide }; }); };
const RISE_AT = [[0.16, 0.14], [0.24, 0.23], [0.31, 0.31], [0.43, 0.42], [0.56, 0.55], [0.72, 0.74], [1, 1]];
// The sword's own: out of the crouch he is in, deeper still, the point just over the floor, then far out and up (user's wish). The greatsword's Rising Cut keeps the body above, which the user likes (`gs_rise`)
const RISING_BODY = ANIMS.crouch_heavy.frames;
Object.assign(ANIMS.crouch_heavy, {
  hand: riseArm(RISE_AT, { lead: [[0, 1.30, 56, -0.70]], hold: 'shield', dip: [[0, 0], [1, 0]], out: 0.42 }),
  frames: [
    arc(0.00, CROUCH_KF, 1.30, 56, -0.70, { twoHand: 0 }),
    arc(0.18, CROUCH_KF, 1.90, 58, 2.45, { hipX: -4, hipY: -59, torsoLean: 0.46, twist: -1, headPitch: -0.14, fgFootX: 30, fgFootY: GROUND - 10, fgFootAng: 0.10, bgFootX: -36, bgHandX: 50, bgHandY: -80, twoHand: 1 }),
    arc(0.30, CROUCH_KF, 2.08, 60, 2.98, { hipX: 12, hipY: -51, torsoLean: 0.58, twist: -1, headPitch: -0.20, fgFootX: 78, fgFootAng: 0, bgFootX: -48, bgFootY: GROUND - 3, bgFootAng: 0.38, bgHandX: 64, bgHandY: -70, twoHand: 1 }),
    arc(0.42, IDLE_KF, 0.40, 69, 0.55, { hipX: 42, hipY: -72, torsoLean: 0.34, twist: 0.3, headPitch: -0.16, fgFootX: 80, bgFootX: -48, bgFootY: GROUND - 4, bgFootAng: 0.42, bgHandX: 50, bgHandY: -96, twoHand: 1, hitbox: true }),
    arc(0.53, IDLE_KF, -1.18, 69, -1.30, { hipX: 44, hipY: -96, torsoLean: -0.06, twist: 0.9, headPitch: 0.02, fgFootX: 76, bgFootX: -42, bgFootY: GROUND - 8, bgFootAng: 0.48, twoHand: 1, hitbox: true }),
    arc(0.65, IDLE_KF, -1.88, 65, -2.62, { hipX: 36, hipY: -101, torsoLean: -0.24, twist: 1, headPitch: 0.12, fgFootX: 68, bgFootX: -38, bgFootY: GROUND - 6, bgFootAng: 0.38, twoHand: 1, hitbox: true }),
    arc(0.78, IDLE_KF, -1.92, 63, -2.74, { hipX: 28, hipY: -100, torsoLean: -0.20, twist: 0.85, headPitch: 0.10, fgFootX: 62, bgFootX: -36, bgFootAng: 0.10, twoHand: 1 }),
    arc(1.00, IDLE_KF, -0.20, 56, -1.45, { hipX: 10, hipY: -97, torsoLean: 0.02, twist: 0.2, fgFootX: 42, bgFootX: -24, twoHand: 0.35 })
  ]
});
ANIMS.special.hand = riseArm([[0.16, 0.13], [0.24, 0.20], [0.31, 0.27], [0.43, 0.40], [0.56, 0.56], [0.72, 0.74], [1, 1]], { lead: [[0, 1.18, 58, -0.82]], hold: 'shield' });
ANIMS.sprint_heavy.hand = heavyArm([[0.22, 0.25], [0.30, 0.31], [0.42, 0.41], [0.51, 0.50], [0.59, 0.58], [1, 1]], { lead: [[0, 1.75, 62, 0.50], [0.09, 1.02, 57, -0.50], [0.18, 0.10, 52, -1.48]] });
// The swords' other thrusts
ANIMS.crouch_light.hand = thrustArm([[0.23, 0.18], [0.30, 0.25], [0.37, 0.36], [0.45, 0.46], [0.64, 0.66], [1, 0.98]], ANIMS.crouch_light.frames, { tail: [[0.84, 0.76, 60, -0.72]] });
ANIMS.sprint_attack.hand = thrustArm([[0.23, 0.20], [0.30, 0.27], [0.37, 0.35], [0.45, 0.43], [0.64, 0.66], [1, 1]], ANIMS.sprint_attack.frames, { tail: [[0.84, 0.72, 59, -0.80], [1, 0.80, 52, -1.20]] });
for (const k of ['q_thrust', 'q_laser']) ANIMS[k].frames = freeHand(ANIMS[k].frames, k === 'q_laser' ? [0.36, 0.70] : null).map(f => ({ ...f, twoHand: 0 }));
ANIMS.q_thrust.hand = thrustArm([[0.23, 0.18], [0.30, 0.27], [0.37, 0.36], [0.45, 0.45], [0.64, 0.64], [1, 1]], ANIMS.q_thrust.frames);
ANIMS.q_laser.hand = thrustArm([[0.23, 0.15], [0.30, 0.23], [0.37, 0.31], [0.45, 0.38], [0.64, 0.72], [1, 1]], ANIMS.q_laser.frames);
// Bandits and bosses in Light 3: out of their own Light 2, in front of them, down to the hip
ANIMS.light3.hand.mobs = thrustArm([[0.23, 0.21], [0.30, 0.29], [0.37, 0.37], [0.45, 0.45], [0.64, 0.66], [1, 1]], ANIMS.light3.frames);
ANIMS.q_cleave = { ...ANIMS.heavy, dur: 0.76, frames: ANIMS.heavy.frames.map(f => ({ ...f })) }; // the slam of the Brass Broadsword and the Dwarven Runeblade

// Compile every sword move into monotone cubic curves: velocity is continuous through each key, never overshoots.
function compileFlow(a) {
  const fr = a.frames, n = fr.length, T = fr.map(f => f.t), ch = {};
  fr.forEach(f => { if (f.usePolarArm) f.swordAng = f.armAng + f.wristOff; if (typeof f.twist !== 'number') f.twist = 0; if (typeof f.tilt !== 'number') f.tilt = 1; });
  for (const k in fr[0]) {
    if (k === 't' || k === 'ease' || k === 'hard' || k === 'whip' || k === 'wristOff' || k === 'smear' || typeof fr[0][k] !== 'number') continue;
    const v = fr.map(f => f[k]), s = [], mi = [], mo = [];
    for (let i = 0; i < n - 1; i++) s.push((v[i + 1] - v[i]) / (T[i + 1] - T[i]));
    for (let i = 0; i < n; i++) {
      let m = 0;
      if (i > 0 && i < n - 1 && s[i - 1] * s[i] > 0) {
        const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i], w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
        m = (w0 + w1) / (w0 / s[i - 1] + w1 / s[i]);
      }
      // `hard` = the blade meets something solid: arrive at full speed, stop dead
      // `whip` = the blade is already flying when this begins: leave at full speed, do not start from rest
      mi.push(fr[i].hard ? s[i - 1] * 1.6 : m); mo.push(fr[i].hard ? 0 : fr[i].whip ? s[i] : m);
    }
    ch[k] = { v, mi, mo };
  }
  a.flow = { T, ch };
}
SWING_STATES.forEach(k => compileFlow(ANIMS[k]));
// A spline through every key, at rest at both ends: speed AND acceleration run on through the keys, so no key can be seen as a beat. Returns the slope at each
function easeThrough(T, v) {
  const n = T.length, c = [0], d = [0], m = Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = 1 / (T[i] - T[i - 1]), b = 1 / (T[i + 1] - T[i]), w = 2 * (a + b) - a * c[i - 1];
    c[i] = b / w; d[i] = (3 * (a * a * (v[i] - v[i - 1]) + b * b * (v[i + 1] - v[i])) - a * d[i - 1]) / w;
  }
  for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  return m;
}
function compileHand(a, H = a.hand) { // an arm of its own (`hand`), laid over the move by handOver()
  if (!H || H.T) return; if (H.mobs) compileHand(a, H.mobs); H.of = a; H.T = H.keys.map(q => q[0]); H.ch = {};
  ['armAng', 'armReach', 'swordAng'].forEach((name, i) => { const v = H.keys.map(q => q[i + 1]), m = easeThrough(H.T, v); H.ch[name] = { v, mi: m, mo: m }; });
  H.more = {}; [['twoHand', H.grip], ['farTurn', H.far], ['dip', H.dip], ['sink', H.sink], ['push', H.push], ['nod', H.nod]].forEach(([name, q]) => { if (q) { const rest = q.map(() => 0); H.more[name] = { T: q.map(z => z[0]), c: { v: q.map(z => z[1]), mi: rest, mo: rest } }; } }); // [time, value], eased from one to the next
}
for (const k in ANIMS) compileHand(ANIMS[k]);
compileFlow(ANIMS.q_buff); compileFlow(ANIMS.q_laser);

const flowSeg = (T, x) => { let i = 0; while (i < T.length - 2 && x > T[i + 1]) i++; return i; };
function flowAt(T, c, x) {
  const i = flowSeg(T, x), h = T[i + 1] - T[i], s = (x - T[i]) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * c.v[i] + (s3 - 2 * s2 + s) * h * c.mo[i] + (3 * s2 - 2 * s3) * c.v[i + 1] + (s3 - s2) * h * c.mi[i + 1];
}
const isMob = ch => ch === enemy || Boolean(ch.def); // the arena's opponent, bandits, undead, bosses: not a player, here or over the line
function handOver(a, u, out, H = a.hand) {
  for (const k in H.ch) out[k] = flowAt(H.T, H.ch[k], clamp(u + (CHAIN_LEAD[k] || 0) / a.dur, 0, 1));
  for (const k in H.more) out[k] = flowAt(H.more[k].T, H.more[k].c, clamp(u, 0, 1));
  if (out.dip) out.bgHandY += out.dip;
  if (H.sink) { out.hipY += out.sink; out.bgHandY += out.sink; out.hipX += out.push; out.headPitch += out.nod; }
  out.usePolarArm = 1; out.wristOff = out.swordAng - out.armAng; out.hitbox = u > H.cut[0] && u <= H.cut[1]; return out;
}
// A frame placed by hand (`placed`): the same sums as desk.pose() in js/piece-editor.js. On the finished pose, so the blade's path and its hits go along, and nothing of it is carried into other frames
function placeHand(H, t, p) {
  const q = H.placed.find(z => Math.abs(t - z[0]) < 1 / 120); if (!q) return;
  const { arm, aimX: fgShX, aimY: fgShY, phi } = solveSwordArm(p, false), c = Math.cos(q[3]), s = Math.sin(q[3]), vx = arm.ex - arm.jx, vy = arm.ey - arm.jy, x = arm.jx + vx * c - vy * s + q[1] - fgShX, y = arm.jy + vx * s + vy * c + q[2] - fgShY;
  p.armAng += wrapPi(Math.atan2(y, x) - p.armAng); p.armReach = Math.hypot(x, y); p.swordAng = phi + q[3] + q[4]; p.wristOff = p.swordAng - p.armAng;
}
function evalFlow(a, u) {
  const { T, ch } = a.flow, out = { smear: 0, bodyRoll: 0 }, seg = x => flowSeg(T, x);
  for (const k in ch) out[k] = flowAt(T, ch[k], clamp(u + (CHAIN_LEAD[k] || 0) / a.dur, 0, 1));
  out.wristOff = out.swordAng - out.armAng;
  // Feet that travel along the ground take a step instead of sliding
  for (const f of ['fgFoot', 'bgFoot']) {
    const x = clamp(u + CHAIN_LEAD.fgFootX / a.dur, 0, 1), i = seg(x), X = ch[f + 'X'].v, Y = ch[f + 'Y'].v, d = Math.abs(X[i + 1] - X[i]);
    if (d > 12 && Y[i] > GROUND - 5 && Y[i + 1] > GROUND - 5) { const s = (x - T[i]) / (T[i + 1] - T[i]); out[f + 'Y'] -= 4 * s * (1 - s) * Math.min(11, d * 0.25); }
  }
  out.hitbox = Boolean(a.frames[seg(clamp(u, 0, 1)) + 1].hitbox);
  return out;
}

const wrapPi = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
// The chests have no shoulder pads: a raised arm would leave the armhole open, so its shoulder settles down into it. Hanging down it stays where it was (user's choice)
const ARM_SINK = 8;
// Shoulders, sword arm, fist and foreshortened blade for a pose (character-local space). sink: ARM_SINK where the arm is drawn or its blade followed. aimX, aimY: the shoulder before it sinks, which moves are made for
function solveSwordArm(p, grounded, sink = 0) {
  const s = Math.sin(p.torsoLean), c = Math.cos(p.torsoLean), th = clamp(p.twoHand || 0, 0, 1), tw = clamp(p.twist || 0, -1.2, 1.2);
  // Chest rotation carries the shoulders: wind-up opens the body, the strike throws the sword shoulder through
  const fo = lerp(RIG.fgShoulderX + (tw > 0 ? 10 : 5) * tw, -11 + 4 * tw, th), bo = lerp(RIG.bgShoulderX - (tw > 0 ? 9 : 3) * tw, 3 - (tw < 0 ? 3 + 15 * smoothstep(((p.armAng || 0) - 0.3) / 0.6) : 3) * tw, th);
  const fgShX = p.hipX + fo * c - RIG.fgShoulderY * s, fgShY = p.hipY + fo * s + RIG.fgShoulderY * c;
  const bgShX = p.hipX + bo * c - RIG.bgShoulderY * s, bgShY = p.hipY + bo * s + RIG.bgShoulderY * c;
  const up = clamp(p.usePolarArm || 0, 0, 1);
  let hx = p.fgHandX, hy = p.fgHandY, ang = p.swordAng;
  if (up > 0.001) {
    const r = p.armReach || 66;
    hx = lerp(hx, fgShX + Math.cos(p.armAng) * r, up); hy = lerp(hy, fgShY + Math.sin(p.armAng) * r, up);
    ang = lerp(ang, p.armAng + (p.wristOff || 0), up);
  }
  let arm = solve2BoneIK(fgShX, fgShY, hx, hy, RIG.upperArmLen, RIG.forearmLen, -1), shX = fgShX, shY = fgShY;
  if (sink) { // the hand stays where the move put it: only shoulder and elbow give
    const d = sink * smoothstep((0.80 - Math.sin(arm.upperAngle - p.torsoLean)) / 0.75);
    if (d > 0) { shX -= d * s; shY += d * c; arm = solve2BoneIK(shX, shY, hx, hy, RIG.upperArmLen, RIG.forearmLen, -1); }
  }
  const fa = arm.lowerAngle + 0.05, ga = p.gripA || 33, gl = typeof p.gripL === 'number' ? p.gripL : 3;
  const fistX = arm.jx + Math.cos(fa) * ga + Math.sin(fa) * gl, fistY = arm.jy + Math.sin(fa) * ga - Math.cos(fa) * gl;
  // A swing plane is tilted in depth: when the blade passes low it foreshortens instead of cutting through the floor
  const phi = ang, k = typeof p.tilt === 'number' ? p.tilt : 1; let len = 1;
  if (k < 0.999) { const vx = Math.cos(phi), vy = Math.sin(phi) * k; ang = phi + wrapPi(Math.atan2(vy, vx) - phi); len = Math.max(0.3, Math.hypot(vx, vy)); }
  const drop = (p.tip || BLADE_TIP) * len * Math.sin(ang), room = 7 - fistY;
  if (grounded && drop > room && Math.abs(p.bodyRoll || 0) < 0.02) len *= clamp(room / drop, 0.34, 1);
  return { fgShX: shX, fgShY: shY, aimX: fgShX, aimY: fgShY, bgShX, bgShY, hx, hy, arm, fistX, fistY, ang, phi, len };
}

const BLEND_CH = ['hipX', 'hipY', 'torsoLean', 'headPitch', 'bodyRoll', 'twist', 'fgFootX', 'fgFootY', 'fgFootAng', 'bgFootX', 'bgFootY', 'bgFootAng', 'armAng', 'armReach', 'swordAng', 'bgHandX', 'bgHandY', 'shieldAng', 'shieldScaleX', 'twoHand', 'tilt', 'farTurn'];
const ANGLE_CH = new Set(['bodyRoll', 'armAng', 'swordAng']);

function canonicalPose(p) {
  const o = { ...p, twist: p.twist || 0, tilt: typeof p.tilt === 'number' && p.tilt === p.tilt ? p.tilt : 1, bodyRoll: p.bodyRoll || 0, farTurn: p.farTurn || 0, shieldScaleX: p.shieldScaleX || 0.8 };
  const g = solveSwordArm(o, false);
  if ((p.usePolarArm || 0) < 0.999) {
    o.armAng = Math.atan2(g.hy - g.fgShY, g.hx - g.fgShX);
    if (o.armAng < -2.75) o.armAng += Math.PI * 2; // hand straight back is reached under the arm, not over the head
    o.armReach = Math.min(69.8, Math.hypot(g.hx - g.fgShX, g.hy - g.fgShY));
  }
  o.swordAng = g.phi; o.usePolarArm = 1; o.wristOff = o.swordAng - o.armAng;
  return o;
}

// A move that turns the whole body over (`wheel`) takes the blade's path round with it, about the same point drawFigure() uses
// The whirl: `turn` -1 while the mace is at his back. Its arm is made for the way he then faces; hips, lean and feet are given the usual way round and mirrored here
const turnedBody = p => (p.turn < 0 ? { ...p, hipX: -p.hipX, torsoLean: -p.torsoLean, twist: -p.twist, fgFootX: -p.bgFootX, fgFootY: p.bgFootY, fgFootAng: -p.bgFootAng, bgFootX: -p.fgFootX, bgFootY: p.fgFootY, bgFootAng: -p.fgFootAng } : p);
const trueAim = p => (p.turn < 0 ? Math.PI - p.swordAng : p.swordAng);
function turnWithBody(g, m, a) {
  const ox = m.hipX, oy = m.hipY - 12, c = Math.cos(a), s = Math.sin(a), turn = (kx, ky) => { const x = g[kx] - ox, y = g[ky] - oy; g[kx] = ox + x * c - y * s; g[ky] = oy + x * s + y * c; };
  turn('fistX', 'fistY'); turn('fgShX', 'fgShY'); g.ang += a;
}
let motionFrame = 0;
const LEVEL_LIFE = 0.11; // seconds the smear of a level swing stays: about a third of a turn
const newRig = () => ({ out: null, vel: {}, off: {}, ov: {}, st: '', t: 0, hl: 0.06, frame: -9, prev: null, px: 0, py: 0, facing: 1, trail: [], ghosts: [], segs: [], tipVx: 0, tipVy: 0, tipSpeed: 0, step: {}, imp: { lean: 0, leanV: 0, head: 0, headV: 0, hip: 0, hipV: 0, arm: 0, armV: 0, guard: 0, guardV: 0 }, struck: 0, lag: 0 });
const rigOf = ch => ch.rig || (ch.rig = newRig());

// Footfall planner. Boots are anchored in the world and only move by stepping, one at a time.
const FOOT_HOME = { fg: -28, bg: 30 };
function planFeet(ch, r, pose, st, t, dt, forced) {
  const an = ANIMS[st], steps = an && an.steps, W = x => ch.x + ch.facing * x, L = x => (x - ch.x) * ch.facing;
  const place = (f, x, lift, ang) => {
    const hip = pose.hipX + (f === 'fg' ? RIG.fgHipX : RIG.bgHipX), far = hip - x; // weight rolling off a trailing boot lifts its heel
    const heel = lift > 0.2 ? 0 : clamp((far - 26) / 62, 0, 0.52);
    pose[f + 'FootX'] = x; pose[f + 'FootY'] = GROUND - lift - heel * 9; pose[f + 'FootAng'] = ang + heel;
  };
  const swing = (f, from, to, q, lift) => place(f, lerp(from, to, smoothstep(q)), Math.sin(Math.PI * Math.pow(q, 0.85)) * lift, q < 0.5 ? 0.22 * Math.sin(Math.PI * q) : -0.15 * Math.sin(Math.PI * q));
  if (forced) { // inspector: no travel, evaluated straight from the clock
    if (!steps) return;
    for (const f of ['fg', 'bg']) { const s = steps.find(k => k.f === f), u = t / an.dur; if (!s || u <= s.a) place(f, an.feet0[f], 0, 0); else if (u >= s.b) place(f, s.to, 0, 0); else swing(f, an.feet0[f], s.to, (u - s.a) / (s.b - s.a), s.lift); }
    return;
  }
  if (ch.onGround === false || !(steps || (st === 'idle' && r.plan))) { r.plan = null; return; }
  if (!r.plan) r.plan = { fg: W(r.fx ? r.fx.fg : pose.fgFootX), bg: W(r.fx ? r.fx.bg : pose.bgFootX), from: {}, back: null };
  const P = r.plan;
  for (const f of ['fg', 'bg']) {
    if (steps) {
      P.back = null;
      const s = steps.find(k => k.f === f), u = t / an.dur, key = st + f;
      if (s && u >= s.a && u < s.b) {
        if (P.from.key !== key + P.run) P.from = { key: key + P.run, x: P[f] };
        const x0 = L(P.from.x), q = (u - s.a) / (s.b - s.a); swing(f, x0, s.to, q, Math.min(s.lift, 4 + Math.abs(s.to - x0) * 0.2)); P[f] = W(pose[f + 'FootX']); continue;
      }
    } else if (P.back && P.back.f === f) {
      P.back.q = Math.min(1, P.back.q + dt / 0.15); swing(f, L(P.back.x), FOOT_HOME[f], P.back.q, 7); P[f] = W(pose[f + 'FootX']);
      if (P.back.q >= 1) P.back = null; continue;
    }
    // legs only reach so far: past that the trailing toe drags
    const hip = pose.hipX + (f === 'fg' ? RIG.fgHipX : RIG.bgHipX), x = clamp(L(P[f]), hip - 62, hip + 62); P[f] = W(x); place(f, x, 0, 0);
  }
  if (!steps && !P.back) { // combo over: walk the feet home, furthest boot first
    const e = f => Math.abs(L(P[f]) - FOOT_HOME[f]), f = e('fg') > e('bg') ? 'fg' : 'bg';
    if (e(f) > 6) P.back = { f, x: P[f], q: 0 };
    else { for (const k of ['fg', 'bg']) { r.off[k + 'FootX'] = pose[k + 'FootX'] - FOOT_HOME[k]; r.ov[k + 'FootX'] = 0; } r.plan = null; }
  }
}

// Per-frame animation for one character: keyframes -> momentum blend -> hit reaction -> blade path
function animateCharacter(ch, dt, forced = null, forcedTime = 0) {
  const r = rigOf(ch), st = forced || ch.state, t = forced ? forcedTime : ch.stateTime;
  if (r.rebound && (st !== r.st || t < r.t - 0.0001 || forced)) r.rebound = null;
  let base;
  if (r.rebound) { // blocked: the swing is thrown back the way it came instead of passing through the shield
    const live = ch.stateTime; const el = live - r.rebound.t; ch.stateTime = r.rebound.t - 0.036 * (1 - Math.exp(-el * 26));
    base = canonicalPose(computePoseForCharacter(ch, dt)); base.hitbox = false; ch.stateTime = live;
    const sag = smoothstep((el - 0.06) / 0.24); base.armAng = lerp(base.armAng, 0.75, sag * 0.7); base.swordAng = lerp(base.swordAng, -0.55, sag * 0.7);
  } else base = canonicalPose(computePoseForCharacter(ch, dt, forced, forcedTime));
  const stale = motionFrame - r.frame > 3, mdt = forced ? Math.max(0, t - r.t) : dt;
  r.frame = motionFrame;
  if (!r.out || stale || (forced && (st !== r.st || t < r.t)) || (r.st === 'death' && st !== 'death')) {
    BLEND_CH.forEach(k => { r.off[k] = 0; r.ov[k] = 0; r.vel[k] = 0; }); r.prev = null; r.trail.length = 0; r.step = {};
    const im = r.imp; for (const k in im) im[k] = 0;
  } else if (!forced && (st !== r.st || t < r.t - 0.0001)) {
    // Keep the pose AND its velocity, then let the difference to the new motion decay
    BLEND_CH.forEach(k => {
      let d = r.out[k] - base[k]; if (ANGLE_CH.has(k)) d = wrapPi(d);
      r.off[k] = d; r.ov[k] = ANIMS[st] && k !== 'bodyRoll' ? r.vel[k] : r.vel[k] * 0.5;
    });
    r.fx = { fg: r.out.fgFootX, bg: r.out.bgFootX }; if (r.plan) r.plan.run = motionFrame;
    r.step = { fgFoot: r.off.fgFootX, bgFoot: r.off.bgFootX };
    r.hl = SWING_STATES.has(st) ? 0.034 : (st.startsWith('hurt') || st === 'death' || st === 'parry' || st === 'parried') ? 0.026 : (st === 'block' || st === 'roll') ? 0.034 : 0.062;
  }
  const pose = { ...base }, y = 1.386 / r.hl, e = Math.exp(-y * dt);
  if (!forced) BLEND_CH.forEach(k => {
    const o = r.off[k], j = r.ov[k] + o * y;
    r.off[k] = e * (o + j * dt); r.ov[k] = e * (r.ov[k] - j * y * dt);
    pose[k] = base[k] + r.off[k];
  });
  if (!forced) for (const f of ['fgFoot', 'bgFoot']) {
    const s0 = Math.abs(r.step[f] || 0);
    if (s0 > 10) { const q = clamp(Math.abs(r.off[f + 'X']) / s0, 0, 1); pose[f + 'Y'] -= 4 * q * (1 - q) * Math.min(10, s0 * 0.16); }
    if (ch.onGround !== false && st !== 'death') pose[f + 'Y'] = Math.min(pose[f + 'Y'], GROUND);
  }
  if (stale || ch.facing !== r.facing) r.plan = null;
  planFeet(ch, r, pose, st, t, dt, forced);
  if (r.out && dt > 0.00001 && !stale) BLEND_CH.forEach(k => { let d = pose[k] - r.out[k]; if (ANGLE_CH.has(k)) d = wrapPi(d); r.vel[k] = clamp(d / dt, ANGLE_CH.has(k) ? -26 : -900, ANGLE_CH.has(k) ? 26 : 900); });
  r.out = { ...pose };

  // Head drags behind a fast chest
  r.lag = lerp(r.lag, clamp(-(r.vel.torsoLean || 0) * 0.022, -0.16, 0.16), Math.min(1, dt * 18));
  if (st !== 'death') pose.headPitch += r.lag;
  // Hit reaction: loose, under-damped springs layered over whatever the body is doing
  const im = r.imp, spring = (a, w, z) => { im[a + 'V'] += (-w * w * im[a] - 2 * z * w * im[a + 'V']) * dt; im[a] += im[a + 'V'] * dt; };
  spring('lean', 17, 0.42); spring('head', 21, 0.30); spring('hip', 16, 0.55); spring('arm', 15, 0.36); spring('guard', 20, 0.45);
  if (st !== 'death') { pose.torsoLean += im.lean; pose.headPitch += im.head; pose.hipX += im.hip; pose.armAng += im.arm; pose.swordAng += im.arm * 1.5; pose.bgHandX += im.guard; pose.shieldAng += im.guard * 0.010; }
  if (r.struck > 0) r.struck -= dt;
  pose.usePolarArm = 1; pose.wristOff = pose.swordAng - pose.armAng;
  const own = ANIMS[st] && ANIMS[st].hand; if (own && own.placed && own.of === ANIMS[st] && !isMob(ch) && !r.rebound) placeHand(own, t, pose);
  const palm = palmOf(ch.gear.arms || 1); pose.gripA = palm.a; pose.gripL = palm.l;
  const wf = WEAPON_FIT[holds(ch)], big = maceSize(ch), TIP = pose.tip = wf ? wf.tip * big : BLADE_TIP, BASE = wf ? wf.base * big : BLADE_BASE, wheel = ANIMS[st]?.wheel; r.pad = wf ? wf.pad * big : 0; // a grown mace reaches further (js/mace-arts.js)

  // Sample the blade between last frame and this one so a fast cut is a continuous sweep, not a jump
  const sc = ch.renderScale || 1, grounded = ch.onGround !== false;
  r.segs.length = 0; r.ghosts.length = 0;
  for (let i = r.trail.length - 1; i >= 0; i--) { r.trail[i].age += mdt; if (r.trail[i].age > (r.trail[i].lv ? LEVEL_LIFE : 0.062)) r.trail.splice(i, 1); }
  if (mdt > 0.00001) {
    const swinging = SWING_STATES.has(st);
    if (r.prev && r.facing === ch.facing) {
      const A = r.prev, spin = ANIMS[st]?.round && st === r.st ? ANIMS[st].pose : null, dA = spin ? wrapPi(trueAim(pose) - trueAim(A)) : wrapPi(pose.swordAng - A.swordAng), dR = wrapPi(pose.armAng - A.armAng), dW = wheel ? wrapPi(pose.bodyRoll - A.bodyRoll) : 0;
      const N = clamp(Math.ceil(Math.max(Math.abs(dA) / 0.07, Math.abs(dR) / 0.09, Math.abs(dW) / 0.09, Math.hypot(ch.x - r.px, pose.hipX - A.hipX) / 14)), 1, 44);
      for (let i = 0; i <= N; i++) {
        const q = i / N, m = { twoHand: lerp(A.twoHand, pose.twoHand, q), hipX: lerp(A.hipX, pose.hipX, q), hipY: lerp(A.hipY, pose.hipY, q), torsoLean: lerp(A.torsoLean, pose.torsoLean, q), twist: lerp(A.twist, pose.twist, q), bodyRoll: pose.bodyRoll, tilt: lerp(A.tilt, pose.tilt, q), usePolarArm: 1, armReach: lerp(A.armReach, pose.armReach, q), fgHandX: 0, fgHandY: 0, swordAng: 0, gripA: pose.gripA, gripL: pose.gripL, tip: TIP };
        m.armAng = A.armAng + dR * q; m.wristOff = A.swordAng + dA * q - m.armAng;
        if (spin) Object.assign(m, turnedBody(spin(ch, lerp(r.t, t, q)))); const face = ch.facing * (m.turn || 1);
        const g = solveSwordArm(m, grounded, ARM_SINK); if (wheel) turnWithBody(g, m, A.bodyRoll + dW * q); const cx = Math.cos(g.ang) * g.len, sy = Math.sin(g.ang) * g.len, ox = lerp(r.px, ch.x, q), oy = lerp(r.py, ch.y, q);
        r.segs.push({ sx: ox + face * g.fgShX, sy: oy + g.fgShY, bx: ox + face * (g.fistX + cx * BASE), by: oy + g.fistY + sy * BASE, tx: ox + face * (g.fistX + cx * TIP), ty: oy + g.fistY + sy * TIP, far: Math.sin(g.phi) < 0 });
        if (i < N && !wheel && (m.turn || 1) === (pose.turn || 1) && (!ANIMS[st]?.edge || q > 0.72) && i % Math.max(1, Math.ceil(N / 18)) === 0) r.ghosts.push({ x: g.fistX, y: g.fistY, ang: g.ang, len: g.len, q });
      }
      let travel = 0; for (let i = 1; i <= N; i++) travel += Math.hypot(r.segs[i].tx - r.segs[i - 1].tx, r.segs[i].ty - r.segs[i - 1].ty);
      r.tipSpeed = travel / mdt; r.tipVx = (r.segs[N].tx - r.segs[0].tx) / mdt; r.tipVy = (r.segs[N].ty - r.segs[0].ty) / mdt;
      const level = ANIMS[st]?.level, turn = Math.abs(dA) / mdt;
      const power = level ? (base.hitbox ? clamp((turn - 4) / 9, 0, 1) : 0) : swinging ? clamp((r.tipSpeed - 1500) / 3200, 0, 1) * (base.hitbox ? 1 : 0.35) : 0;
      if (power > 0.02 && base.hitbox) for (let i = 0; i <= N; i++) { if (i === 0 && r.trail.length) continue; r.trail.push({ ...r.segs[i], age: mdt * (1 - i / N), p: power, e: ANIMS[st]?.edge || 0, lv: level ? 1 : 0 }); }
      else if (r.trail.length) r.trail[r.trail.length - 1].cut = true;
      r.power = power;
    } else { r.tipSpeed = 0; r.power = 0; }
    r.prev = pose; r.px = ch.x; r.py = ch.y; r.facing = ch.facing;
    // Timed beats: boot plants, blade bites the floor
    const an = ANIMS[st];
    if (an && !forced && st === r.st) {
      const u0 = r.t / an.dur, u1 = t / an.dur, hit = m => m && u0 < m && u1 >= m;
      if (hit(an.step) && grounded) spawnDust(ch.x + ch.facing * 46 * sc, ch.y, ch.facing, 4, 0.7);
      if (hit(an.ground) && grounded && r.segs.length) { const s = r.segs[r.segs.length - 1]; groundStrike(ch.x + (s.tx - ch.x) * sc, ch.y, ch.facing, sc); }
    }
  }
  r.active = base.hitbox;
  r.st = st; r.t = t;
  return pose;
}

// ---- Hitboxes & hurtboxes: the swept sword (and sword arm) against capsules that follow the target's pose ----
const STRIKE_PAD = 13;      // blade thickness plus a little generosity for the player
const ENEMY_STRIKE_PAD = 5; // enemies have to connect for real
// Head/torso and legs, in world space. They crouch, lean, tuck and jump with the body.
function hurtboxes(ch) {
  if (ch.isPet) return petBoxes(ch); if (ch.kind === 'dragon') return wyrmBoxes(ch);
  if (ch.kind) return creatureBoxes(ch); if (drakeOn(ch)) return drakeBoxes(ch); if (mounted(ch)) return mountBoxes(ch);
  const k = ch.renderScale || 1, p = (ch.rig && ch.rig.out && motionFrame - ch.rig.frame < 4) ? ch.rig.out : IDLE_KF, W = (x, y) => [ch.x + ch.facing * x * k, ch.y + y * k];
  const s = Math.sin(p.torsoLean), c = Math.cos(p.torsoLean), hx = p.hipX, hy = p.hipY, fx = (p.fgFootX + p.bgFootX) / 2, fy = Math.max(p.fgFootY, p.bgFootY);
  return [
    { a: W(hx, hy), b: W(hx + s * 66, hy - c * 66), r: 23 * k },
    { a: W(hx, hy), b: W(lerp(hx, fx, 0.8), lerp(hy, fy, 0.9)), r: 19 * k }
  ];
}
function segDist(ax, ay, bx, by, cx, cy, dx, dy) { // closest approach of two segments, and the point on the first
  const pt = (px, py, x0, y0, x1, y1) => { const vx = x1 - x0, vy = y1 - y0, t = clamp(((px - x0) * vx + (py - y0) * vy) / Math.max(1e-6, vx * vx + vy * vy), 0, 1), x = x0 + vx * t, y = y0 + vy * t; return [Math.hypot(px - x, py - y), x, y]; };
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) > 1e-6) { const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [0, ax + (bx - ax) * t, ay + (by - ay) * t]; }
  const c1 = pt(cx, cy, ax, ay, bx, by), c2 = pt(dx, dy, ax, ay, bx, by), e1 = pt(ax, ay, cx, cy, dx, dy), e2 = pt(bx, by, cx, cy, dx, dy);
  let m = c1[0] < c2[0] ? c1 : c2; if (e1[0] < m[0]) m = [e1[0], ax, ay]; if (e2[0] < m[0]) m = [e2[0], bx, by]; return m;
}
function bladeTouch(att, tgt) {
  const r = att.rig; if (!r || !r.segs.length) return null;
  const k = att.renderScale || 1, pad = (att === player ? STRIKE_PAD : ENEMY_STRIKE_PAD) + (r.pad || 0), X = x => att.x + (x - att.x) * k, Y = y => att.y + (y - att.y) * k, boxes = hurtboxes(tgt);
  let arm = null;
  for (const g of r.segs) for (const h of boxes) {
    const m = segDist(X(g.bx), Y(g.by), X(g.tx), Y(g.ty), h.a[0], h.a[1], h.b[0], h.b[1]);
    if (m[0] <= h.r + pad * k) return { x: m[1], y: m[2] };
    if (!arm) { const n = segDist(X(g.sx), Y(g.sy), X(g.bx), Y(g.by), h.a[0], h.a[1], h.b[0], h.b[1]); if (n[0] <= h.r + 2) arm = { x: n[1], y: n[2] }; } // toe to toe
  }
  return arm;
}
// A melee hit lands on the frame steel reaches the body, anywhere in the move's active swing. Returns the contact, or null.
function meleeContact(att, tgt, force = false) {
  const a = ANIMS[att.state], r = att.rig, u = a ? att.stateTime / a.dur : 1;
  if (!force) {
    if (a && a.contact && u < a.contact - (a.sweep || 0.045) && !(Math.abs(att.vx) > 900)) return null; // still loading the strike
    if (tgt.kind !== 'dragon' && !(a && a.round) && (tgt.x - att.x) * att.facing < -48) return null; // well behind the swing
  }
  const p = bladeTouch(att, tgt); if (!p && !force) return null;
  const side = a && a.round && (tgt.x - att.x) * att.facing < 0 ? -att.facing : att.facing, n = Math.hypot(r?.tipVx || 0, r?.tipVy || 0), c = p || { x: tgt.x - att.facing * 10, y: tgt.y - 104 };
  c.x = lerp(c.x, tgt.x, tgt.kind === 'dragon' ? 0 : tgt.kind ? 0.08 : 0.35); c.y = clamp(c.y, tgt.y - 160 * (tgt.renderScale || tgt.size || 1), tgt.y - 34); // wide creatures are cut on the skin, not in the middle
  c.dx = n > 200 ? r.tipVx / n : att.facing; c.dy = n > 200 ? r.tipVy / n : 0;
  if (c.dx * side < 0.15) c.dx = side * 0.45; // spray never flies back through the attacker
  return c;
}
// With IK / Floor Debug on: green = hurtboxes, red = live blade
function drawHitDebug(ch) {
  ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(80,255,140,0.35)';
  for (const h of hurtboxes(ch)) { ctx.lineWidth = h.r * 2; ctx.beginPath(); ctx.moveTo(h.a[0], h.a[1]); ctx.lineTo(h.b[0], h.b[1]); ctx.stroke(); }
  const r = ch.rig, k = ch.renderScale || 1;
  if (r && r.active) { ctx.strokeStyle = 'rgba(255,60,60,0.45)'; ctx.lineWidth = STRIKE_PAD * 2 * k; for (const g of r.segs) { ctx.beginPath(); ctx.moveTo(ch.x + (g.bx - ch.x) * k, ch.y + (g.by - ch.y) * k); ctx.lineTo(ch.x + (g.tx - ch.x) * k, ch.y + (g.ty - ch.y) * k); ctx.stroke(); } }
  ctx.restore();
}

const SMEAR = [[0.30, 0.60, 0.14], [0.60, 0.84, 0.34], [0.84, 1, 0.60]]; // from, to (0 = haft, 1 = tip), strength
function drawLevelSmear(ch, far) {
  const tr = ch.rig && ch.rig.trail; if (!tr || tr.length < 2 || !tr[tr.length - 1].lv) return;
  const b = ch.buffs || {}, col = b.fire > 0 ? '255,150,70' : b.redLightning > 0 ? '255,56,36' : '206,214,224', at = (q, w) => [lerp(q.bx, q.tx, w), lerp(q.by, q.ty, w)];
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; if (b.invisible > 0) ctx.globalAlpha = 0.3;
  for (let i = 1; i < tr.length; i++) {
    const p = tr[i - 1], c = tr[i]; if (p.cut || !c.lv || c.far !== far) continue;
    const k0 = clamp(1 - p.age / LEVEL_LIFE, 0, 1), k1 = clamp(1 - c.age / LEVEL_LIFE, 0, 1), k = k1 * k1 * c.p; if (k < 0.02) continue;
    for (const [w0, w1, s] of SMEAR) { // the inner edge closes on the tip as it ages: a crescent that tapers
      const a0 = at(p, lerp(1, w0, k0)), a1 = at(p, lerp(1, w1, k0)), c0 = at(c, lerp(1, w0, k1)), c1 = at(c, lerp(1, w1, k1));
      ctx.fillStyle = `rgba(${col},${(s * k).toFixed(3)})`; ctx.beginPath(); ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.lineTo(c1[0], c1[1]); ctx.lineTo(c0[0], c0[1]); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
function drawBladeTrail(ch) {
  const tr = ch.rig && ch.rig.trail; if (!tr || tr.length < 2) return;
  if (tr[tr.length - 1].lv) { drawLevelSmear(ch, false); return; }
  const b = ch.buffs || {}, col = b.fire > 0 ? '255,150,70' : b.redLightning > 0 ? '255,56,36' : '206,214,224';
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  if (b.invisible > 0) ctx.globalAlpha = 0.3;
  for (let i = 1; i < tr.length; i++) {
    const p = tr[i - 1], c = tr[i]; if (p.cut) continue;
    const k = Math.pow(1 - c.age / 0.062, 1.7) * c.p; if (k < 0.02) continue;
    if (c.e && ch.onGround !== false && Math.max(p.ty, c.ty) > ch.y - 14) continue; // no streak scraping along the floor
    if (c.e) { // light cuts: only the last hand-width of steel catches the light, thinning as it dies
      const w = 0.16 * k, ix = q => lerp(q.tx, q.bx, w), iy = q => lerp(q.ty, q.by, w);
      ctx.fillStyle = `rgba(${col},${(0.34 * k).toFixed(3)})`; ctx.beginPath(); ctx.moveTo(ix(p), iy(p)); ctx.lineTo(p.tx, p.ty); ctx.lineTo(c.tx, c.ty); ctx.lineTo(ix(c), iy(c)); ctx.closePath(); ctx.fill(); continue;
    }
    const mx = (p.tx + c.tx) / 2, my = (p.ty + c.ty) / 2, nx = (p.bx + c.bx) / 2, ny = (p.by + c.by) / 2;
    const g = ctx.createLinearGradient(nx, ny, mx, my);
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(0.55, `rgba(${col},${(0.05 * k).toFixed(3)})`); g.addColorStop(0.93, `rgba(${col},${(0.22 * k).toFixed(3)})`); g.addColorStop(1, `rgba(${col},${(0.10 * k).toFixed(3)})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.bx, p.by); ctx.lineTo(p.tx, p.ty); ctx.lineTo(c.tx, c.ty); ctx.lineTo(c.bx, c.by); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Where the fist really is on this armor set's forearm art, and where the guard is on this sword's art,
// so the hand always closes on the handle right behind the guard.
const palmCache = {}, hiltCache = {};
const readAlpha = img => { try { return img.getContext('2d').getImageData(0, 0, img.width, img.height).data; } catch (_) { return null; } };
function palmOf(set) {
  const img = spriteParts[resolveArmorKey('arms', set, 'forearm_fg')], hit = palmCache[set];
  if (hit && hit.img === img) return hit;
  const out = { img, a: 33, l: 3 }, d = img && readAlpha(img);
  if (d) {
    const w = img.width, h = img.height, y0 = Math.floor(h * 0.74), y1 = Math.floor(h * 0.97); let sx = 0, sy = 0, n = 0;
    for (let y = y0; y < y1; y += 2) for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 60) { sx += x; sy += y; n++; }
    const f = PART_FIT.forearm_fg;
    if (n > 20) { out.a = clamp((sy / n / h - f.py) * f.h, 28, 37); out.l = clamp((sx / n / w - f.px) * f.w, -7, 7); }
  }
  return (palmCache[set] = out);
}
function hiltOf(key) {
  const img = spriteParts[key], hit = hiltCache[key];
  if (hit && hit.img === img) return hit.px;
  let px = 0.19; const d = img && readAlpha(img);
  if (d) {
    const w = img.width, h = img.height, lim = Math.floor(w * 0.38), ext = []; let big = 0;
    for (let x = 0; x < lim; x++) { let lo = -1, hi = -1; for (let y = 0; y < h; y += 2) if (d[(y * w + x) * 4 + 3] > 60) { if (lo < 0) lo = y; hi = y; } ext.push(hi - lo); if (x > w * 0.13) big = Math.max(big, hi - lo); }
    let g = Math.floor(w * 0.13); while (g < lim - 1 && ext[g] < big * 0.55) g++;
    px = clamp(g / w - 8.5 / PART_FIT.sword.w, 0.12, 0.24);
  }
  hiltCache[key] = { img, px }; return px;
}
// The chest has one picture, the 3/4 view, for every move (user's choice: no side views). As the body turns with the rig's `twist` it only gets a little narrower
function drawTorso(set, x, y, rot, twist) {
  drawPartWithFit(resolveArmorKey('chest', set), 'torso', x, y, rot, 1 - twist * 0.06);
}
function drawHeldSword(img, key, x, y, ang, len, alpha) {
  if (img && fitOf(key)) { drawBigWeapon(img, key, x, y, ang, len, alpha); return; }
  if (!img) return; const f = PART_FIT.sword;
  ctx.save(); if (alpha < 1) ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(ang); ctx.scale(len, 1);
  ctx.drawImage(img, -f.w * hiltOf(key), -f.h * f.py, f.w, f.h); ctx.restore();
}

// Blood that stays on the steel after a clean hit
const bloodyBlades = {};
function getBloodOverlay(key) {
  const src = spriteParts[key]; if (!src) return null;
  if (bloodyBlades[key] && bloodyBlades[key].src === src) return bloodyBlades[key].c;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'), w = c.width, h = c.height; let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const px = w * (0.46 + 0.54 * Math.pow(rnd(), 0.7)), py = h * (0.32 + rnd() * 0.36);
    x.fillStyle = (noBlood ? ['rgba(14,13,18,0.7)', 'rgba(8,8,12,0.75)', 'rgba(24,22,30,0.55)'] : ['rgba(92,7,7,0.85)', 'rgba(58,3,5,0.9)', 'rgba(122,12,10,0.7)'])[i % 3];
    x.beginPath(); x.ellipse(px, py, w * (0.008 + rnd() * 0.045), h * (0.02 + rnd() * 0.06), (rnd() - 0.5) * 0.5, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0);
  bloodyBlades[key] = { src, c }; return c;
}

// ---- Impact effects -----------------------------------------------------
let hitRamp = 1; const kick = { x: 0, y: 0, vx: 0, vy: 0, z: 0, zv: 0 };
function kickCamera(dx, dy, zoom = 0) { kick.vx += dx * 60; kick.vy += dy * 60; kick.zv += zoom * 60; }
function updateKick(dt) {
  if (dt > 0.02) { const n = Math.ceil(dt / 0.02); for (let i = 0; i < n; i++) updateKick(dt / n); return; } // slow frames: smaller steps, or this spring blows up below 23 fps
  const w = 26, z = 0.62; for (const [p, v] of [['x', 'vx'], ['y', 'vy'], ['z', 'zv']]) { kick[v] += (-w * w * kick[p] - 2 * z * w * kick[v]) * dt; kick[p] += kick[v] * dt; }
}
function spawnDust(x, y, dir, n, size = 1) {
  for (let i = 0; i < n; i++) particles.push({ kind: 'dust', x: x + (Math.random() - 0.5) * 26, y: y - 3, vx: (Math.random() - 0.35) * 110 * dir, vy: -12 - Math.random() * 34, life: 0.35 + Math.random() * 0.4, maxLife: 0.75, size: (7 + Math.random() * 11) * size, color: '#8d8175', floor: y });
}
function spawnSparks(x, y, dx, dy, n, col = '#ffd9a0') {
  for (let i = 0; i < n; i++) { const a = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.7, v = 180 + Math.random() * 560; particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.05 + Math.random() * 0.17, maxLife: 0.20, size: 0.8 + Math.random() * 1.2, color: col, floor: 1e9 }); }
}
// The Earthquake Slam art (Q8) on the floor: used by EVERYTHING that smashes the ground. `w` is how wide the crater is.
// `tell` also shows it to a PvP opponent; leave it off for moves their own game already plays.
function groundSmash(x, y, dir, w, tell = false) {
  const g = groundUnder(x, y - 30); if (!g || Math.abs(g.y - y) > 60) return; // past the edge there is no floor to break
  const h = w * 180 / 185; (tell ? castVfx : spawnVfx)(8, x, g.y - h * 0.335, dir, 0.62, w, h); // native shape, the crater's middle on the ground line
  Object.assign(activeVfx[activeVfx.length - 1], { slope: Math.atan(g.slope), pivot: h * 0.335 });
}
function groundStrike(x, y, dir, sc = 1) {
  groundSmash(x, y, dir, 150 * sc);
  spawnDust(x, y, dir, 9, 1.3 * sc); spawnSparks(x, y - 4, dir * 0.6, -1, 12);
  for (let i = 0; i < 8; i++) particles.push({ kind: 'chip', x, y: y - 4, vx: (Math.random() - 0.3) * 300 * dir, vy: -120 - Math.random() * 260, life: 0.5 + Math.random() * 0.4, maxLife: 0.9, size: 2 + Math.random() * 3.5, color: '#4b443f', floor: y });
  shake = Math.max(shake, 7); kickCamera(0, 7, 0.006);
}
const bleedOf = e => (e && e.kind && CREATURES[e.kind] && CREATURES[e.kind].gore ? CREATURES[e.kind].gore(e) : 1); // how freely he bleeds: a standing bear hardly, a fallen one like a fountain
function sprayBlood(c, heavy, floor, gore = 1) {
  const base = Math.atan2(c.dy, c.dx), cols = ['#5c0808', '#7c0d0d', '#9a1212', '#3f0505'], n = Math.round((heavy ? 64 : 34) * (mobileGfx ? 0.65 : 1) * gore), far = gore > 1 ? 1.25 : 1;
  for (let i = 0; i < n; i++) {
    const jet = i < n * 0.6, a = base + (Math.random() - 0.5) * (jet ? 0.55 : 1.9), v = (jet ? 260 + Math.random() * 520 : 60 + Math.random() * 240) * (heavy ? 1.2 : 0.9) * far;
    particles.push({ kind: 'blood', isBlood: true, x: c.x, y: c.y + (Math.random() - 0.5) * 10, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70, life: 0.7 + Math.random() * 0.6, maxLife: 0.9, size: 0.7 + Math.pow(Math.random(), 2.2) * (jet ? 3.6 : 2.8), color: cols[(Math.random() * 4) | 0], floor: floor + 1 + Math.random() * 9 });
  }
  for (let i = 0; i < (heavy ? 5 : 3); i++) particles.push({ kind: 'mist', x: c.x + c.dx * i * 9, y: c.y + c.dy * i * 9, vx: c.dx * 90, vy: c.dy * 90 - 10, life: 0.16 + Math.random() * 0.12, maxLife: 0.28, size: 12 + Math.random() * 14, color: '#7d0d0d', floor: 1e9 });
}
// ---- The instant of impact: contact, a short hold on the strongest pose, release into the knockback ----------------
// Knockback is already set when the hold begins; time all but stands still, so it only shows once the hold ends.
// Blows that land in quick succession hold for less, so a flurry or a crowd never turns into a slideshow.
let fxClock = 0, lastHold = -9;
function holdHit(sec) {
  if (fxClock - lastHold < 0.22) sec *= 0.45;
  lastHold = fxClock; hitstop = Math.max(hitstop, sec);
}
const hitBursts = [], squirts = [];
function hitBurst(x, y, dx, dy, heavy, steel = false) { if (hitBursts.length > 7) hitBursts.shift(); hitBursts.push({ x, y, ang: Math.atan2(dy, dx), heavy, steel, t: 0, life: heavy ? 0.26 : 0.19, a: Math.random() * 6 }); }
// Flash, shudder, impact star, and a wound that keeps pumping. `tgt` may be anyone: rig figure or creature.
function hitFx(tgt, c, heavy) {
  tgt.hitAt = fxClock; tgt.hitHard = heavy; hitBurst(c.x, c.y, c.dx, c.dy, heavy);
  if (squirts.length > 5) squirts.shift();
  const back = c.dx >= 0 ? -1 : 1; // out of the wound, up and back past the blade, where nothing hides it
  const gore = bleedOf(tgt); if (gore < 1) return; // no wound worth the name
  if (gore > 1) for (let i = -1; i < 2; i++) squirts.push({ who: tgt, ox: c.x - tgt.x + i * 34, oy: c.y - tgt.y, ang: -Math.PI / 2 + i * 0.42 + (Math.random() - 0.5) * 0.4, t: 0, life: 1.0 + Math.random() * 0.4, owed: 14, v: 640 + Math.random() * 160, heavy: true }); // wide open: it spouts
  squirts.push({ who: tgt, ox: c.x - tgt.x, oy: c.y - tgt.y, ang: Math.atan2(-0.95 - Math.random() * 0.5, back * (0.55 + Math.random() * 0.5)), t: 0, life: heavy ? 0.7 : 0.42, owed: heavy ? 16 : 9, v: heavy ? 600 : 480, heavy });
}
const hitShake = ch => { const q = fxClock - (ch.hitAt ?? -9); return hitstop > 0 && q < 0.3 ? ((motionFrame >> 1) & 1 ? 1 : -1) * (ch.hitHard ? 5 : 3.2) * (1 - q / 0.35) : 0; };
const hitGlow = ch => { const q = fxClock - (ch.hitAt ?? -9); return q >= 0 && q < 0.1 ? (ch.hitHard ? 0.24 : 0.17) * (1 - q / 0.1) : 0; };
function updateHitFx(rawDt, dt) {
  fxClock += rawDt;
  for (let i = hitBursts.length - 1; i >= 0; i--) if ((hitBursts[i].t += dt) >= hitBursts[i].life) hitBursts.splice(i, 1);
  for (let i = squirts.length - 1; i >= 0; i--) {
    const s = squirts[i], w = s.who; s.t += dt; if (s.t >= s.life || w.exploded) { squirts.splice(i, 1); continue; }
    const q = s.t / s.life, beat = 0.55 + 0.45 * Math.cos(s.t * 34), x = w.x + s.ox, y = w.y + s.oy, v = s.v * beat * (1 - 0.62 * q);
    s.owed += dt * (s.heavy ? 230 : 185) * (mobileGfx ? 0.5 : 1);
    for (; s.owed >= 1; s.owed--) {
      const a = s.ang + (Math.random() - 0.5) * 0.2, k = v * (0.55 + Math.random() * 0.55);
      particles.push({ kind: 'blood', isBlood: true, x, y, vx: Math.cos(a) * k + w.vx * 0.3, vy: Math.sin(a) * k, life: 0.75 + Math.random() * 0.4, maxLife: 0.9, size: 0.9 + Math.pow(Math.random(), 1.8) * 4 * (1 - q * 0.5), color: ['#8c0c0c', '#a31010', '#700808', '#c01818'][(Math.random() * 4) | 0], floor: (w.floorY ?? w.y) + 1 + Math.random() * 9 });
    }
  }
}
function drawHitBursts() {
  drawParryBursts();
  if (!hitBursts.length) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const b of hitBursts) {
    const q = b.t / b.life, out = 1 - Math.pow(1 - q, 3), k = b.heavy ? 1.2 : 0.85, col = b.steel ? '205,226,255' : '255,214,176';
    ctx.save(); ctx.translate(b.x, b.y);
    const f = clamp(1 - q * 1.7, 0, 1); // white-hot core, gone first
    if (f > 0) { const r = 46 * k, g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(255,248,236,${0.7 * f})`); g.addColorStop(0.3, `rgba(${b.steel ? '150,190,255' : noBlood ? '120,116,130' : '190,40,26'},${0.34 * f})`); g.addColorStop(1, noBlood ? 'rgba(70,68,80,0)' : 'rgba(120,30,20,0)'); ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2); }
    const n = b.heavy ? 11 : 8; ctx.fillStyle = `rgba(${col},${0.55 * (1 - q) * (1 - q)})`; ctx.beginPath(); // spikes thrown out in a ring
    for (let i = 0; i < n; i++) { const w = i / n * Math.PI * 2 + b.a + Math.sin(i * 7.3 + b.a) * 0.22, long = 0.6 + 0.4 * Math.sin(i * 12.9 + b.a * 3), r0 = (16 + 40 * out) * k, r1 = r0 + (8 + 38 * long * long) * k * (1 - q * 0.7), t = 1.5 * k * (1 - q), c = Math.cos(w), s = Math.sin(w); ctx.moveTo(c * r0 - s * t, s * r0 + c * t); ctx.lineTo(c * r1, s * r1); ctx.lineTo(c * r0 + s * t, s * r0 - c * t); }
    ctx.fill();
    ctx.rotate(b.ang); const L = (58 + 50 * out) * k, t = 3.2 * k * (1 - q); ctx.fillStyle = `rgba(255,236,216,${0.75 * (1 - q) * (1 - q)})`; ctx.beginPath(); ctx.moveTo(-L * 0.7, 0); ctx.lineTo(0, -t); ctx.lineTo(L, 0); ctx.lineTo(0, t); ctx.fill(); // the line of the cut
    ctx.restore();
  }
  ctx.restore();
}
// Lunges close to blade distance and stop there, so steel lands on the body instead of running past it
function lungeRoom(ch, near = 98) { // near: how far from him it stops
  let gap = 1e9; const look = o => { const d = (o.x - ch.x) * ch.facing - (o.girth || 0); if (o.hp > 0 && d > -10 && d < gap && Math.abs(o.y - ch.y) < 120) gap = d; };
  if (pvp.mode === 'matched') look(pvp.remote); else if (bout.on || duel()) rivalsHere().forEach(look); else if (gameMode === 'story') { rivalsHere().forEach(look); if (!invading()) { roomEnemies.forEach(look); if (dungeonBoss) look(dungeonBoss); } } else if (enemy.enabled) look(enemy);
  return clamp((gap - near) / 34, 0, 1);
}
// Knock a body around from a blow travelling in world direction `dir`
function jolt(ch, dir, power, contactY) {
  const im = rigOf(ch).imp, f = dir * ch.facing, high = clamp((ch.y - (contactY || ch.y - 104) - 60) / 80, 0, 1);
  im.leanV += f * (3.2 + 2.6 * high) * power; im.headV += f * (4.5 + 4 * high) * power; im.hipV += f * (150 - 60 * high) * power; im.armV += (Math.random() < 0.5 ? -1 : 1) * 4 * power;
  rigOf(ch).struck = 0.05;
}
// Everything that happens the instant a sword bites
function bladeBite(att, tgt, c, heavy) {
  auraBite(att, c.x, c.y);
  sprayBlood(c, heavy, tgt.floorY ?? tgt.y, bleedOf(tgt)); hitFx(tgt, c, heavy); if (heavy) spawnSparks(c.x, c.y, -c.dx, -0.5, 4, '#fff1d6');
  jolt(tgt, att.facing, heavy ? 1.5 : 0.95, c.y);
  att.bladeBlood = Math.min(1, (att.bladeBlood || 0) + (heavy ? 0.32 : 0.18));
  holdHit(heavy ? 0.13 : 0.07); shake = Math.max(shake, heavy ? 9 : 4);
  kickCamera(c.dx * (heavy ? 9 : 4), c.dy * (heavy ? 7 : 3), heavy ? 0.010 : 0.003);
}
// ---- Guard and parry, the same for everything that can hit you ----
const BLOCK_COST = { light: 42, heavy: 65, hold: 8 }; // stamina per blow caught, and per second with the guard up
const PARRY_WINDOW = 0.36; // seconds after the press in which a blow is turned aside
const spendGuard = heavy => { player.stamina = Math.max(0, player.stamina - (heavy ? BLOCK_COST.heavy : BLOCK_COST.light) * guardCost()); }; // a heavier shield takes more of it (js/stats.js)
const isParrying = ch => ch.state === 'parry' && ch.stateTime < PARRY_WINDOW;
const isStunned = ch => ch.state === 'parried' || ch.state === 'stun' || Boolean(ch.parried && ch.state.startsWith('hurt'));
// Strength of the blue glow, 0 to 1: flares on the parry, throbs, dies as the stun runs out
function stunGlow(ch) {
  if (!isStunned(ch)) return 0;
  const t = ch.stateTime, T = ch.state === 'stun' ? 3.1 : ch.kind ? ch.stagger : ANIMS.parried.dur;
  return clamp(t / 0.05, 0, 1) * clamp((T - t) / 0.3, 0, 1) * (0.78 + 0.22 * Math.sin(t * 9) + 0.5 * Math.exp(-t * 6)) / 1.2;
}
function parryFx(ch) {
  const x = ch.x + ch.facing * 44, y = ch.y - 114;
  AUDIO.playAttack('parry_success'); spawnSparks(x, y, ch.facing, -0.4, 26, '#ffc46b'); spawnSparks(x, y, ch.facing, -0.9, 10, '#fff1d6');
  parryBursts.push({ who: ch, x: ch.x + ch.facing * 72, y: ch.y - 118, facing: ch.facing, at: fxClock });
  holdHit(0.13); shake = Math.max(shake, 9); kickCamera(ch.facing * 6, 0, 0.008);
}
// `by` turned aside the blow of `att`, who now stands stunned. The dragon has his own stun (js/dragon.js).
function parryStun(att, by) {
  parryFx(by); const dir = att.x >= by.x ? 1 : -1;
  if (canTopple(att) || (att.kind === 'bear' && att.state === 'down')) { if (att.state !== 'down') toppleBear(att); if (by === player) tellStun(att); return; } // his leap turned aside: down he goes (js/beasts.js)
  if (att.kind) { startAction(att, 'hurt_heavy'); att.parried = true; att.stagger = ANIMS.parried.dur; }
  else startAction(att, 'parried');
  att.vx = dir * 190; att.hitApplied = true;
  if (by === player) tellStun(att);
}
// Steel on shield: the swing is stopped dead and both fighters feel it
function bladeClash(att, tgt, heavy) {
  const x = tgt.x + tgt.facing * 40, y = tgt.y - 112;
  spawnSparks(x, y, tgt.facing, -0.5, heavy ? 26 : 15); jolt(tgt, att.facing, heavy ? 1.1 : 0.7, y); jolt(att, -att.facing, 0.55, y);
  rigOf(tgt).imp.guardV -= heavy ? 520 : 380; wardHit(tgt);
  const a = ANIMS[att.state]; if (a && a.contact) { rigOf(att).rebound = { t: att.stateTime }; att.hitApplied = true; }
  if (!spriteParts.guard_3_3) hitBurst(x, y, -tgt.facing, 0, heavy, true); // the ward has its own flash
  holdHit(heavy ? 0.09 : 0.055); shake = Math.max(shake, heavy ? 8 : 4); kickCamera(att.facing * (heavy ? 7 : 3), 0);
}
// Phones stamp ready-made pictures: building a gradient or a path for every puff and drop, every frame, is slow there
const stampCv = {};
function stamp(id, w, h, paint) { if (!stampCv[id]) { const c = makeCanvas(w, h); paint(c.getContext('2d'), w, h); stampCv[id] = c; } return stampCv[id]; }
const puffStamp = kind => stamp(kind, 64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32), rgb = kind === 'mist' ? '120,12,12' : '150,136,122'; g.addColorStop(0, `rgba(${rgb},${kind === 'mist' ? 0.30 : 0.26})`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const dropStamp = () => stamp('drop', 32, 16, x => { x.fillStyle = '#6e0808'; x.beginPath(); x.ellipse(16, 8, 16, 8, 0, 0, Math.PI * 2); x.fill(); });
// Phones make what a first hit needs before it happens, one piece a frame. Called every frame by tick()
let warmAt = 0;
function warmHitArt() {
  if (motionFrame < warmAt) return; warmAt = motionFrame + 1;
  if (!stampCv.mist) { puffStamp('mist'); return; } if (!stampCv.dust) { puffStamp('dust'); return; } if (!stampCv.drop) { dropStamp(); return; }
  if (gameMode === 'story' && warmRocks()) return;
  if (gameMode === 'story') for (const e of roomEnemies) if (CREATURE_CHUNKS[e.kind] && !chunkArt[e.kind] && chunksOf(e.kind)) return;
  for (const c of [player, ...(gameMode === 'story' ? roomEnemies : [enemy])]) { const k = c.gear && 'sword_' + c.gear.sword; if (k && spriteParts[k] && !(bloodyBlades[k] && bloodyBlades[k].src === spriteParts[k])) { getBloodOverlay(k); return; } }
  warmAt = motionFrame + 60; // all there: look again in a second, for new gear and new enemies
}
function drawParticle(pt) {
  if (noBlood && isBloodBit(pt)) { drawSmokeBit(pt); return; } // js/no-blood.js
  const a = clamp(pt.life / pt.maxLife, 0, 1); ctx.globalAlpha = a; ctx.fillStyle = pt.color;
  if (pt.kind === 'spark' || pt.kind === 'blood') {
    const sp = Math.hypot(pt.vx, pt.vy), l = pt.kind === 'spark' ? Math.min(26, sp * 0.035) : Math.min(13, sp * 0.017);
    if (pt.kind === 'blood') ctx.globalAlpha = Math.min(1, a * 1.6);
    ctx.strokeStyle = pt.color; ctx.lineWidth = pt.size; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x - pt.vx / (sp || 1) * l, pt.y - pt.vy / (sp || 1) * l); ctx.stroke();
  } else if (mobileGfx && (pt.kind === 'dust' || pt.kind === 'mist')) {
    const rad = pt.size * (2.2 - a * 0.9); ctx.drawImage(puffStamp(pt.kind), pt.x - rad, pt.y - rad, rad * 2, rad * 2);
  } else if (pt.kind === 'dust' || pt.kind === 'mist') {
    const rad = pt.size * (2.2 - a * 0.9), g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rad), rgb = pt.kind === 'mist' ? '120,12,12' : '150,136,122';
    g.addColorStop(0, `rgba(${rgb},${pt.kind === 'mist' ? 0.30 : 0.26})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2); ctx.fill();
  } else ctx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
}
function stepParticle(pt, dt) {
  if (noBlood && isBloodBit(pt)) { stepSmokeBit(pt, dt); return; }
  const soft = pt.kind === 'dust' || pt.kind === 'mist';
  pt.x += pt.vx * dt; pt.y += pt.vy * dt;
  if (soft) { const d = Math.pow(0.05, dt); pt.vx *= d; pt.vy *= d; } else pt.vy += (pt.isBlood ? 1150 : 620) * dt;
  const fl = typeof pt.floor === 'number' ? pt.floor : groundY;
  if (!soft && pt.y >= fl && (pt.isBlood || pt.kind === 'chip')) {
    pt.y = fl;
    if (pt.kind === 'blood') { if (bloodDecals.length < (mobileGfx ? 90 : 160)) bloodDecals.push({ drop: true, x: pt.x, y: fl, w: pt.size * (2.5 + Math.random() * 4), h: pt.size * 1.3, life: 6, maxLife: 6, grow: 0.6 }); pt.life = 0; }
    else { pt.vx *= 0.4; pt.vy = pt.kind === 'chip' ? -Math.abs(pt.vy) * 0.3 : 0; }
  }
  pt.life -= dt;
}

// =========================================================================
// 3. SKELETAL RENDERER (MODULAR 42-SET ARMOR)
// =========================================================================
function drawPartWithFit(spriteKey, fitKey, x, y, rot, scaleX = 1, scaleY = 1, alpha = 1) {
  const img = spriteParts[spriteKey], fit = PART_FIT[fitKey];
  if (!img || !fit) return;
  const drawW = fit.w;
  const drawH = fit.preserveAspect ? drawW * (img.height / Math.max(1, img.width)) : fit.h;
  ctx.save();
  if (alpha < 1) ctx.globalAlpha = alpha;
  ctx.translate(x, y); ctx.rotate(rot + fit.rotOff); ctx.scale(scaleX, scaleY);
  ctx.drawImage(img, -drawW * fit.px, -drawH * fit.py, drawW, drawH);
  ctx.restore();
}

// Every loose piece of a figure is drawn through here: its name, its joint and the angle of its picture. Select Piece (js/piece-editor.js) sets `pieceDesk` while it draws; in the game it is null
let pieceDesk = null;
const onPiece = (id, x, y, rot, draw) => { if (pieceDesk) pieceDesk.draw(id, x, y, rot, draw); else draw(); };
const partPiece = (id, key, fit, x, y, rot, sx = 1, sy = 1) => onPiece(id, x, y, rot + (PART_FIT[fit] ? PART_FIT[fit].rotOff : 0), () => drawPartWithFit(key, fit, x, y, rot, sx, sy));

function resolveArmorKey(prefix, setNum, suffix = '') {
  const k = suffix ? `${prefix}_${setNum}_${suffix}` : `${prefix}_${setNum}`;
  if (spriteParts[k]) return k;
  return suffix ? `${prefix}_1_${suffix}` : `${prefix}_1`;
}

const HEAD_FORWARD = 4; // over the middle of the collar, not its back (user's choice)
// User's rule: the far forearm NEVER sticks out behind his back with its upper arm hidden by the chest. There the upper arm turns forward about its shoulder until the elbow is covered, and the
// forearm points from the new elbow to the hand. A hand on a grip (`held` 1) stays there: shoulder and elbow come to it. An elbow up above the shoulders is in plain view and left alone.
const BACK_ELBOW = 3, FAR_GIVE = 9; // how far back elbow and free hand may be, from the hips along the chest's own forward; how far the shoulder may give for a held grip
function tuckFarArm(pose, arm, x, y, hx, hy, held) {
  const lean = pose.torsoLean, s = Math.sin(lean), c = Math.cos(lean), U = RIG.upperArmLen, L = RIG.forearmLen, ahead = (px, py) => (px - pose.hipX) * c + (py - pose.hipY) * s;
  const most = Math.acos(clamp((BACK_ELBOW - ahead(x, y)) / U, -1, 1)); let a = (arm.upperAngle - lean) % (Math.PI * 2); if (a < -Math.PI / 2) a += Math.PI * 2; else if (a > Math.PI * 1.5) a -= Math.PI * 2;
  const k = a > most ? 1 - smoothstep((a - Math.PI - 0.6) / 0.5) : 0; if (k <= 0) return { arm, x, y };
  const up = lerp(a, most, k) + lean, back = Math.max(0, BACK_ELBOW - ahead(hx, hy)) * k * (1 - held); hx += back * c; hy += back * s;
  let jx = x + Math.cos(up) * U, jy = y + Math.sin(up) * U; const low = Math.atan2(hy - jy, hx - jx); let ex = jx + Math.cos(low) * L, ey = jy + Math.sin(low) * L;
  if (held > 0) { const gx = (hx - ex) * held, gy = (hy - ey) * held, g = Math.hypot(gx, gy), m = g > FAR_GIVE ? FAR_GIVE / g : 1; x += gx * m; y += gy * m; jx += gx * m; jy += gy * m; ex += gx * m; ey += gy * m; }
  return { arm: { ...arm, jx, jy, ex, ey, upperAngle: up, lowerAngle: low }, x, y };
}

// ---- Necks (sets 31 to 42) ----
// Their collars stand open, and their helmets end at the chin with nothing below: the head seemed to float (the user noticed). So a neck comes up out of the collar: the face's own, or a dark hood under a helmet.
// COLLARS: the front edge of the opening, left to right, as x, y pairs in parts of the chest's picture. The neck only shows above it, so it stands IN the collar. `hood` is the cloth's color
const COLLARS = {
  31: { hood: '#2c231d', rim: [0.39, 0.035, 0.42, 0.085, 0.49, 0.125, 0.60, 0.163, 0.655, 0.14, 0.695, 0.085] },
  32: { hood: '#23242c', rim: [0.405, 0.035, 0.43, 0.085, 0.50, 0.14, 0.61, 0.165, 0.66, 0.145, 0.695, 0.095] },
  33: { hood: '#2b2c30', rim: [0.40, 0.11, 0.42, 0.15, 0.48, 0.20, 0.60, 0.228, 0.66, 0.205, 0.69, 0.165] },
  34: { hood: '#35271c', rim: [0.41, 0.125, 0.44, 0.165, 0.49, 0.20, 0.548, 0.207, 0.58, 0.25, 0.61, 0.205, 0.64, 0.19, 0.655, 0.15] },
  35: { hood: '#3a2f22', rim: [0.415, 0.045, 0.45, 0.095, 0.50, 0.125, 0.57, 0.147, 0.59, 0.21, 0.628, 0.21, 0.635, 0.145, 0.665, 0.115, 0.68, 0.075] },
  36: { hood: '#2e2a26', rim: [0.41, 0.05, 0.44, 0.105, 0.50, 0.155, 0.62, 0.178, 0.67, 0.155, 0.70, 0.11] },
  37: { hood: '#252c34', rim: [0.405, 0.085, 0.43, 0.13, 0.49, 0.17, 0.62, 0.208, 0.68, 0.175, 0.705, 0.135] },
  38: { hood: '#2b3a46', rim: [0.425, 0.145, 0.46, 0.19, 0.53, 0.235, 0.62, 0.24, 0.67, 0.215, 0.685, 0.18] },
  39: { hood: '#33281b', rim: [0.41, 0.13, 0.45, 0.185, 0.50, 0.215, 0.56, 0.245, 0.62, 0.28, 0.65, 0.255, 0.66, 0.235, 0.70, 0.205, 0.71, 0.17] },
  40: { hood: '#222b3c', rim: [0.415, 0.04, 0.44, 0.08, 0.50, 0.115, 0.60, 0.13, 0.66, 0.11, 0.685, 0.075] },
  41: { hood: '#33201d', rim: [0.435, 0.03, 0.47, 0.075, 0.58, 0.205, 0.63, 0.12, 0.65, 0.06] },
  42: { hood: '#282234', rim: [0.407, 0.101, 0.459, 0.144, 0.501, 0.165, 0.554, 0.196, 0.606, 0.188, 0.648, 0.223, 0.674, 0.207, 0.711, 0.165] }
};
// The same for chests 1 to 30, under a HELMET only: an open chin over a low collar (30, 26 and 25 above all) showed the world between them. Bare heads are drawn as before
const HELMET_COLLARS = {
  1: { hood: '#25262b', rim: [0.375, 0.047, 0.412, 0.096, 0.512, 0.137, 0.625, 0.163, 0.713, 0.167, 0.757, 0.107] },
  2: { hood: '#25262b', rim: [0.395, 0.06, 0.45, 0.111, 0.555, 0.141, 0.6, 0.186, 0.655, 0.156, 0.71, 0.106] },
  3: { hood: '#30271c', rim: [0.43, 0.069, 0.475, 0.11, 0.575, 0.146, 0.675, 0.142, 0.725, 0.096] },
  4: { hood: '#2a211b', rim: [0.4, 0.107, 0.475, 0.186, 0.562, 0.258, 0.63, 0.301, 0.665, 0.239, 0.695, 0.138] },
  5: { hood: '#2a211b', rim: [0.395, 0.069, 0.455, 0.118, 0.595, 0.153, 0.625, 0.227, 0.65, 0.163, 0.703, 0.099] },
  6: { hood: '#25262b', rim: [0.395, 0.061, 0.463, 0.113, 0.575, 0.155, 0.67, 0.151, 0.7, 0.108] },
  7: { hood: '#232a20', rim: [0.385, 0.071, 0.438, 0.137, 0.55, 0.19, 0.645, 0.18, 0.69, 0.114] },
  8: { hood: '#2a211b', rim: [0.388, 0.039, 0.425, 0.088, 0.512, 0.131, 0.613, 0.146, 0.69, 0.112] },
  9: { hood: '#2a211b', rim: [0.37, 0.053, 0.445, 0.115, 0.545, 0.158, 0.595, 0.221, 0.645, 0.173, 0.725, 0.115] },
  10: { hood: '#2a211b', rim: [0.39, 0.053, 0.445, 0.102, 0.537, 0.136, 0.637, 0.141, 0.69, 0.107] },
  11: { hood: '#25262b', rim: [0.4, 0.049, 0.455, 0.102, 0.555, 0.141, 0.613, 0.151, 0.695, 0.097] },
  12: { hood: '#2a211b', rim: [0.388, 0.051, 0.45, 0.107, 0.555, 0.148, 0.605, 0.168, 0.655, 0.148, 0.695, 0.097] },
  13: { hood: '#33201d', rim: [0.38, 0.046, 0.45, 0.107, 0.562, 0.148, 0.605, 0.163, 0.65, 0.148, 0.7, 0.092] },
  14: { hood: '#25262b', rim: [0.39, 0.054, 0.45, 0.103, 0.537, 0.13, 0.637, 0.133, 0.7, 0.093] },
  15: { hood: '#25262b', rim: [0.385, 0.042, 0.438, 0.098, 0.53, 0.14, 0.637, 0.154, 0.703, 0.107] },
  16: { hood: '#2a211b', rim: [0.395, 0.055, 0.438, 0.123, 0.512, 0.182, 0.637, 0.195, 0.713, 0.169, 0.74, 0.106] },
  17: { hood: '#25262b', rim: [0.375, 0.05, 0.445, 0.105, 0.562, 0.145, 0.595, 0.214, 0.625, 0.16, 0.698, 0.11] },
  18: { hood: '#25262b', rim: [0.37, 0.046, 0.43, 0.096, 0.537, 0.132, 0.59, 0.198, 0.63, 0.147, 0.685, 0.096] },
  19: { hood: '#2a211b', rim: [0.375, 0.045, 0.43, 0.099, 0.53, 0.144, 0.6, 0.164, 0.655, 0.139, 0.695, 0.099] },
  20: { hood: '#25262b', rim: [0.395, 0.039, 0.45, 0.098, 0.545, 0.137, 0.645, 0.147, 0.703, 0.103] },
  21: { hood: '#25262b', rim: [0.41, 0.049, 0.45, 0.097, 0.525, 0.13, 0.625, 0.146, 0.688, 0.114] },
  22: { hood: '#25262b', rim: [0.345, 0.051, 0.4, 0.113, 0.512, 0.159, 0.637, 0.185, 0.725, 0.18, 0.757, 0.134] },
  23: { hood: '#25262b', rim: [0.395, 0.044, 0.445, 0.103, 0.525, 0.148, 0.625, 0.167, 0.71, 0.133] },
  24: { hood: '#25262b', rim: [0.385, 0.047, 0.438, 0.109, 0.53, 0.151, 0.625, 0.161, 0.698, 0.119] },
  25: { hood: '#25262b', rim: [0.38, 0.065, 0.43, 0.131, 0.525, 0.186, 0.6, 0.196, 0.685, 0.146] },
  26: { hood: '#25262b', rim: [0.388, 0.098, 0.445, 0.156, 0.537, 0.195, 0.625, 0.21, 0.695, 0.171] },
  27: { hood: '#2a211b', rim: [0.395, 0.038, 0.45, 0.098, 0.53, 0.136, 0.637, 0.152, 0.703, 0.119] },
  28: { hood: '#25262b', rim: [0.385, 0.043, 0.45, 0.113, 0.555, 0.161, 0.645, 0.177, 0.713, 0.134] },
  29: { hood: '#25262b', rim: [0.39, 0.052, 0.438, 0.109, 0.525, 0.155, 0.625, 0.171, 0.703, 0.13] },
  30: { hood: '#221f24', rim: [0.385, 0.136, 0.438, 0.202, 0.53, 0.254, 0.613, 0.277, 0.655, 0.286, 0.71, 0.216] }
};
// How a helmet sits: size, forward, down, turn. Horns, antlers and fur took up the height every helmet is cut to, so the heads under them came out too small
const HELMET_SEAT = { 31: [1.12, 0, 6, 0], 34: [1.10, 0, 5, 0], 32: [1.08, 0, 1, 0], 38: [1.12, 0, 4, 0], 39: [1.16, 0, 2, 0], 41: [1.10, 0, 1, 0], 42: [1.12, 1, 4, -0.16] };
// A head without its bare neck and shoulders: face, beard and long hair hang in FRONT of the collar. Parts of the head's picture; hair is told from skin by its color
const CHIN = 0.70, NAPE = 0.62, BEARDED = { beard_rugged: 0.83, elder_beard: 0.82, elder_alt: 0.80 }, LONG_HAIR = { elf_dark: 'dark', vampire_pale: 'dark', woman_braid: 'dark', woman_long: 'dark', elf_silver: 'grey' }, faceCache = {};
function faceOf(key) {
  const img = spriteParts[key], hit = faceCache[key]; if (hit && hit.img === img) return hit.c;
  const id = key.slice(key.indexOf('_') + 1), w = img.width, h = img.height, c = document.createElement('canvas'), x2 = c.getContext('2d'), kind = LONG_HAIR[id]; c.width = w; c.height = h; x2.drawImage(img, 0, 0);
  let D = null; if (kind) try { D = x2.getImageData(0, 0, w, h); } catch (_) { D = null; }
  x2.clearRect(0, 0, w, h); x2.save(); x2.beginPath(); x2.rect(0, 0, w, h * NAPE); x2.rect(w * 0.36, h * 0.3, w, h * ((BEARDED[id] || CHIN) - 0.3)); x2.clip(); x2.drawImage(img, 0, 0); x2.restore();
  if (D) {
    const d = D.data, y0 = Math.floor(h * NAPE) - 4, hair = new Uint8Array(w * h), core = new Uint8Array(w * h);
    for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); if (d[i + 3] > 60 && (kind === 'grey' ? (hi - lo) / (hi + 1) < 0.13 : hi < 95)) hair[y * w + x] = 1; }
    const near = (map, x, y, r) => { let n = 0; for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) n += map[v * w + u]; return n; };
    for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) if (near(hair, x, y, 2) > 18) core[y * w + x] = 1; // a lock, not the thin outline of a shoulder
    for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) if (!hair[y * w + x] || !near(core, x, y, 2)) d[(y * w + x) * 4 + 3] = 0;
    const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').putImageData(D, 0, 0); x2.drawImage(t, 0, y0 + 4, w, h - y0 - 4, 0, y0 + 4, w, h - y0 - 4);
  }
  faceCache[key] = { img, c }; return c;
}
// Helmets he shows under (user's wish): his own face behind the opening, his own bare neck below instead of the hood. All in pixels of the helmet's 180 x 180 picture
// `at`: where his eyes come to lie, `s`: size of the head, `open`: the painted-over opening that is cut out, `below`: where the neck may show (nothing may stick out beside the helmet)
const HELMET_FACE = {
  35: { at: [109, 97], s: 0.98, open: [78, 94, 84, 91.5, 100, 90.5, 106, 93, 108.5, 104, 107.5, 112, 114, 121, 119, 113, 118, 100, 118, 93, 123, 90.5, 131, 92, 132, 100, 131, 109, 126, 117, 124, 130, 122, 145, 119, 152, 119, 163, 100, 163, 100, 152, 93, 143, 92, 133, 93, 118, 88, 113, 80, 106], below: [62, 140, 130, 140, 130, 270, 62, 270] },
  36: { at: [113, 86], s: 0.98, below: [64, 140, 140, 138, 140, 270, 64, 270] },
  37: { at: [118, 86], s: 0.98, open: [110, 104, 114.5, 104, 114.5, 108, 120, 111, 126, 107, 130, 104, 129, 120, 128, 150, 127, 163, 111, 163, 110, 150, 109, 120], below: [64, 140, 136, 140, 136, 270, 64, 270] },
  41: { at: [101, 79], s: 0.94, below: [62, 110, 86, 112, 99, 132, 121, 126, 125, 140, 125, 270, 62, 270] }
};
const EYES = { bald_scar: [0.68, 0.35], beard_rugged: [0.67, 0.37], tiefling: [0.63, 0.455], woman_short: [0.60, 0.37] }, underCache = {};
// { helm: the helmet with its opening cut out, back: head and neck, front: what hangs over the collar }, or null
function underHelmet(helmet, headId) {
  const F = HELMET_FACE[helmet], hi = spriteParts['helmet_' + helmet], im = spriteParts['head_' + headId]; if (!F || !hi || !im) return null;
  const id = helmet + headId, hit = underCache[id]; if (hit && hit.im === im && hit.hi === hi) return hit;
  const path = (x, P) => { for (let i = 0; i < P.length; i += 2) x[i ? 'lineTo' : 'moveTo'](P[i], P[i + 1]); x.closePath(); }, [ex, ey] = EYES[headId] || [0.63, 0.37], k = hi.width / 180;
  const helm = makeCanvas(hi.width, hi.height), h2 = helm.getContext('2d'); h2.drawImage(hi, 0, 0); h2.scale(k, k);
  if (F.open) { const g = h2.createLinearGradient(0, 88, 0, 140); g.addColorStop(0, 'rgba(0,0,0,0.66)'); g.addColorStop(1, 'rgba(0,0,0,1)'); h2.globalCompositeOperation = 'destination-out'; h2.fillStyle = g; h2.beginPath(); path(h2, F.open); h2.fill(); } // a third of the painted dark stays: shade under the brim
  const beard = BEARDED[headId] ? [0.44, 0.52, 0.82, 0.52, 0.82, 0.86, 0.60, 0.86, 0.47, 0.74].map((v, i) => F.at[i & 1] + (v - (i & 1 ? ey : ex)) * 180 * F.s) : null;
  const layer = (pic, low) => {
    if (!F.open && !low) return null; const c = makeCanvas(hi.width, Math.round(hi.height * 1.5)), x = c.getContext('2d'), w = 180 * F.s; x.scale(k, k); x.drawImage(pic, F.at[0] - ex * w, F.at[1] - ey * w, w, w);
    x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, 132, 0, 176); g.addColorStop(0, 'rgba(6,5,8,0.5)'); g.addColorStop(1, 'rgba(6,5,8,0)'); x.fillStyle = g; x.beginPath(); path(x, F.below); x.fill(); // the helmet's shadow on his neck
    if (headId.startsWith('elf_')) { const y = v => F.at[1] + (v - ey) * w, q = x.createLinearGradient(0, y(0.77), 0, y(0.85)); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, '#000'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = q; x.fillRect(0, y(0.77), 180, 200); } // their pictures end higher up the neck, in a straight line: it sinks into the dark of the collar
    x.globalCompositeOperation = 'destination-in'; x.fillStyle = '#000'; x.beginPath(); if (F.open) path(x, F.open); if (low) path(x, low); x.fill('nonzero'); return c;
  };
  return (underCache[id] = { im, hi, helm, back: layer(im, F.below), front: layer(faceOf('head_' + headId), beard) }); // over the collar hangs only a beard: neck and long hair stay in it
}
// Everything above the collar's front edge, in the chest's own space
function collarClip(C, x, y, rot, wide) {
  const f = PART_FIT.torso, r = C.rim, n = r.length, px = i => (r[i] - f.px) * f.w * wide, py = i => (r[i + 1] - f.py) * f.h;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath(); ctx.moveTo(px(0) - 14, py(0) - 60); for (let i = 0; i < n; i += 2) ctx.lineTo(px(i), py(i)); ctx.lineTo(px(n - 2) + 14, py(n - 2) - 60); ctx.closePath(); ctx.restore(); ctx.clip();
}
function drawNeckedHead(key, fit, set, helmet, hipX, hipY, lean, twist, x, y, rot, headId) {
  const C = COLLARS[set] || (helmet && HELMET_COLLARS[set]), seat = helmet && HELMET_SEAT[helmet], wide = 1 - twist * 0.06, put = () => (seat ? drawPartWithFit(key, fit, x + seat[1], y + seat[2], rot + seat[3], seat[0], seat[0]) : drawPartWithFit(key, fit, x, y, rot));
  if (!C || !spriteParts['chest_' + set]) { put(); return; }
  const U = helmet ? underHelmet(helmet, headId) : null, lay = (img, tall) => { const q = PART_FIT.helmet, z = seat || [1, 0, 0, 0]; ctx.save(); ctx.translate(x + z[1], y + z[2]); ctx.rotate(rot + z[3] + q.rotOff); ctx.scale(z[0], z[0]); ctx.drawImage(img, -q.w * q.px, -q.h * q.py, q.w, q.h * tall); ctx.restore(); };
  const f = PART_FIT.torso, r = C.rim, n = r.length, s = Math.sin(lean), c = Math.cos(lean), at = (u, v) => { const a = (u - f.px) * f.w * wide, b = (v - f.py) * f.h; return [hipX + a * c - b * s, hipY + a * s + b * c]; };
  ctx.save(); collarClip(C, hipX, hipY, lean, wide);
  if (helmet) { // the hood: from inside the collar up into the helmet, so it bends with both
    const hs = Math.sin(rot), hc = Math.cos(rot), up = (a, b) => [x + a * hc - b * hs, y + a * hs + b * hc], A = at(r[0] + 0.015, r[1] + 0.02), B = at(r[n - 2] - 0.015, r[n - 1] + 0.02), low = at((r[0] + r[n - 2]) / 2, 0.34), P = up(-12, -22), Q = up(11, -22);
    const g = ctx.createLinearGradient(A[0], A[1], B[0], B[1]); g.addColorStop(0, '#0b0a0d'); g.addColorStop(0.3, C.hood); g.addColorStop(0.62, C.hood); g.addColorStop(1, '#0b0a0d');
    ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.lineTo(A[0], A[1]); ctx.lineTo(low[0] - 8, low[1]); ctx.lineTo(low[0] + 8, low[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(Q[0], Q[1]); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#08070a'; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; for (const k of [0.3, 0.55, 0.78]) { ctx.beginPath(); ctx.moveTo(lerp(P[0], Q[0], k), lerp(P[1], Q[1], k)); ctx.lineTo(lerp(A[0], B[0], k), lerp(A[1], B[1], k) + 7); ctx.stroke(); }
    if (U) lay(U.back, 1.5);
  } else put();
  ctx.restore();
  if (U) { if (U.front) lay(U.front, 1.5); lay(U.helm, 1); return; }
  if (helmet) { put(); return; }
  const face = faceOf(key), h = PART_FIT.head; ctx.save(); ctx.translate(x, y); ctx.rotate(rot + h.rotOff); ctx.drawImage(face, -h.w * h.px, -h.h * h.py, h.w, h.h); ctx.restore();
}

function drawFigure(ch, pose, debugMode, isSprinting = false) {
  if (ch.kind) { onPiece('body', ch.x, ch.y, 0, () => drawCreature(ch)); return; }
  wantGear(ch.gear); if (drakeOn(ch)) { onPiece('body', ch.x, ch.y, 0, () => drawDrake(ch)); return; } // fetches art the first time a piece is worn
  if (pieceDesk) pose = pieceDesk.pose(ch, pose);
  if (mounted(ch)) { // on the dragon's back (js/bow-arts.js)
    if (!ch.seated) { // his far leg first, then the dragon over it, then the rest of him
      const seat = part => { ctx.save(); ctx.translate(0, -(mountRise(ch) - 64)); ch.seated = part; try { drawFigure(ch, pose, debugMode, false); } finally { ch.seated = false; ctx.restore(); } };
      seat('far'); drawMount(ch); seat('near'); return;
    }
    pose = seatPose(pose);
  }
  const turned = pose.turn < 0; if (turned) pose = turnedBody(pose);
  const chestSet = ch.gear.chest || 1;
  const armsSet = ch.gear.arms || 1;
  const legsSet = ch.gear.legs || 1;
  const isInvis = Boolean(ch.buffs && ch.buffs.invisible > 0);

  // A struck body shudders on the blade during the freeze
  const rig = rigOf(ch), shudder = hitShake(ch);
  ctx.save(); ctx.translate(ch.x + shudder, ch.y); ctx.scale(turned ? -ch.facing : ch.facing, 1);
  if (isInvis) ctx.globalAlpha = (ch === player ? 0.24 : 0.06);
  if (Math.abs(pose.bodyRoll) > 0.001) {
    ctx.translate(pose.hipX, pose.hipY - 12); ctx.rotate(pose.bodyRoll); ctx.translate(-pose.hipX, -(pose.hipY - 12));
  }

  const hipX = pose.hipX, hipY = pose.hipY;
  const spineSin = Math.sin(pose.torsoLean), spineCos = Math.cos(pose.torsoLean);
  const headX = hipX + spineSin * RIG.neckAttachLen + spineCos * HEAD_FORWARD, headY = hipY - spineCos * RIG.neckAttachLen + spineSin * HEAD_FORWARD;
  const twoHand = clamp(pose.twoHand || 0, 0, 1), twist = clamp(pose.twist || 0, -1, 1);

  let bgLeg = solve2BoneIK(hipX + RIG.bgHipX, hipY + 2, pose.bgFootX, pose.bgFootY, RIG.thighLen, RIG.shinLen, +1);
  let fgLeg = solve2BoneIK(hipX + RIG.fgHipX, hipY + 2, pose.fgFootX, pose.fgFootY, RIG.thighLen, RIG.shinLen, +1);
  if (pieceDesk) { bgLeg = pieceDesk.limb('leg_far', bgLeg, hipX + RIG.bgHipX, hipY + 2, RIG.thighLen, RIG.shinLen, 1); fgLeg = pieceDesk.limb('leg_near', fgLeg, hipX + RIG.fgHipX, hipY + 2, RIG.thighLen, RIG.shinLen, 1); }
  const drawFarLeg = () => {
    partPiece('thigh_far', resolveArmorKey('legs', legsSet, 'thigh_bg'), 'thigh_bg', hipX + RIG.bgHipX, hipY + 2, bgLeg.upperAngle);
    partPiece('boot_far', resolveArmorKey('legs', legsSet, 'boot_bg'), 'boot_bg', bgLeg.ex, bgLeg.ey, pose.bgFootAng);
    partPiece('shin_far', resolveArmorKey('legs', legsSet, 'shin_bg'), 'shin_bg', bgLeg.jx, bgLeg.jy, bgLeg.lowerAngle);
  };
  if (ch.seated === 'far') { drawFarLeg(); ctx.restore(); return; }

  // Shoulders, sword arm and blade all come from one solver so trails and hits match what is drawn
  const upper = solveSwordArm(pose, ch.onGround !== false && pose.deadLevel < 0.05, ARM_SINK);
  const { fgShX, fgShY, bgShX, bgShY, fistX, fistY } = upper;
  const fgArm = upper.arm, effSwordAng = upper.ang, bladeLen = upper.len;
  // Off-hand 2H grip sits right below the main hand on the pommel
  const wKind = holds(ch), gripGap = wKind === 'sword' ? 11 : WEAPON_FIT[wKind].gap, bow = wKind === 'bow', slung = twoHanded(ch.gear);
  // Carried on the shoulder, the off arm comes out in front of the chest and down onto the end of the grip (user's choice) instead of folding away behind the body. 0..1, follows the blade so that it never snaps
  const reach = wKind === 'greatsword' && !(twoHand > 0.5 && Math.sin(pose.armAng) < 0.2) ? twoHand * smoothstep((-Math.cos(effSwordAng) - 0.05) / 0.4) * smoothstep((-Math.sin(effSwordAng) - 0.2) / 0.3) : 0;
  const offGap = lerp(gripGap, 25, reach), offShX = bgShX + 4 * reach;
  const hiltGripX = fistX + Math.cos(effSwordAng) * (-offGap);
  const hiltGripY = fistY + Math.sin(effSwordAng) * (-offGap);
  // When the body turns through a cut the shield arm tucks to the chest instead of trailing out behind the back
  const tuckX = bow ? pose.bgHandX : lerp(pose.bgHandX, Math.max(pose.bgHandX, bgShX + 10), clamp(twist * 1.6, 0, 1));
  const effBgHandX = twoHand > 0.001 ? lerp(tuckX, hiltGripX, twoHand) : tuckX;
  const effBgHandY = twoHand > 0.001 ? lerp(pose.bgHandY, hiltGripY, twoHand) : pose.bgHandY;
  const farArm = tuckFarArm(pose, solve2BoneIK(offShX, bgShY, effBgHandX, effBgHandY, RIG.upperArmLen, RIG.forearmLen, lerp(-1, 1, reach)), offShX, bgShY, effBgHandX, effBgHandY, bow ? 0 : twoHand);
  let bgArm = farArm.arm; const farShX = farArm.x, farShY = farArm.y;
  if (pieceDesk) bgArm = pieceDesk.limb('arm_far', bgArm, farShX, farShY, RIG.upperArmLen, RIG.forearmLen, lerp(-1, 1, reach));

  const swordId = typeof ch.gear.sword === 'number' ? ch.gear.sword : 0;
  const swordKey = spriteParts['sword_' + swordId] ? ('sword_' + swordId) : (spriteParts['sword_1'] ? 'sword_1' : 'sword');
  const swordThrown = (ch === player && activeBoomerang !== null) || (ghosts.boomerang !== null && ghosts.boomerang.owner === ch);
  const bowParts = bow && fitOf(swordKey) ? /* until its art has landed there is only the stand-in sword: draw nothing */ bowGeo(ch, swordKey, bgArm.ex, bgArm.ey, pose, fistX, fistY) : null;
  const drawSword = () => onPiece('weapon', bow ? bgArm.ex : fistX, bow ? bgArm.ey : fistY, bow ? 0 : effSwordAng, () => { weaponScale = maceSize(ch); try { drawHeld(); } finally { weaponScale = 1; } });
  const drawHeld = () => {
    // The bow lies on TOP of him, stave and string (user's wish); only his fist closes over the grip
    if (bow) {
      if (!bowParts) return; drawBowStave(bowParts);
      ctx.save(); ctx.beginPath(); ctx.arc(bgArm.ex, bgArm.ey, 7.5, 0, Math.PI * 2); ctx.clip(); drawOffForearm(); ctx.restore();
      drawBowString(bowParts, ch); return;
    }
    if (swordLeft(ch)) { if (!isInvis) drawForging(ch, swordKey, fistX, fistY, effSwordAng, bladeLen); return; } // js/greatsword-arts.js
    if (swordThrown || weaponAway(ch)) return;
    const pw = rig.power || 0;
    // Real motion blur: the blade drawn along the path it covered this frame
    if (pw > 0.05) rig.ghosts.forEach(g => drawHeldSword(spriteParts[swordKey], swordKey, g.x, g.y, g.ang, g.len, (0.02 + 0.085 * g.q) * pw * (isInvis ? 0.2 : 1)));
    drawHeldSword(spriteParts[swordKey], swordKey, fistX, fistY, effSwordAng, bladeLen, 1); if (!isInvis) { drawGreenBlade(ch, swordKey, fistX, fistY, effSwordAng, bladeLen); drawForged(ch, swordKey, fistX, fistY, effSwordAng, bladeLen); drawBloodMace(ch, swordKey, fistX, fistY, effSwordAng, bladeLen); }
    if (ch.bladeBlood > 0.03 && !isInvis) {
      drawHeldSword(getBloodOverlay(swordKey), swordKey, fistX, fistY, effSwordAng, bladeLen, Math.min(0.75, ch.bladeBlood));
    }
    if (auraWanted(ch)) noteBlade(ch, swordKey, fistX, fistY, effSwordAng, bladeLen, !isInvis);
  };
  // Two-handed wind-ups carry the blade behind the head and back
  const swordBehind = !bow && twoHand > 0.5 && !ANIMS[ch.state]?.hand?.near && (ANIMS[ch.state]?.round && pose.tilt < 0.6 ? Math.sin(upper.phi) < 0 : Math.cos(effSwordAng) < 0 && Math.sin(pose.armAng) < 0.2);
  // A greatsword carried on the near shoulder (user's choice): in front of chest, head and shoulder plate alike (user's choice), only the forearm and hand over it, so nothing can cut through it
  const swordCarried = !swordBehind && wKind === 'greatsword' && Math.cos(effSwordAng) < 0 && Math.sin(effSwordAng) < 0.3;
  if (swordBehind) drawSword();

  if (ch.gear.shield && ch.gear.shield !== 'none' && !slung) {
    const shId = ch.gear.shield;
    const shMeta = SHIELD_ROSTER.find(s => s.id === shId);
    const isRound = shMeta ? shMeta.round : (shId === 'buckler');
    let shieldKey = 'shield_' + shId;
    if (!spriteParts[shieldKey]) shieldKey = isRound ? (spriteParts['shield_s4'] ? 'shield_s4' : 'shield_buckler') : (spriteParts['shield_s1'] ? 'shield_s1' : 'shield_kite');
    const fitKey = isRound ? 'shield_buckler' : 'shield_kite';
    const shAng = twoHand > 0.001 ? lerp(pose.shieldAng, bgArm.lowerAngle + 0.35, twoHand) : pose.shieldAng;
    if (!isRound) partPiece('shield', shieldKey, fitKey, lerp(bgArm.jx, bgArm.ex, 0.58) + 4, lerp(bgArm.jy, bgArm.ey, 0.58) + 2, shAng, pose.shieldScaleX, 1);
    else partPiece('shield', shieldKey, fitKey, bgArm.ex + 4, bgArm.ey, shAng, pose.shieldScaleX, 1);
  }

  // Carried on the shoulder in these four, the far upper arm lies BEHIND the chest, only its forearm comes out in front (user's rule)
  const calm = ['idle', 'walk', 'run', 'crouch'].includes(ch.state);
  const drawOffArm = () => {
  partPiece('upper_arm_far', resolveArmorKey('arms', armsSet, 'upper_arm_bg'), 'upper_arm_bg', farShX, farShY, bgArm.upperAngle + (pose.farTurn || 0));
  };
  const drawOffForearm = () => {
  // Carried on the shoulder, standing, walking, running or crouching: the far hand is the near one's picture turned over (user's choice, and ONLY in these four). The arm itself stays where it is
  const nearArt = resolveArmorKey('arms', armsSet, 'forearm_fg');
  if (reach >= 0.5 && calm && spriteParts[nearArt]) { partPiece('forearm_far', nearArt, 'forearm_fg', bgArm.jx, bgArm.jy, bgArm.lowerAngle, -1); return; }
  const bgForearmBlock = resolveArmorKey('arms', armsSet, 'forearm_block_palm');
  if (spriteParts[bgForearmBlock]) {
    // The thumb lies towards the blade (user's rule). The picture has it on its upper edge, which is the wrong one once the arm comes down onto the grip from in front of him
    const over = wKind === 'greatsword' && twoHand > 0.5 && Math.sin(bgArm.lowerAngle - effSwordAng) < -0.2;
    partPiece('forearm_far', bgForearmBlock, 'forearm_block_palm', bgArm.jx, bgArm.jy, bgArm.lowerAngle - (over ? PART_FIT.forearm_block_palm.rotOff * 2 : 0), 1, over ? -1 : 1);
  } else {
    partPiece('forearm_far', resolveArmorKey('arms', armsSet, 'forearm_bg'), 'forearm_bg', bgArm.jx, bgArm.jy, bgArm.lowerAngle);
  }
  };
  // Both hands low on the near side: the off arm crosses in front of the body, not behind it
  const offArmFront = reach < 0.5 && twoHand > 0.35 && pose.armAng > 0.75 && twist < 0.2;
  if (!offArmFront && reach < 0.5) { drawOffArm(); drawOffForearm(); } else if (reach >= 0.5 && calm) drawOffArm();

  if (ch.seated !== 'near') drawFarLeg(); // in the saddle it is behind the dragon

  partPiece('hips', resolveArmorKey('legs', legsSet, 'hips'), 'hips', hipX + 3, hipY - 5, pose.torsoLean * 0.45);
  onPiece('chest', hipX, hipY - 2, pose.torsoLean, () => {
  drawTorso(chestSet, hipX, hipY - 2, pose.torsoLean, pose.twist || 0);
  if (pose.deadLevel > 0.2 && spriteParts['blood_stain']) {
    drawPartWithFit('blood_stain', 'blood_stain', lerp(hipX, hipX + spineSin * RIG.torsoLen, 0.55), lerp(hipY, hipY - spineCos * RIG.torsoLen, 0.55), pose.torsoLean, 1, 1, Math.min(0.92, pose.deadLevel));
  }
  });

  partPiece('thigh_near', resolveArmorKey('legs', legsSet, 'thigh_fg'), 'thigh_fg', hipX + RIG.fgHipX, hipY + 2, fgLeg.upperAngle);
  const bootFg = () => partPiece('boot_near', resolveArmorKey('legs', legsSet, 'boot_fg'), 'boot_fg', fgLeg.ex, fgLeg.ey, pose.fgFootAng), shinFg = resolveArmorKey('legs', legsSet, 'shin_fg');
  if (ch.lame > 0) onPiece('shin_near', fgLeg.jx, fgLeg.jy, fgLeg.lowerAngle, () => drawBrokenShin(ch, shinFg, fgLeg, () => drawPartWithFit(resolveArmorKey('legs', legsSet, 'boot_fg'), 'boot_fg', fgLeg.ex, fgLeg.ey, pose.fgFootAng))); // js/mace-arts.js
  else { bootFg(); partPiece('shin_near', shinFg, 'shin_fg', fgLeg.jx, fgLeg.jy, fgLeg.lowerAngle); }

  if (offArmFront) { drawOffArm(); drawOffForearm(); } else if (reach >= 0.5 && !calm) drawOffArm(); // its forearm follows after the sword, fingers over the grip
  // Head or Helmet above torso and shields, with foreground arm rendered on top
  // On death, always use the death.png face for now
  if (pose.deadLevel > 0.35) {
    let deadKey = 'head_' + (ch.gear.head || 'nosferatu') + '_dead';
    if (!spriteParts[deadKey]) deadKey = 'head_nosferatu_dead';
    partPiece('head', deadKey, 'head_dead', headX, headY + 7, pose.torsoLean * 0.55 + pose.headPitch);
  } else if (ch.gear.helmet && spriteParts['helmet_' + ch.gear.helmet]) {
    onPiece('head', headX, headY + 7, pose.torsoLean * 0.55 + pose.headPitch, () => drawNeckedHead('helmet_' + ch.gear.helmet, 'helmet', chestSet, ch.gear.helmet, hipX, hipY - 2, pose.torsoLean, pose.twist || 0, headX, headY + 7, pose.torsoLean * 0.55 + pose.headPitch, ch.gear.head || 'nosferatu'));
  } else {
    const headId = ch.gear.head || 'nosferatu';
    let headKey = 'head_' + headId;
    if (isSprinting) {
      const sprintKey = 'sprinthead_' + headId;
      if (spriteParts[sprintKey]) headKey = sprintKey;
      else if (spriteParts['sprinthead_nosferatu']) headKey = 'sprinthead_nosferatu';
    }
    if (!spriteParts[headKey]) headKey = 'head_nosferatu';
    onPiece('head', headX, headY + 7, pose.torsoLean * 0.55 + pose.headPitch, () => drawNeckedHead(headKey, 'head', chestSet, null, hipX, hipY - 2, pose.torsoLean, pose.twist || 0, headX, headY + 7, pose.torsoLean * 0.55 + pose.headPitch));
  }

  if (!swordBehind && !swordCarried) drawSword();
  partPiece('upper_arm_near', resolveArmorKey('arms', armsSet, 'upper_arm_fg'), 'upper_arm_fg', fgShX, fgShY, fgArm.upperAngle);
  if (swordCarried) drawSword();
  if (reach >= 0.5) drawOffForearm();
  partPiece('forearm_near', resolveArmorKey('arms', armsSet, 'forearm_fg'), 'forearm_fg', fgArm.jx, fgArm.jy, fgArm.lowerAngle);

  if (ch.vineTimer > 0 && vfxFrames[12] && vfxFrames[12].length) {
    const fr = vfxFrames[12][Math.min(5, 2 + (Math.floor(performance.now() * 0.008) % 4))];
    ctx.save();
    ctx.drawImage(fr, -56, -128, 112, 128);
    ctx.restore();
  } else if (ch.vineTimer > 0) {
    ctx.save();
    ctx.strokeStyle = '#2f8f3b';
    ctx.lineWidth = 4;
    for (let v = 0; v < 4; v++) {
      const vy = -25 - v * 28;
      ctx.beginPath();
      ctx.moveTo(-24, vy - 6);
      ctx.bezierCurveTo(-8, vy + 10, 8, vy - 10, 24, vy + 6);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (ch.chillTimer > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(110, 210, 255, 0.22)';
    ctx.beginPath(); ctx.ellipse(0, -80, 28, 68, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  if (debugMode) {
    ctx.strokeStyle = '#ff5f5f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(fgShX, fgShY); ctx.lineTo(fgArm.jx, fgArm.jy); ctx.lineTo(fgArm.ex, fgArm.ey); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.restore();
}
const spawnParticles = (x, y, color, count, speed = 180) => {
  for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random() * 0.7) * speed; particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0.25 + Math.random() * 0.35, maxLife: 0.6, size: 2 + Math.random() * 3, color }); }
};
const particles = [];
const gibs = [];
const bloodDecals = [];

function spawnBloodBurst(x, y, dir = 1, count = 95) {
  const bloodColors = ['#7a0909', '#a81212', '#c91818', '#520505', '#e02424'];
  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * Math.PI * 1.45;
    const baseAng = dir >= 0 ? -0.45 : (-Math.PI + 0.45);
    const ang = Math.random() < 0.65 ? (baseAng + spread * 0.65) : (Math.random() * Math.PI * 2);
    const sp = 140 + Math.random() * 520;
    particles.push({
      x: x + (Math.random() - 0.5) * 34,
      y: y + (Math.random() - 0.5) * 70,
      vx: Math.cos(ang) * sp + dir * (60 + Math.random() * 140),
      vy: Math.sin(ang) * sp - (120 + Math.random() * 240),
      life: 0.45 + Math.random() * 0.75,
      maxLife: 1.2,
      size: 3 + Math.random() * 5.5,
      color: bloodColors[(Math.random() * bloodColors.length) | 0],
      isBlood: true
    });
  }
  // Floor blood puddles & splatters
  for (let d = 0; d < 5; d++) {
    const keys = ['blood_puddle', 'blood_splatter_1', 'blood_splatter_2', 'blood_stain'];
    const spriteKey = keys[d === 0 ? 0 : (1 + (Math.random() * 3) | 0)];
    bloodDecals.push({
      x: x + dir * (d * 24 - 20) + (Math.random() - 0.5) * 70,
      y: getFloorYAt(x, y) + 1 + (Math.random() - 0.5) * 6,
      w: d === 0 ? (155 + Math.random() * 45) : (52 + Math.random() * 48),
      h: d === 0 ? (34 + Math.random() * 12) : (18 + Math.random() * 16),
      spriteKey,
      life: 6.5,
      maxLife: 6.5,
      grow: 0.25
    });
  }
}

function explodeCharacter(ch, dir = 1) {
  if (!ch || ch.exploded) return;
  if (ch.kind) { burstCreature(ch, dir); return; }
  ch.exploded = true;
  const cx = ch.x, cy = ch.y - 95;
  const chestSet = ch.gear.chest || 1;
  const armsSet = ch.gear.arms || 1;
  const legsSet = ch.gear.legs || 1;
  const swordId = typeof ch.gear.sword === 'number' ? ch.gear.sword : 0;
  const swordKey = spriteParts['sword_' + swordId] ? ('sword_' + swordId) : (spriteParts['sword_1'] ? 'sword_1' : 'sword');

  const headKey = spriteParts['head_' + (ch.gear.head || 'nosferatu') + '_dead']
    ? ('head_' + (ch.gear.head || 'nosferatu') + '_dead')
    : (spriteParts['head_' + (ch.gear.head || 'nosferatu')] ? ('head_' + (ch.gear.head || 'nosferatu')) : 'head_nosferatu');

  const pieceSpecs = [
    { key: headKey, fit: 'head_dead', ox: 0, oy: -55 },
    { key: resolveArmorKey('chest', chestSet), fit: 'torso', ox: 0, oy: -18 },
    { key: resolveArmorKey('legs', legsSet, 'hips'), fit: 'hips', ox: 0, oy: 10 },
    { key: resolveArmorKey('arms', armsSet, 'upper_arm_fg'), fit: 'upper_arm_fg', ox: -18, oy: -28 },
    { key: resolveArmorKey('arms', armsSet, 'forearm_fg'), fit: 'forearm_fg', ox: -24, oy: -6 },
    { key: resolveArmorKey('arms', armsSet, 'upper_arm_bg'), fit: 'upper_arm_bg', ox: 18, oy: -28 },
    { key: resolveArmorKey('arms', armsSet, 'forearm_bg'), fit: 'forearm_bg', ox: 24, oy: -6 },
    { key: resolveArmorKey('legs', legsSet, 'thigh_fg'), fit: 'thigh_fg', ox: -10, oy: 26 },
    { key: resolveArmorKey('legs', legsSet, 'shin_fg'), fit: 'shin_fg', ox: -12, oy: 56 },
    { key: resolveArmorKey('legs', legsSet, 'boot_fg'), fit: 'boot_fg', ox: -14, oy: 80 },
    { key: resolveArmorKey('legs', legsSet, 'thigh_bg'), fit: 'thigh_bg', ox: 12, oy: 26 },
    { key: resolveArmorKey('legs', legsSet, 'shin_bg'), fit: 'shin_bg', ox: 14, oy: 56 },
    { key: resolveArmorKey('legs', legsSet, 'boot_bg'), fit: 'boot_bg', ox: 16, oy: 80 },
    { key: swordKey, fit: fitOf(swordKey) ? (holds(ch) === 'bow' ? 'big_bow' : 'big_weapon') : 'sword', ox: 26, oy: -12 }
  ];

  if (ch.gear.helmet && spriteParts['helmet_' + ch.gear.helmet]) {
    pieceSpecs.push({ key: 'helmet_' + ch.gear.helmet, fit: 'helmet', ox: 0, oy: -62 });
  }
  if (ch.gear.shield && ch.gear.shield !== 'none') {
    const shId = ch.gear.shield;
    const shMeta = SHIELD_ROSTER.find(s => s.id === shId);
    const isRound = shMeta ? shMeta.round : (shId === 'buckler');
    const shKey = spriteParts['shield_' + shId] ? ('shield_' + shId) : (isRound ? 'shield_buckler' : 'shield_kite');
    pieceSpecs.push({ key: shKey, fit: isRound ? 'shield_buckler' : 'shield_kite', ox: 22, oy: -18 });
  }

  pieceSpecs.forEach(ps => {
    if (!spriteParts[ps.key] || !PART_FIT[ps.fit]) return;
    const blastVx = dir * (160 + Math.random() * 340) + (Math.random() - 0.5) * 420;
    const blastVy = -(260 + Math.random() * 440);
    gibs.push({
      spriteKey: ps.key,
      fitKey: ps.fit,
      x: cx + ps.ox,
      y: cy + ps.oy,
      vx: blastVx,
      vy: blastVy,
      rot: (Math.random() - 0.5) * 1.4,
      vrot: (Math.random() - 0.5) * 18,
      scaleX: ch.facing,
      bounces: 0,
      life: 5.5,
      maxLife: 5.5,
      bloodTrail: 0.55 + Math.random() * 0.45
    });
  });

  AUDIO.playWorld('body_burst', 0.95 + Math.random() * 0.1);
  spawnBloodBurst(cx, cy, dir, 120);
  hitstop = Math.max(hitstop, 0.11);
  shake = Math.max(shake, 22);
}

function updateGibsAndDecals(dt) {
  for (let i = gibs.length - 1; i >= 0; i--) {
    const g = gibs[i];
    g.life -= dt;
    g.vy += 1450 * dt;
    g.x += g.vx * dt;
    g.y += g.vy * dt;
    g.rot += g.vrot * dt;

    if (g.bloodTrail > 0 && Math.hypot(g.vx, g.vy) > 160) {
      g.bloodTrail -= dt;
      if (Math.random() < 0.45) {
        particles.push({
          x: g.x, y: g.y,
          vx: g.vx * 0.15 + (Math.random() - 0.5) * 40,
          vy: g.vy * 0.15 - 20,
          life: 0.25 + Math.random() * 0.3,
          maxLife: 0.55,
          size: 2.5 + Math.random() * 3.5,
          color: Math.random() < 0.5 ? '#a81212' : '#7a0909',
          isBlood: true
        });
      }
    }

    if (g.x < 30) { g.x = 30; g.vx = Math.abs(g.vx) * 0.45; }
    const gMaxW = getActiveWorldW(); if (g.x > gMaxW - 30) { g.x = gMaxW - 30; g.vx = -Math.abs(g.vx) * 0.45; }

    const gFloor = getFloorYAt(g.x, g.y);
    if (g.y >= gFloor - 8) {
      g.y = gFloor - 8;
      if (Math.abs(g.vy) > 95 && g.bounces < 3) {
        g.vy = -g.vy * 0.36;
        g.vx *= 0.65;
        g.vrot *= 0.55;
        g.bounces++;
        spawnParticles(g.x, groundY - 4, '#8f0f0f', 5, 110);
      } else {
        g.vy = 0;
        g.vx *= Math.pow(0.02, dt);
        g.vrot *= Math.pow(0.01, dt);
      }
    }
    if (g.life <= 0) gibs.splice(i, 1);
  }

  for (let i = bloodDecals.length - 1; i >= 0; i--) {
    const d = bloodDecals[i];
    d.life -= dt;
    d.grow = Math.min(1, d.grow + dt * 4.5);
    if (d.life <= 0) bloodDecals.splice(i, 1);
  }
}

function renderBloodDecals() {
  bloodDecals.forEach(d => {
    const fade = clamp(d.life / 1.5, 0, 1);
    const w = d.w * d.grow, h = d.h * d.grow; if (noBlood && d.drop) { drawFogDecal(d, w, fade); return; }
    if (mobileGfx && d.drop) { ctx.globalAlpha = 0.88 * fade; ctx.drawImage(dropStamp(), d.x - w * 0.5, d.y - h * 0.4, w, h * 0.8); ctx.globalAlpha = 1; return; }
    ctx.save();
    ctx.globalAlpha = 0.88 * fade;
    if (!d.drop && spriteParts[d.spriteKey]) {
      ctx.drawImage(spriteParts[d.spriteKey], d.x - w * 0.5, d.y - h * 0.5, w, h);
    } else {
      ctx.fillStyle = '#6e0808';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, w * 0.5, h * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

function renderGibs() {
  gibs.forEach(g => {
    const fade = clamp(g.life / 1.2, 0, 1);
    if (g.img) { ctx.save(); ctx.globalAlpha = fade; ctx.translate(g.x, g.y); ctx.rotate(g.rot); ctx.scale(g.scaleX, 1); ctx.drawImage(g.img, -g.w / 2, -g.h / 2, g.w, g.h); ctx.restore(); return; } // a piece of a creature (chunksOf() in js/creatures.js)
    drawPartWithFit(g.spriteKey, g.fitKey, g.x, g.y, g.rot, g.scaleX, 1, fade);
  });
}
const getRollDuration = w => w === 'light' ? 0.44 : (w === 'heavy' ? 0.68 : 0.54);

function computePoseForCharacter(ch, dt, forcedAnim = null, forcedTime = 0) { return carryWeapon(ch, forcedAnim || ch.state, forcedAnim ? forcedTime : ch.stateTime, basePose(ch, dt, forcedAnim, forcedTime)); }
const AIR_CUTS = new Set(['jump_light', 'mc_bonk', 'sp_airpoke', 'sp_airthrow']);
function basePose(ch, dt, forcedAnim, forcedTime) {
  const st = forcedAnim || ch.state, t = forcedAnim ? forcedTime : ch.stateTime;
  if (st === 'walk') return makeWalkPose(forcedAnim ? t * 1.59 : ch.gaitPhase);
  if (st === 'run') return makeRunPose(forcedAnim ? t * 2.22 : ch.gaitPhase);
  if (st === 'block') return makeBlockPose(t);
  if (st === 'crouch') return makeCrouchPose(t);
  if (st === 'jump') return makeJumpPose(forcedAnim ? Math.sin(t * 4) * 400 : ch.vy);
  if (st === 'roll') { const dur = rollTime(ch); return makeRollPose((t % dur) / dur, ch.gear.weight); }
  if (ANIMS[st] && ANIMS[st].pose) return ANIMS[st].pose(ch, t); // moves worked out as they go (js/ledge-scene.js)
  if (ANIMS[st] && ANIMS[st].flow) { 
    const a = ANIMS[st], u = (forcedAnim ? t % (a.dur + 0.35) : t) / a.dur, p = evalFlow(a, u); if (a.hand && a.hand.mobs && isMob(ch)) handOver(a, u, p, a.hand.mobs); else if (a.hand && (a.hand.all || a.hand.of === a && !isMob(ch))) handOver(a, u, p); // the Lights': players only, and not for moves copied from them
    if (AIR_CUTS.has(st) && !forcedAnim) { // touching down mid-cut: the legs come down and take the weight, the cut finishes
      const k = ch.airLegs = ch.onGround === false ? 0 : Math.min(1, (ch.airLegs || 0) + dt / 0.09);
      p.fgFootX = lerp(p.fgFootX, -34, k); p.fgFootY = lerp(p.fgFootY, GROUND, k); p.fgFootAng = lerp(p.fgFootAng, 0.04, k); p.bgFootX = lerp(p.bgFootX, 40, k); p.bgFootY = lerp(p.bgFootY, GROUND, k); p.bgFootAng = lerp(p.bgFootAng, 0, k); p.hipY = lerp(p.hipY, -84, k);
    }
    return p;
  }
  if (ANIMS[st]) { const a = ANIMS[st], cycle = forcedAnim && st === 'death' ? a.dur + 1.2 : a.dur; return evalKeyframes(a.frames, clamp((forcedAnim ? t % cycle : t) / a.dur, 0, 1)); }
  return makeNeutralCombatPose(t);
}

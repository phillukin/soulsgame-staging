'use strict';

// VFX-SPECIAL: unique (Q) attacks, projectiles, allies, and effects shared with the opponent.

// These belong to `player`: in local co-op each of the two has a set of his own (js/couch.js)
let projectiles = [];
let allies = [];
let quakeWaves = [];
const activeVfx = [];
let activeBoomerang = null;

// ---- Shared effects: whatever one player casts is replayed on the other player's screen ----------------
// cast*() does the thing locally and tells the opponent. Replayed copies are visual only: damage is always
// decided by the caster and arrives separately, so nothing can hit twice.
const ghosts = { shots: [], quakes: [], allies: [], boomerang: null };
const clearGhosts = () => { ghosts.shots.length = ghosts.quakes.length = ghosts.allies.length = 0; ghosts.boomerang = null; clearArts(); };
const liveBoomerangs = () => [activeBoomerang, otherCasts().boomerang, ghosts.boomerang].filter(Boolean);
function tellFx(t, d) { if (partyLive() || bout.on) { tellEveryone({ k: 'fx', d, f: t }); return; } if (pvp.mode === 'matched') sendPvpPacket({ type: 'event', event: { seq: ++pvp.eventSeq, kind: 'fx', t, d } }); }
const castVfx = (...a) => { spawnVfx(...a); tellFx('vfx', a); };
const castParticles = (...a) => { spawnParticles(...a); tellFx('bits', a); };
const castShot = o => { if (o.kind === 'arrow' && player.buffs.blue > 0) o.blue = 1; projectiles.push(o); tellFx('shot', o); mirrorShots(o); }; // blue, mirrorShots: js/bow-arts.js
const castQuake = o => { quakeWaves.push(o); tellFx('quake', o); };
const castAlly = o => { allies.push(o); tellFx('ally', o); };
const castBoomerang = o => { activeBoomerang = o; tellFx('boom', o); };
const castSkillSound = sw => { AUDIO.playUnique(sw); tellFx('snd', sw); };
const castGs = name => { AUDIO.playGs(name); tellFx('snd', 100 + AUDIO.gsNumber(name)); }; // one of the greatswords' own

function receiveFx(t, d, who = pvp.remote) {
  const N = (v, lo, hi, def = 0) => Number.isFinite(v) ? clamp(v, lo, hi) : def, big = 20000, col = c => /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#ffffff';
  if (d === null || d === undefined) return;
  const lag = Math.min(0.12, (pvp.pingMs || 0) / 2000); // start where it already is on the caster's screen
  const base = o => ({ x: N(o.x, -big, big), y: N(o.y, -big, big), vx: N(o.vx, -3000, 3000), vy: N(o.vy, -3000, 3000) });
  if (t === 'vfx' && Array.isArray(d) && activeVfx.length < 40) {
    spawnVfx(N(d[0], 1, 15, 1), N(d[1], -big, big), N(d[2], -big, big), d[3] < 0 ? -1 : 1, N(d[4], 0.05, 3, 0.5), N(d[5], 10, 600, 150), N(d[6], 10, 600, 150), Boolean(d[7]), N(d[8], -400, 400), N(d[9], -400, 400), N(d[10], 0, 6), Number.isFinite(d[11]) ? N(d[11], 0, 6) : null);
    activeVfx[activeVfx.length - 1].owner = who;
  } else if (t === 'bits' && Array.isArray(d)) spawnParticles(N(d[0], -big, big), N(d[1], -big, big), col(d[2]), N(d[3], 0, 60), N(d[4], 0, 600, 180));
  else if (t === 'shot' && ghosts.shots.length < 40 && ['wave', 'stalagmite', 'vine', 'lava', 'ice', ...MISSILES].includes(d.kind)) {
    const o = { ...base(d), kind: d.kind, life: N(d.life, 0, 4), maxLife: N(d.maxLife, 0.05, 4, 1), delay: N(d.delay, 0, 3), gravity: N(d.gravity, 0, 3000), r: N(d.r, 1, 120, 20), color: col(d.color), ...(isMissile(d) ? cleanMissile(d, N) : {}) };
    if (!o.delay) { o.x += o.vx * lag; o.y += o.vy * lag; } ghosts.shots.push(o);
  } else if (t === 'quake' && ghosts.quakes.length < 8) { ghosts.quakes.push({ ...base(d), radius: N(d.radius, 0, 900, 30), life: N(d.life, 0, 2), maxLife: N(d.maxLife, 0.05, 2, 0.55) }); shake = Math.max(shake, 16); AUDIO.playUnique('quake_slam'); }
  else if (t === 'ally') { if (ghosts.allies.length >= 2) ghosts.allies.shift(); ghosts.allies.push({ ...base(d), owner: who, facing: d.facing < 0 ? -1 : 1, life: N(d.life, 0, 12), attackCd: N(d.attackCd, 0, 3), swingTimer: 0 }); }
  else if (t === 'boom') ghosts.boomerang = { ...base(d), owner: who, rot: 0, returning: false, age: 0, swordKey: spriteParts['sword_7'] ? 'sword_7' : 'sword' };
  else if (t === 'art') receiveArt(d, who, N);
  else if (t === 'snd') { if (d >= 100) AUDIO.playGs(Math.round(N(d, 100, 200)) - 100); else AUDIO.playUnique(N(d, 0, 15)); }
}

function spawnVfx(qNum, x, y, facing, dur = 0.52, w = 150, h = 150, followPlayer = false, ox = 0, oy = 0, fStart = 0, fEnd = null) {
  activeVfx.push({ qNum, x, y, facing, t: 0, dur, w, h, followPlayer, ox, oy, fStart, fEnd, owner: player });
}

function triggerUniqueAttack() {
  if (player.state === 'death' || !player.onGround || !['idle', 'walk', 'run', 'crouch', 'block'].includes(player.state)) return;
  if (holds(player) === 'greatsword') { swordArt(); return; } // js/greatsword-arts.js
  if (holds(player) === 'mace') { maceArt(); return; } // js/mace-arts.js
  if (holds(player) === 'bow') { bowArt(); return; } // js/bow-arts.js
  if (holds(player) !== 'sword') return; // spears have no skill yet (user's choice)
  const sw = player.gear.sword || 0; if ((sw === 7 && activeBoomerang) || !payArt(sw)) return; // mana, and a little stamina (js/stats.js)
  if (sw === 8 || sw === 12) AUDIO.playAttack('whoosh'); // theirs come when the ground breaks
  else castSkillSound(sw);

  // Sword 1 (or 0): Thrusting strike with green sparks
  if (sw === 0 || sw === 1) {
    startAction(player, 'q_thrust');
    player.lungeBoost = 10.5;
    player.specialTag = 'green_thrust';
    castVfx(1, player.x + player.facing * 75, player.y - 88, player.facing, 0.46, 175, 130, true, 75, -88);
    castParticles(player.x + player.facing * 45, player.y - 108, '#39ff7a', 26, 280);
  }
  // Sword 2: Buffs weapon with red lightning for 30 seconds
  else if (sw === 2) {
    player.buffs.redLightning = 30;
    startAction(player, 'q_buff');
    shake = 6;
  }
  // Sword 3: the Emerald Edge's energy blast, in gold (`goldblast` in js/greatsword-arts.js)
  else if (sw === 3) {
    startAction(player, 'q_laser');
    player.goldReady = true;
  }
  // Sword 4: 5-slice fury combo
  else if (sw === 4) {
    startAction(player, 'fury_combo');
    player.furyHitStep = 0;
    castVfx(4, player.x + player.facing * 65, player.y - 105, player.facing, 0.78, 195, 165, true, 65, -105);
  }
  // Sword 5: Shockwave Cleave
  else if (sw === 5) {
    startAction(player, 'q_cleave');
    castShot({ kind: 'wave', x: player.x + player.facing * 45, y: player.y - 24, vx: player.facing * 520, vy: 0, life: 0.9, r: 28, dmg: 26, color: '#f5c242' });
  }
  // Sword 6: Lights the sword on fire for 30 seconds
  else if (sw === 6) {
    player.buffs.fire = 30;
    startAction(player, 'q_buff');
    shake = 5;
  }
  // Sword 7: Throw the sword and then it comes back with gravity
  else if (sw === 7) {
    startAction(player, 'q_throw');
    castBoomerang({
      x: player.x + player.facing * 40, y: player.y - 112,
      vx: player.facing * 640, vy: -240,
      rot: 0, returning: false, age: 0, hitOut: false, hitBack: false,
      swordKey: spriteParts['sword_7'] ? 'sword_7' : 'sword'
    });
  }
  // Sword 8: Jump really high then slam down with an earthquake
  else if (sw === 8) {
    player.vy = -880;
    player.vx = player.facing * 1150;
    player.onGround = false;
    startAction(player, 'jump_heavy');
    player.lungeBoost = 10.5;
    player.specialTag = 'quake_slam';
    castParticles(player.x, player.y - 6, '#e0c097', 20, 220);
  }
  // Sword 9: Vampire thrust that steals health
  else if (sw === 9) {
    startAction(player, 'q_thrust');
    player.lungeBoost = 10.5;
    player.specialTag = 'vampire_thrust';
    castVfx(9, player.x + player.facing * 75, player.y - 88, player.facing, 0.50, 185, 130, true, 75, -88);
    castParticles(player.x + player.facing * 40, player.y - 108, '#cc1439', 24, 240);
  }
  // Sword 10: Invisible for 15s; next attack does double damage and breaks invisibility
  else if (sw === 10) {
    player.buffs.invisible = 15;
    startAction(player, 'q_cast');
    castVfx(10, player.x, player.y - 90, player.facing, 0.65, 165, 165, true, 0, -90);
    castParticles(player.x, player.y - 90, '#b197fc', 28, 220);
  }
  // Sword 11: Shoots stalagmites (from the bottom) at enemy
  else if (sw === 11) {
    startAction(player, 'q_cleave');
    for (let i = 0; i < 4; i++) {
      const sx = player.x + player.facing * (95 + i * 75);
      castShot({
        kind: 'stalagmite', x: sx, y: getFloorYAt(sx, player.y),
        vx: 0, vy: 0, delay: i * 0.11, life: 0.65, maxLife: 0.65, r: 30, dmg: 18, hit: false, color: '#9aa0a6'
      });
    }
    shake = 7;
  }
  // Sword 12: Stab the floor, then vine erupts from the sword and roots enemy on hit
  else if (sw === 12) {
    startAction(player, 'vine_stab');
    player.vineSpawned = false;
  }
  // Sword 13: Summons a skeleton
  else if (sw === 13) {
    startAction(player, 'q_cast');
    if (allies.length >= 2) allies.shift();
    const allyX = player.x + player.facing * 55;
    const allyY = getFloorYAt(allyX, player.y);
    castAlly({
      x: allyX, y: allyY, vx: 0, facing: player.facing,
      life: 12.0, attackCd: 0.4, swingTimer: 0
    });
    castParticles(allyX, allyY - 40, '#d8f5a2', 24, 180);
  }
  // Sword 14: Shoots large molten lava fireballs at enemy
  else if (sw === 14) {
    startAction(player, 'q_cast');
    for (let i = 0; i < 3; i++) {
      castShot({
        kind: 'lava', x: player.x + player.facing * 50, y: player.y - 120,
        vx: player.facing * (330 + i * 105), vy: -280 - i * 50, gravity: 960,
        life: 1.7, r: 34, dmg: 20, color: '#ff5500'
      });
    }
  }
  // Sword 15: Shoots ice at enemy
  else if (sw === 15) {
    startAction(player, 'q_cast');
    for (let i = 0; i < 3; i++) {
      castShot({
        kind: 'ice', x: player.x + player.facing * (45 + i * 18), y: player.y - 118 + (i - 1) * 14,
        vx: player.facing * 640, vy: (i - 1) * 28,
        life: 1.1, r: 14, dmg: 13, color: '#74c0fc'
      });
    }
  }
}

// What `player` has cast, and what is on him
function updateCasts(dt, hasPvpConn) {
  updateArts(dt);
  if (player.vineTimer > 0) player.vineTimer -= dt;
  if (player.chillTimer > 0) player.chillTimer -= dt;
  if (player.buffs.redLightning > 0) player.buffs.redLightning = Math.max(0, player.buffs.redLightning - dt);
  if (player.buffs.fire > 0) player.buffs.fire = Math.max(0, player.buffs.fire - dt);
  if (player.buffs.invisible > 0) player.buffs.invisible = Math.max(0, player.buffs.invisible - dt);

  const foe = getOpponentTarget(hasPvpConn), targetAt = x => (bout.on ? nearestRival(x) : foe); // several rivals: a shot meets the one nearest to IT, not to you

  // Sword 3: the blast leaves the blade as the thrust reaches out
  if (player.goldReady && player.state !== 'q_laser') player.goldReady = false;
  if (player.goldReady && player.stateTime >= ANIMS.q_laser.dur * 0.34) { player.goldReady = false; castArt({ k: 'goldblast', x: player.x + player.facing * 130, y: player.y - 92 }); shake = Math.max(shake, 7); }

  if (activeBoomerang) {
    const b = activeBoomerang, target = targetAt(b.x);
    b.age += dt;
    b.rot += dt * 18 * Math.sign(b.vx || 1);
    if (!b.returning) {
      b.vy += 680 * dt;
      b.x += b.vx * dt;
      const bFloor = getFloorYAt(b.x, b.y);
      b.y = Math.min(bFloor - 18, b.y + b.vy * dt);
      if (b.age > 0.45 || b.x < 60 || b.x > getActiveWorldW() - 60) b.returning = true;
      if (!b.hitOut && target && target.hp > 0 && Math.hypot(b.x - target.x, b.y - (target.y - 90)) < 68) {
        b.hitOut = true;
        applyDamageToOpponent(22, false, hasPvpConn, { color: '#ffd466', special: true, hitKind: 'boomerang', returning: false, target });
      }
    } else {
      const tx = player.x, ty = player.y - 105;
      const dx = tx - b.x, dy = ty - b.y, dist = Math.hypot(dx, dy);
      b.vx = lerp(b.vx, (dx / Math.max(1, dist)) * 760, dt * 8);
      b.vy = lerp(b.vy, (dy / Math.max(1, dist)) * 760, dt * 8);
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (!b.hitBack && target && target.hp > 0 && Math.hypot(b.x - target.x, b.y - (target.y - 90)) < 68) {
        b.hitBack = true;
        applyDamageToOpponent(22, true, hasPvpConn, { color: '#ffd466', special: true, hitKind: 'boomerang', returning: true, target });
      }
      if (dist < 42 || b.age > 2.2) activeBoomerang = null;
    }
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (p.delay && p.delay > 0) { p.delay -= dt; continue; }
    if (isMissile(p)) { if (stepMissile(p, dt, true)) projectiles.splice(projectiles.indexOf(p), 1); continue; }
    p.life -= dt;
    if (p.gravity) p.vy += p.gravity * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; const target = targetAt(p.x);

    if (p.kind === 'lava') {
      const lavaFloor = getFloorYAt(p.x, p.y);
      if (p.y >= lavaFloor) {
        shake = Math.max(shake, 8);
        AUDIO.playAttack('lava_explode');
        spawnVfx(14, p.x, lavaFloor - 62, player.facing, 0.45, 165, 155, false, 0, 0, 4, 6);
        spawnParticles(p.x, lavaFloor - 6, '#ff5500', 26, 250);
        if (target && target.hp > 0 && Math.abs(p.x - target.x) < 96 && Math.abs(lavaFloor - target.y) < 110) {
          applyDamageToOpponent(p.dmg, true, hasPvpConn, { color: '#ff5500', special: true, hitKind: 'lava', target });
        }
        projectiles.splice(i, 1); continue;
      }
    }

    if (target && target.hp > 0 && !p.hit) {
      const hitDist = p.kind === 'stalagmite' ? 46 : (p.r + 34);
      const ty = p.kind === 'stalagmite' ? target.y : (target.y - 85);
      if (Math.hypot(p.x - target.x, p.y - ty) < hitDist) {
        p.hit = true;
        applyDamageToOpponent(p.dmg, p.kind === 'stalagmite' || p.kind === 'wave', hasPvpConn, {
          color: p.color,
          vine: p.kind === 'vine',
          chill: p.kind === 'ice',
          special: true,
          hitKind: p.kind, target
        });
        if (p.kind !== 'stalagmite') { projectiles.splice(i, 1); continue; }
      }
    }
    if (p.life <= 0 || p.x < -60 || p.x > getActiveWorldW() + 60) projectiles.splice(i, 1);
  }

  for (let i = quakeWaves.length - 1; i >= 0; i--) {
    const q = quakeWaves[i];
    q.life -= dt;
    q.radius += 520 * dt;
    const qy = typeof q.y === 'number' ? q.y : groundY;
    for (const target of bout.on ? rivalsHere() : [foe]) if (!(q.got || (q.got = [])).includes(target) && !q.hit && target && target.hp > 0 && Math.abs(target.x - q.x) <= q.radius && Math.abs(target.y - qy) < 60) {
      if (bout.on) q.got.push(target); else q.hit = true; // everybody it rolls over, once each
      applyDamageToOpponent(46, true, hasPvpConn, { color: '#e0a96d', special: true, hitKind: 'quake', target });
    }
    if (q.life <= 0) quakeWaves.splice(i, 1);
  }

  for (let i = allies.length - 1; i >= 0; i--) {
    const a = allies[i], target = targetAt(a.x);
    a.life -= dt;
    if (a.attackCd > 0) a.attackCd -= dt;
    if (a.swingTimer > 0) a.swingTimer -= dt;
    if (target && target.hp > 0) {
      const dx = target.x - a.x;
      a.facing = dx >= 0 ? 1 : -1;
      if (Math.abs(dx) > 78) { a.x += a.facing * 135 * dt; a.y = getFloorYAt(a.x, a.y); }
      else if (a.attackCd <= 0) {
        a.attackCd = 1.15;
        a.swingTimer = 0.28;
        applyDamageToOpponent(14, false, hasPvpConn, { color: '#d8f5a2', special: true, hitKind: 'skeleton', target });
      }
    }
    if (a.life <= 0) {
      spawnParticles(a.x, a.y - 55, '#dee2e6', 14, 150);
      allies.splice(i, 1);
    }
  }

}
// Once a frame, whoever cast it
function updateSharedFx(dt) {
  updateOtherBurns(dt);
  updateGhosts(dt); updateGhostArts(dt);
  if (enemy.vineTimer > 0) enemy.vineTimer = Math.max(0, enemy.vineTimer - dt);
  if (enemy.chillTimer > 0) enemy.chillTimer = Math.max(0, enemy.chillTimer - dt);
  for (let i = activeVfx.length - 1; i >= 0; i--) {
    const v = activeVfx[i];
    v.t += dt;
    if (v.followPlayer) {
      const o = v.owner || player;
      v.x = o.x + o.facing * v.ox;
      v.y = o.y + v.oy;
      v.facing = o.facing;
    }
    if (v.t >= v.dur) activeVfx.splice(i, 1);
  }
}

// The crater frames touch the sides of their cells: fade those sides, or big ones show a straight cut
const softSmashes = new WeakMap();
function softSmash(img) {
  let c = softSmashes.get(img); if (c) return c;
  c = makeCanvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); fadeEdges(c, { l: 0.16, r: 0.16 });
  softSmashes.set(img, c); return c;
}
function renderSpecialEntities() {
  // Active one-shot & follow VFX from swordeffects.png (Q1, Q2, Q4, Q6, Q8, Q9, Q10)
  activeVfx.forEach(v => {
    const frames = vfxFrames[v.qNum];
    if (!frames || !frames.length) return;
    const sF = v.fStart || 0;
    const eF = v.fEnd !== null && v.fEnd !== undefined ? Math.min(frames.length - 1, v.fEnd) : (frames.length - 1);
    const span = Math.max(1, eF - sF + 1);
    const fi = Math.min(eF, sF + Math.floor((v.t / v.dur) * span));
    const img = v.pivot ? softSmash(frames[fi]) : frames[fi];
    ctx.save();
    ctx.translate(v.x, v.y);
    if (v.slope) { ctx.translate(0, v.pivot); ctx.rotate(v.slope); ctx.translate(0, -v.pivot); } // a crater lies along the ground
    ctx.scale(v.facing, 1);
    ctx.drawImage(img, -v.w * 0.5, -v.h * 0.5, v.w, v.h);
    ctx.restore();
  });

  // Q7: Boomerang Sword Throw
  for (const activeBoomerang of liveBoomerangs()) {
    const frames = vfxFrames[7];
    if (frames && frames.length) {
      const fi = Math.floor(activeBoomerang.age * 16) % frames.length;
      ctx.save();
      ctx.translate(activeBoomerang.x, activeBoomerang.y);
      ctx.drawImage(frames[fi], -68, -68, 136, 136);
      ctx.restore();
    }
    drawPartWithFit(activeBoomerang.swordKey, 'sword', activeBoomerang.x, activeBoomerang.y, activeBoomerang.rot);
  }

  // Projectiles (Q5 Wave, Q11 Stalagmites, Q12 Vine, Q14 Lava, Q15 Ice)
  [...projectiles, ...otherCasts().projectiles, ...ghosts.shots].forEach(p => {
    if (p.delay && p.delay > 0) return;
    ctx.save();
    const d = Math.sign(p.vx || player.facing || 1);
    if (isMissile(p)) drawMissile(p);
    else if (p.kind === 'stalagmite') {
      const frames = vfxFrames[11];
      if (frames && frames.length) {
        const fi = Math.min(frames.length - 1, Math.floor((1 - clamp(p.life / p.maxLife, 0, 1)) * frames.length));
        ctx.drawImage(frames[fi], p.x - 64, p.y - 118, 128, 124);
      } else {
        const h = 88 * Math.sin(clamp(p.life / p.maxLife, 0, 1) * Math.PI);
        ctx.fillStyle = '#6c757d'; ctx.strokeStyle = '#212529'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x - 20, p.y); ctx.lineTo(p.x - 4, p.y - h); ctx.lineTo(p.x + 18, p.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (p.kind === 'vine') {
      const frames = vfxFrames[12];
      if (frames && frames.length) {
        const fi = Math.floor(Math.max(0, 1.1 - p.life) * 10) % frames.length;
        ctx.drawImage(frames[fi], p.x - 46, p.y - 68, 92, 92);
      } else {
        ctx.strokeStyle = '#2f9e44'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(p.x - d * 34, p.y); ctx.lineTo(p.x, p.y - 8); ctx.stroke();
      }
    } else if (p.kind === 'lava') {
      const frames = vfxFrames[14];
      if (frames && frames.length) {
        const fi = Math.min(3, Math.floor(Math.max(0, 1.7 - p.life) * 8) % 4);
        ctx.translate(p.x, p.y); ctx.scale(d, 1);
        ctx.drawImage(frames[fi], -78, -78, 156, 156);
      } else {
        ctx.fillStyle = '#ff5500'; ctx.shadowColor = '#ff3300'; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.arc(p.x, p.y, 22, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd43b'; ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.fill();
      }
    } else if (p.kind === 'ice') {
      const frames = vfxFrames[15];
      if (frames && frames.length) {
        const fi = 1 + (Math.floor(Math.max(0, 1.1 - p.life) * 12) % 4);
        ctx.translate(p.x, p.y); ctx.scale(d, 1);
        ctx.drawImage(frames[fi], -48, -42, 96, 84);
      } else {
        ctx.fillStyle = '#74c0fc'; ctx.strokeStyle = '#e7f5ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x + d * 22, p.y); ctx.lineTo(p.x - d * 14, p.y - 7); ctx.lineTo(p.x - d * 14, p.y + 7); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (p.kind === 'wave') {
      const frames = vfxFrames[5];
      if (frames && frames.length) {
        const fi = Math.min(frames.length - 1, Math.floor((1 - clamp(p.life / 0.9, 0, 1)) * frames.length));
        ctx.translate(p.x, p.y - 45); ctx.scale(d, 1);
        ctx.drawImage(frames[fi], -75, -75, 150, 150);
      } else {
        ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(p.x, p.y, 26, -Math.PI * 0.4, Math.PI * 0.4); ctx.stroke();
      }
    }
    ctx.restore();
  });

  // Q8: Earthquake Waves
  [...quakeWaves, ...otherCasts().quakes, ...ghosts.quakes].forEach(q => {
    const a = clamp(q.life / q.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = '#e0a96d';
    ctx.lineWidth = 5;
    const qy = typeof q.y === 'number' ? q.y : groundY; ctx.beginPath(); ctx.ellipse(q.x, qy, q.radius, 14, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  });

  // Q13: Summoned Skeletons
  [...allies, ...otherCasts().allies, ...ghosts.allies].forEach(a => {
    const frames = vfxFrames[13];
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.scale(a.facing, 1);
    if (frames && frames.length >= 7) {
      let fi = 2;
      if (a.life > 11.4) fi = a.life > 11.7 ? 0 : 1; // portal summon
      else if (a.life < 0.5) fi = 6; // fade out
      else if (a.swingTimer > 0) fi = a.swingTimer > 0.14 ? 4 : 5; // slash
      else fi = 2 + (Math.floor(performance.now() * 0.006) % 2); // walk/idle
      ctx.drawImage(frames[fi], -62, -124, 124, 128);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(0, 2, 22, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e9ecef'; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-8, 0); ctx.lineTo(-4, -38); ctx.lineTo(6, -38); ctx.lineTo(10, 0);
      ctx.moveTo(0, -38); ctx.lineTo(0, -80);
      ctx.moveTo(-12, -70); ctx.lineTo(14, -70);
      ctx.moveTo(-10, -58); ctx.lineTo(12, -58);
      ctx.stroke();
      ctx.fillStyle = '#f1f3f5'; ctx.strokeStyle = '#212529'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(2, -94, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.fillRect(5, -97, 4, 4);
      ctx.save();
      ctx.translate(14, -68);
      ctx.rotate(a.swingTimer > 0 ? 0.55 : -0.75);
      ctx.strokeStyle = '#ced4da'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(44, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  });
  drawArts();
}

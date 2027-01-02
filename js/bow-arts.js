'use strict';

// BOW ARTS: the Q move of each of the 15 bows (user's list, bows 31-45 in sheet order), on the greatswords' engine (js/greatsword-arts.js):
// ART_LIST, castArt(), ART_KINDS (only its owner's game does damage; everybody else just draws it). Numbers to tune are in BOW.
//   ALLIES (decoy, lions, mirror images) are in their owner's `allies`, moved and judged by his game, sent in the state packets (allyPacket()),
//   and gone after by enemies like the dragonling (petPrey(), petDanger()). They last 20 s or until they die.
//   THE MOUNT is `buffs.ride`: he keeps his ordinary states, sits higher, glides, and heavy breathes fire (ba_breath).
//   `buffs.blue` makes every arrow of his burst. Only lava and ice hurt or trip the one who laid them (user's choice).
// Art: effects/bows/*.webp (tools/bow-sheets.py), cut with `python3 tools/cut-sprites.py bows`. Pictures are spriteParts['b_<sheet>_<cell>'].

Object.assign(ART_LIST, {
  31: { name: 'Arrow Rain', cost: 0.35, go: 'ba_sky' }, 32: { name: 'Powder Bomb', cost: 0.30, go: 'ba_place' }, 33: { name: 'Delayed Star', cost: 0.35, go: 'ba_shot' },
  34: { name: 'Shadow Step', cost: 0.25, go: 'ba_step' }, 35: { name: 'Triple Shot', cost: 0.20, go: 'ba_shot' }, 36: { name: 'Bone Breaker Trap', cost: 0.20, go: 'ba_place' },
  37: { name: 'Impaling Bolt', cost: 0.30, go: 'ba_shot' }, 38: { name: 'Lion Companion (20s)', cost: 0.45, go: 'ba_call' }, 39: { name: 'Mirror Images (20s)', cost: 0.45, go: 'ba_call' },
  40: { name: 'Dragon Rider (20s)', cost: 0.50, go: 'ba_call' }, 41: { name: 'Azure Quiver (20s)', cost: 0.35, go: 'ba_call' }, 42: { name: 'Grasping Roots', cost: 0.30, go: 'ba_shot' },
  43: { name: 'Bone Cage', cost: 0.40, go: 'ba_shot' }, 44: { name: 'Lava Arrow', cost: 0.40, go: 'ba_shot' }, 45: { name: 'Frost Path', cost: 0.35, go: 'ba_shot' }
});
// Damage, seconds, px
const BOW = {
  rain: { dmg: 8, most: 5, drops: 18, reach: 900 }, bomb: { fuse: 4, dmg: 55, r: 170 }, star: { dmg: 12, blow: 45, r: 140, fuse: 2 }, step: { long: 0.22, speed: 1300 },
  triple: { dmg: 18 }, trap: { most: 3, dmg: 15, hide: 3, long: 90 }, bleed: { hit: 18, tick: 6, long: 8 }, summon: 20, lion: { hp: 100, bite: 12, swipe: 15, pounce: 20 },
  mirror: { n: 2, hp: 0.5, dmg: 0.67 }, ride: 20, fire: { dmg: 7, every: 0.18, reach: 330, long: 2.6, drain: 16 }, blue: { long: 20, dmg: 14, r: 100 },
  root: 4, cage: { long: 4.6, swings: 4, most: 10, tick: 5 }, lava: { arrow: 16, tick: 7, every: 0.5, long: 8 }, ice: { arrow: 16, long: 8, fall: 2 }, shot: 950
};
const SADDLE = 172, MOUNT_W = 480, MOUNT_SINK = 8; // how high he sits (for hit areas and arrows); the width the dragon's cell is drawn; how far the near claws go below the walking line
const mounted = ch => onHim(ch, 'ride') && !ch.kind;
const bp = (s, n) => spriteParts['b_' + s + '_' + n];
// One picture with its middle at x, y (`foot`: where its lower edge of that share stands on y)
function bowPic(s, n, x, y, w, o = {}) {
  const img = bp(s, n), a = o.a ?? 1; if (!img || a <= 0.01) return; const h = w * img.height / img.width;
  ctx.save(); ctx.globalAlpha *= Math.min(1, a); if (o.add) ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); ctx.scale(o.d || 1, 1); if (o.rot) ctx.rotate(o.rot);
  ctx.drawImage(img, -w / 2, -h * (o.foot ?? 0.5), w, h); ctx.restore();
}
const bowNo = ch => ch.gear.sword - 30;
const bowArrow = (ch, x, y, d, o = {}) => bowPic('arrows', clamp(bowNo(ch), 1, 15), x, y, o.w || 118, { d, rot: o.rot, a: o.a });

// =========================================================================
// THE BODY'S MOVES
// =========================================================================
const drawAt = (ch, t, aim, at) => (t < at ? drawPose(ch, t, aim, IDLE_KF) : loosePose(ch, t - at, aim, IDLE_KF));
Object.assign(ANIMS, {
  ba_shot: { dur: 0.66, frames: [], pose: (ch, t) => drawAt(ch, t, 0, 0.34) },
  ba_sky: { dur: 0.70, frames: [], pose: (ch, t) => drawAt(ch, t, -1.15, 0.38) },
  ba_place: { dur: 0.52, frames: [], pose: () => ({ ...CROUCH_KF }) },
  ba_step: { dur: 0.34, frames: [], pose: (ch, t) => makeRunPose(t * 2.4) },
  ba_call: { dur: 0.66, frames: [], pose: (ch, t) => loosePose(ch, t, -1.15, IDLE_KF) },
  ba_breath: { dur: 9, frames: [], pose: () => ({ ...IDLE_KF }) }
});
['ba_shot', 'ba_sky', 'ba_place', 'ba_step', 'ba_call', 'ba_breath'].forEach(k => { MOVES[k] = { art: true }; });
const bowNocked = ch => (ch.state === 'ba_shot' && ch.stateTime > 0.06 && ch.stateTime < 0.34) || (ch.state === 'ba_sky' && ch.stateTime > 0.06 && ch.stateTime < 0.38);

const bowFloor = (x, y) => floorBy(x, y, 120, 500) || { y };
const bowTarget = range => { const f = player.facing; return preyList().filter(t => { const dx = (t.x - player.x) * f; return dx > -40 && dx < range && Math.abs(t.y - player.y) < 260; }).sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0] || null; };

function bowArt() { // Q with a bow in hand
  const id = player.gear.sword, A = ART_LIST[id]; if (!A || player.state === 'death' || !player.onGround || !STANDING.includes(player.state)) return;
  if (id === 40 && (mounted(player) || player.indoors || !drakeFits())) { showWorldToast(mounted(player) ? 'ALREADY ACTIVE' : 'NOT ENOUGH ROOM HERE', 1200); return; }
  if (id === 41 && onHim(player, 'blue')) { showWorldToast('ALREADY ACTIVE', 900); return; }
  if (!payArt(id)) return;
  beginMove2(A.go, true); player.artHits = []; player.artDone = null;
  if (A.go === 'ba_shot' || A.go === 'ba_sky') AUDIO.playAttack('bow_draw');
  if (id === 40) AUDIO.loadWyrm();
}

// One frame of a move, for `player`: from artStep()
function bowStep(dt, st, t, once, drive, moveDir) {
  const f = player.facing, x = player.x, y = player.y, id = player.gear.sword; let driven = false;
  const arrowY = y - 112 - (mounted(player) ? SADDLE - 64 : 0);
  if (st === 'ba_shot') {
    if (t < 0.28 && moveDir) player.facing = moveDir;
    if (once('loose', 0.34)) {
      AUDIO.playAttack('bow_loose'); kickCamera(-f * 4, 0);
      if (id === 35) [-0.07, 0, 0.07].forEach(a => castShot({ kind: 'arrow', w: id, x: x + f * 60, y: arrowY, vx: f * Math.cos(a) * 1350, vy: Math.sin(a) * 1350, gravity: 60, life: 2, r: 8, dmg: BOW.triple.dmg, heavy: false, color: '#c92a2a', fancy: 1 }));
      else {
        const k = { 33: 'starshot', 37: 'impaler', 42: 'rootshot', 43: 'boneshot', 44: 'lavatrail', 45: 'icetrail' }[id];
        if (k) castArt({ k, x: x + f * 70, y: k.endsWith('trail') ? y : arrowY, s: bowNo(player) % 4 });
      }
    }
  } else if (st === 'ba_sky') {
    if (once('loose', 0.38)) {
      AUDIO.playAttack('bow_loose'); castArt({ k: 'volley', x: x + f * 50, y: y - 210 });
      const q = bowTarget(BOW.rain.reach), tx = q ? q.x + clamp(q.vx || 0, -250, 250) * 0.5 : x + f * 430; castArt({ k: 'rain', x: tx, y: bowFloor(tx, q ? q.y : y).y });
    }
  } else if (st === 'ba_place') {
    if (once('down', 0.26)) { const px = x + f * 70, at = inRock(px, y - 20) ? x : px; castArt({ k: id === 32 ? 'bomb' : 'snare', x: at, y: bowFloor(at, y).y }); }
  } else if (st === 'ba_step') {
    player.invuln = Math.max(player.invuln, 0.12);
    if (once('leave', 0.0)) { castArt({ k: 'shadow', x, y }); dropDecoy(); AUDIO.playAttack('roll'); }
    if (t < BOW.step.long) { driven = true; drive(BOW.step.speed, 0); }
  } else if (st === 'ba_call') {
    if (once('call', 0.30)) {
      if (id === 38) callLions(); else if (id === 39) callMirrors();
      else if (id === 40) { player.buffs.ride = BOW.ride; drakeBurst(); AUDIO.playWyrm('roar', 1.2, 0.8); castShake(10); }
      else if (id === 41) { player.buffs.blue = BOW.blue.long; castArt({ k: 'azure', x, y: y - 100 }); }
    }
  } else if (st === 'ba_breath') {
    const F = BOW.fire;
    if (once('blow', 0.22)) { AUDIO.playWyrm('fire_breath', 1.15, 0.8); player.fireAt = 0.24; player.gusts = 0; }
    if (moveDir && t < 0.2) player.facing = moveDir;
    if (t > 0.22) {
      player.stamina = Math.max(0, player.stamina - F.drain * dt); shake = Math.max(shake, 2.5);
      if (t >= player.fireAt) {
        player.fireAt = t + F.every; const m = mountMouth(player), gust = (player.gusts = (player.gusts || 0) + 1) % 4 === 1;
        let room = 0; while (room < F.reach && !inRock(m.x + f * (room + 30), m.y + room * 0.3)) room += 30;
        if (room > 30) smite(m.x, m.y - 50, m.x + f * room, Math.max(y + 10, m.y + room * 0.6), [], F.dmg, false, () => (gust ? { color: FIRE_RED, kbMult: 0.8 } : { color: FIRE_RED, dot: true }));
      }
      if ((t > 0.7 && !keys.KeyK) || t > F.long || player.stamina <= 0.01) { AUDIO.hushWyrm(['fire_breath', 'fire_charge']); neutral(); return; }
    }
  }
  if (!driven && player.onGround) player.vx *= Math.pow(0.001, dt);
  if (t >= ANIMS[st].dur) neutral();
}
const castShake = n => { shake = Math.max(shake, n); spawnDust(player.x, player.y, 1, 10, 1.5); spawnDust(player.x, player.y, -1, 10, 1.5); };
// Light and heavy from the saddle (pressAttack(), js/weapons.js). True: dealt with
function mountButton(which) {
  if (!mounted(player)) return false;
  if (which === 'heavy' && STANDING.concat('jump').includes(player.state)) { beginMove2('ba_breath', true); player.artDone = null; AUDIO.playWyrm('fire_charge', 1.6, 0.6); return true; }
  if (which === 'light' && STANDING.includes(player.state)) { beginMove2('bow_draw'); return true; }
  return false;
}

// =========================================================================
// WHAT IS LEFT IN THE WORLD
// =========================================================================
const chestY = e => e.y - (e.kind ? 60 * (e.size || 1) : 105 * (e.renderScale || 1));
const woundY = e => chestY(e) - 20 * (e.kind ? e.size || 1 : e.renderScale || 1); // between the arms, just above the middle of the chest
// A special arrow on its way: straight, until it strikes somebody or a wall
const shotArt = (dmg, opts, land, w) => ({
  long: 1.35, glide: BOW.shot,
  step(a, dt) {
    const x0 = a.x; a.x += a.d * BOW.shot * dt;
    for (const t of preyList()) {
      const at = boxTouch(t, Math.min(x0, a.x) - 20, a.y - 24, Math.max(x0, a.x) + 30, a.y + 24); if (!at) continue;
      strike(t, dmg, true, { spot: at, shot: true, special: true, hitKind: 'arrow', ...opts(t) }); AUDIO.playAttack('arrow_hit'); land(a, t, at); return true;
    }
    if (wall(a)) { spawnDust(a.x, a.y, -a.d, 4, 0.8); return true; }
  },
  draw(a) { bowArrow(a.owner, a.x, a.y, a.d, { w }); if (Math.random() < 0.6) embers(a.x - a.d * 60, a.y, a.tint || '#fff1c9', 1, 20, 20); }
});
// Something that stays on a body. The flight that brought it ends in everybody's game
const cageAt = (a, e) => { const big = e.kind ? (e.size || 1) * 1.3 : e.renderScale || 1; return { big, w: 320 * big, y: a.y + 14, x: a.x + (a.t - (a.shook || -9) < 0.2 ? Math.sin(a.t * 90) * 5 : 0) }; };
const onBody = (flight, more) => ({
  ...more,
  begin(a) { a.on = a.on || bodyById(a.id); arts.forEach(q => { if (q.k === flight && q.owner === a.owner && !q.mine) q.t = 99; }); if (more.begin) more.begin(a); },
  tick(a, dt) { const e = a.on || (a.on = bodyById(a.id)); if (e && e.hp > 0) { a.x = e.x; a.y = e.y; } else if (a.t < 90) a.t = 99; if (more.tick && e && e.hp > 0) more.tick(a, dt, e); }
});
const dotOn = (a, dmg, color) => { if (a.on && a.on.hp > 0 && preyList().includes(a.on)) strike(a.on, dmg, false, { target: a.on, dot: true, color }); };
const ticks = (a, every) => { const n = Math.floor(a.t / every); if (n > (a.ticked || 0)) { a.ticked = n; return true; } return false; };
const blast = (a, x, y, r, dmg, up = 260) => smite(x - r, y - r, x + r, y + r * 0.6, [], dmg, true, q => ({ color: '#ff9a3c', kbUp: canToss(q) ? up : 0, ...away(x, 520)(q) }));
const frames = (s, list, u) => { const i = clamp(Math.floor(u * list.length), 0, list.length - 1); return [s, list[i]]; };

Object.assign(ART_KINDS, {
  // ---- 1: arrows up, and down they come ----
  volley: { long: 0.4, draw(a) { bowPic('arrows', 16, a.x + a.d * a.t * 500, a.y - a.t * 1100, 230, { d: a.d, a: 1 - a.t / 0.4 }); } },
  rain: {
    long: 2.4,
    drop: (a, i) => ({ x: a.x + ((i * 7) % BOW.rain.drops - (BOW.rain.drops - 1) / 2) * 19, lands: 0.75 + i * 0.065 }),
    step(a) {
      const R = BOW.rain; a.hits = a.hits || new Map(); a.n = a.n || 0;
      while (a.n < R.drops && a.t >= this.drop(a, a.n).lands) { const q = this.drop(a, a.n++); const got = []; smite(q.x - 26, a.y - 175, q.x + 26, a.y + 10, got, R.dmg, false, () => ({ kbMult: 0.25, shot: true, hitKind: 'arrow' }), t => (a.hits.get(t) || 0) >= R.most); got.forEach(t => a.hits.set(t, (a.hits.get(t) || 0) + 1)); if (i3(a.n)) AUDIO.playAttack('arrow_hit'); }
    },
    draw(a) {
      for (let i = 0; i < BOW.rain.drops; i++) {
        const q = this.drop(a, i), u = (a.t - (q.lands - 0.3)) / 0.3; if (u < 0) continue; const slant = a.d * 0.18;
        if (u < 1) bowArrow(a.owner, q.x - slant * 560 * (1 - u), a.y - 40 - 560 * (1 - u), 1, { rot: Math.PI / 2 - slant, w: 100 });
        else { bowArrow(a.owner, q.x, a.y - 32, 1, { rot: Math.PI / 2 - slant, w: 84, a: clamp((a.long - a.t) / 0.5, 0, 1) }); if (a.t - q.lands < 0.18) bowPic('arrows', 19, q.x, a.y + 6, 90, { foot: 0.72, a: 1 - (a.t - q.lands) / 0.18 }); }
      }
    }
  },
  // ---- 2: the bomb ----
  bomb: {
    long: 7,
    tick(a) {
      if (!a.boom && a.t >= BOW.bomb.fuse) { a.boom = true; if (near(a.x)) { AUDIO.playGs('boom'); shake = Math.max(shake, 20); kickCamera(0, 8, 0.012); } embers(a.x, a.y - 40, '#ffae42', 30, 120, 380); if (a.mine) blast(a, a.x, a.y - 60, BOW.bomb.r, BOW.bomb.dmg, 330); }
      if (a.boom && a.t < BOW.bomb.fuse + 0.5) { const B = setBlaze(a.x, a.y + 6); B.hot = Math.max(B.hot, 0.6); stoke(B, a.x + (Math.random() - 0.5) * 120, a.y - 20 - Math.random() * 60, 26, 1); }
    },
    floor(a) { if (a.boom) bowPic('bomb', 11, a.x, a.y + 12, 210, { foot: 0.68, a: clamp((a.long - a.t) / 0.8, 0, 1) }); },
    draw(a) {
      if (!a.boom) { const left = BOW.bomb.fuse - a.t, n = left > 2.6 ? 1 : left > 1.4 ? 2 : Math.floor(a.t * (left < 0.6 ? 16 : 8)) % 2 ? 4 : 3; bowPic('bomb', n, a.x, a.y + 6, 96, { foot: 0.76 }); return; }
      const u = (a.t - BOW.bomb.fuse) / 0.75; if (u < 1) bowPic(...frames('bomb', [5, 6, 7, 8, 9, 10], u), a.x, a.y + 14, 400, { foot: 0.76, a: clamp((1 - u) * 3, 0, 1) });
    }
  },
  // ---- 3: the star that waits ----
  starshot: shotArt(BOW.star.dmg, () => ({ kbMult: 0.2 }), (a, t) => castArt({ k: 'fuse', x: t.x, y: t.y, id: artId(t), on: t })),
  fuse: onBody('starshot', {
    long: BOW.star.fuse + 0.5,
    tick(a, dt, e) {
      if (a.boom || a.t < BOW.star.fuse) return; a.boom = true; const y = chestY(e); if (near(a.x)) { AUDIO.playGs('boom', 1.25); shake = Math.max(shake, 14); } embers(a.x, y, '#fff2c0', 26, 60, 260);
      if (a.mine) blast(a, a.x, y, BOW.star.r, BOW.star.blow);
    },
    draw(a) {
      const e = a.on; if (!e) return; const y = chestY(e);
      if (!a.boom) { const beat = 1 + 0.14 * Math.sin(a.t * a.t * 14); bowPic('bomb', 12 + Math.min(2, Math.floor(a.t / (BOW.star.fuse / 3))), a.x - a.d * 38 * beat, y, 120 * beat, { d: a.d }); return; } // no tip: the shaft ends at the front of him
      const u = (a.t - BOW.star.fuse) / 0.5; bowPic(...frames('bomb', [15, 16, 17, 18, 19, 20], u), a.x, y, 320, { a: clamp((1 - u) * 3, 0, 1), add: true });
    }
  }),
  // ---- 4: what stays behind ----
  shadow: { long: 0.6, draw(a) { const u = a.t / 0.6; bowPic('magic', u < 0.4 ? 1 : u < 0.7 ? 3 : 4, a.x, a.y - 82, 190 + 60 * u, { a: (1 - u) * 0.95 }); bowPic('magic', 2, a.x + a.d * (60 + u * 220), a.y - 95, 220, { d: a.d, a: (1 - u) * 0.8 }); } },
  broken: { long: 0.5, begin(a) { embers(a.x, a.y - 80, '#8a8296', 18, 80, 200); }, draw(a) { const u = a.t / 0.5; bowPic('magic', u < 0.5 ? 6 : 3, a.x, a.y - 85, 190 + 70 * u, { a: 1 - u }); } },
  // ---- 6: the trap ----
  snare: {
    long: BOW.trap.long,
    begin(a) { const mine = arts.filter(q => q.k === 'snare' && q.owner === a.owner && q !== a && q.t < 900); while (mine.length >= BOW.trap.most) mine.shift().t = 999; if (near(a.x)) AUDIO.playAttack('block'); },
    step(a) {
      if (a.t < 0.35) return;
      for (const t of preyList()) {
        if (Math.abs(t.x - a.x) > 44 + (t.girth || 0) * 0.5 || Math.abs(t.y - a.y) > 30 || t.onGround === false || (t.kind && CREATURES[t.kind] && CREATURES[t.kind].flies)) continue;
        strike(t, BOW.trap.dmg, true, { spot: { x: a.x, y: a.y - 30, dx: a.d, dy: -0.5 }, special: true, fate: 'snap', kbMult: 0.1 }); castArt({ k: 'snapped', x: a.x, y: a.y }); return true;
      }
    },
    draw(a) { const show = a.t < BOW.trap.hide ? 1 : clamp(1 - (a.t - BOW.trap.hide) / 0.6, a.owner === player ? 0.16 : 0, 1); bowPic('trap', a.t < 0.3 ? 1 : 2, a.x, a.y + 10, 104, { foot: 0.72, a: show }); }
  },
  snapped: {
    long: 2.5,
    begin(a) { arts.forEach(q => { if (q.k === 'snare' && q.owner === a.owner && !q.mine && Math.abs(q.x - a.x) < 20) q.t = 999; }); if (near(a.x)) { AUDIO.playHit('heavy', { how: 'mace', bones: true }); shake = Math.max(shake, 9); } },
    draw(a) { const f = clamp((a.long - a.t) / 0.5, 0, 1); bowPic('trap', a.t < 0.12 ? 3 : a.t < 1.6 ? 4 : 5, a.x, a.y + 10, 112, { foot: 0.72, a: f }); if (a.t < 0.35) bowPic('trap', 6, a.x, a.y - 52, 110 + 60 * a.t, { a: 1 - a.t / 0.35 }); }
  },
  // ---- 7: impaled, and bleeding ----
  impaler: shotArt(BOW.bleed.hit, t => ({ kbMult: 0.6, spot: { x: t.x, y: woundY(t), dx: 1, dy: -0.1 } }), (a, t) => castArt({ k: 'bleeder', x: t.x, y: t.y, id: artId(t), on: t }), 76),
  bleeder: onBody('impaler', {
    long: BOW.bleed.long,
    step(a) { if (ticks(a, 1)) dotOn(a, BOW.bleed.tick, '#c4141c'); },
    draw(a) { const e = a.on; if (!e) return; const y = woundY(e), w = 76; bowPic('trap', 7, a.x - a.d * 0.3 * w, y - 0.05 * w, w, { d: a.d, a: clamp((a.long - a.t) / 0.4, 0, 1) }); } // just the arrow in his armor (user's wish: no painted wound or spurts): its end lies at the front of him
  }),
  // ---- 9: the mirrors ----
  thorns: { long: 0.7, draw(a) { const u = a.t / 0.7; bowPic(...frames('magic', [8, 9, 10], u * 1.3), a.x, a.y + 6, 190, { foot: 0.86, a: clamp((1 - u) * 2.5, 0, 1) }); } },
  shard: { long: 0.45, begin(a) { if (near(a.x)) AUDIO.playGs('ice_shatter', 1.3); embers(a.x, a.y - 80, '#ff5a3c', 16, 80, 220); }, draw(a) { const u = a.t / 0.45; bowPic('magic', 11, a.x, a.y - 85, 120 + 90 * u, { a: 1 - u }); } },
  circle: { long: 1.1, begin(a) { if (near(a.x)) AUDIO.playWyrm('roar', 1.7, 0.35); }, floor(a) { const u = a.t / 1.1; bowPic('magic', 20, a.x, a.y + 2, 150, { foot: 0.62, a: 0.75 * clamp(Math.min(u * 6, (1 - u) * 2.5), 0, 1), add: true }); } },
  // ---- 11: the blue fire ----
  azure: { long: 0.6, begin(a) { if (near(a.x)) AUDIO.playGs('green_enchant', 1.2); embers(a.x, a.y, '#6fd4ff', 30, 80, 260); }, draw(a) { const u = a.t / 0.6; bowPic('magic', 12, a.x + 34, a.y, 150 + u * 60, { a: 1 - u, add: true }); bowPic('magic', 13, a.x - 34, a.y, 150 + u * 60, { a: 1 - u, add: true }); } },
  bluepop: { long: 0.42, begin(a) { if (near(a.x)) { AUDIO.playGs('boom', 1.7); shake = Math.max(shake, 6); } embers(a.x, a.y, '#8fdcff', 14, 50, 180); }, draw(a) { const u = a.t / 0.42; bowPic(...frames('magic', [15, 16, 17, 18, 19], u), a.x, a.y, 220, { a: clamp((1 - u) * 3, 0, 1) }); } },
  // ---- 12: roots ----
  rootshot: shotArt(14, () => ({ kbMult: 0, fate: 'root' }), (a, t) => castArt({ k: 'roots', x: t.x, y: t.y, id: artId(t), on: t, s: canFreeze(t) ? 1 : 0 })),
  roots: onBody('rootshot', {
    long: BOW.root + 0.5,
    begin(a) { const e = a.on; if (e && (e.pid || e === player || e === pvp.remote)) a.long = ART.held + 0.5; if (!a.s) a.long = 0.9; if (near(a.x)) { AUDIO.playGs('ground_stab', 0.8); shake = Math.max(shake, 8); } },
    draw(a) {
      const e = a.on; if (!e) return; const big = e.kind ? (e.size || 1) * 1.25 : e.renderScale || 1, left = a.long - a.t;
      const n = a.t < 0.07 ? 12 : a.t < 0.14 ? 13 : a.t < 0.22 ? 14 : left < 0.12 ? 20 : left < 0.3 ? 19 : left < 0.5 ? 18 : a.t < 0.32 ? 15 : 16;
      bowPic('trap', n, a.x, a.y + 12, 150 * big, { foot: 0.84, a: clamp(left / 0.12, 0, 1) });
    }
  }),
  // ---- 13: the cage ----
  boneshot: shotArt(12, () => ({ kbMult: 0, fate: 'cage' }), (a, t) => castArt({ k: 'cage', x: t.x, y: t.y, id: artId(t), on: t, s: canFreeze(t) ? 1 : 0 })),
  cage: {
    long: BOW.cage.most,
    begin(a) { a.on = a.on || bodyById(a.id); arts.forEach(q => { if (q.k === 'boneshot' && q.owner === a.owner && !q.mine) q.t = 99; }); a.swings = 0; a.was = ''; if (near(a.x)) { AUDIO.playGs('ground_stab'); shake = Math.max(shake, 12); } },
    tick(a) {
      const e = a.on || (a.on = bodyById(a.id)); if (!e || e.hp <= 0) { if (a.t < 90) a.t = 99; return; }
      if (a.open) return;
      const mine = e === player || heroBodies().includes(e), man = mine || e === pvp.remote || Boolean(e.pid); // `mine`: played on this computer, player 2 on the same screen too
      if (man) { // a player fights his way out: every swing of his counts
        if (mine) { const cx = clamp(e.x, a.x - 34, a.x + 34); if (cx !== e.x) { e.x = cx; e.vx = 0; } } // the bars hold him: no walking, rolling or jumping out (user's rule)
        const key = e.state + (SWING_STATES.has(e.state) || MOVES[e.state] ? '' : '-'); if (key !== a.was) { a.was = key; if (!key.endsWith('-')) { a.swings++; a.shook = a.t; if (near(a.x)) AUDIO.playHit('heavy', { bones: true }); } }
      } else { a.x = e.x; a.y = e.y; if (!a.s) { if (a.t > 1) a.open = a.t; return; } const n = Math.min(BOW.cage.swings, Math.floor(a.t / (BOW.cage.long / BOW.cage.swings))); if (n > a.swings) { a.swings = n; a.shook = a.t; if (near(a.x)) AUDIO.playHit('heavy', { bones: true }); } }
      if (a.swings >= BOW.cage.swings) { a.open = a.t; if (near(a.x)) { AUDIO.playGs('ice_shatter', 0.7); shake = Math.max(shake, 10); } }
    },
    step(a) { if (a.open) return a.t - a.open > 1.2; if (ticks(a, 1)) dotOn(a, BOW.cage.tick, '#6cc24a'); return !a.on || a.on.hp <= 0; },
    // The back of the cage is behind whoever sits in it, only the front bars before him (user's wish)
    back(a) {
      const e = a.on; if (!e || a.open) return; const { big, w, y, x } = cageAt(a, e);
      if (a.t < 0.32) bowPic('cage', a.t < 0.1 ? 1 : a.t < 0.2 ? 2 : 3, x, y, w, { foot: 0.84 });
      else { bowPic('cage', 4, x, y, w, { foot: 0.84 }); if (a.t > 0.4) bowPic('cage', 13 + Math.floor(a.t * 5) % 3, a.x, a.y - 45, 200 * big, { a: 0.45 }); }
    },
    draw(a) {
      const e = a.on; if (!e) return; const { w, y, x } = cageAt(a, e);
      if (a.open) { const u = a.t - a.open; if (u > 1.5) return; if (u < 0.36) bowPic('cage', 9 + Math.floor(u / 0.12), a.x, y, w, { foot: 0.84 }); else bowPic('cage', 12, a.x, y, w * 0.9, { foot: 0.84, a: clamp((1.4 - u) / 0.4, 0, 1) }); return; }
      if (a.t >= 0.32) bowPic('cagefront', a.swings ? 5 + Math.min(3, a.swings) : 5, x, y, w, { foot: 0.84 });
    }
  },
  // ---- 14 and 15: the arrow that paves its way ----
  lavatrail: trail('lava'),
  icetrail: trail('ice')
});
const i3 = n => n % 3 === 1;

// Floor left behind by an arrow. a.x: where it started, a.y: the ground there
function trail(kind) {
  const lava = kind === 'lava', T = BOW[kind];
  return {
    long: 1.2 + T.long,
    begin(a) { a.spots = []; a.head = a.x; a.got = []; if (near(a.x)) AUDIO.playGs(lava ? 'boom' : 'ice_throw', 1.2); },
    tick(a, dt) {
      if (!a.stopped) {
        a.head += a.d * BOW.shot * dt;
        while ((a.head - a.x) * a.d >= a.spots.length * 82) { const x = a.x + a.d * a.spots.length * 82, g = floorBy(x, a.y, 60, 260); a.spots.push(g && !inRock(x, g.y - 40) ? { x, y: g.y, born: a.t } : null); }
        if (a.t > 1.1 || wall({ x: a.head, y: a.y - 110 })) a.stopped = true;
      }
      const mineToo = a.mine || rivalsHere().includes(a.owner) || (pvpOn() && a.owner === pvp.remote);
      const on = e => a.spots.some(s => s && a.t - s.born < T.long && Math.abs(e.x - s.x) < 52 && Math.abs(e.y - s.y) < 26);
      if (lava) {
        a.spots.forEach(s => { if (s && a.t - s.born < T.long - 0.6 && near(s.x) && Math.random() < dt * 5) { const B = setBlaze(s.x, s.y + 4); B.hot = Math.max(B.hot, 0.3); stoke(B, s.x + (Math.random() - 0.5) * 60, s.y - 6, 12, 0.8); } });
      } else {
        if (mineToo) eachHero(() => { if (player.onGround && on(player) && !mounted(player)) slipPlayer(dt, a); }); // both players on one screen, whoever's arrow it was
        if (a.mine && !visiting()) preyList().forEach(e => { if (!e.pid && e !== pvp.remote && !heroBodies().includes(e) && !isBossBody(e) && on(e)) slipFoe(e, dt); });
      }
      a.on_ = on;
    },
    step(a) {
      if (!a.stopped) { const x = a.head, y = a.y - 100; if (smite(x - 60, y - 30, x + 20, y + 30, a.got, T.arrow, true, () => ({ shot: true, hitKind: 'arrow', color: lava ? FIRE_RED : '#bfeaff' }), () => a.got.length > 0)) { a.stopped = true; if (lava && a.got[0]) setAlight(a.got[0], null, a.d); } }
      if (lava && ticks(a, T.every)) {
        preyList().forEach(e => { if (!heroBodies().includes(e) && a.on_(e)) strike(e, T.tick, false, { target: e, dot: true, color: FIRE_RED }); });
        eachHero(() => { if (a.on_(player) && !mounted(player)) dotPlayer(T.tick, FIRE_RED, a.owner); });
      }
    },
    floor(a) {
      for (const s of a.spots) {
        if (!s) continue; const u = a.t - s.born, left = T.long - u; if (left <= 0) continue;
        const n = u < 0.18 ? (lava ? 1 : 6) : left < 0.9 ? (lava ? 5 : 10) : (lava ? 2 + Math.floor(a.t * 5 + s.x / 82) % 3 : 7 + Math.floor(a.t * 3 + s.x / 82) % 3), img = bp('ice_lava', n); if (!img) continue;
        // the strip of the sheet's cell that holds the floor, its ends faded into the next one
        const w = 118, h = w * img.height / img.width; ctx.save(); ctx.globalAlpha *= clamp(left / 0.5, 0, 1); ctx.translate(s.x, s.y); ctx.drawImage(fadedEnds(img), -w / 2, -41, w, h * 0.76); /* the slab lies from 0.46 to 0.74 down the picture: on the ground, not above it */ ctx.restore();
      }
    },
    draw(a) { if (a.stopped) return; bowArrow(a.owner, a.head, a.y - 100, a.d); const img = bp('ice_lava', (lava ? 11 : 16) + Math.floor(a.t * 14) % (lava ? 3 : 2)); if (!img) return; const w = 210, h = w * img.height / img.width; ctx.save(); ctx.globalAlpha *= 0.9; ctx.translate(a.head - a.d * 120, a.y - 100); ctx.scale(a.d, 1); ctx.drawImage(fadedTail(img), -w / 2, -h / 2, w, h); ctx.restore(); }
  };
}
const endCache = new WeakMap(), tailCache = new WeakMap();
const fadedEnds = img => faded(img, endCache, [[0, 0], [0.2, 1], [0.8, 1], [1, 0]]), fadedTail = img => faded(img, tailCache, [[0, 0], [0.06, 0], [0.5, 1], [1, 1]]); // the sheet's flights are cut off square at the back
function faded(img, cache, stops) {
  let c = cache.get(img); if (c) return c; c = makeCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'destination-in';
  const g = x.createLinearGradient(0, 0, img.width, 0); stops.forEach(([at, a]) => g.addColorStop(at, `rgba(0,0,0,${a})`)); x.fillStyle = g; x.fillRect(0, 0, img.width, img.height); cache.set(img, c); return c;
}
// On the ice his feet do not answer at once; two seconds of sliding and they go from under him
function slipPlayer(dt, a) {
  if (player.iceAt === fxClock || player.state === 'death' || player.toss || heldNow(player)) return;
  if (fxClock - (player.iceAt ?? -9) > 0.2) { player.slipV = player.vx; player.slid = 0; }
  player.iceAt = fxClock; player.slipV = lerp(player.slipV, player.vx, 1 - Math.exp(-1.7 * dt));
  const nx = player.x + (player.slipV - player.vx) * dt; if (!inRock(nx, player.y - 40) && !inRock(nx, player.y - 110)) player.x = nx;
  if (Math.abs(player.slipV) > 40) { player.slid += dt; if (Math.random() < dt * 14) iceChips(player.x, player.y - 4, 1); }
  if (player.slid >= BOW.ice.fall) { player.slid = 0; toss(player, player.slipV * 0.5, -230, { by: a.owner }); }
}
function slipFoe(e, dt) {
  if (e.iceAt === fxClock || e.hp <= 0 || e.toss || heldNow(e)) return;
  if (fxClock - (e.iceAt ?? -9) > 0.2) { e.slipV = 0; e.slid = 0; e.iceX = e.x; }
  e.iceAt = fxClock; const went = e.x - e.iceX, v = went / Math.max(dt, 0.001); e.slipV = lerp(e.slipV, v, 1 - Math.exp(-1.7 * dt));
  const nx = e.x + (e.slipV * dt - went) * 0.85; if (!inRock(nx, e.y - 60)) e.x = nx; e.iceX = e.x;
  if (Math.abs(e.slipV) > 40) e.slid += dt;
  if (e.slid >= BOW.ice.fall) { e.slid = 0; suffer(e, 'trip', { facing: Math.sign(e.slipV) || 1 }); }
}

// ---- What the new blows do to a body, decided where he lives (suffer(), js/weapons.js). True: dealt with ----
FATES.add('root'); FATES.add('cage'); FATES.add('snap');
function bowFate(e, fate) {
  const man = e === player || e === pvp.remote || Boolean(e.pid) || heroBodies().includes(e);
  if (fate === 'snap') { if (!isBossBody(e)) e.lame = Math.max(e.lame || 0, man ? 5 : MACE.leg.long); return true; }
  if (fate === 'root') { if (canFreeze(e)) holdBody(e, 'root', BOW.root); return true; }
  if (fate === 'cage') { if (!man && canFreeze(e)) holdBody(e, 'root', BOW.cage.long); return true; } // a player may move and swing inside it: ART_KINDS.cage
  return false;
}
// A buffed arrow has struck something (stepMissile(), js/weapons.js)
function bluePop(p, got = null) { castArt({ k: 'bluepop', x: p.x, y: p.y }); const r = BOW.blue.r; if (got && got.hp > 0) strike(got, BOW.blue.dmg, false, { target: got, dot: true, color: '#6fd4ff' }); smite(p.x - r, p.y - r, p.x + r, p.y + r, got ? [got] : [], BOW.blue.dmg, false, () => ({ color: '#6fd4ff', kbMult: 0.8 })); }

// =========================================================================
// ALLIES
// =========================================================================
const ALLY = ['decoy', 'lion', 'mirror'], LION_STATES = ['idle', 'run', 'crouch', 'leap', 'land', 'bite', 'swipe', 'roar', 'hurt', 'dead'];
const alliesOf = c => (c && c.allies) || [];
function newAlly(kind, owner, x, ground, hp) {
  const half = kind === 'lion' ? 58 : 88;
  return { minion: kind, isPet: true, owner, x, y: ground - half, half, vx: 0, vy: 0, facing: owner.facing, state: 'idle', stateTime: 0, hp, maxHp: hp, life: BOW.summon, onGround: true, invuln: 0.35, girth: kind === 'lion' ? 46 : 20, buffs: {}, gear: null, rest: 0.6, clock: Math.random() * 9 };
}
const allyBoxes = q => (q.minion === 'lion' ? [{ a: [q.x - q.facing * 60, q.y + 6], b: [q.x + q.facing * 62, q.y - 8], r: 32 }] : [{ a: [q.x, q.y - 52], b: [q.x, q.y + 62], r: 22 }]);
const ground1 = (x, y) => floorBy(x, y, 70, 160);
const sideSpot = d => { for (const q of [d, d * 0.5, -d * 0.5, 0]) { const x = player.x + q, g = ground1(x, player.y); if (g && !inRock(x, g.y - 60) && !(gameMode === 'story' && wallBetween(player, { x, y: g.y }))) return [x, g.y]; } return [player.x, player.y]; };
function keepAllies(kind) { player.allies = alliesOf(player).filter(q => q.minion !== kind); }
function dropDecoy() { keepAllies('decoy'); const q = newAlly('decoy', player, player.x, player.y, 1); q.invuln = 0.1; q.body = bodyCopy(q); player.allies.push(q); }
function callLions() { keepAllies('lion'); for (const d of [120]) { const [x, y] = sideSpot(d * player.facing), q = newAlly('lion', player, x, y, BOW.lion.hp); q.state = 'roar'; player.allies.push(q); castArt({ k: 'circle', x, y }); } }
function callMirrors() {
  keepAllies('mirror'); const hp = Math.max(1, Math.round(player.maxHp * BOW.mirror.hp));
  for (const d of [-95, 95].slice(0, BOW.mirror.n)) { const [x, y] = sideSpot(d), q = newAlly('mirror', player, x, y, hp); q.px = player.x; q.pvy = player.vy; q.pdy = 0; q.struck = []; player.allies.push(q); castArt({ k: 'thorns', x, y }); }
}
// A figure to pose and draw: his, but standing somewhere else
function bodyCopy(q) { return Object.assign({}, q.owner, { rig: null, allies: null, pet: null, x: q.x, y: q.y + q.half, gear: { ...q.owner.gear }, buffs: {}, state: 'idle', stateTime: 0, vx: 0, vy: 0, toss: null, skewer: null, exploded: false }); }
function allyHurt(q, dmg, dir) {
  if (q.invuln > 0 || q.hp <= 0) return; q.hp = Math.max(0, q.hp - (coopHard() ? Math.round(dmg * HARD.blow) : dmg)); q.invuln = 0.45; AUDIO.playHit('light1');
  if (q.minion === 'lion') { spurt([q.x, q.y], dir, 10, 260); q.state = q.hp > 0 ? 'hurt' : 'dead'; q.stateTime = 0; q.vx = dir * 160; }
  else if (q.hp <= 0) { q.gone = true; castArt({ k: q.minion === 'mirror' ? 'shard' : 'broken', x: q.x, y: q.y + q.half }); }
}
function lionStep(q, dt) {
  const o = player, L = BOW.lion, t = q.stateTime; let ground = q.y + q.half;
  if (q.state === 'dead') { if (t > 1.6) q.gone = true; }
  else {
    if (Math.abs(q.x - o.x) > 900 || Math.abs(ground - o.y) > 420) { const [x, y] = sideSpot(-o.facing * 90); q.x = x; ground = y; q.vy = 0; q.state = 'idle'; castArt({ k: 'circle', x, y }); }
    const foe = preyList().filter(e => e.kind !== 'bat' && Math.abs(e.x - o.x) < 620 && Math.abs(e.y - o.y) < 200 && (e.awake !== false || Math.abs(e.x - o.x) < 420) && !(gameMode === 'story' && wallBetween(o, e))).sort((a, b) => Math.abs(a.x - q.x) - Math.abs(b.x - q.x))[0];
    const set = s => { q.state = s; q.stateTime = 0; q.did = false; }; q.rest -= dt; let want = 0;
    const hit = (dmg, reach, heavy) => { const x0 = q.x, x1 = q.x + q.facing * reach; for (const e of preyList()) { const at = boxTouch(e, Math.min(x0, x1), ground - 130, Math.max(x0, x1), ground); if (!at) continue; const f = o.facing; o.facing = q.facing; strike(e, dmg, heavy, { spot: at, special: true, kbMult: heavy ? 1.2 : 0.4 }); o.facing = f; q.did = true; return; } };
    if (q.state === 'roar') { if (t > 0.7) set('idle'); }
    else if (q.state === 'hurt') { q.vx *= Math.pow(0.02, dt); want = q.vx; if (t > 0.3) set('idle'); }
    else if (q.state === 'crouch') { if (t > 0.22) { set('leap'); q.vy = -430; q.onGround = false; q.vx = q.facing * 520; } }
    else if (q.state === 'leap') { want = q.vx; if (!q.did) hit(L.pounce, 90, true); if (q.onGround && t > 0.1) set('land'); }
    else if (q.state === 'land') { if (t > 0.25) set('idle'); }
    else if (q.state === 'bite' || q.state === 'swipe') { if (t > 0.26 && !q.did) hit(q.state === 'bite' ? L.bite : L.swipe, 135, false); if (t > 0.6) { set('idle'); q.rest = 0.5 + Math.random() * 0.6; } }
    else if (foe) {
      const dx = foe.x - q.x, d = Math.abs(dx); q.facing = dx >= 0 ? 1 : -1;
      if (d < 130 + (foe.girth || 0) && q.rest <= 0) set(Math.random() < 0.5 ? 'bite' : 'swipe');
      else if (d > 190 && d < 330 && q.rest <= -0.8) { set('crouch'); q.rest = 0.6; }
      else if (d > 105 + (foe.girth || 0)) { want = q.facing * 340; q.state = 'run'; } else q.state = 'idle';
    } else {
      const spot = o.x - o.facing * (95 + (q.clock % 1) * 90), dx = spot - q.x; if (Math.abs(dx) > 40) { q.facing = dx > 0 ? 1 : -1; want = q.facing * clamp(Math.abs(dx) * 3, 90, 430); q.state = 'run'; } else { q.state = 'idle'; q.facing = o.facing; }
    }
    if (q.onGround) q.vx = want; const nx = q.x + q.vx * dt, shut = inRock(nx, ground - 50) || (gameMode === 'story' && wallBetween({ x: q.x, y: ground }, { x: nx, y: ground })); if (!shut) q.x = clamp(nx, 60, getActiveWorldW() - 60); else q.vx = 0;
  }
  q.vy += 1450 * dt; let y = ground + q.vy * dt; const g = floorBy(q.x, ground, 40, 700);
  if (g && q.vy >= 0 && (y >= g.y || (q.onGround && g.y - ground < 34))) { y = g.y; q.vy = 0; q.onGround = true; } else if (q.onGround && q.state === 'run' && y > ground + 8) { q.vy = -440; y = ground - 6; q.onGround = false; q.vx = q.facing * 380; } else q.onGround = false;
  q.y = y - q.half; if (y > o.y + 900) q.gone = true;
}
// He does what his owner does: the same steps, jumps, swings and arrows, from where he stands. A jump he misses is his own
function mirrorStep1(q, dt) {
  const o = player, dx = o.x - q.px; q.px = o.x; let ground = q.y + q.half;
  if (Math.abs(dx) < 120) { const nx = q.x + dx; if (!inRock(nx, ground - 40) && !inRock(nx, ground - 120) && !(gameMode === 'story' && wallBetween({ x: q.x, y: ground }, { x: nx, y: ground }))) q.x = nx; }
  if (!o.onGround && o.vy < -250 && o.vy < q.pvy - 180) { q.vy = o.vy; q.onGround = false; }
  q.pvy = o.onGround ? 0 : o.vy;
  q.vy += 1450 * dt; let y = ground + q.vy * dt; const g = floorBy(q.x, ground, 40, 900);
  if (g && q.vy >= 0 && (y >= g.y || (q.onGround && g.y - ground < 34))) { y = g.y; q.vy = 0; q.onGround = true; } else q.onGround = false;
  q.y = y - q.half; if (y > Math.max(o.y, q.startY || y) + 620 || (!g && y > o.y + 420)) { allyHurt(Object.assign(q, { invuln: 0 }), 9999, 1); return; }
  q.facing = o.facing; q.vx = o.vx;
  // what his swing reaches, moved over to where the image stands
  const st = o.state, m = MOVES[st]; if (st !== q.swing || o.stateTime < q.swingT) { q.swing = st; q.struck = []; } q.swingT = o.stateTime;
  const live = m && m.area ? o.stateTime >= m.area[4] && o.stateTime <= m.area[5] : SWING_STATES.has(st) && o.rig && o.rig.active;
  if (!live || (m && m.art)) return; const ox = q.x - o.x, oy = y - o.y;
  for (const e of preyList()) {
    if (q.struck.includes(e)) continue; const ghost = Object.assign(Object.create(e), { x: e.x - ox, y: e.y - oy });
    const at = m && m.area ? boxTouch(ghost, Math.min(o.x + o.facing * m.area[0], o.x + o.facing * m.area[2]), o.y + m.area[1], Math.max(o.x + o.facing * m.area[0], o.x + o.facing * m.area[2]), o.y + m.area[3]) : bladeTouch(o, ghost); if (!at) continue;
    q.struck.push(e); strike(e, Math.max(1, Math.round((m && typeof m.dmg === 'number' ? m.dmg : 16) * BOW.mirror.dmg)), Boolean(m && m.heavy), { spot: { x: at.x + ox, y: at.y + oy, dx: o.facing, dy: -0.2 }, kbMult: 0.6 });
  }
}
// The images' own arrows (castShot() asks)
function mirrorShots(p) {
  if (p.echo || p.kind === 'gsword' || !player.allies) return;
  for (const q of player.allies) if (q.minion === 'mirror' && !q.gone) castShot({ ...p, echo: 1, got: [], x: p.x + q.x - player.x, y: p.y + q.y + q.half - player.y, dmg: Math.max(1, Math.round(p.dmg * BOW.mirror.dmg)) });
}

// For `player`, once a frame: from updateArts()
function updateBow(dt) {
  const b = player.buffs, id = player.gear.sword, was = b.ride, dead = player.state === 'death' || player.hp <= 0;
  if (dead) { b.ride = b.blue = 0; player.root = 0; player.slid = 0; }
  for (const k of ['ride', 'blue']) if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
  if (b.ride > 0 && id !== 40) b.ride = 0; if (b.blue > 0 && id !== 41) b.blue = 0;
  if (was > 0 && !(b.ride > 0)) { AUDIO.hushWyrm(['fire_breath', 'fire_charge']); if (!dead) { drakeBurst(); if (player.state === 'ba_breath') neutral(); } }
  if (!player.allies || !player.allies.length) return;
  for (const q of player.allies) {
    q.stateTime += dt; q.clock += dt; if (q.invuln > 0) q.invuln -= dt; q.life -= dt;
    if (dead || q.life <= 0) { q.gone = true; if (!dead) castArt({ k: q.minion === 'lion' ? 'circle' : q.minion === 'mirror' ? 'shard' : 'broken', x: q.x, y: q.y + q.half }); continue; }
    if (q.minion === 'lion') lionStep(q, dt); else if (q.minion === 'mirror') mirrorStep1(q, dt);
    if (!q.gone && q.hp > 0) petDanger(q);
  }
  player.allies = player.allies.filter(q => !q.gone);
}
// Over the wire: [kind, x, ground, facing, state, its time, health]
const allyPacket = p => (alliesOf(p).length ? p.allies.slice(0, 4).map(q => [ALLY.indexOf(q.minion), Math.round(q.x), Math.round(q.y + q.half), q.facing, Math.max(0, LION_STATES.indexOf(q.state)), Math.round(q.stateTime * 100) / 100, Math.round(q.hp)]) : 0);
function readAllies(c, s, dx = 0, dy = 0) {
  if (!Array.isArray(s)) { c.allies = null; return; }
  const old = alliesOf(c).slice(); c.allies = s.slice(0, 4).filter(r => Array.isArray(r) && r.every(Number.isFinite) && ALLY[r[0]]).map(r => {
    const kind = ALLY[r[0]], i = old.findIndex(q => q.minion === kind), q = i >= 0 ? old.splice(i, 1)[0] : newAlly(kind, c, r[1] + dx, r[2] + dy, Math.max(1, r[6]));
    q.tx = clamp(r[1] + dx, -500, 60000); q.ty = clamp(r[2] + dy - q.half, -3000, 12000); q.facing = r[3] < 0 ? -1 : 1; q.hp = Math.max(0, r[6]);
    const st = LION_STATES[r[4]] || 'idle'; if (st !== q.state || r[5] < q.stateTime - 0.25) { q.state = st; q.stateTime = clamp(r[5], 0, 99); }
    if (Math.hypot(q.tx - q.x, q.ty - q.y) > 420) { q.x = q.tx; q.y = q.ty; } return q;
  });
}

// =========================================================================
// DRAWING
// =========================================================================
const LION_W = 250;
function lionPic(q) {
  const t = q.stateTime, s = q.state;
  return s === 'run' ? 3 + Math.floor(q.clock * 11) % 4 : s === 'crouch' ? 7 : s === 'leap' ? 8 : s === 'land' ? 9 : s === 'bite' ? (t < 0.2 ? 7 : 10) : s === 'swipe' ? (t < 0.2 ? 7 : 11) : s === 'roar' ? 12 : s === 'hurt' ? 13 : s === 'dead' ? (t < 0.25 ? 14 : 15) : 1 + Math.floor(q.clock * 1.6) % 2;
}
// The summoned, under the players' own figures (drawn from main.js)
function drawAllies(dt) {
  for (const c of artBodies()) for (const q of alliesOf(c)) {
    if (c !== player && !heroBodies().includes(c) && q.tx !== undefined) { const k = 1 - Math.exp(-14 * dt); q.x = lerp(q.x, q.tx, k); q.y = lerp(q.y, q.ty, k); q.stateTime += dt; q.clock += dt; }
    if (!artInSight(q.x)) continue; const ground = q.y + q.half;
    if (q.minion === 'lion') { // in front of the houses, like everybody who is not inside one (js/forest.js)
      const paint = () => {
        const fade = q.state === 'dead' ? clamp((1.6 - q.stateTime) / 0.5, 0, 1) : 1; ctx.save(); ctx.globalAlpha *= 0.35 * fade; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(q.x, ground + 2, 70, 9, 0, 0, 7); ctx.fill(); ctx.restore();
        bowPic('lion', lionPic(q), q.x, ground + 3, LION_W, { d: q.facing, foot: 0.84, a: fade * (q.invuln > 0.3 && q.state === 'hurt' ? 0.7 : 1) });
      };
      if (houseBehind({ x: q.x, y: ground, deep: q.deep, buffs: {}, wide: LION_W / 2 })) { const T = ctx.getTransform(); overHouses.push(() => { ctx.save(); ctx.setTransform(T); try { paint(); } finally { ctx.restore(); } }); } else paint();
      continue;
    }
    const o = q.owner || c, kept = q.body && q.body.rig, b = q.body = Object.assign(q.body || bodyCopy(q), { x: q.x, y: ground, facing: q.facing, hp: Math.max(1, q.hp), maxHp: q.maxHp, rig: kept });
    if (q.minion === 'mirror') Object.assign(b, { state: o.state, stateTime: o.stateTime, vx: o.vx, vy: q.vy, onGround: q.onGround, gaitPhase: o.gaitPhase, gear: o.gear, charge: o.charge });
    else { b.stateTime += dt; b.state = 'idle'; b.onGround = true; }
    ctx.save(); ctx.globalAlpha *= q.minion === 'mirror' ? 0.86 : 0.96; renderCharacter(b, animateCharacter(b, dt), false, ground, b.state === 'run'); ctx.restore();
  }
}
// ---- The mount. From drawFigure(), with ctx in the world ----
// Per picture: the saddle in parts of the cell (across, down), and MOUNT_FEET its lowest claw
const MOUNT_SEAT = [[.543, .61], [.54, .61], [.56, .36], [.533, .61], [.54, .633], [.54, .633], [.523, .58], [.533, .585], [.533, .593], [.51, .587], [.51, .587], [.507, .587], [.533, .593], [.495, .64], [.533, .587], [.533, .60]];
const MOUNT_FEET = [.869, .812, .928, .855, .814, .807, .883, .883, .889, .889, .879, .877, .885, .883, .881, .826];
function mountFrame(ch) {
  const t = ch.stateTime, now = performance.now() / 1000;
  if (ch.state === 'ba_breath') return t < 0.24 ? 13 : 14;
  if (/^hurt|parried|tumble|flat|frozen/.test(ch.state)) return 16;
  if (!ch.onGround) return (ch.vy || 0) > 40 ? 5 + Math.floor(now * 3) % 2 : 1 + Math.floor(now * 8) % 4;
  if (Math.abs(ch.vx || 0) > 40) return 9 + Math.floor(Math.abs(ch.x) / 55) % 4;
  return 7 + Math.floor(now * 1.4) % 2;
}
// The top of the back, where he sits (the saddle in MOUNT_SEAT is its side flap), and how high that is above his feet.
// On the ground every picture stands with its claws on the floor; in the air he keeps SADDLE
const mountBack = n => MOUNT_SEAT[n - 1][1] - (n === 3 ? -0.01 : 0.055);
const mountHeight = (ch, n) => (ch.onGround ? (MOUNT_FEET[n - 1] - mountBack(n)) * MOUNT_W - MOUNT_SINK : SADDLE);
// The rider: as high as the back, bouncing a little with each step
function mountRise(ch) { const n = mountFrame(ch), bounce = ch.onGround && Math.abs(ch.vx || 0) > 40 ? 6 * Math.abs(Math.sin(ch.x * Math.PI / 110)) : 0; return mountHeight(ch, n) + bounce; }
function drawMount(ch) {
  const n = mountFrame(ch), img = bp('dragon', n); if (!img) return; const u = MOUNT_SEAT[n - 1][0], v = mountBack(n), left = ch.buffs.ride, a = left < 2.5 ? 0.7 + 0.3 * Math.sin(left * 18) : 1;
  ctx.save(); ctx.globalAlpha *= a; ctx.translate(ch.x, ch.y - mountHeight(ch, n)); ctx.scale(ch.facing, 1); ctx.drawImage(img, -u * MOUNT_W, -v * MOUNT_W, MOUNT_W, MOUNT_W); ctx.restore();
}
const seatPose = p => ({ ...p, hipX: -4, hipY: -64, fgFootX: 24, fgFootY: -20, bgFootX: 34, bgFootY: -24, torsoLean: p.torsoLean * 0.5 + 0.08, bodyRoll: 0 });
const mountMouth = ch => ({ x: ch.x + ch.facing * 188, y: ch.y - 108 });
const mountBoxes = ch => { const f = ch.facing, x = ch.x, y = ch.y; return [{ a: [x - f * 80, y - 72], b: [x + f * 85, y - 100], r: 40 }, { a: [x - f * 4, y - SADDLE], b: [x - f * 4, y - SADDLE - 62], r: 22 }]; };
// Once a frame, from updateGhostArts(): the mount's fire lives, for everybody in sight, from the state alone
function mountFlames() {
  for (const ch of artBodies()) {
    if (!(ch.state === 'ba_breath' && ch.stateTime > 0.24) || !mounted(ch) || !artInSight(ch.x) || (isModalBlockingInput() && !bodyKeepsMoving())) continue; const f = ch.facing, m = mountMouth(ch);
    const B = setBlaze(ch.x + f * 330, ch.y + 6); B.hot = Math.max(B.hot, 0.55); stoke(B, m.x - f * 2, m.y, 11, 1);
    for (let i = 0; i < (mobileGfx ? 3 : 5); i++) { const v = 760 + Math.random() * 380, a = 0.30 + (Math.random() - 0.5) * 0.34, life = 0.42 * (0.65 + 0.35 * Math.random()); jet(B, m.x + f * (Math.random() * 14 - 4), m.y + (Math.random() - 0.5) * 10, f * v * Math.cos(a), v * Math.sin(a), 9, 1, life); }
    if (Math.random() < 0.5) embers(m.x + f * Math.random() * 260, m.y + 40 + Math.random() * 60, '#ffae42', 2, 60, 160);
  }
}
// Blue glow on an arrow of the quiver (drawMissile())
function blueGlow(len) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const img = bp('magic', 14); if (img) ctx.drawImage(img, -len * 0.75, -len * 0.42, len * 1.9, len * 0.84); const g = ctx.createRadialGradient(len * 0.85, 0, 1, len * 0.85, 0, 20); g.addColorStop(0, 'rgba(160,225,255,0.9)'); g.addColorStop(1, 'rgba(60,140,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(len * 0.85, 0, 20, 0, 7); ctx.fill(); ctx.restore(); }

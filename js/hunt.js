'use strict';

// HUNT: nobody can be fought from a spot he cannot get to (user's rule: no ledge, slope, bank or far side of a line from which an enemy or mini boss can be killed for free).
// An enemy still LIVES between the minX and maxX of its region file. Once it is after you it leaves that ground: it follows along the floor, up and down slopes, into and out of
// caves, and jumps from floor to ledge to floor, on the ways a body can really take (WEB, below). When you are gone it goes back home.
//   TOO FAR (user's rule): led more than `roam` off its own ground it has enough after a few seconds, runs back to the very spot it was placed at, and is as new there. Strike it on
//   the way and it turns on you once more.
//   BIG ONES (user's rule: isBig(), every mini boss, bear and oversized one) jump small gaps only. At a wide or deep one they stop, look across, and go back to their spot, where they
//   wait, whole again, until there is a way to you on foot.
//   SHRINES are safe (user's rule): nobody follows you into the ground round one, unless you strike from in there. The camp is safe always.
//   OUT OF REACH, where there is no way at all (the camp, a fallen bridge): whoever is hurt from there backs off out of your sight and heals.
// It works by moving e.minX and e.maxX, which every brain already keeps to, and takes the body over only on the way to another floor. Gated bosses fight in closed arenas and are left alone.
// Runs where enemies are moved: alone and on the host. A guest sees `jump` or `slip` and where the body is, as always.
const HUNT = {
  see: 640, keen: 5, sore: 8,          // how near it notices you; seconds it keeps after you; seconds a wound makes it forget shrines
  leash: 1500, lordLeash: 2100,        // how far beyond its own ground, and a mini boss
  ward: 520, up: 330, down: 760, wide: 560, // safe ground on either side of a shrine; the highest, deepest and longest jump
  roam: 600, lordRoam: 800, tired: 4, // px off its own ground, and how many seconds out there until it has enough
  big: { wide: 180, high: 150 }, balk: 0.9, // the longest and highest (or deepest) jump of a big one; how long it looks across before it turns round
  tell: 0.20, heal: 0.14               // crouch before a jump; share of its health a second on the way home, or out of reach
};
const STEP = 60; // px between two points of the web

// ---- WEB: every place in a region where one can stand, and the ways between them. Built once per region, jumps worked out when first asked for ----
let web = null;
const webKey = () => activeRegion.id + '|' + shutBarriers().map(b => b.id).join() + '|' + regionBosses.filter(b => b.gate && b.gate.phase !== 'fading').map(b => b.id).join();
const passageOver = (x, y) => { const P = passageAt(x); return P && x > P.x0 && x < P.mouth && y > roofOf(P, x) && y < lineAt(P.walk, x) + 30 ? P : null; };
function buildWeb(key) {
  const R = activeRegion, W = { key, R, at: new Map(), rock: new Map(), walls: R.walls || [], bars: [...shutBarriers().map(b => ({ x: b.x, y: b.y })), ...regionBosses.filter(b => b.gate && b.gate.phase !== 'fading').map(b => ({ x: b.gate.x, y: b.gate.y }))], runs: [], rocks: 0 };
  const cell = x => Math.floor(x / 240), put = (m, a, b, o) => { for (let c = cell(a); c <= cell(b); c++) { if (!m.has(c)) m.set(c, []); m.get(c).push(o); } };
  R.platforms.forEach(p => { if (p.solid && p.fillH > 0 && !p.deep) put(W.rock, p.x, p.x + p.w, { x1: p.x, y1: p.y, x2: p.x + p.w, y2: p.y, h: p.fillH }); });
  R.slopes.forEach(s => { if (!s.deep) put(W.rock, s.x1, s.x2, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, h: 600 }); });
  const solid = (x, y) => { // is there rock here? Told from the place alone, never from where the player is
    if (W.walls.some(w => x > w.x1 - 6 && x < w.x2 + 6 && y > w.y - w.h && y < w.y)) return true; const P = passageOver(x, y);
    if (P) return islesAt(P, x).some(s => { const top = lineAt(s.line, x); return y > top + 6 && y < top + s.thick; });
    return (W.rock.get(cell(x)) || []).some(r => { if (x <= r.x1 + 2 || x >= r.x2 - 2) return false; const top = lerp(r.y1, r.y2, (x - r.x1) / (r.x2 - r.x1)); return y > top + 8 && y < top + r.h; });
  };
  W.solid = solid;
  const add = (x, y, p) => { // a point, unless there is one there already, or no room to stand
    if (solid(x, y - 70) || solid(x, y - 20)) return; const P = passageOver(x, y - 60); if (P && y - roofOf(P, x) < 130) return; const col = W.at.get(x) || (W.at.set(x, []), W.at.get(x)); if (!col.some(n => Math.abs(n.y - y) < 14)) col.push({ x, y, run: null, hops: null, id: 0, step: Boolean(p && p.step), room: (p && p.room) || null });
  };
  const sample = (x1, x2, f, p) => { const m = p && p.step ? 0 : 12; for (let k = Math.ceil((x1 + m) / STEP); k * STEP <= x2 - m; k++) add(k * STEP, f(k * STEP), p); };
  R.platforms.forEach(p => { if (p.style !== 'passage_rock') sample(p.x, p.x + p.w, () => p.y, p); }); R.slopes.forEach(s => sample(s.x1, s.x2, x => lerp(s.y1, s.y2, (x - s.x1) / (s.x2 - s.x1))));
  const cut = (a, b) => W.bars.some(q => (a.x - q.x) * (b.x - q.x) <= 0 && a.y > q.y - 260 && a.y < q.y + 60) || W.walls.some(w => (a.x - w.x1) * (b.x - w.x2) <= 0 && a.y > w.y - w.h && a.y - 100 < w.y);
  W.cut = cut; let id = 0;
  for (const col of W.at.values()) for (const n of col) { n.id = ++id; for (const d of [-1, 1]) { const m = (W.at.get(n.x + d * STEP) || []).filter(q => q.step === n.step && Math.abs(q.y - n.y) < (n.step ? 80 : 46)).sort((a, b) => Math.abs(a.y - n.y) - Math.abs(b.y - n.y))[0]; n[d < 0 ? 'l' : 'r'] = m && !cut(n, m) ? m : null; } }
  for (const col of W.at.values()) for (const n of col) if (!n.run) { // runs: floor that hangs together
    const run = { lo: n.x, hi: n.x }, todo = [n]; n.run = run; while (todo.length) { const q = todo.pop(); run.lo = Math.min(run.lo, q.x); run.hi = Math.max(run.hi, q.x); for (const m of [q.l, q.r]) if (m && !m.run) { m.run = run; todo.push(m); } }
  }
  return W;
}
function theWeb() { const key = webKey(); if (!web || web.key !== key || web.R !== activeRegion) web = buildWeb(key); return web; }
// The point under (x, y): the nearest floor at or below it
function pointAt(W, x, y, reach = 150) {
  let best = null, d = 1e9; const k = Math.round(x / STEP); for (let i = k - 1; i <= k + 1; i++) for (const n of W.at.get(i * STEP) || []) { const dy = n.y - y; if (dy < -50 || dy > reach) continue; const q = Math.abs(n.x - x) + Math.abs(dy) * 1.5; if (q < d) { d = q; best = n; } } return best;
}
// The height of a jump over the straight line between its ends
const arcOf = (a, b, low) => (low ? 26 : 74) + Math.abs(b.y - a.y) * (low ? 0.10 : 0.22) + Math.abs(b.x - a.x) * (low ? 0.03 : 0.10);
function clearArc(W, a, b, H) {
  const n = Math.max(6, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 45)); for (let i = 1; i < n; i++) {
    const u = i / n, x = lerp(a.x, b.x, u), y = lerp(a.y, b.y, u) - Math.sin(Math.PI * u) * H; if (W.solid(x, y - 22) || W.solid(x, y - 105) || W.bars.some(q => Math.abs(x - q.x) < 40 && y > q.y - 900 && y < q.y + 60)) return false;
    const P = passageOver(x, y - 60); if (P && y - 105 < roofOf(P, x)) return false;
  } return true;
}
function hopsFrom(W, a) {
  if (a.hops) return a.hops; const near = []; for (let d = -9; d <= 9; d++) for (const b of W.at.get(a.x + d * STEP) || []) {
    const dx = Math.abs(b.x - a.x), up = a.y - b.y; if (a.room !== b.room || (b.run === a.run && !(up > 90 || up < -90))) continue; /* into a house only on foot, through its door */ if (dx > HUNT.wide || up > HUNT.up || up < -HUNT.down || dx + Math.max(0, up) * 0.7 > 640) continue; near.push(b);
  }
  a.hops = []; near.sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y)); const seen = new Map();
  for (const b of near) { if ((seen.get(b.run) || 0) >= 2) continue; for (const low of [false, true]) { const H = arcOf(a, b, low); if (clearArc(W, a, b, H)) { a.hops.push({ to: b, H, cost: Math.hypot(b.x - a.x, b.y - a.y) * 1.2 + 130 }); seen.set(b.run, (seen.get(b.run) || 0) + 1); break; } } }
  return a.hops;
}
// The way from one point to another: a list of { to, H } (H only for a jump), or null. `ok` says where he may go
function findWay(W, from, goal, ok, dares) { // dares(from, to): will he take that jump?
  const open = [{ n: from, g: 0, f: 0 }], best = new Map([[from.id, 0]]), via = new Map(); let left = 700;
  while (open.length && left-- > 0) {
    let k = 0; for (let i = 1; i < open.length; i++) if (open[i].f < open[k].f) k = i; const { n, g } = open.splice(k, 1)[0]; if (g > best.get(n.id)) continue;
    if (n === goal || (n.run === goal.run && Math.abs(n.x - goal.x) < STEP * 2 && Math.abs(n.y - goal.y) < 60)) { const way = []; let q = n; while (via.has(q.id)) { const v = via.get(q.id); way.unshift({ from: v.from, to: q, H: v.H }); q = v.from; } return way; }
    const go = (m, cost, H) => { if (!m || !ok(m)) return; const c = g + cost; if (c >= (best.get(m.id) ?? 1e9)) return; best.set(m.id, c); via.set(m.id, { from: n, H }); open.push({ n: m, g: c, f: c + Math.hypot(m.x - goal.x, (m.y - goal.y) * 1.4) }); };
    go(n.l, STEP, 0); go(n.r, STEP, 0); for (const h of hopsFrom(W, n)) if (!dares || dares(n, h.to)) go(h.to, h.cost, h.H);
  } return null;
}

// ---- Safe ground --------------------------------------------------------------------------------------------------
const CAMP_WARD = [9640, 13420]; // the Emberwood's camp, always (user's rule)
const wardsOf = r => r.wards || (r.wards = r.bonfires.map(b => ({ x1: b.fire ? CAMP_WARD[0] : b.x - HUNT.ward, x2: b.fire ? CAMP_WARD[1] : b.x + HUNT.ward, y: b.y, always: Boolean(b.fire) })));
const wardAt = (x, y, sore) => wardsOf(activeRegion).find(w => x > w.x1 && x < w.x2 && y > w.y - (w.always ? 900 : 330) && y < w.y + 190 && (w.always || !sore)) || null;

// ---- One enemy, once a frame, before its own brain. True: he is on his way and the brain waits --------------------------------------------------
const huntsAlong = e => gameMode === 'story' && e.def && !regionBosses.includes(e) && typeof e.def.minX === 'number';
const canStride = e => ['idle', 'walk', 'run', 'crouch'].includes(e.state) && e.onGround && !(e.vineTimer > 0) && !(e.frost >= 2.9) && !(e.kind && !creatureStands(e));
const creatureStands = e => !creatureMove(e) && !inSlip(e);
const homeOf = e => e.home || (e.home = { x: e.def.x, y: typeof e.def.y === 'number' ? e.def.y : e.baseY, lo: e.def.minX, hi: e.def.maxX, deep: Boolean(e.def.deep) });
const isBig = e => !(e.kind && CREATURES[e.kind].flies) && (Boolean(e.title) || (e.size || 1) > 1.2 || e.kind === 'bear');
const smallHop = (a, b) => Math.abs(a.x - b.x) <= HUNT.big.wide && Math.abs(a.y - b.y) <= HUNT.big.high;
function holdRange(e, lo, hi) { e.minX = Math.min(lo, e.x); e.maxX = Math.max(hi, e.x); }
function huntStep(e, dt) {
  if (!huntsAlong(e)) return false; if (e.hop) { if (e.hp > 0 && (e.state === 'jump' || e.state === 'slip' || e.state === 'crouch' || !groundUnder(e.x, e.y - 30))) return hopStep(e, dt); /* struck over a pit he still gets across */ dropHop(e); }
  if (e.hp <= 0) return false; const home = homeOf(e), flies = Boolean(e.kind && CREATURES[e.kind].flies), lord = Boolean(e.title), away = Math.abs(e.x - player.x);
  if (e.hp < (e.hpSeen ?? e.maxHp)) { e.sore = HUNT.sore; e.hunt = HUNT.keen; e.astray = 0; if (e.going === 'far') e.going = ''; } e.hpSeen = e.hp; e.sore = Math.max(0, (e.sore || 0) - dt);
  const sore = e.sore > 0, q = quarry, alive = q.hp > 0 && q.state !== 'death', dx = q.x - e.x, adx = Math.abs(dx), dy = q.y - e.y, leash = lord ? HUNT.lordLeash : HUNT.leash;
  const far = q.x < home.lo - leash || q.x > home.hi + leash || adx > 1500, safe = alive && wardAt(q.x, q.y, sore);
  if (!alive || far) e.hunt = 0; else if (!safe && adx < (lord ? 720 : HUNT.see) && Math.abs(dy) < 260 && sameLevel(e, q) && (!e.kind || e.awake || adx < 480)) e.hunt = HUNT.keen; else e.hunt = Math.max(0, Math.min(e.hunt || 0, safe ? 0.8 : 1e9) - dt);
  { const off = Math.max(home.lo - e.x, e.x - home.hi, flies ? 0 : Math.abs((e.baseY ?? e.y) - home.y) * 1.2); // led too far: enough of it after a while
    if (e.going === 'far' && off < 0) e.going = ''; // on his own ground again he may notice you, like anybody
    if (e.hunt > 0 && !e.going) { e.astray = off > (lord ? HUNT.lordRoam : HUNT.roam) ? (e.astray || 0) + dt : 0; if (e.astray > HUNT.tired) { e.going = 'far'; e.back = true; e.way = null; } } else if (!e.going) e.astray = 0;
    if (e.going === 'gap' && (!alive || far)) e.going = ''; if (e.going) e.hunt = 0; if (e.hunt > 0) { e.back = false; e.roused = true; } else if (e.roused) { e.roused = false; e.back = true; } } // over: back to the spot, wherever that left him
  if (flies) return flierHunt(e, dt, home, leash);
  const strayed = e.x < home.lo - 4 || e.x > home.hi + 4 || Math.abs((e.baseY ?? e.y) - home.y) > 190;
  if (!(e.hunt > 0) && !strayed && !e.back) { e.minX = home.lo; e.maxX = home.hi; e.way = null; e.lost = 0; if (e.healing && !sore) healUp(e, dt); if (e.hp >= e.maxHp) e.healing = false; if (!(sore && safe)) return false; }
  const W = theWeb(), me = pointAt(W, e.x, e.baseY ?? e.y); if (!me) { holdRange(e, e.x, e.x); return false; }
  if (W.walls.length && W.solid(e.x, e.y - 60)) e.x += clamp(me.x - e.x, -300 * dt, 300 * dt); // thrown into a house wall: out of it
  let lo = Math.max(me.run.lo, home.lo - leash), hi = Math.min(me.run.hi, home.hi + leash); // his ground now: as far as the floor goes, up to safe ground
  for (const w of wardsOf(activeRegion)) { if ((sore && !w.always) || me.y < w.y - 330 || me.y > w.y + 190) continue; if (e.x <= w.x1 || (e.x < w.x2 && home.x < w.x1)) hi = Math.min(hi, w.x1); else if (e.x >= w.x2 || home.x > w.x2) lo = Math.max(lo, w.x2); }
  holdRange(e, Math.min(lo, hi), Math.max(lo, hi)); if (!canStride(e)) return false; e.deep = inPassage({ x: e.x, y: e.y - 4 }); /* only on his feet: thrown up at a cave mouth he changed levels in mid-air */ const free = n => !wardAt(n.x, n.y, sore) || Math.abs(n.x - e.x) < STEP;
  if (sore && safe) return backOff(e, dt, dx, adx); // struck from the camp
  if (!(e.hunt > 0)) { // home again
    e.back = true; if (away > 1300 && Math.abs(home.x - player.x) > 1300) { Object.assign(e, { x: home.x, y: home.y, baseY: home.y, deep: home.deep }); likeNew(e, home); return false; } // nobody sees it
    if (e.going === 'gap' && gapClosed(e, dt, W, me, free)) { Object.assign(e, { going: '', back: false, hunt: HUNT.keen, way: null }); return false; } // he can come after you now
    e.healing = true; if (!sore || e.going) healUp(e, dt); const to = pointAt(W, clamp(home.x, home.lo, home.hi), home.y), near = to && me.run === to.run && Math.abs(me.y - to.y) < 90, gap = home.x - e.x;
    if (near && Math.abs(gap) < 16) { // on his spot
      if (e.going === 'gap') { if (adx < 330 && Math.abs(dy) < 260) { e.minX = home.lo; e.maxX = home.hi; return false; } stand(e, dt); if (adx > 20) e.facing = Math.sign(dx); return true; } likeNew(e, home); return false; }
    if (near && Math.abs(gap) < 200) { stride(e, dt, Math.sign(gap), Math.min(1.2, 0.35 + Math.abs(gap) / 90)); return true; }
    const pace = e.going ? 1.3 : 1; if (to && isBig(e) && walkWay(e, dt, W, me, to, free, pace, smallHop)) return true;
    if (to && walkWay(e, dt, W, me, to, free, pace)) return true; if (!e.going) return false; stand(e, dt); return true;
  }
  const under = groundUnder(q.x, q.y - 30), to = under && pointAt(W, q.x, under.y); if (!to) return false;
  const arms = armsOf(e), bow = arms && arms.near && adx < arms.reach && Math.abs(dy) < 260 && !wallBetween(e, q) && aimClear(W, e, q); if (bow) return false; // an archer needs no way
  const flat = me.run === to.run && Math.abs(to.y - me.y) < 105 && to.x >= e.minX - 30 && to.x <= e.maxX + 30, close = adx < (arms ? arms.reach : 130) * (e.size || 1) && Math.abs(to.y - me.y) < 70;
  if (flat || close) { // his own brain does the rest, once he is near enough for it to see you
    e.lost = 0; e.way = null; if (adx < 560 || close) return false; if (e.kind) e.awake = true; stride(e, dt, Math.sign(dx), 1.25); return true;
  }
  if (e.kind === 'spider' && e.aiTimer <= 0 && adx > 270 * e.size && adx < 620 * e.size && Math.abs(dy) < 230) return false; e.aiTimer = Math.max(0, e.aiTimer - dt); // she spits first
  if (e.kind) e.awake = true;
  if (walkWay(e, dt, W, me, to, free, 1.25, isBig(e) ? smallHop : null)) { e.lost = e.balk = 0; return true; }
  if (isBig(e) && !safe) { e.balk = (e.balk || 0) + dt; if (adx > 20) e.facing = Math.sign(dx); if (e.balk > HUNT.balk) Object.assign(e, { balk: 0, going: 'gap', back: true, hunt: 0, way: null, askAt: 0 }); stand(e, dt); return true; } // too wide for him
  if (!sore) return false; e.lost = (e.lost || 0) + dt; if (e.lost < 0.9) return false; // hurt from where he can never get to: he will not stand there for it
  return backOff(e, dt, dx, adx);
}
// As he was placed: whole, asleep, and everything forgotten
function likeNew(e, home) { Object.assign(e, { minX: home.lo, maxX: home.hi, way: null, vx: 0, awake: false, going: '', back: false, healing: false, hunt: 0, sore: 0, astray: 0, balk: 0, lost: 0, hp: e.maxHp, hpSeen: e.maxHp, facing: e.def.facing || -1 }); }
// He would not jump. Is there another way to you by now?
function gapClosed(e, dt, W, me, free) { e.askAt = (e.askAt || 0) - dt; if (e.askAt > 0 || quarry.state === 'jump') return false; e.askAt = 0.6; const g = groundUnder(quarry.x, quarry.y - 30), to = g && Math.abs(g.y - quarry.y) < 40 && pointAt(W, quarry.x, g.y); return Boolean(to) && !wardAt(quarry.x, quarry.y, e.sore > 0) && Math.abs(quarry.x - e.x) < 900 && Boolean(me.run === to.run || findWay(W, me, to, free, smallHop)); }
function backOff(e, dt, dx, adx) { const back = -Math.sign(dx) || 1; e.healing = true; healUp(e, dt); if ((back < 0 ? e.x > e.minX + 20 : e.x < e.maxX - 20) && adx < 1150) stride(e, dt, back, 1.35); else stand(e, dt); return true; }
// No rock between his bow and you
const aimClear = (W, e, q) => { for (let i = 1; i < 14; i++) if (W.solid(lerp(e.x, q.x, i / 14), lerp(e.y - 128, q.y - 96, i / 14))) return false; return true; };
function healUp(e, dt) { if (e.hp < e.maxHp) { e.hp = Math.min(e.maxHp, e.hp + e.maxHp * HUNT.heal * dt); e.hpSeen = e.hp; } }
function stand(e, dt) { e.vx *= Math.pow(0.002, dt); e.state = 'idle'; if (e.kind) e.clock += dt; e.y = mobFloor(e); if (e.kind) e.floorY = e.y; }
const paceOf = e => (e.kind === 'hound' ? HOUND.run : e.kind === 'bear' ? 190 : e.kind === 'spider' ? 215 : (e.speed || 120) * 1.15) * (e.chillTimer > 0 ? 0.5 : 1) * hobble(e);
function stride(e, dt, dir, k = 1) {
  const v = paceOf(e) * k, x0 = e.x; e.facing = dir; e.vx = lerp(e.vx, dir * v, 1 - Math.exp(-9 * dt)); e.x = clamp(e.x + e.vx * dt, e.minX, e.maxX); const went = Math.abs(e.x - x0); e.y = mobFloor(e); e.onGround = true; e.vy = 0;
  if (e.kind) { e.clock += dt; e.floorY = e.y; e.state = v > 170 ? 'run' : 'walk'; e.gait = ((e.gait || 0) + went / ((CREATURES[e.kind].stride || SPIDER_STRIDE) * e.size)) % 1; } else { e.state = 'walk'; e.gaitPhase = (e.gaitPhase + went / (121.43 * (e.size || 1))) % 1; }
}
function walkWay(e, dt, W, me, to, ok, k, dares) {
  e.wayAt = (e.wayAt || 0) - dt; if ((e.wayAt <= 0 || (e.way && e.wayW !== W)) && (W.planned !== motionFrame || !e.way)) { W.planned = motionFrame; // as a rule one of them thinks per frame
    e.wayAt = 0.45 + Math.random() * 0.25; e.wayW = W; e.way = findWay(W, me, to, ok, dares); }
  const way = e.way; if (!way || !way.length) return false;
  let i = way.findIndex(s => s.H); const hop = i >= 0 ? way[i] : null, goalX = hop ? hop.from.x : way[way.length - 1].to.x, d = goalX - e.x;
  if (hop && Math.abs(d) < 16 && Math.abs(hop.from.y - me.y) < 60) { if (hopRest(e, dt)) return true; startHop(e, hop); return true; }
  if (Math.abs(d) < 6) { if (!hop) e.way = null; stand(e, dt); return Boolean(hop); }
  if ((d > 0 && e.x >= e.maxX - 1) || (d < 0 && e.x <= e.minX + 1)) return false;
  stride(e, dt, Math.sign(d), k); return true;
}
const hopRest = (e, dt) => { if ((e.hopAt || 0) <= fxClock) return false; stand(e, dt); return true; };
// ---- The jump. Creatures show their leap (`slip`), figures a crouch and a jump ----
function startHop(e, { from, to, H }) {
  const x1 = clamp(to.x + (Math.random() - 0.5) * 20, to.x - 12, to.x + 12), d = Math.hypot(x1 - e.x, to.y - from.y);
  e.hop = { x0: e.x, y0: mobFloor(e), x1, y1: to.y, H, t: -HUNT.tell, T: clamp(0.34 + d / 1150, 0.40, 0.95) }; e.way = null; e.wayAt = 0; e.vx = 0; e.facing = Math.sign(x1 - e.x) || e.facing; startAction(e, e.kind ? 'slip' : 'crouch'); e.slip = null; e.floorY = e.hop.y0;
}
function hopStep(e, dt) {
  const h = e.hop, was = h.t; h.t += dt * (e.chillTimer > 0 ? 0.7 : 1); if (e.kind) e.clock += dt; const p = e.kind ? slipOf(e) : null, u = clamp(h.t / h.T, 0, 1);
  if (h.t < 0) { e.vx = 0; e.y = h.y0; if (p) e.stateTime = p.tell * clamp(1 + h.t / HUNT.tell, 0, 0.98); return true; }
  if (was < 0) { spawnDust(e.x, h.y0, -e.facing, 7, 1.2); AUDIO.playAttack('roll'); if (!e.kind) startAction(e, 'jump'); }
  const x = lerp(h.x0, h.x1, u), y = lerp(h.y0, h.y1, u) - Math.sin(Math.PI * u) * h.H; e.vx = (x - e.x) / Math.max(dt, 0.001); e.vy = (y - e.y) / Math.max(dt, 0.001); e.x = x; e.y = y; e.onGround = false; e.floorY = u < 0.5 ? h.y0 : h.y1;
  e.minX = Math.min(e.minX, x); e.maxX = Math.max(e.maxX, x); if (p) e.stateTime = p.tell + u * p.go * Math.sqrt(e.size || 1) * 0.98;
  if (u >= 1) { spawnDust(e.x, h.y1, 1, 5, 1.1); spawnDust(e.x, h.y1, -1, 5, 1.1); if ((e.size || 1) > 1.2 || e.kind === 'bear') { groundStrike(e.x, h.y1, e.facing, 0.9 * (e.size || 1)); shake = Math.max(shake, 6); } dropHop(e); Object.assign(e, { state: 'idle', stateTime: 0, vx: 0, vy: 0 }); e.aiTimer = Math.max(e.aiTimer, 0.3); }
  return true;
}
function dropHop(e) { // landed, or struck out of the air: he comes down where there is floor
  const h = e.hop; e.hop = null; e.hopAt = fxClock + 0.16; const g = groundUnder(e.x, e.y - 30), y = h.t >= h.T ? h.y1 : g ? g.y : h.y0; e.baseY = y; if (e.y >= y - 2) { e.y = y; e.onGround = true; } else { e.onGround = false; e.vy = Math.max(e.vy || 0, 0); }
}
// ---- Fliers go where you go, as long as there is no rock between ----
function flierHunt(e, dt, home, leash) {
  if (e.kind === 'redwhelp') leash = Math.min(leash, 900); const hot = e.hunt > 0, want = hot ? groundUnder(quarry.x, quarry.y - 30) : null, k = 420 * dt;
  let lo = hot ? home.lo - leash : home.lo, hi = hot ? home.hi + leash : home.hi; if (hot) { const P = home.deep && passageAt(home.x); if (P) { lo = Math.max(lo, P.x0 + 90); hi = Math.min(hi, P.mouth - 90); } }
  for (const w of wardsOf(activeRegion)) { if ((e.sore > 0 && !w.always) || home.y < w.y - 330 || home.y > w.y + 190) continue; if (home.x < w.x1) hi = Math.min(hi, w.x1); else if (home.x > w.x2) lo = Math.max(lo, w.x2); }
  if (hot) holdRange(e, lo, hi); else { const s = 170 * dt; e.minX = Math.min(home.lo, Math.max(e.minX, e.x - s)); e.maxX = Math.max(home.hi, Math.min(e.maxX, e.x + s)); } // drifts back, never snaps
  if (hot) e.jam = 0; else if (e.back || e.x < home.lo - 4 || e.x > home.hi + 4) { // back to its own spot in the air
    e.back = true; const tx = home.x; let ty = home.y - (e.alt || 0); if (e.kind === 'redwhelp') for (let k = 0; k < 16 && whelpStuck(e, tx, ty); k++) ty += 10; /* a low roof over his spot */ const gx = tx - e.x, gy = ty - e.y, d = Math.hypot(gx, gy); if (Math.abs(e.x - player.x) > 1300 && Math.abs(home.x - player.x) > 1300) { e.x = tx; e.y = ty; } if (Math.hypot(tx - e.x, ty - e.y) < 24 || ((e.jam || 0) > 1.5 && e.x > home.lo && e.x < home.hi)) { e.jam = 0; // there, or as near as the rock lets it
      e.homeY = home.y; e.vy = 0; likeNew(e, home); return false; }
    if (['idle', 'fly', 'walk'].includes(e.state) && !(e.vineTimer > 0) && !(e.frost >= 2.9) && !((e.jam || 0) > 3)) { const v = Math.min(300, 90 + d * 1.6) * (e.chillTimer > 0 ? 0.5 : 1) * hobble(e), x0 = e.x, y0 = e.y, q = 1 - Math.exp(-5 * dt); e.vx = lerp(e.vx, gx / d * v, q); e.vy = lerp(e.vy, gy / d * v, q); e.clock += dt; e.tilt = 0; if (e.kind !== 'redwhelp') e.state = d > 60 ? 'fly' : 'idle'; if (Math.abs(gx) > 12) e.facing = Math.sign(gx); healUp(e, dt);
      if (e.kind === 'redwhelp') whelpMoves(e, e.vx * dt, e.vy * dt); else { e.x += e.vx * dt; e.y += e.vy * dt; keepFlierOut(e, x0, y0, dt); } e.jam = Math.hypot(e.x - x0, e.y - y0) < v * dt * 0.25 ? (e.jam || 0) + dt : 0; e.minX = Math.min(home.lo, e.x); e.maxX = Math.max(home.hi, e.x); return true; }
  }
  const y = want && Math.abs(want.y - home.y) < 900 && !home.deep ? want.y : home.y; e.homeY += clamp(y - e.homeY, -k, k); return false;
}
// Around a flier's own brain: rock stops it on ground that is not its own, and a floor coming up under it never throws it upwards
function keepFlierOut(e, x0, y0, dt) {
  if (e.kind === 'redwhelp' || e.hp <= 0) return; if (y0 - e.y > 900 * dt) e.y = y0 - 900 * dt; const home = homeOf(e); if (e.x >= home.lo && e.x <= home.hi && !(e.hunt > 0)) return; const W = theWeb(), hit = (x, y) => { const P = home.deep && passageAt(x); return W.solid(x, y - 90) || Boolean(P) && y - 130 < roofOf(P, x); };
  if (!hit(x0, y0)) { if (hit(e.x, y0)) { e.x = x0; e.vx = 0; } if (hit(e.x, e.y)) { e.y = y0; e.vy = 0; } }
}

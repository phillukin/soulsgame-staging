'use strict';

// FRAME VIEWER (main menu): any character, any of his moves, one frame at a time, with its effects. A tool for smoothing animations (the user asked for it).
//
// HOW IT WORKS
//   Nothing in here draws or animates by itself. The game's own code runs on an empty stage, in steps of 1/60 s: updatePlayer(), CREATURE_AI, updateWyrm(), updateCasts()...
//   While it is open tick() (js/main.js) does nothing but call viewerFrame(). The game's state is put aside by openViewer() and brought back by closeViewer().
//   One frame back: a simulation cannot run backwards, so it starts again from 0 and runs to that frame. Chance and the clock are replayed as well (inSim()), so a frame
//   always looks the same. Frames near the shown one are kept as pictures (`viewer.kept`), the rest of the work is spread over several screen frames (viewerWork()).
//   EVERY step must be drawn, also the ones nobody sees (onto `scratch`): some effects move on, and ask chance, while they are drawn.
// NEW CONTENT
//   Creatures, bosses, bandits, weapons, armor and heads come out of CREATURES, REGIONS, NPC_DEFS, MOVES and the rosters by themselves. A new attack in CREATURE_MOVES too.
//   New: a line in HERO_MOVES for a new kind of move of the player's, in MOVE_NAMES for a readable name, in STAND_AT for how far off an attack wants its target.
const viewer = {
  on: false, sim: false, was: null, tab: 'who', model: 'hero', anim: 'idle', gear: null, target: null, // target: true, false, or null: as the move needs it
  at: 0, head: -1, total: 0, known: false, over: false, trouble: '', notes: [], kept: new Map(), spare: [], shown: null, asked: -1,
  playing: false, speed: 1, owed: 0, last: 0, zoom: 1, px: 0, py: 0, drag: null, cam: 0, foe: null, act: null, seed: 1, clock: 0, quiet: 0, moves: [], waiting: false
};
const VIEW_DT = 1 / 60, VIEW_MOST = 480, VIEW_X = 1920; // longest clip in frames, and where the stage's middle is
// A place with no walls and no roof. Its one passage is endless, so nobody asks for rock that is not there
const STAGE = { id: 'viewer_stage', width: 3840, height: 1080, platforms: [], slopes: [], props: [], bonfires: [], enemies: [], bosses: [], zones: [], loot: [], passage: { x0: -1e6, mouth: 1e6, ceil: [[0, -1e5], [1, -1e5]], walk: [[0, 1e5], [1, 1e5]], lights: [] } };

// =========================================================================
// WHO THERE IS
// =========================================================================
const titleCase = s => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
let viewerModels = null;
function modelList() {
  if (viewerModels) return viewerModels;
  const out = [{ id: 'hero', g: 'Player', name: 'Main Character', gear: null }];
  NPC_DEFS.forEach(d => out.push({ id: 'npc_' + d.id, g: 'Camp', name: d.name, gear: { ...NPC_GEAR, ...d.gear } }));
  const seen = new Set(), folk = [], lords = [], beasts = [];
  Object.values(REGIONS).forEach(r => {
    r.enemies.forEach(d => {
      if (d.kind) { if (d.title) lords.push({ id: 'mob_' + d.id, name: titleCase(d.title), kind: d.kind, def: d }); return; }
      const e = buildEnemyInstance({ ...d, x: 0 }, 0), g = e.gear, undead = g.head === 'undead_skull', key = [undead || g.head, g.helmet, g.chest, g.arms, g.legs, g.sword, d.title].join();
      if (seen.has(key)) return; seen.add(key);
      if (d.title) lords.push({ id: 'mob_' + d.id, name: titleCase(d.title), rig: true, def: d });
      else folk.push({ id: 'mob_' + d.id, g: undead ? 'Undead' : 'Bandits', name: `${weaponName(g.sword)}, set ${g.chest}${undead ? '' : ', ' + (HEAD_ROSTER.find(h => h.id === g.head) || { label: '' }).label}`, rig: true, def: d });
    });
    r.bosses.forEach(b => lords.push({ id: 'boss_' + b.id, name: titleCase(b.name), kind: b.kind, rig: !b.kind, boss: true, def: b }));
  });
  Object.keys(CREATURES).filter(k => CREATURE_MOVES[k] && !lords.some(l => l.boss && l.kind === k)).forEach(k => beasts.push({ id: 'kind_' + k, g: 'Creatures', name: CREATURES[k].name, kind: k, def: { id: 'viewer', kind: k } }));
  viewerModels = [...out, ...beasts, ...lords.map(l => ({ ...l, g: 'Bosses' })), ...folk.sort((a, b) => a.g === b.g ? 0 : a.g === 'Undead' ? -1 : 1)];
  const met = {}; viewerModels.forEach(m => { const k = m.g + m.name, n = met[k] = (met[k] || 0) + 1; if (n > 1) m.name += ` (${n})`; }); return viewerModels;
}
const modelNow = () => modelList().find(m => m.id === viewer.model) || modelList()[0];
const isHero = m => !m.kind && !m.rig;

// =========================================================================
// WHAT THEY DO: { id, g: heading, name, ... }
//   go()      begins it, on a body standing ready            keys     { KeyQ: [from, to] } held, in seconds
//   then      [[seconds, what to do]]                        target   it needs somebody to hit
//   least     frames it lasts at the least                   exact    frames, no more and no less
// =========================================================================
const heroAir = (up = 170, vy = -200) => { player.onGround = false; player.y = groundY - up; player.vy = vy; player.state = 'jump'; player.jumpsRemaining = 1; };
const heroRun = () => { player.state = 'run'; player.vx = 448; };
const LIGHT = () => triggerLightAttack(), HEAVY = () => triggerHeavyAttack(), SKILL = () => triggerUniqueAttack();
const RUNNING = { ShiftLeft: [0, 0.03], KeyD: [0, 0.03] }, LOW = { KeyS: [0, 0.03] };
const justDo = (st, least) => ({ least, go: () => (MOVES[st] ? beginMove2(st, true) : startAction(player, st)) });
const MOVE_NAMES = {
  light1: 'Light 1', light2: 'Light 2', light3: 'Light 3', heavy: 'Heavy', bite: 'Bite', claw: 'Claw', dive: 'Dive', spit: 'Spit', slam: 'Slam', slammed: 'Slam, Landed', stab: 'Stab', fire: 'Fire Breath', breath: 'Fire Breath',
  wildfire: 'Wildfire', quake: 'Quake', maul: 'Maul', charge: 'Charging Leap', down: 'Fallen, Open', peck: 'Peck', roar: 'Roar', stun: 'Stunned',
  gs_light1: 'Light 1', gs_light2: 'Light 2', gs_low: 'Low Sweep', gs_heavy: 'Heavy', gs_rise: 'Rising Cut', mc_upper: 'Uppercut', mc_heavy: 'Overhead', mc_bat: 'Bat Swing', mc_charge: 'Charged Smash', bow_draw: 'Draw and Shoot', bow_kick: 'Kick'
};
const nameOfMove = k => MOVE_NAMES[k] || titleCase(k.replace(/_/g, ' '));
// By kind of weapon: light, its follow-ups, heavy, low, running and in the air. Each is the press of the button the game itself answers
const HERO_MOVES = {
  sword: [['light1', 'Light 1', LIGHT], ['light2', 'Light 2', justDo('light2')], ['light3', 'Light 3', justDo('light3')], ['combo', 'Light Combo', LIGHT, { then: [[0.2, LIGHT], [0.5, LIGHT], [0.6, LIGHT], [0.7, LIGHT], [0.8, LIGHT]] }], ['heavy', 'Heavy', HEAVY],
    ['low1', 'Crouch Light', LIGHT, 'low'], ['low2', 'Crouch Heavy', HEAVY, 'low'], ['run1', 'Running Light', LIGHT, 'run'], ['run2', 'Running Heavy', HEAVY, 'run'], ['air1', 'Jump Light', LIGHT, 'air'], ['air2', 'Jump Heavy', HEAVY, 'air']],
  greatsword: [['light1', 'Light 1', LIGHT], ['light2', 'Light 2', justDo('gs_light2')], ['light3', 'Light 3', justDo('gs_light3')], ['combo', 'Light Combo', LIGHT, { then: [0.3, 0.6, 0.9, 1.2, 1.5].map(t => [t, LIGHT]) }], ['heavy', 'Heavy', HEAVY, { target: true }], ['lift', 'Lift and Throw', justDo('gs_lift')],
    ['low1', 'Low Sweep', LIGHT, 'low'], ['low2', 'Rising Cut', HEAVY, 'low'], ['run1', 'Running Light', LIGHT, 'run'], ['run2', 'Running Heavy', HEAVY, 'run'], ['air1', 'Air Spin', LIGHT, 'air'], ['air2', 'Sword Hurl', HEAVY, 'high']],
  mace: [['light1', 'Light Smash', LIGHT], ['light1c', 'Charged Smash', LIGHT, { keys: { KeyJ: [0, 1.05] } }], ['light2', 'Kick', justDo('mc_kick')], ['heavy', 'Overhead', HEAVY], ['heavy2', 'Bat Swing', justDo('mc_bat')],
    ['low1', 'Uppercut', LIGHT, 'low'], ['low2', 'Bull Rush', HEAVY, 'low'], ['run1', 'Running Ram', LIGHT, 'run'], ['run2', 'Running Whirl', HEAVY, 'run'], ['air1', 'Air Bonk', LIGHT, 'air'], ['air2', 'Dive Slam', HEAVY, 'air']],
  spear: [['light1', 'Light 1', LIGHT], ['light2', 'Light 2', justDo('sp_light2')], ['light3', 'Light 3', justDo('sp_light3')], ['combo', 'Light Combo', LIGHT, { then: [0.25, 0.5, 0.75, 1].map(t => [t, LIGHT]) }], ['heavy', 'Dash', HEAVY], ['heavyc', 'Charged Dash', HEAVY, { keys: { KeyK: [0, 2.2] } }],
    ['low1', 'Low Poke', LIGHT, 'low'], ['low2', 'Spear Throw', HEAVY, 'low'], ['run1', 'Running Slide', LIGHT, 'run'], ['run2', 'Running Vault', HEAVY, 'run'], ['air1', 'Air Poke', LIGHT, 'air'], ['air2', 'Air Throw', HEAVY, 'high']],
  bow: [['light1', 'Quick Shot', LIGHT, { keys: { KeyJ: [0, 0.2] } }], ['light1c', 'Full Draw', LIGHT, { keys: { KeyJ: [0, 2.3] } }], ['heavy', 'Kick', HEAVY, { target: true }],
    ['low1', 'Shot Upwards', LIGHT, { how: 'low', keys: { KeyJ: [0, 0.9] } }], ['low2', 'Bow Uppercut', HEAVY, 'low'], ['run1', 'Sliding Shot', LIGHT, 'run'], ['run2', 'Flip Shots', HEAVY, { how: 'run', target: true }], ['air1', 'Air Shot', LIGHT, 'high'], ['air2', 'Air Volley', HEAVY, { how: 'high', keys: { KeyK: [0, 1.0] } }]]
};
const HOW = { low: { keys: LOW, set: () => { player.state = 'crouch'; } }, run: { keys: RUNNING, set: heroRun }, air: { set: () => heroAir() }, high: { set: () => heroAir(330, -260) } };
const HELD_SKILL = { 23: 3.2, 48: 2, 53: 1.8, 59: 2, 60: 2 }, NEEDS_FOE = new Set([21, 24, 25, 28, 33, 37, 42, 43, 47, 49, 52, 54, 58]); // how long Q is held, in seconds, and the skills that are nothing without somebody in the way
// With the skill's effect already on the weapon, for the ones that only change it
const ENCHANTED = { 2: ['redLightning', 30], 6: ['fire', 30], 20: ['green', 9], 50: ['grow', 18] };
function heroMoves() {
  const id = viewer.gear.sword || 0, kind = kindOf(id), list = [], add = (g, key, name, o) => list.push({ id: key, g, name, ...o });
  add('Movement', 'idle', 'Idle', { exact: 150, go() {} });
  add('Movement', 'walk', 'Walk', { exact: 120, keys: { KeyD: [0, 9] }, go() { player.state = 'walk'; } }); add('Movement', 'run', 'Run', { exact: 120, keys: { KeyD: [0, 9], ShiftLeft: [0, 9] }, go() { player.state = 'run'; } });
  add('Movement', 'crouch', 'Crouch', { exact: 90, keys: { KeyS: [0, 1] }, go() {} }); add('Movement', 'jump', 'Jump', { go: () => pressKey('Space') });
  add('Movement', 'jump2', 'Double Jump', { go: () => pressKey('Space'), then: [[0.4, () => pressKey('Space')]] }); add('Movement', 'roll', 'Roll', { go: triggerRoll });
  if (kind !== 'bow') { add('Defense', 'block', 'Block', { exact: 90, keys: { KeyF: [0, 1.1] }, go() {} }); add('Defense', 'parry', 'Parry', { go: triggerParry }); }
  add('Defense', 'heal', 'Drink Flask', { go: triggerHeal });
  HERO_MOVES[kind].forEach(([key, name, act, more = {}]) => {
    const o = typeof more === 'string' ? { how: more } : more, h = HOW[o.how] || {}, run = typeof act === 'function' ? act : act.go;
    add('Attacks', key, name, { ...o, keys: { ...h.keys, ...o.keys }, go: () => { if (h.set) h.set(); run(); } });
  });
  const A = ART_LIST[id], skill = A ? A.name : (SWORD_ROSTER.find(s => s.id === id) || {}).skill;
  if (skill && id !== 17) add('Special', 'q', skill, { least: 90, keys: HELD_SKILL[id] ? { KeyQ: [0, HELD_SKILL[id]] } : {}, target: NEEDS_FOE.has(id), go: SKILL });
  if (ENCHANTED[id]) { const [b, v] = ENCHANTED[id], on = () => { player.buffs[b] = v; }, c = HERO_MOVES[kind].find(q => q[0] === 'combo'); add('Special', 'q_light', 'Light With It On', { go: () => { on(); LIGHT(); }, then: c ? c[3].then : [] }); add('Special', 'q_heavy', 'Heavy With It On', { go: () => { on(); HEAVY(); } }); add('Special', 'q_idle', 'Standing With It On', { exact: 120, go: on }); }
  if (id === 54) add('Special', 'q_gore', 'Blood Smash', { go: () => { player.buffs.blood = 11; goreSmash(); } });
  if (id === 57) add('Special', 'q_topple', 'Topple the Pillar', { go: SKILL, then: [[1.3, HEAVY]] });
  if (id === 17) {
    const as = (key, name, o) => add('Dragon Form', 'dr_' + key, name, { big: true, ...o, go: () => { player.buffs.drake = ART.drake; if (o.air) heroAir(300, 0); if (o.go) o.go(); } });
    add('Dragon Form', 'dr_in', 'Transform', { big: true, go: SKILL, least: 110, exact: 130 }); as('idle', 'Idle', { exact: 150 }); as('walk', 'Walk', { exact: 120, keys: { KeyD: [0, 9] } }); as('run', 'Run', { exact: 120, keys: { KeyD: [0, 9], ShiftLeft: [0, 9] } });
    as('bite', 'Bite', { go: LIGHT }); as('claw', 'Wing Slash', { go: () => beginMove2('drk_claw', true) }); as('grab', 'Grab and Throw', { go: HEAVY, target: true }); as('fire', 'Fire Breath', { go: HEAVY, keys: { KeyK: [0, 1.8] } });
    as('tail', 'Tail', { go: LIGHT, keys: LOW }); as('slam', 'Wing Slam', { go: HEAVY, keys: LOW }); as('jump', 'Jump', { go: () => pressKey('Space') }); as('glide', 'Glide', { air: true, keys: { Space: [0, 9], KeyD: [0, 9] } }); as('dive', 'Dive', { air: true, go: LIGHT });
    as('roll', 'Roll', { go: triggerRoll }); as('out', 'Turn Back', { go: () => { player.buffs.drake = 0.02; } });
  }
  const hurt = (key, name, o) => add('Hit and Killed', key, name, o);
  hurt('hurt1', 'Light Hit', { go: () => wound(player, false) }); hurt('hurt2', 'Heavy Hit', { go: () => wound(player, true) }); hurt('parried', 'Parried', { go: () => startAction(player, 'parried') });
  hurt('thrown', 'Thrown Down', { go: () => toss(player, -player.facing * 300, -420, { dmg: 0, by: enemy }) }); hurt('death', 'Death', { exact: 150, go: () => { player.hp = 0; startAction(player, 'death'); } }); hurt('burst', 'Blown Apart', { exact: 150, go: () => { player.hp = 0; startAction(player, 'death'); explodeCharacter(player, -1); } });
  return list;
}
// A blow as it lands: flash, blood and the body giving way
function wound(e, heavy) {
  const d = -e.facing, c = { x: e.x + e.facing * 14, y: e.y - (e.kind ? 95 * (e.size || 1) : 104), dx: d, dy: -0.15 };
  sprayBlood(c, heavy, e.kind ? e.floorY : e.y, e.kind ? bleedOf(e) : 1); hitFx(e, c, heavy); if (!e.kind) jolt(e, d, heavy ? 1.5 : 0.95, c.y);
  e.stagger = e.kind === 'dread' ? 0.9 : 0; startAction(e, heavy ? 'hurt_heavy' : 'hurt_light'); e.vx = d * (heavy ? 240 : 120);
}
const STAND_AT = { redwhelp_fire: 240, redwhelp_dive: 300, crow_swoop: 300, bat_dive: 300, bat_spit: 340, bear_charge: 380, spider_spit: 460, spider_stab: 190, dread_breath: 520, dread_wildfire: 620, dread_leap: 420, dread_bite: 300, dread_slam: 280, dread_claw: 250, dread_tail: 250, dragon_claw: 850, dragon_bite: 1200, dragon_breath: 1400, dragon_quake: 1100 }; // px from the attacker
function foeMoves(m) {
  const list = [], add = (g, id, name, o = {}) => list.push({ id, g, name, ...o }), e = () => viewer.foe;
  if (m.kind === 'dragon') {
    add('Movement', 'idle', 'Idle', { exact: 240, go() {} });
    ['claw', 'bite', 'breath', 'quake'].forEach(k => add('Attacks', k, nameOfMove(k), { dist: STAND_AT['dragon_' + k], go: () => wyrmGo(e(), k) }));
    add('Attacks', 'roar', 'Roar', { go: () => wyrmGo(e(), 'roar') }); add('Hit and Killed', 'stun', 'Parried, Head Down', { go: () => wyrmGo(e(), 'stun') }); add('Hit and Killed', 'fall', 'Death', { exact: 200, go: () => { e().hp = 0; wyrmGo(e(), 'fall'); } });
    return list;
  }
  if (m.kind) {
    const C = CREATURES[m.kind], M = CREATURE_MOVES[m.kind], walks = C.frames.walk || m.kind === 'dread';
    add('Movement', 'idle', 'Idle', { exact: 180, still: 'idle', go() {} });
    if (walks) add('Movement', 'walk', 'Walk', { exact: 150, still: 'walk', pace: m.kind === 'dread' ? 145 : m.kind === 'hound' ? 150 : 105, go() {} });
    if (C.frames.run || m.kind === 'bear' || m.kind === 'spider') add('Movement', 'run', 'Run', { exact: 120, still: 'run', pace: { hound: 600, bear: 190 }[m.kind] || 215, go() {} });
    if (C.flies) add('Movement', 'fly', 'Fly', { exact: 120, still: 'fly', pace: 220, go() {} });
    if (!C.flies && !C.ownSlip) add('Movement', 'slip', slipOf({ kind: m.kind }).style === 'dart' ? 'Dart Past You' : 'Leap Over You', { dist: 170, go: () => slipPast(e()) });
    Object.keys(M).filter(k => !['slammed', 'down'].includes(k)).forEach(k => add('Attacks', k, nameOfMove(k), { dist: STAND_AT[`${m.kind}_${k}`] || 190, go: () => { beginMove(e(), k); e().boomed = e().stands = e().turned = false; e().lost = 0; e().flight = e().jump = e().swoop = null; } }));
    if (m.kind === 'bear') add('Hit and Killed', 'down', 'Fallen, Open', { go: () => toppleBear(e()) });
    if (m.kind !== 'dread') add('Hit and Killed', 'hurt1', 'Light Hit', { go: () => wound(e(), false) }); add('Hit and Killed', 'hurt2', 'Heavy Hit', { go: () => wound(e(), true) });
    add('Hit and Killed', 'parried', 'Parried', { go: () => { startAction(e(), 'hurt_heavy'); e().parried = true; e().stagger = ANIMS.parried.dur; } });
    add('Hit and Killed', 'death', 'Death', { exact: m.kind === 'dread' ? 380 : C.flies ? 130 : 100, go: () => { e().hp = 0; startAction(e(), 'death'); } });
    if (CREATURE_CHUNKS[m.kind]) add('Hit and Killed', 'burst', 'Blown Apart', { exact: 150, go: () => { e().hp = 0; startAction(e(), 'death'); burstCreature(e(), -e().facing); } });
    return list;
  }
  const g = buildEnemyInstance({ ...m.def, ...(m.def.gear || {}), x: 0 }, 0).gear, arms = MOB_ARMS[kindOf(g.sword)], chain = (...l) => ({ go: () => { startAction(e(), l[0]); e().next = l.slice(1); } });
  add('Movement', 'idle', 'Idle', { exact: 150, go() {} }); add('Movement', 'walk', 'Walk', { exact: 120, still: 'walk', pace: m.def.speed || (m.boss ? 145 : 120), go() {} });
  if (!m.boss) add('Movement', 'slip', 'Roll Past You', { dist: 150, go: () => slipPast(e()) });
  if (arms) {
    const all = arms.light ? [...new Set([...arms.light, ...arms.heavy, ...Object.values(arms.then).map(t => t[0])])] : ['bow_draw', 'bow_kick']; all.forEach(k => add('Attacks', k, nameOfMove(k), { dist: k === 'bow_draw' ? 520 : 190, ...chain(k) }));
    Object.entries(arms.then || {}).forEach(([a, [b]]) => add('Attacks', a + b, `${nameOfMove(a)} into ${nameOfMove(b)}`, { dist: 190, ...chain(a, b) }));
  } else { add('Attacks', 'light1', 'Light', chain('light1')); add('Attacks', 'heavy', 'Heavy', chain('heavy')); }
  if (m.def.title) { if (arms) add('Attacks', 'heavy', 'Ground Slam', chain('heavy')); else add('Attacks', 'combo', 'Light Combo', chain('light1', 'light2', 'light3')); }
  if (m.boss) { add('Attacks', 'tell', 'Warning and Heavy', { go: () => { startAction(e(), 'hurt_heavy'); e().telegraphTimer = 0.65; } }); if (ANIMS.boot) add('Cutscene', 'boot', 'The Kick', { ...chain('peer', 'boot') }); }
  if (m.def.brain) { add('Special', 'volt', 'Red Lightning', { ...chain('q_buff') }); add('Special', 'volt_cut', 'Attack With Lightning', { go: () => { e().buffs.redLightning = 14; startAction(e(), 'gs_light1'); e().next = ['gs_light2']; } }); add('Special', 'charge', 'Impaling Charge', { dist: 560, ...chain('vg_ready') }); }
  add('Hit and Killed', 'hurt1', 'Light Hit', { go: () => wound(e(), false) }); add('Hit and Killed', 'hurt2', 'Heavy Hit', { go: () => wound(e(), true) }); add('Hit and Killed', 'parried', 'Parried', { ...chain('parried') });
  add('Hit and Killed', 'death', 'Death', { exact: 150, go: () => { e().hp = 0; startAction(e(), 'death'); } }); add('Hit and Killed', 'burst', 'Blown Apart', { exact: 150, go: () => { e().hp = 0; startAction(e(), 'death'); explodeCharacter(e(), -e().facing); } });
  return list;
}
function slipPast(e) { const p = slipOf(e), dir = e.facing, x1 = slipEnd(e, p, dir); startAction(e, slipState(e)); e.slip = { x0: e.x, x1: x1 ?? e.x + dir * 300, dir, off: false }; }
const moveNow = () => viewer.moves.find(a => a.id === viewer.anim) || viewer.moves[0];
const targetOn = () => viewer.target ?? Boolean(moveNow().target);

// =========================================================================
// THE STAGE
// =========================================================================
// Runs f with the game's clock and chance replaced by ones that can be played again
function inSim(f) {
  const rnd = Math.random, mode = gameFlowMode;
  Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => 1000 + viewer.clock * 1000 });
  Math.random = () => { viewer.seed = (viewer.seed + 0x6D2B79F5) | 0; let t = Math.imul(viewer.seed ^ (viewer.seed >>> 15), 1 | viewer.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  viewer.sim = true; gameFlowMode = 'gameplay';
  try { return f(); } finally { viewer.sim = false; gameFlowMode = mode; Math.random = rnd; delete performance.now; }
}
function clearStage() {
  for (const l of [projectiles, allies, quakeWaves, activeVfx, particles, gibs, bloodDecals, hitBursts, squirts, parryBursts]) l.length = 0;
  activeBoomerang = null; clearGhosts(); clearCreatureShots(); blazes.length = coldBlazes.length = burnFields.length = 0; /* used fire fields burn differently from new ones */ hitstop = shake = 0; hitRamp = 1; Object.assign(kick, { x: 0, y: 0, vx: 0, vy: 0, z: 0, zv: 0 });
}
const stageBody = (x, facing, gear) => ({
  x, y: groundY, vx: 0, vy: 0, facing, onGround: true, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, flasks: 5, jumpsRemaining: 2, dropThroughTimer: 0, state: 'idle', stateTime: 0, gaitPhase: 0, comboQueued: false,
  hitApplied: false, slamLanded: false, exhausted: false, sprintLocked: false, invuln: 0, furyHitStep: 0, vineTimer: 0, chillTimer: 0, exploded: false, buffs: { redLightning: 0, fire: 0, invisible: 0 }, gear: { ...gear }
});
function refill(o, from) { for (const k of Object.keys(o)) delete o[k]; Object.assign(o, from); } // `enemy` is a constant: same object, new contents
const DUMMY_GEAR = { head: 'orc', helmet: null, chest: 1, arms: 1, legs: 1, sword: 0, shield: 's2', weight: 'medium' };
// Everybody back to their places, and frame 0
function resetStage() {
  const m = modelNow(), a = moveNow(); viewer.act = a; viewer.head = 0; viewer.over = false; viewer.quiet = 0; viewer.clock = 0; viewer.seed = 7; fxClock = 0; lastHold = -9; motionFrame = 100; clearStage(); keys = {}; artsPlace = activeRegion; roomEnemies = []; regionBosses = []; dungeonBoss = null; viewer.foe = null;
  if (isHero(m)) {
    player = stageBody(VIEW_X, 1, viewer.gear); freshBody(player); player.mana = player.maxMana;
    refill(enemy, { ...stageBody(VIEW_X + (kindOf(player.gear.sword) === 'bow' && a.id !== 'heavy' && a.id !== 'run2' ? 420 : a.big ? 330 : 165), -1, DUMMY_GEAR), enabled: targetOn(), aiTimer: 1e9 });
  } else {
    player = stageBody(VIEW_X - (a.dist || 200), 1, viewer.was.player.gear); freshBody(player); refill(enemy, { ...stageBody(VIEW_X + 3000, -1, DUMMY_GEAR), enabled: false, aiTimer: 1e9 });
    const wide = { minX: 200, maxX: WORLD_W - 200 }; let e;
    if (m.kind === 'dragon') { e = buildDragon({ ...m.def, x: VIEW_X + 560, y: groundY }); Object.assign(e, { awake: true, burst: true, hide: 0, rest: 1e9, state: 'idle' }); player.x = e.ox - (a.dist || 1100); solveWyrm(e); regionBosses = [e]; }
    else if (m.kind) { e = buildCreature({ ...m.def, x: VIEW_X, y: groundY, ...wide }, groundY); Object.assign(e, { awake: true, name: m.name }); if (m.boss) { regionBosses = [e]; dungeonBoss = e; } else roomEnemies = [e]; }
    else { e = m.boss ? buildBossInstance({ ...m.def, gate: null, x: VIEW_X, y: groundY, ...wide }) : buildEnemyInstance({ ...m.def, x: VIEW_X, y: groundY, ...wide, then: {} }, groundY); e.size = e.renderScale; e.awake = true; roomEnemies = [e]; }
    Object.assign(e, { facing: -1, aiTimer: 1e9, slipWait: 1e9, leapAt: 1e9, dodgeAt: 1e9, fight: 1, voltAt: 1e9, chargeAt: 1e9, steadyUntil: 0 }); if (m.kind === 'dragon') e.facing = -1; viewer.foe = e; quarry = player;
  }
  viewer.cam = stageFocus(); holdKeys(0); if (a.still) viewer.foe.state = a.still; a.go(); holdKeys(0);
  viewer.pose = viewer.foe && viewer.foe.kind ? null : animateCharacter(viewer.foe || player, 0); viewer.pose2 = viewer.foe ? animateCharacter(player, 0) : enemy.enabled ? animateCharacter(enemy, 0) : null;
}
function holdKeys(t) { const k = viewer.act.keys || {}; for (const c in k) keys[c] = t >= k[c][0] && t < k[c][1]; }
// One frame on. The order is tick()'s, in js/main.js
function stepStage() {
  const dt = VIEW_DT, a = viewer.act, t0 = viewer.clock, t = t0 + dt; viewer.clock = t; viewer.head++; motionFrame++; hitstop = shake = 0; updateHitFx(dt, dt); hitstop = 0;
  holdKeys(t); (a.then || []).forEach(([at, f]) => { if (t0 < at && t >= at) f(); });
  if (!viewer.foe) {
    Object.assign(player, { mana: player.maxMana, stamina: player.maxStamina, exhausted: false }); if (enemy.enabled) enemy.hp = enemy.maxHp = 1e6;
    updatePlayer(dt); if (enemy.enabled) stepDummy(dt); viewer.pose2 = enemy.enabled ? animateCharacter(enemy, dt) : null; viewer.pose = animateCharacter(player, dt); checkCombatHits(viewer.pose, viewer.pose2, false); updateCasts(dt, false);
  } else {
    if (targetOn()) { player.hp = player.maxHp = 1e6; if (player.invuln > 1) player.invuln = 0; } else player.invuln = 1e9;
    updatePlayer(dt); viewer.pose2 = animateCharacter(player, dt); stepFoe(viewer.foe, dt); viewer.pose = viewer.foe.kind ? null : animateCharacter(viewer.foe, dt); updateAcid(dt);
  }
  updateSharedFx(dt); updateGibsAndDecals(dt); for (let i = particles.length - 1; i >= 0; i--) { stepParticle(particles[i], dt); if (particles[i].life <= 0) particles.splice(i, 1); }
  if (mobileGfx && particles.length > MOBILE_MAX_PARTICLES) particles.splice(0, particles.length - MOBILE_MAX_PARTICLES);
  const f = stageFocus(), room = 150 * (a.big ? 2 : 1); viewer.cam = clamp(viewer.cam, f - room, f + room); // he may move about in the middle; beyond that the view goes with him
  const moving = busyStage(); viewer.quiet = moving ? 0 : viewer.quiet + 1;
  viewer.over = viewer.head >= (a.exact || VIEW_MOST) - 1 || (!a.exact && viewer.head >= (a.least || 24) && viewer.quiet > 10);
}
const stageFocus = () => { const e = viewer.foe; return !e ? player.x : e.kind === 'dragon' ? e.ox - 640 : e.x; };
// The one who is hit stands there until he is: no walking up, no striking back
function stepDummy(dt) {
  const e = enemy; if (['idle', 'walk'].includes(e.state) && e.onGround && e.vy >= 0 && !e.toss && !e.skewer && !e.reel && !e.rolled && !(e.ice > 0) && !(e.grip > 0)) { e.state = 'idle'; e.stateTime += dt; e.vx *= Math.pow(0.002, dt); e.x += e.vx * dt; e.y = groundY; return; }
  updateEnemy(dt); e.aiTimer = 1e9;
}
function stepFoe(e, dt) {
  const a = viewer.act; quarry = player; if (e.kind === 'dragon') { e.rest = 1e9; updateWyrm(e, dt); return; }
  e.stateTime += dt * mobTempo(e);
  if (a.still && (a.still !== 'idle' || !CREATURES[e.kind].flies) && e.hp > 0) { // standing, walking, flying: on and on, without a mind of his own
    e.clock += dt; e.state = a.still; e.vx = e.facing * (a.pace || 0); e.x += e.vx * dt; if (e.kind) { const s = (CREATURES[e.kind].stride || SPIDER_STRIDE) * e.size; e.gait = ((e.gait || 0) + Math.abs(e.vx) * dt / s) % 1; e.floorY = groundY; if (a.still === 'fly') e.tilt = 0.16; } else e.gaitPhase = (e.gaitPhase + Math.abs(e.vx) * dt / 121.43) % 1; return;
  }
  if (e.kind) {
    if (a.still === 'idle') { player.x = e.homeX + 1500; updateCreature(e, dt); return; } // a flier at rest drifts about his perch
    if (viewer.done) { e.clock += dt; if (e.hp > 0) { e.state = 'idle'; e.vx *= Math.pow(0.002, dt); e.vy *= Math.pow(0.01, dt); e.x += e.vx * dt; if (CREATURES[e.kind].flies) e.y += (groundY - e.alt - e.y) * (1 - Math.exp(-3 * dt)); } return; }
    updateCreature(e, dt); Object.assign(e, { aiTimer: 1e9, slipWait: 1e9, leapAt: 1e9 }); e.stung = false; if (e.hp > 0 && ['idle', 'walk', 'run', 'fly'].includes(e.state)) viewer.done = true; return;
  }
  if (slipStep(e, dt)) return; const was = e.state, A = ANIMS[was], adx = Math.abs(player.x - e.x), ddx = player.x - e.x, fall = () => { if (!e.onGround || e.vy < 0) { e.onGround = false; e.vy += 1380 * dt; e.y += e.vy * dt; if (e.y >= groundY) { e.y = groundY; e.vy = 0; e.onGround = true; } } else e.y = groundY; };
  if (e.def.brain && vanguardStep(e, dt, adx, ddx)) { Object.assign(e, { chargeAt: 1e9, voltAt: 1e9 }); }
  else if (e.telegraphTimer > 0) { if ((e.telegraphTimer -= dt) <= 0) startAction(e, 'heavy'); }
  else if (!mobArmStep(e, dt, adx)) {
    e.vx *= Math.pow(e.onGround ? 0.002 : 0.35, dt);
    if (e.hp > 0 && A) { if (['light1', 'light2', 'light3', 'heavy'].includes(was)) { if (viewer.model.startsWith('boss_')) { dungeonBoss = e; bossBlow(); dungeonBoss = null; } else skeletonBlow(e); } if (e.title) champSlam(e); if (e.stateTime >= A.dur && e.onGround) { e.state = 'idle'; e.stateTime = 0; e.hitApplied = false; } }
  }
  if (e.next && e.next.length && e.state === 'idle' && was !== 'idle') startAction(e, e.next.shift());
  e.x += e.vx * dt; fall();
}
function busyStage() {
  const e = viewer.foe || player, rest = ['idle', 'walk', 'crouch'].includes(e.state) && e.onGround !== false && !(e.vy < 0), W = e.kind === 'dragon' ? e.waves.length + e.rocks.length + e.flames.length : 0;
  if (!rest && !(e.kind && CREATURES[e.kind].flies && viewer.done)) return true;
  if (enemy.enabled && enemy.state !== 'idle') return true;
  return W + projectiles.length + quakeWaves.length + activeVfx.length + arts.length + allies.length + hitBursts.length + parryBursts.length + acidShots.length + acidSplashes.length + (activeBoomerang ? 1 : 0) > 0 || particles.length > 6 || gibs.some(g => Math.abs(g.vx) + Math.abs(g.vy) > 30);
}

// =========================================================================
// DRAWING
// =========================================================================
const scratch = document.createElement('canvas'); scratch.width = 64; scratch.height = 36;
function stageTall() { const m = modelNow(), e = viewer.foe; return m.kind === 'dragon' ? 1080 : m.kind === 'dread' ? 900 : viewer.act && viewer.act.big ? 620 : (m.kind ? { bat: 560, crow: 560, redwhelp: 560, hound: 400 }[m.kind] || 500 : 430) * Math.max(1, e ? (e.size || e.renderScale || 1) * (m.kind ? 0.85 : 1) : 1); }
function stageView() { // what part of the world is seen: world px per screen px, and the left and top edge. The panel and the bar cover some of the picture
  const ui = viewerUi, cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1, free = { x: ui.panel.offsetWidth / cw, y: ui.top.offsetHeight / ch, b: ui.bar.offsetHeight / ch, r: desk.on ? deskUi.side.offsetWidth / cw : 0 }, aspect = canvas.width / canvas.height;
  const tall0 = stageTall() / Math.max(0.3, 1 - free.y - free.b), midX = free.x + (1 - free.x - free.r) / 2, flies = viewer.foe && viewer.foe.kind && CREATURES[viewer.foe.kind].flies, body = (viewer.foe && viewer.foe.kind === 'dragon' ? 380 : flies ? 190 : 90) * (viewer.foe && viewer.foe.size < 3 && viewer.foe.size || 1);
  const floorAt = 1 - free.b - 0.09, holdAt = floorAt - body / tall0, tall = tall0 / viewer.zoom, wide = tall * aspect; // zooming keeps his middle where it is
  return { tall, wide, x: viewer.cam + viewer.px - wide * midX, y: groundY - body + viewer.py - tall * holdAt };
}
function drawStage(c2, w, h) {
  const V = stageView(), k = h / V.tall, e = viewer.foe, now = performance.now(), keep = ctx; ctx = c2; cameraX = V.x; cameraY = V.y; viewW = V.wide; camZoom = 1;
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = true;
    const floor = clamp((groundY - V.y) * k, 0, h), g = ctx.createLinearGradient(0, 0, 0, floor || 1); g.addColorStop(0, '#2c313a'); g.addColorStop(1, '#5d646e'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, floor); ctx.fillStyle = '#3a3733'; ctx.fillRect(0, floor, w, h - floor);
    ctx.setTransform(k, 0, 0, k, -V.x * k, -V.y * k);
    ctx.fillStyle = 'rgba(235,225,205,0.30)'; ctx.fillRect(V.x, groundY, V.wide, 1.5); for (let x = Math.ceil(V.x / 50) * 50; x < V.x + V.wide; x += 50) ctx.fillRect(x - 0.6, groundY, 1.2, x % 200 ? 7 : 16); // a mark every 50 px, so steps and lunges can be measured
    renderBloodDecals(); drawArtFloor(); drawAllies(1 / 60);
    if (e) {
      if (targetOn()) renderCharacter(player, viewer.pose2, false, groundY, false);
      if (e.kind === 'dragon') { withDesk(e, () => drawWyrm(now)); drawWyrmFx(now); }
      else { const z = e.kind ? e.size : e.renderScale || 1; ctx.save(); ctx.translate(e.x, e.y); ctx.scale(z, z); ctx.translate(-e.x, -e.y); try { withDesk(e, () => renderCharacter(e, e.kind ? creaturePose(e) : viewer.pose, false, e.y, false)); } finally { ctx.restore(); } }
      drawBurns([e, player]); drawAcid(); drawMobArrows(VIEW_DT);
    } else { if (enemy.enabled) renderCharacter(enemy, viewer.pose2, false, groundY, false); drawBurns([enemy]); withDesk(player, () => renderCharacter(player, viewer.pose, false, groundY, player.state === 'run')); drawBurns([player]); }
    renderSpecialEntities(); renderGibs(); particles.forEach(drawParticle); ctx.globalAlpha = 1; drawHitBursts();
  } finally { ctx = keep; c2.setTransform(1, 0, 0, 1, 0, 0); c2.globalAlpha = 1; c2.globalCompositeOperation = 'source-over'; }
}
// What is on the picture: the state, and for whole-picture creatures which picture of the sheet
function noteFrame() {
  const e = viewer.foe || player; let pic = ''; if (e.kind && CREATURES[e.kind].frames && Object.keys(CREATURES[e.kind].frames).length && !CREATURES[e.kind].parts) pic = creatureFrame(e);
  else if (e.kind === 'dread') { const p = DREAD_PLAY[e.state.startsWith('hurt') ? 'hurt' : e.state]; if (p) { let i = 0; while (i < p.length - 1 && e.stateTime >= p[i + 1][0]) i++; pic = p[i][1]; } }
  return { st: e.state, t: e.stateTime, pic };
}

// =========================================================================
// FRAMES: which are wanted, and making them
// =========================================================================
const VIEW_BACK = 5, VIEW_AHEAD = 2;
const wanted = n => n === viewer.at || (!picking() && (!viewer.playing && n >= viewer.at - VIEW_BACK && n <= viewer.at + VIEW_AHEAD) || (!viewer.known && n <= VIEW_AHEAD));
function keepFrame() {
  const n = viewer.head; if (viewer.notes.length <= n) viewer.notes[n] = noteFrame(); const w = canvas.width, h = canvas.height;
  if (!wanted(n) || (viewer.kept.has(n) && !(picking() && n === viewer.at))) { const lit = [player, enemy, viewer.foe].some(c => c && c.buffs && auraWanted(c)); drawStage(scratch.getContext('2d'), lit ? w : scratch.width, lit ? h : scratch.height); return; } // a burning blade is measured on the picture: same size as the real one, or its flames come out different
  const c = viewer.kept.get(n) || viewer.spare.pop() || document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } drawStage(c.getContext('2d'), w, h); viewer.kept.set(n, c);
  const most = w * h > 3e6 ? 9 : 12; while (viewer.kept.size > most) { let far = null, d = -1; for (const q of viewer.kept.keys()) { const o = Math.abs(q - viewer.at); if (o > d) { d = o; far = q; } } viewer.spare.push(viewer.kept.get(far)); viewer.kept.delete(far); }
}
function forgetFrames() { viewer.kept.forEach(c => { if (viewer.spare.length < 3) viewer.spare.push(c); }); viewer.kept.clear(); viewer.shown = null; viewer.head = -1; }
function newClip() { forgetFrames(); Object.assign(viewer, { at: 0, total: 0, known: false, notes: [], trouble: '', owed: 0 }); syncViewer(); }
function nextFrame() { // the number to work towards, or -1
  const v = viewer, missing = n => n >= 0 && n < v.total && !v.kept.has(n); if (!v.known) return Infinity; if (picking()) return settled() ? -1 : v.at; if (missing(v.at) && v.head >= 0 && v.head <= v.at) return v.at;
  if (v.playing) return missing(v.at) ? v.at : -1;
  for (let n = v.at - VIEW_BACK; n <= v.at + VIEW_AHEAD; n++) if (missing(n)) return n; return -1;
}
function viewerWork(ms) {
  const v = viewer, clock = Performance.prototype.now.bind(performance), end = clock() + ms;
  try {
    do {
      const to = nextFrame(); if (to < 0) return; if (desk.dirty) { v.head = -1; desk.dirty = false; } // drawn more than once (js/piece-editor.js): begin again, so that every frame comes out as always
      inSim(() => { if (v.head < 0 || v.head >= to) { v.done = false; resetStage(); } else stepStage(); keepFrame(); });
      if (!v.known && v.over) { v.known = true; v.total = v.head + 1; syncViewer(); }
    } while (clock() < end);
  } catch (err) { console.warn('Frame Viewer:', err); v.trouble = 'This one cannot be shown.'; v.known = true; v.total = Math.max(1, v.head); v.head = -1; v.playing = false; }
}
function viewerFrame(now) { // instead of everything else in tick()
  const v = viewer, dt = Math.min(0.1, Math.max(0, (now - v.last) / 1000)); v.last = now; pollPads(now); viewerPads(); if (!v.on) return; AUDIO.setScene('title');
  if (v.waiting) { v.waiting = !viewerArtIn(); if (!v.waiting) newClip(); viewerStatus(); paintViewer(); return; }
  if (v.playing && v.known && v.kept.has(v.at)) { v.owed += dt * 60 * v.speed; const n = Math.floor(v.owed); if (n > 0) { v.owed -= n; v.at = (v.at + n) % v.total; } }
  if (!v.trouble) viewerWork(picking() ? 40 : mobileGfx ? 12 : 10); deskFrame(); paintViewer(); viewerStatus();
}
function paintViewer() {
  const stageCtx = canvas.getContext('2d'), v = viewer, c = v.kept.get(v.at); if (!c || v.drag && v.drag.moved) { if (v.drag && v.drag.moved && v.shown) { stageCtx.setTransform(1, 0, 0, 1, 0, 0); stageCtx.fillStyle = '#2c313a'; stageCtx.fillRect(0, 0, canvas.width, canvas.height); stageCtx.drawImage(v.shown, v.drag.dx, v.drag.dy); } return; }
  if (v.shown === c && v.asked === v.at) return; v.shown = c; v.asked = v.at; stageCtx.setTransform(1, 0, 0, 1, 0, 0); stageCtx.globalAlpha = 1; stageCtx.globalCompositeOperation = 'copy'; stageCtx.drawImage(c, 0, 0); stageCtx.globalCompositeOperation = 'source-over'; drawDesk(stageCtx);
}

// ---- Art: fetched for whoever is chosen ----
function viewerPacks() {
  const m = modelNow(), rocks = m.kind === 'dragon' ? ['cave_2', 'cave_5', 'cave_6'] : [], foe = viewer.gear; if (!artPacks) return [];
  const own = isHero(m) ? [...gearPacks(foe), ...gearPacks({ ...DUMMY_GEAR })] : [...gearPacks(viewer.was.player.gear), ...(m.kind ? creaturePacks(m.kind) : gearPacks({ shield: 'none', ...(m.def.gear || buildEnemyInstance({ ...m.def, x: 0 }, 0).gear), plain: true }))];
  return [...new Set([...own, ...rocks, 'blood', ...vfxPacks()])].filter(isPack);
}
const viewerArtIn = () => viewerPacks().every(n => packSettled(n) || packState[n] === 'failed');
function viewerLoad() { const need = viewerPacks(); requestPacks(need, true, true); viewer.waiting = !viewerArtIn(); newClip(); }

// =========================================================================
// THE SCREEN
// =========================================================================
const fv = id => document.getElementById(id), viewerRoot = fv('frameViewer');
const viewerUi = { panel: fv('fvPanel'), top: fv('fvTop'), bar: fv('fvBar'), list: fv('fvList'), count: fv('fvCount'), note: fv('fvNote'), who: fv('fvWho'), track: fv('fvTrack'), fill: fv('fvFill'), play: fv('fvPlay'), speed: fv('fvSpeed'), target: fv('fvTarget') };
function openViewer() {
  if (viewer.on || artHold) return; if (partyLive()) leaveParty(); cancelNarrative();
  viewer.was = { player, keys, gameMode, activeRegion, roomEnemies, regionBosses, dungeonBoss, groundY, cameraX, cameraY, viewW, camZoom, fxClock, lastHold, motionFrame, projectiles, allies, quakeWaves, quarry, artsPlace, couch: couch.on, sfx: AUDIO.isSfxOn(), debug: debugMode, enemy: { ...enemy } };
  couch.on = false; gameMode = 'sandbox'; activeRegion = STAGE; groundY = 918; debugMode = false; projectiles = []; allies = []; quakeWaves = []; AUDIO.setSfx(false); // silent: one frame has no sound
  if (!viewer.gear) viewer.gear = { ...viewer.was.player.gear, alt: undefined };
  viewer.on = true; viewer.last = performance.now(); mainMenuEl.classList.add('hidden'); viewerRoot.classList.remove('hidden'); document.body.classList.add('viewing-frames'); syncGameFlow();
  viewer.moves = movesOf(); viewerTab(viewer.tab); viewerLoad();
}
function closeViewer() {
  if (!viewer.on) return; setDesk(false); const w = viewer.was; viewer.on = false; viewer.playing = false; clearStage(); forgetFrames(); viewer.spare.length = 0;
  ({ player, keys, gameMode, activeRegion, roomEnemies, regionBosses, dungeonBoss, groundY, cameraX, cameraY, viewW, camZoom, fxClock, lastHold, motionFrame, projectiles, allies, quakeWaves, quarry, artsPlace } = w); couch.on = w.couch; debugMode = w.debug; refill(enemy, w.enemy); AUDIO.setSfx(w.sfx); viewer.foe = null; viewer.was = null;
  viewerRoot.classList.add('hidden'); document.body.classList.remove('viewing-frames'); document.getElementById('worldToast').classList.remove('show'); mainMenuEl.classList.remove('hidden'); resize(); syncGameFlow(); lastT = performance.now();
}
const movesOf = () => (isHero(modelNow()) ? heroMoves() : foeMoves(modelNow()));
function chooseModel(id) { if (id !== viewer.model) { viewer.model = id; const m = modelNow(); if (isHero(m)) viewer.gear = { ...(m.gear || viewer.was.player.gear), alt: undefined }; viewer.target = null; Object.assign(viewer, { zoom: 1, px: 0, py: 0 }); } freshMoves(); }
function freshMoves() { viewer.moves = movesOf(); if (!viewer.moves.some(a => a.id === viewer.anim)) viewer.anim = viewer.moves[0].id; viewerTab(viewer.tab); viewerLoad(); }
function chooseAnim(id) { viewer.anim = id; newClip(); viewerTab(viewer.tab); }
function goTo(n) { if (!viewer.known) return; viewer.playing = false; viewer.at = (n + viewer.total) % viewer.total; syncViewer(); viewerStatus(); }
const stepBy = d => goTo(viewer.at + d);
function setPlaying(on) { viewer.playing = on; viewer.owed = 0; syncViewer(); syncDesk(); }

function viewerTab(tab) {
  const m = modelNow(); if (tab === 'gear' && !isHero(m)) tab = 'who'; viewer.tab = tab; viewerRoot.querySelectorAll('[data-fv]').forEach(b => { b.classList.toggle('active', b.dataset.fv === tab); b.classList.toggle('hidden', b.dataset.fv === 'gear' && !isHero(m)); });
  const list = viewerUi.list, was = list.dataset.tab === tab ? list.scrollTop : 0; list.dataset.tab = tab; list.innerHTML = ''; const head = t => { const h = document.createElement('h3'); h.textContent = t; list.appendChild(h); };
  const rows = (items, now, pick) => { let g = ''; items.forEach(i => { if (i.g !== g) { g = i.g; head(g); } const b = document.createElement('button'); b.type = 'button'; b.className = 'fv-row' + (i.id === now ? ' active' : ''); b.dataset.id = i.id; b.textContent = i.name; b.addEventListener('click', () => pick(i.id)); list.appendChild(b); }); };
  if (tab === 'who') rows(modelList(), viewer.model, id => { chooseModel(id); }); else if (tab === 'moves') rows(viewer.moves, viewer.anim, chooseAnim); else gearRows(list);
  list.scrollTop = was; if (!was) list.querySelector('.active')?.scrollIntoView({ block: 'nearest' }); syncViewer();
}
function gearRows(list) {
  const G = viewer.gear, sets = slot => ARMOR_SETS.map(s => [s.id, `${s.id}. ${slot ? pieceName(s, slot) : s.name}`]), same = ['chest', 'arms', 'legs'].every(k => G[k] === G.chest) ? G.chest : '';
  const pick = (label, options, now, set) => { const l = document.createElement('label'), s = document.createElement('select'); l.className = 'fv-pick'; l.append(label); options.forEach(([v, t, group]) => { let to = s; if (group) { to = [...s.children].find(o => o.label === group); if (!to) { to = document.createElement('optgroup'); to.label = group; s.appendChild(to); } } to.appendChild(new Option(t, v)); }); s.value = now ?? ''; s.addEventListener('change', () => { set(s.value); freshMoves(); }); l.appendChild(s); list.appendChild(l); };
  pick('Weapon', [...SWORD_ROSTER.map(s => [s.id, s.name, 'Swords']), ...WEAPON_ROSTER.map(w => [w.id, w.name, titleCase(w.kind) + 's'])], G.sword || 0, v => { G.sword = Number(v); });
  pick('Shield', [['none', 'None'], ...SHIELD_ROSTER.map(s => [s.id, s.name])], G.shield || 'none', v => { G.shield = v; });
  pick('Head', HEAD_ROSTER.map(h => [h.id, h.label]), G.head, v => { G.head = v; }); pick('Helmet', [['', 'None'], ...sets('helmet')], G.helmet || '', v => { G.helmet = v ? Number(v) : null; });
  pick('Full Armor Set', [['', 'Mixed'], ...sets('')], same, v => { if (v) G.chest = G.arms = G.legs = Number(v); });
  ['chest', 'arms', 'legs'].forEach(k => pick(titleCase(k), sets(k), G[k], v => { G[k] = Number(v); }));
}
function syncViewer() {
  const u = viewerUi; u.who.textContent = `${modelNow().name}: ${moveNow().name}`; u.play.textContent = viewer.playing ? 'Pause' : 'Play'; u.speed.textContent = { 1: '1x', 0.5: '1/2x', 0.25: '1/4x', 0.1: '1/10x' }[viewer.speed]; u.target.textContent = 'Target: ' + (targetOn() ? 'On' : 'Off'); u.target.classList.toggle('active', targetOn()); u.target.setAttribute('aria-pressed', targetOn());
}
function viewerStatus() {
  const v = viewer, u = viewerUi, n = v.notes[v.at], put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  put(u.count, v.trouble ? 'No frames' : v.waiting ? 'Loading art...' : !v.known ? 'Preparing...' : `Frame ${v.at + 1} of ${v.total}`); put(u.note, v.trouble || (!v.known || !n ? '' : `${(v.at / 60).toFixed(2)} s  |  ${n.st} at ${n.t.toFixed(2)} s${n.pic ? '  |  picture ' + n.pic : ''}`));
  const q = v.total > 1 ? v.at / (v.total - 1) : 0; u.fill.style.width = `${q * 100}%`; u.track.setAttribute('aria-valuenow', v.at + 1); u.track.setAttribute('aria-valuemax', Math.max(1, v.total)); u.track.setAttribute('aria-valuetext', u.count.textContent);
}
function viewerPads() { input.pads.forEach(s => { if (!s.hit) return; if (s.hit(PAD.LB)) stepBy(-1); if (s.hit(PAD.RB)) stepBy(1); if (s.hit(PAD.X)) setPlaying(!viewer.playing); }); }

fv('btnMenuFrames').addEventListener('click', () => { AUDIO.unlock(); openViewer(); }); fv('btnFvClose').addEventListener('click', closeViewer);
viewerRoot.querySelectorAll('[data-fv]').forEach(b => b.addEventListener('click', () => viewerTab(b.dataset.fv)));
viewerUi.play.addEventListener('click', () => setPlaying(!viewer.playing)); viewerUi.speed.addEventListener('click', () => { const l = [1, 0.5, 0.25, 0.1]; viewer.speed = l[(l.indexOf(viewer.speed) + 1) % l.length]; syncViewer(); });
viewerUi.target.addEventListener('click', () => { viewer.target = !targetOn(); newClip(); });
const viewerZoom = k => { viewer.zoom = clamp(k ? viewer.zoom * k : 1, 0.4, 5); if (!k) viewer.px = viewer.py = 0; forgetFrames(); };
fv('fvOut').addEventListener('click', () => viewerZoom(1 / 1.3)); fv('fvIn').addEventListener('click', () => viewerZoom(1.3)); fv('fvReset').addEventListener('click', () => viewerZoom(0));
// Held down, the arrows go on by themselves
[['fvBack', -1], ['fvNext', 1]].forEach(([id, d]) => {
  const b = fv(id); let timer = 0; const stop = () => { clearTimeout(timer); timer = 0; }, again = () => { stepBy(d); timer = setTimeout(again, 90); };
  b.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); stop(); stepBy(d); timer = setTimeout(again, 380); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(k => b.addEventListener(k, stop)); window.addEventListener('blur', stop);
  b.addEventListener('click', e => { if (e.detail === 0) stepBy(d); }); b.addEventListener('contextmenu', e => e.preventDefault()); // detail 0: Enter, or a controller
});
const turnedPage = () => document.body.classList.contains('force-landscape-rotate'); // held upright the page lies on its side: its x is the finger's y
{ const T = viewerUi.track, seek = e => { const r = T.getBoundingClientRect(), q = turnedPage() ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; goTo(Math.round(clamp(q, 0, 1) * (viewer.total - 1))); };
  T.addEventListener('pointerdown', e => { e.preventDefault(); T.setPointerCapture(e.pointerId); seek(e); }); T.addEventListener('pointermove', e => { if (T.hasPointerCapture(e.pointerId)) seek(e); }); }
{ const S = fv('fvStage'), end = () => { deskUp(); const d = viewer.drag; viewer.drag = null; if (d && d.moved) { const k = stageView().tall / canvas.height; viewer.px -= d.dx * k; viewer.py -= d.dy * k; forgetFrames(); } }; // drag the picture about
  S.addEventListener('pointerdown', e => { S.setPointerCapture(e.pointerId); if (document.activeElement) document.activeElement.blur(); if (deskDown(e)) return; viewer.drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false }; });
  S.addEventListener('pointermove', e => { deskMove(e); const d = viewer.drag; if (!d) return; let x = e.clientX - d.x, y = e.clientY - d.y; if (turnedPage()) [x, y] = [y, -x]; if (Math.hypot(x, y) > 6) d.moved = true; const k = canvas.width / canvas.clientWidth; d.dx = x * k; d.dy = y * k; }); S.addEventListener('pointerup', end); S.addEventListener('pointercancel', end);
  S.addEventListener('wheel', e => { e.preventDefault(); viewerZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false }); }
window.addEventListener('keydown', e => { // before the game's own keys, which stay out of it
  if (!viewer.on) return; if (/^F\d+$/.test(e.code)) return; const typing = ['SELECT', 'INPUT', 'TEXTAREA'].includes(e.target.tagName); if (!typing && deskKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; } if (e.ctrlKey || e.metaKey) return; e.stopImmediatePropagation();
  if (e.code === 'Escape') { e.preventDefault(); closeViewer(); } else if (typing) return; else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') { e.preventDefault(); stepBy(e.code === 'ArrowRight' ? 1 : -1); } else if (e.code === 'Space') { e.preventDefault(); setPlaying(!viewer.playing); }
}, true);
window.addEventListener('keyup', e => { if (viewer.on && e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) e.preventDefault(); }, true);
window.addEventListener('resize', () => { if (viewer.on) requestAnimationFrame(() => { if (viewer.on) { groundY = 918; forgetFrames(); } }); });

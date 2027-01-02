'use strict';

// LUX: mood grading, coloured light with one bounce, bloom, contact shadows, crispness, and light that shapes the stones (relief: js/relief.js). On phones all of it is off until it is switched on in Options > Graphics.
// The game draws exactly as before. At the end of each frame its finished picture goes to the graphics card, and a second canvas (#lux) lying over the first shows it lit.
// So no art, collision or drawing code knows about this, and without WebGL 2 (or with everything switched off) the overlay hides and the original picture is simply there.
// Only the contact shadows are painted into the game's own picture: contactSoft() for bodies (called in js/lighting.js), luxPropShadows() for what stands on the ground.
//
// Lights: whatever allLights() knows (braziers, shrines, lanterns, gates), blades with a fire or lightning buff, and every shot in the air. A new one of those needs nothing.
// All other bright effects light their surroundings by themselves: the brightest pixels of the picture, blurred very wide, are added to the light map (`bleed`).
// Whatever cannot keep up drops it before it drops its resolution (luxJudge(), called by watchSpeed() in js/main.js).
//
// TUNING: press F8 in the game for sliders. They change the place you are standing in; "Copy" gives the line to paste into LUX.biomes below.

const LUX = {
  // ambient: the picture away from any light is multiplied by this (red, green, blue). Black stays black, and dark details are dimmed less than bright ones
  // shade:   tint added to the dark parts. 0.03 is a lot
  // light:   strength of the lights.  bounce: the wide faint second glow round each.  bleed: light thrown by bright pixels (spells, fire, sparks)
  // bloom:   the glow round bright pixels.  from: how bright a pixel must be to glow (0 to 1)
  // rim:     edges that face a light catch it.  sharp, contrast, color: crispness, contrast, saturation (color 1 = unchanged).  vignette: dark corners
  moods: {
    day:        { ambient: [1.03, 1.02, 0.98], shade: [0.004, 0.006, 0.012], light: 0.22, bounce: 0.16, bleed: 0.25, bloom: 0.22, from: 0.90, rim: 0.5, sharp: 0.30, contrast: 0.10, color: 1.06, vignette: 0.16 },
    dusk:       { ambient: [0.98, 0.93, 0.93], shade: [0.010, 0.004, 0.016], light: 0.36, bounce: 0.24, bleed: 0.40, bloom: 0.26, from: 0.88, rim: 0.8, sharp: 0.30, contrast: 0.08, color: 1.00, vignette: 0.24 },
    night:      { ambient: [0.84, 0.90, 1.02], shade: [0.004, 0.009, 0.020], light: 0.38, bounce: 0.95, bleed: 0.55, bloom: 0.26, from: 0.80, rim: 1.0, sharp: 0.32, contrast: 0.10, color: 1.05, vignette: 0.28 },
    torchlight: { ambient: [0.92, 0.87, 0.84], shade: [0.012, 0.007, 0.006], light: 0.80, bounce: 0.48, bleed: 0.90, bloom: 0.42, from: 0.74, rim: 1.0, sharp: 0.32, contrast: 0.10, color: 1.05, vignette: 0.28 }
  },
  // Which mood each region has: region id, and `<id>:deep` for its caves and passages. Anything written beside `mood` wins over the mood's own value
  biomes: {
    arena: { mood: 'torchlight' },
    hub: { mood: 'dusk' },
    'hub:deep': { mood: 'torchlight', light: 0.40, bounce: 0.75, bleed: 0.55, bloom: 0.28 },
    undead_caves: { mood: 'night' }, // its caves below are the same
    violet_grave: { mood: 'night', ambient: [0.92, 0.86, 1.02], shade: [0.010, 0.004, 0.022], light: 0.30, bounce: 0.60 },
    crimson_hollow: { mood: 'torchlight', ambient: [0.98, 0.86, 0.85], shade: [0.014, 0.003, 0.005], light: 0.22, bounce: 0.55, bleed: 0.35, bloom: 0.20, from: 0.84 } // the red mist is bright by itself
  },
  otherwise: 'night', // a region not listed above
  maxLights: 24,
  // Light on the stones' own shape. depth: how strongly they stand out.  high: how far in front of the wall a light hangs (share of the screen's height): less is more dramatic.  cracks: how dark they are
  // wet, dry: how much they shine.  lantern: the light you carry yourself. It only shapes what is near you, it makes nothing brighter
  relief: { depth: 1.9, high: 0.11, cracks: 0.55, wet: 0.55, dry: 0.10, lantern: { a: 0.55, r: 300 } },
  blades: { fire: { c: '255,140,60', r: 270, a: 1.2 }, redLightning: { c: '255,60,44', r: 270, a: 1.1 } },
  shots: { lava: '255,110,34', ice: '120,200,255', vine: '70,220,110', wave: '255,212,80', acid: '150,225,60' }, // others take their own color
  shotLight: { r: 270, a: 1.3 },
  // wide: a second, feathered shadow round the dark one under the feet. air, roll: how much it shrinks and fades in a jump (at 260 px up) and in the middle of a roll
  shadow: { wide: 1.9, alpha: 0.34, air: [0.34, 0.45], roll: [0.20, 0.35], prop: 0.50 }
};

// ---- Switches (Options > Graphics), kept per device ---------------------------------------------------------------
const LUX_KEY = 'ashen_duel_lux', LUX_SWITCHES = { all: 'All Effects', mood: 'Mood Lighting', lights: 'Dynamic Lights', bloom: 'Bloom', relief: 'Surface Detail', shadow: 'Contact Shadows', crisp: 'Contrast & Vignette' };
const luxSet = { all: !document.body.classList.contains('mobile-mode') /* phones: off until the player wants it (user's rule) */, mood: true, lights: true, bloom: true, relief: true, shadow: true, crisp: true, pick: 'auto' };
try { const s = JSON.parse(localStorage.getItem(LUX_KEY) || '{}'); for (const k in LUX_SWITCHES) if (typeof s[k] === 'boolean') luxSet[k] = s[k]; if (LUX.moods[s.pick]) luxSet.pick = s.pick; } catch (_) {}
const luxOn = k => luxSet.all && luxSet[k];
const luxWanted = () => luxOn('relief') || luxOn('mood') || luxOn('lights') || luxOn('bloom') || luxOn('crisp');

// ---- Too slow? ------------------------------------------------------------------------------------------------------
// After 3 slow seconds the overlay rests. If that does not make the game faster, it was not the cause and comes back for good
const luxPace = { slow: 0, resting: false, trial: false, before: 0, held: false };
function luxJudge(avg) { // true: nothing else should be lowered yet
  const p = luxPace;
  if (p.trial) { p.trial = false; if (avg > p.before * 0.88) { p.resting = false; p.held = true; } syncLux(); return true; }
  if (p.resting || p.held || !luxGl.ready || !luxWanted() || avg <= 20) { p.slow = 0; return false; }
  if (++p.slow < 2) return true;
  Object.assign(p, { slow: 0, resting: true, trial: true, before: avg }); return true;
}
const luxAfresh = () => Object.assign(luxPace, { slow: 0, resting: false, trial: false, before: 0, held: false });

// ---- The mood of the place, gliding from one to the next ---------------------------------------------------------
const luxPlace = () => gameMode !== 'story' ? 'arena' : activeRegion.id === 'hub' && passageDeep < 0.5 && !introEscaped && caveShare() > 0.5 ? 'undead_caves' : activeRegion.id + (passageDeep >= 0.5 && LUX.biomes[activeRegion.id + ':deep'] ? ':deep' : '');
function luxMood(place) { const b = LUX.biomes[place] || {}, own = luxSet.pick === 'auto'; return own ? { ...(LUX.moods[b.mood] || LUX.moods[LUX.otherwise]), ...b } : LUX.moods[luxSet.pick]; }
let luxNow = null, luxAt = 0;
function glideMood(now) {
  const goal = luxMood(luxPlace()), k = luxNow ? 1 - Math.exp(-Math.min(0.1, (now - luxAt) / 1000) * 2.2) : 1; luxAt = now; if (!luxNow) luxNow = {};
  for (const q in goal) if (q !== 'mood') luxNow[q] = Array.isArray(goal[q]) ? goal[q].map((v, i) => lerp(luxNow[q] ? luxNow[q][i] : v, v, k)) : lerp(luxNow[q] ?? goal[q], goal[q], k);
  return luxNow;
}

// ---- Gathering the lights, in the game's own coordinates. Called while the camera is still set ------------------
const luxLamps = [], LAMP_ROOM = LUX.maxLights + 4; // the last four: lanterns
const hexRgb = h => { const m = /^#([0-9a-f]{6})/i.exec(h || ''); if (!m) return '255,220,170'; const n = parseInt(m[1], 16); return `${n >> 16},${n >> 8 & 255},${n & 255}`; };
const lampRgb = {}, rgbOf = c => lampRgb[c] || (lampRgb[c] = c.split(',').map(v => v / 255));
function luxGather(now) {
  luxLamps.length = 0; if (!(luxOn('lights') || luxOn('relief')) || luxPace.resting || !luxGl.ready) return;
  const M = ctx.getTransform(), H2 = canvas.height, aspect = canvas.width / H2, t = now * 0.001;
  const add = (x, y, r, c, a) => { // positions and sizes as parts of the picture's height
    const X = (M.a * x + M.e) / H2, Y = (M.d * y + M.f) / H2, R = r * M.d / H2, far = R * 2.4; if (a <= 0.01 || X < -far || X > aspect + far || Y < -far || Y > 1 + far) return;
    luxLamps.push({ x: X, y: Y, r: R, a, c: rgbOf(c) });
  };
  const flame = i => 0.92 + Math.sin(t * 11 + i * 3) * 0.045 + Math.sin(t * 23.7 + i) * 0.035;
  if (gameMode === 'story') allLights().forEach((l, i) => { if (!buried(l)) add(l.x, l.y, l.r, l.c, l.a * (l.f ? flame(i) : 1)); });
  else if (arenaLayers.fg) ARENA_PAINTED.forEach((f, i) => add(f.fire[0] * WORLD_W / arenaLayers.fg.width, (f.fire[1] - 40) * VIRTUAL_H / arenaLayers.fg.height, f.big ? 430 : 300, '255,150,70', 0.8 * flame(i)));
  const bodies = gameMode === 'story' ? [...heroBodies(), ...partyHere(), ...roomEnemies] : bout.on || duel() ? [player, ...partyHere()] : [player, pvp.mode === 'matched' ? pvp.remote : enemy];
  bodies.forEach((ch, i) => {
    const b = ch && ch.buffs; if (!b || ch.exploded || b.invisible > 0) return; const s = ch.rig && ch.rig.segs && ch.rig.segs[ch.rig.segs.length - 1];
    for (const k in LUX.blades) if (b[k] > 0) { const L = LUX.blades[k], x = s ? (s.tx + s.bx) / 2 : ch.x + ch.facing * 40, y = s ? (s.ty + s.by) / 2 : ch.y - 100; add(ch.x + (x - ch.x) * (ch.renderScale || 1), ch.y + (y - ch.y) * (ch.renderScale || 1), L.r, L.c, L.a * Math.min(1, b[k]) * (k === 'fire' ? flame(i) : 0.75 + 0.25 * noiseAt((t * 30) | 0, i * 17))); }
  });
  const S = LUX.shotLight, shot = (p, c) => { if (!(p.delay > 0)) add(p.x, p.y, S.r, c, S.a * clamp((p.life ?? 1) * 5, 0, 1)); };
  [...projectiles, ...otherCasts().projectiles, ...ghosts.shots].forEach(p => { if (p.kind === 'arrow' || p.kind === 'spear' || p.kind === 'stalagmite') return; shot(p, LUX.shots[p.kind] || hexRgb(p.color)); });
  acidShots.forEach(p => { if (!p.arrow) shot(p, LUX.shots.acid); });
  liveBoomerangs().forEach(p => add(p.x, p.y, S.r, '255,222,140', S.a));
  if (luxLamps.length > LUX.maxLights) { luxLamps.sort((a, b) => b.a * b.r - a.a * a.r); luxLamps.length = LUX.maxLights; }
  if (gameMode === 'story') heroBodies().slice(0, 4).forEach(c => { const n = luxLamps.length, L = LUX.relief.lantern; add(c.x + c.facing * 40, c.y - 120, L.r, '255,225,190', L.a); if (luxLamps.length > n) luxLamps[n].own = true; });
}

// ---- Contact shadows ---------------------------------------------------------------------------------------------------
// For paintCharacter() in js/lighting.js: how much the shadow under the feet shrinks and fades just now, and the feathered one round it
const PLAIN_CONTACT = { size: 1, fade: 1, wide: 0 };
function contactSoft(ch, air) {
  if (!luxOn('shadow')) return PLAIN_CONTACT; const S = LUX.shadow, up = smoothstep(air / 260), turn = ch.state === 'roll' ? Math.sin(Math.PI * clamp(ch.stateTime / rollTime(ch), 0, 1)) : 0;
  return { size: (1 - S.air[0] * up) * (1 - S.roll[0] * turn), fade: (1 - S.air[1] * up) * (1 - S.roll[1] * turn), wide: S.wide };
}
const softShadow = () => stamp('luxShadow', 128, 128, x => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); [[0, 1], [0.25, 0.82], [0.5, 0.46], [0.75, 0.15], [1, 0]].forEach(([q, a]) => g.addColorStop(q, `rgba(0,0,0,${a})`)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
// Over the floor and the feet of the scenery, under everybody who walks there
function luxPropShadows() {
  if (gameMode !== 'story' || !luxOn('shadow') || !arenaLayers.caveReady) return; const img = softShadow(), R = activeRegion, top = cameraY - 80, low = cameraY + VIRTUAL_H + 80;
  const under = (x, y, w, a = 1) => { if (x + w < cameraX || x - w > cameraX + viewW || y < top || y > low) return; const g = groundUnder(x, y - 30), m = g && Math.abs(g.y - y) < 60 ? g.slope : 0, h = clamp(w * 0.16, 9, 30); ctx.globalAlpha = LUX.shadow.prop * a; ctx.save(); ctx.translate(x, y); ctx.transform(1, m, 0, 1, 0, 0); ctx.drawImage(img, -w * 0.62, -h * 0.55, w * 1.24, h); ctx.restore(); };
  const wide = (pic, h) => pic ? h * pic.width / pic.height : 0;
  ctx.save();
  if (passageDeep < 0.5) {
    (R.props || []).forEach(p => { if (typeof p.bottomY !== 'number') return; const w = wide(caveParts[p.k], p.h); if (w) under(p.seat ? p.seat.x : p.centerX ? p.x : p.x + w / 2, p.bottomY - 2, w * 0.8); });
    if (R.forest) { R.forest.decor.forEach(([k, x, h]) => { const y = forestFloor(x), w = wide(caveParts['f_' + k], h); if (y !== null && w) under(x, y + 2, w * 0.9); }); R.loot.forEach(l => { if (l.chest && !inPassage(l)) under(l.x, l.y + 2, 110); }); }
  } else if (R.passage && R.passage.braziers) R.passage.braziers.forEach(q => { const [x, y] = [q].flat(); under(x, passageFloor(R.passage, x, y) + 6, 74); });
  ctx.restore();
}

// ---- The graphics card's part ---------------------------------------------------------------------------------------------
const LUX_VERT = `#version 300 es
in vec2 p; out vec2 uv; uniform float flip; void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p.x, p.y * flip, 0.0, 1.0); }`;
const LUX_HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D a; uniform vec2 px;
`;
const LUX_FRAG = {
  // Only what is brighter than \`from\`, at a quarter of the size
  bright: `uniform float from;
vec3 f(vec2 d) { vec3 c = texture(a, uv + d * px).rgb; float m = max(c.r, max(c.g, c.b)); return c * smoothstep(from - 0.10, from + 0.14, m); }
void main() { o = vec4((f(vec2(-1, -1)) + f(vec2(1, -1)) + f(vec2(-1, 1)) + f(vec2(1, 1))) * 0.25, 1.0); }`,
  down: `void main() { o = vec4((texture(a, uv + vec2(-1, -1) * px) + texture(a, uv + vec2(1, -1) * px) + texture(a, uv + vec2(-1, 1) * px) + texture(a, uv + px)).rgb * 0.25, 1.0); }`,
  up: `uniform float k; void main() { vec3 c = texture(a, uv).rgb * 4.0;
c += (texture(a, uv + vec2(px.x, 0)) + texture(a, uv - vec2(px.x, 0)) + texture(a, uv + vec2(0, px.y)) + texture(a, uv - vec2(0, px.y))).rgb * 2.0;
c += (texture(a, uv + px) + texture(a, uv - px) + texture(a, uv + vec2(px.x, -px.y)) + texture(a, uv + vec2(-px.x, px.y))).rgb; o = vec4(c / 16.0 * k, 1.0); }`,
  // The light map: every lamp, its bounce, and what the bright pixels throw. Kept at half strength, so that it also fits into 8 bits
  light: `uniform int n; uniform vec4 at[LAMPS]; uniform vec3 tone[LAMPS]; uniform float aspect, bounce, bleed;
void main() { vec2 q = vec2(uv.x * aspect, uv.y); vec3 s = vec3(0);
for (int i = 0; i < n; i++) { float d = length(q - at[i].xy) / at[i].z, c = max(0.0, 1.0 - d * d), w = max(0.0, 1.0 - d / 2.4); s += tone[i] * at[i].w * c * c; s += tone[i] * tone[i] * at[i].w * bounce * w * w; }
vec3 g = texture(a, uv).rgb * 2.0; g += texture(a, uv + vec2(px.x, 0) * 1.5).rgb + texture(a, uv - vec2(px.x, 0) * 1.5).rgb + texture(a, uv + vec2(0, px.y) * 1.5).rgb + texture(a, uv - vec2(0, px.y) * 1.5).rgb;
o = vec4((s + g / 6.0 * bleed) * 0.5, 1.0); }`,
  // Where the light comes from at each spot, all lamps and bright things together: to the right, down, and out of the picture. Its length is how much there is
  aim: `uniform int n; uniform vec4 at[LAMPS]; uniform vec3 tone[LAMPS]; uniform float aspect, high, bleed;
const vec3 Y = vec3(0.299, 0.587, 0.114); float b(vec2 d) { return dot(texture(a, uv + d * px).rgb, Y); }
void main() { vec2 q = vec2(uv.x * aspect, uv.y); vec3 s = vec3(0);
for (int i = 0; i < n; i++) { vec2 d = at[i].xy - q; float r = length(d) / at[i].z, c = max(0.0, 1.0 - r * r), w = max(0.0, 1.0 - r / 2.4); s += normalize(vec3(d, high)) * dot(tone[i], Y) * at[i].w * (c * c + 0.25 * w * w); }
vec2 g = vec2(b(vec2(1.5, 0)) - b(vec2(-1.5, 0)), b(vec2(0, 1.5)) - b(vec2(0, -1.5))); float y = b(vec2(0)); s += vec3(g * 2.0, y) * bleed; o = vec4(s, 1.0); }`,
  show: `uniform sampler2D glow, lit, map, aimed; uniform float relief, depth, cracks, wet, dry; uniform vec2 lx; uniform vec3 ambient, shade; uniform float mood, lights, light, rim, bloom, sharp, contrast, color, vignette, aspect, seed;
const vec3 Y = vec3(0.299, 0.587, 0.114);
float h(vec2 d) { return dot(texture(a, uv + d * px).rgb, Y); }
void main() {
  vec3 c = texture(a, uv).rgb; float y = dot(c, Y), l = h(vec2(-1.4, 0)), r = h(vec2(1.4, 0)), u = h(vec2(0, -1.4)), d = h(vec2(0, 1.4));
  c *= 1.0 + clamp((y - (l + r + u + d) * 0.25) * sharp * 3.0, -0.18, 0.18);
  vec3 dim = mix(vec3(1), ambient, mood * (0.35 + 0.65 * smoothstep(0.02, 0.35, y)));
  vec4 m = texture(map, uv) * relief; float kind = m.a > 0.02 ? m.b / m.a * 255.0 : 166.0, away = kind > 78.0 && kind < 158.0 ? 1.0 - clamp((kind - 86.0) / 64.0, 0.0, 1.0) : 0.0; // away: far off in a painted view
  vec3 L = texture(lit, uv).rgb * 2.0 * lights * (1.0 - 0.7 * away * m.a);
  vec2 way = vec2(dot(texture(lit, uv + vec2(lx.x, 0)).rgb - texture(lit, uv - vec2(lx.x, 0)).rgb, Y), dot(texture(lit, uv + vec2(0, lx.y)).rgb - texture(lit, uv - vec2(0, lx.y)).rgb, Y)); way /= length(way) + 0.02;
  float edge = clamp(dot(vec2(l - r, u - d), way) * 2.2, -0.35, 0.8) * smoothstep(0.03, 0.2, y);
  float top = max(c.r, max(c.g, c.b)); c *= dim + L * light * (1.0 + rim * edge) * (1.0 - 0.9 * smoothstep(0.40, 0.95, top)); // what is bright already is not burnt out
  if (m.a > 0.02 && (kind < 78.0 || kind > 158.0)) {
    vec3 p = m.rgb / m.a, A = texture(aimed, uv).xyz; vec2 n = (p.rg * 255.0 - 128.0) / 127.0 * depth; vec3 N = normalize(vec3(n, 1.0)); bool soaked = kind < 78.0; float open = clamp(soaked ? kind / 70.0 : (255.0 - kind) / 89.0, 0.0, 1.0);
    float E = length(A), near = E / (E + 0.22); vec3 l = A / (E + 0.0001); float bend = dot(N, l) - l.z; // against a flat wall
    float k = clamp(1.0 + bend * near * (bend > 0.0 ? 0.95 : 1.5), 0.30, 1.8) * mix(1.0, open, cracks); k = mix(k, max(k, 1.0), smoothstep(0.24, 0.46, top)); // what is bright is never dimmed (crystals in a cliff), and what is lit already is not burnt out
    k = mix(max(k, 1.0), k, smoothstep(0.06, 0.17, top)); // what has sunk into the dark stays smooth: only haze is to be seen there
    c *= mix(1.0, 1.0 + (k - 1.0) * (k > 1.0 ? 1.0 - 0.7 * smoothstep(0.30, 0.75, top) : 1.0), m.a * relief);
    float shine = pow(max(dot(N, normalize(l + vec3(0.0, 0.0, 1.0))), 0.0), soaked ? 42.0 : 12.0) * (soaked ? wet : dry); c += (L * light + c * 0.5) * shine * near * open * m.a * relief * (1.0 - 0.9 * smoothstep(0.30, 0.60, top)); }
  c += shade * mood * smoothstep(0.0, 0.07, y) * pow(1.0 - min(y, 1.0), 3.0);
  vec3 g = texture(glow, uv).rgb * bloom; c = 1.0 - (1.0 - min(c, 1.0)) * (1.0 - min(g, 1.0));
  y = dot(c, Y); c = mix(vec3(y), c, color); c = mix(c, c * c * (3.0 - 2.0 * c), contrast);
  vec2 v = (uv - 0.5) * vec2(min(aspect, 1.9) / 1.9, 1.0) * 1.25; c *= 1.0 - vignette * smoothstep(0.30, 0.95, length(v));
  o = vec4(c + (fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0); // a grain nobody sees, against bands in the dark
}`
};
const luxGl = { ready: false, failed: false, gl: null, cv: null, prog: {}, maps: [], scene: null, lit: null, aim: null, map: null, w: 0, h: 0 };
function luxStart() {
  const G = luxGl; if (G.ready || G.failed) return G.ready;
  try {
    if (!G.cv) {
      G.cv = makeCanvas(1, 1); G.cv.id = 'lux'; G.cv.setAttribute('aria-hidden', 'true'); G.cv.style.display = 'none'; canvas.after(G.cv);
      G.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); G.ready = false; G.failed = true; luxHide(); syncLux(); });
      G.cv.addEventListener('webglcontextrestored', () => { Object.assign(G, { failed: false, prog: {}, maps: [], scene: null, lit: null, aim: null, map: null, w: 0, h: 0 }); luxStart(); syncLux(); });
      G.gl = G.cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true }); // no graphics card: leave the picture as it is
    }
    const gl = G.gl; if (!gl) throw new Error('no WebGL 2');
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
    for (const k in LUX_FRAG) {
      const p = gl.createProgram(); gl.attachShader(p, make(gl.VERTEX_SHADER, LUX_VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, LUX_HEAD + LUX_FRAG[k].replace(/LAMPS/g, LAMP_ROOM))); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link'); const at = {};
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); at[n] = gl.getUniformLocation(p, n); } G.prog[k] = { p, at };
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    G.fine = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.disable(gl.DITHER); G.ready = true;
  } catch (err) { G.failed = true; console.info('Lighting effects are off:', err.message); }
  return G.ready;
}
function luxTexture(w, h, fine) {
  const gl = luxGl.gl, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, fine ? gl.RGBA16F : gl.RGBA8, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w, h };
}
function luxSize(w, h) {
  const G = luxGl, gl = G.gl; if (G.w === w && G.h === h) return; [G.scene, G.lit, G.aim, G.map, ...G.maps].forEach(m => { if (m) { gl.deleteTexture(m.tex); gl.deleteFramebuffer(m.fb); } });
  G.w = G.cv.width = w; G.h = G.cv.height = h; const part = d => [Math.max(1, Math.ceil(w / d)), Math.max(1, Math.ceil(h / d))];
  G.scene = luxTexture(w, h, false); G.maps = [4, 8, 16, 32, 64].map(d => luxTexture(...part(d), G.fine)); G.lit = luxTexture(...part(8), G.fine); G.aim = G.map = null;
}
const luxHide = () => { const cv = luxGl.cv; if (cv && cv.style.display !== 'none') cv.style.display = 'none'; };
const luxPos = new Float32Array(LAMP_ROOM * 4), luxTone = new Float32Array(LAMP_ROOM * 3);
// The last thing in a frame
function luxFrame(now) {
  if (!luxWanted() || luxPace.resting || !luxStart()) { luxHide(); return; }
  const G = luxGl, gl = G.gl, m = glideMood(now), crisp = luxOn('crisp'), lights = luxOn('lights'), bloom = luxOn('bloom'), shaped = luxOn('relief') && G.fine && canvas.relief && !relief.asked, glowing = bloom || lights || shaped, aspect = canvas.width / canvas.height, lit = 1 - roomFadeAlpha;
  luxSize(canvas.width, canvas.height);
  let P; const use = k => { P = G.prog[k]; gl.useProgram(P.p); gl.uniform1f(P.at.flip, 1); if (P.at.a) gl.uniform1i(P.at.a, 0); }, f = (k, v) => gl.uniform1f(P.at[k], v), v3 = (k, v) => gl.uniform3f(P.at[k], v[0], v[1], v[2]);
  const from = (t, unit = 0) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); }, into = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : G.w, t ? t.h : G.h); }, step = t => gl.uniform2f(P.at.px, 1 / t.w, 1 / t.h), paint = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  from(G.scene); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas); gl.disable(gl.BLEND);
  if (glowing) {
    use('bright'); step(G.scene); f('from', m.from); into(G.maps[0]); paint();
    use('down'); for (let i = 1; i < G.maps.length; i++) { from(G.maps[i - 1]); step(G.maps[i - 1]); into(G.maps[i]); paint(); }
  }
  if (shaped) { // the stones' own shapes, and where their light comes from
    const S = canvas.relief, R = LUX.relief; if (!G.map || G.map.w !== S.width || G.map.h !== S.height) { if (G.map) { gl.deleteTexture(G.map.tex); gl.deleteFramebuffer(G.map.fb); } G.map = luxTexture(S.width, S.height, false); } if (!G.aim) G.aim = luxTexture(G.lit.w, G.lit.h, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); from(G.map); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, S); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    luxLamps.forEach((q, i) => { luxPos.set([q.x, q.y, q.r, q.a * lit], i * 4); luxTone.set(q.c, i * 3); });
    use('aim'); from(G.maps[3]); step(G.maps[3]); gl.uniform1i(P.at.n, luxLamps.length); gl.uniform4fv(P.at.at, luxPos); gl.uniform3fv(P.at.tone, luxTone); f('aspect', aspect); f('high', R.high); f('bleed', m.bleed * 0.8); into(G.aim); paint();
  }
  if (lights) {
    luxLamps.forEach((q, i) => { luxPos.set([q.x, q.y, q.r, q.own ? 0 : q.a * lit], i * 4); luxTone.set(q.c, i * 3); });
    use('light'); from(G.maps[4]); step(G.maps[4]); gl.uniform1i(P.at.n, luxLamps.length); gl.uniform4fv(P.at.at, luxPos); gl.uniform3fv(P.at.tone, luxTone); f('aspect', aspect); f('bounce', m.bounce); f('bleed', m.bleed); into(G.lit); paint();
  }
  if (bloom) { use('up'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); f('k', 0.8); for (let i = G.maps.length - 1; i > 0; i--) { from(G.maps[i]); step(G.maps[i]); into(G.maps[i - 1]); paint(); } gl.disable(gl.BLEND); }
  use('show'); gl.uniform1f(P.at.flip, -1); from(G.scene); from(G.maps[0], 1); from(G.lit, 2); gl.uniform1i(P.at.glow, 1); gl.uniform1i(P.at.lit, 2); gl.uniform1i(P.at.map, 3); gl.uniform1i(P.at.aimed, 4); if (shaped) { from(G.map, 3); from(G.aim, 4); } f('relief', shaped ? 1 : 0); for (const k of ['depth', 'cracks', 'wet', 'dry']) f(k, LUX.relief[k]); step(G.scene); gl.uniform2f(P.at.lx, 1.5 / G.lit.w, 1.5 / G.lit.h);
  f('mood', luxOn('mood') ? 1 : 0); v3('ambient', m.ambient); v3('shade', m.shade); f('lights', lights ? 1 : 0); f('light', m.light); f('rim', m.rim); f('bloom', bloom ? m.bloom : 0); f('aspect', aspect); f('seed', motionFrame % 61);
  f('sharp', crisp ? m.sharp : 0); f('contrast', crisp ? m.contrast : 0); f('color', crisp ? m.color : 1); f('vignette', crisp ? m.vignette : 0); into(null); paint(); gl.activeTexture(gl.TEXTURE0);
  if (G.cv.style.display !== 'block') G.cv.style.display = 'block';
}

// ---- Options > Graphics --------------------------------------------------------------------------------------------------
const luxGrid = document.getElementById('luxGrid'), luxNote = document.getElementById('luxNote'), luxPicks = ['auto', ...Object.keys(LUX.moods)], luxButtons = {}, capital = s => s[0].toUpperCase() + s.slice(1);
function luxButton(press) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.addEventListener('click', () => { const was = luxPace.resting; press(); luxAfresh(); luxPace.held = was; /* asked for, slow or not */ try { localStorage.setItem(LUX_KEY, JSON.stringify(luxSet)); } catch (_) {} syncLux(); }); luxGrid.append(b); return b; }
for (const k in LUX_SWITCHES) luxButtons[k] = luxButton(() => { luxSet[k] = !luxSet[k]; });
luxButtons.pick = luxButton(() => { luxSet.pick = luxPicks[(luxPicks.indexOf(luxSet.pick) + 1) % luxPicks.length]; });
function syncLux() {
  syncRelief(luxOn('relief') && !luxGl.failed && !luxPace.resting); // js/relief.js
  for (const k in LUX_SWITCHES) { const b = luxButtons[k]; b.textContent = `${LUX_SWITCHES[k]}: ${luxSet[k] ? 'ON' : 'OFF'}`; b.classList.toggle('active', luxSet[k]); b.setAttribute('aria-pressed', luxSet[k]); b.disabled = k !== 'all' && !luxSet.all; }
  luxButtons.pick.textContent = `Mood: ${luxSet.pick === 'auto' ? 'Auto (by area)' : capital(luxSet.pick)}`; luxButtons.pick.disabled = !luxSet.all || !(luxSet.mood || luxSet.lights || luxSet.bloom || luxSet.crisp);
  luxNote.textContent = luxGl.failed ? 'This browser has no WebGL 2 graphics, so only the contact shadows work here.' : luxPace.resting ? 'Resting: this computer was getting slow. Press any button here to bring the effects back.' : document.body.classList.contains('mobile-mode') ? 'Off on phones unless you switch it on. It costs battery and speed.' : 'Press F8 while playing to fine-tune the area you are in.';
}
syncLux();

// ---- F8: sliders for the place you are standing in ------------------------------------------------------------------------
const LUX_SLIDERS = [['ambient', 0, 'Ambient red', 1.5], ['ambient', 1, 'Ambient green', 1.5], ['ambient', 2, 'Ambient blue', 1.5], ['shade', 0, 'Shadow red', 0.06], ['shade', 1, 'Shadow green', 0.06], ['shade', 2, 'Shadow blue', 0.06],
  ['light', null, 'Lights', 1.5], ['bounce', null, 'Bounce', 1], ['bleed', null, 'Spell light', 2], ['bloom', null, 'Bloom', 1.5], ['from', null, 'Bloom from', 1], ['rim', null, 'Rim light', 3], ['sharp', null, 'Sharpness', 1], ['contrast', null, 'Contrast', 1], ['color', null, 'Color', 2], ['vignette', null, 'Vignette', 1]];
const luxDesk = { el: null, place: '', text: null, rows: [] };
function buildLuxDesk() {
  const D = luxDesk, el = D.el = document.createElement('div'); el.className = 'lux-desk'; el.id = 'luxDesk'; D.title = document.createElement('strong'); el.append(D.title);
  D.rows = LUX_SLIDERS.map(([k, i, name, max]) => {
    const row = document.createElement('label'), bar = document.createElement('input'), say = document.createElement('output'); Object.assign(bar, { type: 'range', min: 0, max, step: max / 200 }); row.append(name, bar, say); el.append(row);
    bar.addEventListener('input', () => { const b = LUX.biomes[D.place] || (LUX.biomes[D.place] = { mood: LUX.otherwise }), v = Number(Number(bar.value).toFixed(4)); if (i === null) b[k] = v; else { b[k] = [...luxMood(D.place)[k]]; b[k][i] = v; } say.textContent = v; });
    bar.addEventListener('change', () => bar.blur()); return { k, i, bar, say }; // or the next key would move the slider instead of the player
  });
  const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn'; copy.textContent = 'Copy'; D.out = document.createElement('textarea'); D.out.readOnly = true; D.out.rows = 3; D.out.className = 'hidden';
  copy.addEventListener('click', () => { const s = `'${D.place}': ${JSON.stringify(LUX.biomes[D.place] || { mood: LUX.otherwise })},`; D.out.value = s; D.out.classList.remove('hidden'); navigator.clipboard?.writeText(s).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1200); }, () => {}); copy.blur(); });
  el.append(copy, D.out); document.body.append(el);
}
function fillLuxDesk() {
  const D = luxDesk; if (!D.el || D.el.classList.contains('hidden')) return; const place = luxPlace(); if (place === D.place) return; D.place = place; const m = luxMood(place); D.title.textContent = `${place} (${(LUX.biomes[place] || {}).mood || LUX.otherwise})`; D.out.classList.add('hidden');
  D.rows.forEach(r => { const v = r.i === null ? m[r.k] : m[r.k][r.i]; r.bar.value = v; r.say.textContent = v; });
}
window.addEventListener('keydown', e => {
  if (e.code !== 'F8' || e.repeat || mobileGfx || viewer.on) return; e.preventDefault(); if (!luxDesk.el) buildLuxDesk(); else luxDesk.el.classList.toggle('hidden');
  if (luxSet.pick !== 'auto') { luxSet.pick = 'auto'; syncLux(); } luxDesk.place = ''; fillLuxDesk(); // the sliders belong to the area, not to a mood chosen by hand
});

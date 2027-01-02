'use strict';

// INPUT: gamepads, and who plays with what.
// A gamepad presses the same `keys` and calls the same pressKey() (js/main.js) as the keyboard, so every rule about moves lives in one place.
// The first key or button pressed decides player 1's device (user's rule). Player 2 gets a controller if one is free, else the keyboard.
// Alone, on Auto, keyboard and controller both work and the prompts follow the one used last.
const CONTROLS_KEY = 'ashen_duel_controls', DEVICE_CHOICES = ['auto', 'keys', 'pad1', 'pad2'];
const input = { want: ['auto', 'auto'], first: null, last: 'keys', pads: new Map(), devices: ['keys', null] };
try { const l = JSON.parse(localStorage.getItem(CONTROLS_KEY)); if (Array.isArray(l)) input.want = [0, 1].map(i => (DEVICE_CHOICES.includes(l[i]) ? l[i] : 'auto')); } catch (_) {}

function readPads() { try { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(p => p && p.connected); } catch (_) { return []; } }
const padId = p => 'pad:' + p.index;
// 'keys' (keyboard and mouse, or touch), 'pad:<index>' or null, for each player
function resolveDevices(pads) {
  const ids = pads.map(padId), out = [null, null], n = couch.on ? 2 : 1, there = d => d === 'keys' || ids.includes(d);
  for (let i = 0; i < n; i++) if (input.want[i] !== 'auto') out[i] = input.want[i] === 'keys' ? 'keys' : ids[input.want[i] === 'pad1' ? 0 : 1] || null;
  for (let i = 0; i < n; i++) if (!out[i]) out[i] = (i ? [...ids, 'keys'] : [input.first, 'keys', ...ids]).find(d => d && there(d) && d !== out[1 - i]) || null; // also when the chosen controller is not there
  return out;
}
const deviceOf = i => input.devices[i];
const soloAuto = () => !couch.on && input.want[0] === 'auto';
const ownerOf = dev => (soloAuto() ? 0 : input.devices.indexOf(dev)); // -1: nobody plays with it
const keysOwner = () => ownerOf('keys');
function noteDevice(dev) {
  if (!input.first) input.first = dev; const kind = dev === 'keys' ? 'keys' : 'pad';
  if (input.last !== kind) { input.last = kind; syncPadMode(); }
}
const usesPad = (i = couch.cur) => (soloAuto() ? input.last === 'pad' : String(deviceOf(i)).startsWith('pad'));
const PAD_CAPS = { KeyG: 'Y', KeyX: 'R3', KeyR: 'A', KeyC: 'R3', KeyI: 'Select' };
const cap = code => `[${usesPad() ? PAD_CAPS[code] : code.slice(3)}]`;
// Runs f for whoever has the keyboard, mouse and touch controls
function asKeys(f, always = false) { const i = keysOwner(); if (i >= 0) asHero(i, f); else if (always) f(); }

// ---- What the buttons do (standard layout: Xbox names, PlayStation in the same places) ---------------------------
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD_TAPS = { [PAD.A]: 'Space', [PAD.B]: 'ControlLeft', [PAD.X]: 'KeyE', [PAD.RB]: 'KeyJ', [PAD.RT]: 'KeyK', [PAD.LT]: 'KeyR', [PAD.R3]: 'KeyX' };
const newPad = () => ({ down: [], held: {}, sprint: false, dir: '', next: 0 });
const forgetPads = () => input.pads.forEach(s => { s.held = {}; s.sprint = false; });
function padHold(s, code, on) { if (Boolean(s.held[code]) === on) return; s.held[code] = on; keys[code] = on; } // only changes, so it never fights the keyboard

function playPad(p, s, hit, ax, ay) {
  if (player.state === 'death') { if (hit(PAD.A) || hit(PAD.START)) pressKey('KeyR'); return; }
  const steep = Math.abs(ay) > Math.abs(ax) && Math.abs(ay) > 0.5, side = steep ? 0.5 : 0.28;
  padHold(s, 'KeyA', ax < -side); padHold(s, 'KeyD', ax > side); padHold(s, 'KeyW', steep && ay < 0); padHold(s, 'KeyS', steep && ay > 0);
  if (hit(PAD.L3)) s.sprint = !s.sprint; if (!(s.held.KeyA || s.held.KeyD) || player.exhausted) s.sprint = false; // one click, and you run until you let go of the stick
  padHold(s, 'ShiftLeft', s.sprint); padHold(s, 'KeyF', Boolean(s.down[PAD.LB]));
  padHold(s, 'KeyJ', Boolean(s.down[PAD.RB])); padHold(s, 'KeyK', Boolean(s.down[PAD.RT])); if (!s.down[PAD.A]) padHold(s, 'Space', false); // held: some weapons charge (js/weapons.js)
  if (hit(PAD.SELECT)) { openBag(couch.cur); return; }
  if (hit(PAD.START)) { setLead(couch.cur); setOptionsOpen(true); return; }
  if (hit(PAD.Y)) { if (lookAround()) { pressKey('KeyG'); return; } pressKey('KeyQ'); s.held.KeyQ = true; } // use what is in reach, else the weapon's skill, which some hold
  if (!s.down[PAD.Y]) padHold(s, 'KeyQ', false);
  for (const b in PAD_TAPS) if (hit(Number(b)) && gameFlowMode === 'gameplay') { const code = PAD_TAPS[b] === 'KeyX' && !canOpenPartyMenu() ? 'KeyC' : PAD_TAPS[b]; pressKey(code); if (code === 'Space') s.held.Space = true; else if (code !== 'KeyJ' && code !== 'KeyK') keys[code] = false; } // R3 swaps weapons, except where it opens the multiplayer menu
}
function pollPads(now) {
  const pads = readPads(), seen = new Set();
  pads.forEach(p => {
    seen.add(p.index); let s = input.pads.get(p.index); if (!s) { input.pads.set(p.index, s = newPad()); s.down = p.buttons.map(b => b.pressed); s.fresh = true; }
    const was = s.fresh ? [] : s.down; s.fresh = false; s.down = p.buttons.map(b => b.pressed || b.value > 0.4); const hit = b => s.down[b] && !was[b];
    s.hit = hit; s.any = s.down.some((d, b) => d && !was[b]); if (s.any) { noteDevice(padId(p)); AUDIO.unlock(); }
    s.ax = clamp((p.axes[0] || 0) + (s.down[PAD.RIGHT] ? 1 : 0) - (s.down[PAD.LEFT] ? 1 : 0), -1, 1); s.ay = clamp((p.axes[1] || 0) + (s.down[PAD.DOWN] ? 1 : 0) - (s.down[PAD.UP] ? 1 : 0), -1, 1);
  });
  input.pads.forEach((s, i) => { if (!seen.has(i)) { input.pads.delete(i); padLost('pad:' + i); } });
  const before = input.devices; input.devices = resolveDevices(pads);
  if (before.join() !== input.devices.join()) { clearHeldKeys(); syncPadMode(); syncControlsUi(); }
  pads.forEach(p => {
    const s = input.pads.get(p.index), mode = syncGameFlow();
    if (mode === 'menu') padInMenu(s, now);
    else if (mode !== 'gameplay') padInScene(s, now);
    else { const who = ownerOf(padId(p)); if (who >= 0 && !inspectAnim) asHero(who, () => playPad(p, s, s.hit, s.ax, s.ay)); }
  });
}
function padLost(id) {
  if (!input.devices.includes(id)) return; const who = input.devices.indexOf(id) + 1; if (input.first === id) input.first = null;
  if (syncGameFlow() === 'gameplay') setOptionsOpen(true); showWorldToast(couch.on ? `PLAYER ${who}: CONTROLLER DISCONNECTED` : 'CONTROLLER DISCONNECTED', 3600);
}
window.addEventListener('gamepadconnected', () => syncControlsUi());

// One step per push of the stick or D-pad, repeating while held
function padStep(s, now) {
  const dir = Math.max(Math.abs(s.ax), Math.abs(s.ay)) < 0.55 ? '' : Math.abs(s.ax) > Math.abs(s.ay) ? (s.ax > 0 ? 'right' : 'left') : s.ay > 0 ? 'down' : 'up';
  if (dir !== s.dir) { s.dir = dir; s.next = now + 380; return dir; } if (dir && now > s.next) { s.next = now + 130; return dir; } return '';
}
function padInScene(s, now) {
  const say = code => handleNarrativeKey({ code, repeat: false, preventDefault() {} }), step = padStep(s, now);
  if (step === 'up') say('ArrowUp'); else if (step === 'down') say('ArrowDown');
  if (s.hit(PAD.A)) say('Space'); else if (s.hit(PAD.START) || s.hit(PAD.B)) say('Escape');
}

// ---- Menus with a controller --------------------------------------------------------------------------------------
const PAD_MENUS = [['frameViewer', 'btnFvClose'], ['charCreateModal', 'btnCancelCreate'], ['couchPickModal', 'btnCouchPickClose'], ['optionsModal', 'btnCloseOptions'], ['brawlModal', 'btnBrawlHide'], ['invModal', 'btnCloseInv'], ['partyModal', 'btnPartyClose'], ['levelModal', 'btnLevelClose'], ['saveSelectModal', 'btnCloseSaves'], ['mainMenu', '']]; // the topmost first
let padSpot = null; // { menu, el, n }
const menuItems = root => [...root.querySelectorAll('button, input:not([type=file]):not([type=range])')].filter(e => !e.disabled && e.offsetParent !== null);
function markSpot(menu, el, items) {
  document.querySelectorAll('.pad-focus').forEach(e => e.classList.remove('pad-focus')); padSpot = el ? { menu, el, n: items.indexOf(el) } : null; if (!el) return;
  el.classList.add('pad-focus'); if (el.type !== 'text') el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function padInMenu(s, now) {
  const step = padStep(s, now), open = PAD_MENUS.find(([id]) => !document.getElementById(id).classList.contains('hidden')); if (!open || (!s.any && !step)) return;
  const root = document.getElementById(open[0]), items = menuItems(root); if (!items.length) return;
  const known = padSpot && padSpot.menu === open[0], cur = known && items.includes(padSpot.el) ? padSpot.el : known ? items[Math.min(padSpot.n, items.length - 1)] : null; // lists are rebuilt when something is chosen: stay in the same place
  if (s.hit(PAD.B) || s.hit(PAD.START) || (open[0] === 'invModal' && s.hit(PAD.SELECT))) { if (open[1] && !document.getElementById(open[1]).classList.contains('hidden')) { markSpot('', null); document.getElementById(open[1]).click(); } return; }
  if (!cur) { markSpot(open[0], ['.primary', '.options-tab.active, .inv-tab.active, .head-option.selected', '.pvp-find'].map(q => items.find(e => e.matches(q))).find(Boolean) || items[0], items); return; }
  if (step) {
    const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, flat = step === 'left' || step === 'right', sign = step === 'right' || step === 'down' ? 1 : -1;
    let best = null, least = 1e9;
    items.forEach(e => {
      if (e === cur) return; const q = e.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy, on = (flat ? dx : dy) * sign, off = Math.abs(flat ? dy : dx);
      if (on < 4 || (flat && off > on * 1.5)) return; const cost = on + off * (flat ? 3 : 1.2); if (cost < least) { least = cost; best = e; }
    });
    markSpot(open[0], best || cur, items); return;
  }
  if (s.hit(PAD.A)) { const n = items.indexOf(cur); cur.click(); if (!root.classList.contains('hidden')) { const again = menuItems(root); markSpot(open[0], again.includes(cur) ? cur : again[Math.min(n, again.length - 1)], again); } else markSpot('', null); }
  else if (cur !== padSpot.el) markSpot(open[0], cur, items);
}

// ---- The Controls page in the options ----------------------------------------------------------------------------
function chooseDevice(i, want) {
  input.want[i] = want; if (want !== 'auto' && input.want[1 - i] === want) input.want[1 - i] = 'auto'; // two players never share one
  try { localStorage.setItem(CONTROLS_KEY, JSON.stringify(input.want)); } catch (_) {}
  clearHeldKeys(); input.devices = resolveDevices(readPads()); syncPadMode(); syncControlsUi();
}
function syncPadMode() { document.body.classList.toggle('pad-mode', usesPad(0)); document.getElementById('deathHint').textContent = usesPad() ? 'Press [A] to Respawn' : 'Press [R] or Tap Respawn'; }
function deviceName(d, pads) { if (d === 'keys') return document.body.classList.contains('mobile-mode') ? 'touch or keyboard' : 'keyboard and mouse'; const n = pads.findIndex(p => padId(p) === d); return n < 0 ? 'nothing yet: press any button on a controller' : `controller ${n + 1}`; }
function syncControlsUi() {
  const pads = readPads();
  [0, 1].forEach(i => {
    document.querySelectorAll(`#devices${i + 1} .btn`).forEach(b => { const on = b.dataset.want === input.want[i]; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    document.getElementById(`deviceNote${i + 1}`).textContent = i && !couch.on ? 'Used once player 2 is added.' : soloAuto() ? 'The first key or button you press decides. Alone, both work.' : `Playing with ${deviceName(deviceOf(i), pads)}.`;
  });
  document.getElementById('padCount').textContent = pads.length ? `${pads.length} controller${pads.length > 1 ? 's' : ''} connected.` : 'No controller found. Connect one and press any button on it.';
}
[0, 1].forEach(i => document.getElementById(`devices${i + 1}`).addEventListener('click', e => { const b = e.target.closest('[data-want]'); if (b) chooseDevice(i, b.dataset.want); }));

'use strict';

// NET-AREAS: what matchmaking and invasions know about the map (user's rules, Jan 2027), and the Browse Rooms list. The rest is in js/net-world.js.
//   AREAS   three of them: the forest, the Undead Caves, the Bleeding Dark. A stretch that a region holds for its neighbour (a zone's `of`) belongs to the neighbour.
//           Each character keeps the areas he has been in (save field `areas`; the shrines he has used count too, for saves from before).
//   LOCK    while invaders are in a world, nobody in it leaves the area the invasion began in, until they are dead or gone.
//   ARRIVAL an invader comes in at the next shrine ahead of the host in that area, else at the last one the host was at.
//   BROWSE  asks every sign who holds it. Over our own server only.
const AREAS = { forest: { name: 'The Emberwood', rank: 0 }, caves: { name: 'Undead Caves', rank: 1 }, dark: { name: 'The Bleeding Dark', rank: 2 } };
const AREA_OF = { hub: 'forest', undead_caves: 'caves', violet_grave: 'dark', crimson_hollow: 'dark', 'Undead Caves': 'caves', 'The Bleeding Dark': 'dark' }; // region id, or a zone's `of`. A new region needs a line here
const zoneAt = (r, x, y, deep) => r.zones.find(z => Boolean(z.deep) === deep && x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
const areaAt = (r, x, y, deep) => { const z = zoneAt(r, x, y, deep); return z ? AREA_OF[z.of || r.id] || null : null; }; // null: between zones, no telling
const areaHere = () => areaAt(activeRegion, player.x, player.y, inPassage()) || party.areaWas || AREA_OF[activeRegion.id] || 'forest';
const placeHere = () => (zoneAt(activeRegion, player.x, player.y, inPassage()) || {}).name || AREAS[areaHere()].name;

// How far along the user's route a spot is: the one who is further travels to the other
function alongAt(r, x, area) {
  if (area === 'forest') return x;
  if (area === 'caves') return r.id === 'hub' ? x - TUNNEL_COPY.dx : x;
  if (r.id === 'violet_grave') return 5000 - x; // the Bleeding Dark leads left all the way
  return r.id === 'crimson_hollow' ? 10000 + 27700 - x : 40000 + 17620 - x;
}
const progressHere = () => Math.round(AREAS[areaHere()].rank * 100000 + alongAt(activeRegion, player.x, areaHere()));

// ---- Where you have been ------------------------------------------------------------------------------------------
const visitedAreas = new Set();
function areaOfAltar(id) {
  for (const r of Object.values(REGIONS)) { const b = r.bonfires.find(q => q.id === id); if (b) return areaAt(r, b.x, b.y, false) || AREA_OF[r.id]; }
  return null;
}
const myAreas = () => [...new Set([...visitedAreas, ...[...litAltars].map(areaOfAltar), areaHere()].filter(a => AREAS[a]))];
function restoreAreas(save) { visitedAreas.clear(); (Array.isArray(save.areas) ? save.areas : []).forEach(a => { if (AREAS[a]) visitedAreas.add(a); }); party.areaWas = null; }
function noteArea() { // every frame of exploring
  if (couch.on && couch.cur) return;
  const a = areaAt(activeRegion, player.x, player.y, inPassage()); if (!a) return; party.areaWas = a;
  if (!visitedAreas.has(a) && !invading()) { visitedAreas.add(a); saveCurrentProgress(); }
}

// ---- The invader's arrival ----------------------------------------------------------------------------------------
function invaderSpot() { // in the host's game. null: this place has no shrine to come in by
  const area = areaHere(), here = alongAt(activeRegion, player.x, area);
  const open = activeRegion.bonfires.filter(b => (areaAt(activeRegion, b.x, b.y, false) || AREA_OF[activeRegion.id]) === area && !(activeRegion.tunnel && introEscaped && b.x < CAVE_LEN))
    .map(b => ({ b, at: alongAt(activeRegion, b.x, area) })).sort((p, q) => p.at - q.at);
  const ahead = open.find(s => s.at > here + 300); if (ahead) return ahead.b;
  const last = checkpointRoom === activeRegion.roomId && open.find(s => Math.hypot(s.b.x - checkpointX, s.b.y - checkpointY) < 200); if (last) return last.b;
  return open.length ? open[open.length - 1].b : null;
}

// ---- The area lock ------------------------------------------------------------------------------------------------
const LOCK_TEXT = 'THE WAY IS SHUT WHILE INVADERS REMAIN';
function syncLock() { // the host decides; guests hear it in the world packets
  if (visiting()) return;
  const foes = hosting() && [...party.links.values()].some(l => l.role === 'foe' && !l.leaving && l.fig.hp > 0);
  if (!foes) party.lock = null; else if (!party.lock) party.lock = areaHere();
}
function holdInArea() { // after everything that moves the player
  syncLock();
  if (!party.lock) { party.lockSafe = null; return; }
  if (scene || player.puppet || player.state === 'death' || party.watch) return;
  const a = areaAt(activeRegion, player.x, player.y, inPassage()), safe = party.lockSafe;
  if (!a || a === party.lock) { if (a) party.lockSafe = { room: activeRegion.roomId, x: player.x, y: player.y }; return; }
  if (!safe || safe.room !== activeRegion.roomId) return; // never was inside: nothing to hold him to
  player.x = safe.x; player.vx = 0;
  if (areaAt(activeRegion, player.x, player.y, inPassage()) !== party.lock) { player.y = safe.y; player.vy = 0; }
  if (!(performance.now() < party.lockSaid)) { party.lockSaid = performance.now() + 2500; showWorldToast(LOCK_TEXT, 2000); }
}
function drawAreaLock() { // a red mist where the area ends. In world coordinates
  if (!party.lock || scene || !party.lockSafe) return;
  const deep = inPassage(), t = performance.now() / 1000;
  for (const side of [-1, 1]) {
    let x = null; for (let d = 20; d < 1400; d += 20) { const a = areaAt(activeRegion, player.x + side * d, player.y, deep); if (a && a !== party.lock) { x = player.x + side * d - side * 10; break; } }
    if (x === null) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const w = 46 + i * 34, ox = x + Math.sin(t * (0.9 + i * 0.35) + i * 2) * 12, g = ctx.createLinearGradient(ox - w, 0, ox + w, 0);
      g.addColorStop(0, 'rgba(150,20,14,0)'); g.addColorStop(0.5, `rgba(190,34,22,${0.34 - i * 0.08})`); g.addColorStop(1, 'rgba(150,20,14,0)');
      const top = player.y - 420, f = ctx.createLinearGradient(0, top, 0, player.y + 30); f.addColorStop(0, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(ox - w, top + 140, w * 2, 310); ctx.globalAlpha = 0.5; ctx.fillRect(ox - w * 0.7, top + 40, w * 1.4, 100); ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

// ---- Browse Rooms -------------------------------------------------------------------------------------------------
const partyBrowseEl = document.getElementById('partyBrowse'), partyListEl = document.getElementById('partyList'), partyListNote = document.getElementById('partyListNote'), partyMainEl = document.getElementById('partyMain');
let browseGen = 0, browseRows = [];
const browsing = () => !partyBrowseEl.classList.contains('hidden');
function showBrowse(on) {
  browseGen++; partyBrowseEl.classList.toggle('hidden', !on); partyMainEl.classList.toggle('hidden', on);
  if (on) { browseRows = []; renderBrowse('Looking...'); refreshBrowse(); }
}
async function refreshBrowse() {
  const gen = ++browseGen, alive = () => gen === browseGen && browsing();
  if (!await onlineReach(true)) { if (alive()) renderBrowse('Browse Rooms needs the server, and it cannot be found. Join Nearby, Join Anywhere and Invade still work.'); return; }
  const peer = await raisePeer(null, alive, 'online'); if (!alive() || peer.error) { endPeer(peer); if (alive()) renderBrowse('Cannot reach the server. Press Refresh.'); return; }
  const r = await askSigns(peer, [...coopSigns(''), ...hauntSigns()], 'list', myCard('list')); endPeer(peer); if (!alive()) return;
  const mine = new Set(myAreas()), worlds = new Map();
  r.yes.forEach(({ id, m }) => {
    const i = m.info; if (!i || typeof i !== 'object' || i.u === party.uid || !mine.has(i.area)) return; // places you have not been are not shown (user's rule)
    const w = worlds.get(i.u) || { u: i.u, area: i.area, place: String(i.place || '').slice(0, 40), players: clamp(i.players | 0, 1, 4), join: '', invade: '' };
    if (id.startsWith(`${WORLD_NET.name}_P_`)) { if (i.coop) w.join = id; } else if (i.invade) w.invade = id;
    worlds.set(i.u, w);
  });
  browseRows = [...worlds.values()].filter(w => w.join || w.invade).sort((a, b) => AREAS[a.area].rank - AREAS[b.area].rank);
  renderBrowse(browseRows.length ? '' : 'Nobody to show right now. Only players in areas you have been to appear here.');
}
function renderBrowse(note) {
  partyListNote.textContent = note; partyListNote.classList.toggle('hidden', !note);
  const blocked = visiting() || couch.on || (hosting() && countRole('friend') > 0);
  partyListEl.replaceChildren(...browseRows.map(w => {
    const row = document.createElement('div'), meta = document.createElement('div'), title = document.createElement('div'), text = document.createElement('span'), acts = document.createElement('div');
    row.className = 'save-slot party-row'; meta.className = 'save-slot-meta'; title.className = 'save-slot-title'; acts.className = 'party-actions';
    title.textContent = w.place && w.place !== AREAS[w.area].name ? `${AREAS[w.area].name}: ${w.place}` : AREAS[w.area].name;
    text.textContent = `${[w.join && 'Looking for co-op', w.invade && 'Invasions on'].filter(Boolean).join(' · ')} · ${w.players} ${w.players === 1 ? 'player' : 'players'}`;
    const button = (label, sign, role, cls) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = `btn ${cls}`; b.textContent = label; b.disabled = blocked || hosting();
      b.addEventListener('click', () => { AUDIO.unlock(); showBrowse(false); pickWorld(sign, role); }); acts.append(b);
    };
    if (w.join) button('Join', w.join, 'friend', 'pvp-find'); if (w.invade) button('Invade', w.invade, 'foe', 'pvp-cancel');
    meta.append(title, text); row.append(meta, acts); return row;
  }));
}
document.getElementById('btnPartyBrowse').addEventListener('click', () => { AUDIO.unlock(); showBrowse(true); });
document.getElementById('btnBrowseBack').addEventListener('click', () => showBrowse(false));
document.getElementById('btnBrowseRefresh').addEventListener('click', () => { renderBrowse('Looking...'); refreshBrowse(); });

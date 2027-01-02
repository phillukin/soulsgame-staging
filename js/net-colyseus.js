'use strict';

// NET-COLYSEUS: everything online goes over our own server (server/, Colyseus 0.18). PeerJS is used ONLY when that server cannot be
// found (user's rule): a server that answers but says no (unknown code, full room) never leads to P2P.
//
// THE LINE: one connection to the server's 'switchboard', open as long as the game is (openNetLine()). It tells whether the server is
//   there, the Network Console shows it, and co-op and invasions (js/net-world.js) run over it: OnlinePeer and OnlineWire below behave
//   like a PeerJS Peer and its connections, so that file works the same over both. Lost, it is opened again by itself.
// THE ARENA has a room of its own per match. HOW IT HOOKS IN: a room is dressed up as a PeerJS connection (roomLink()) and handed to adoptLink(). From there everything is
//   net-p2p.js as it always was: same packets, same heartbeat, same fights. Only linkLost() is wrapped, because here a lost line
//   is brought back by the Colyseus SDK, not by dialling a peer.
// WHICH WAY: onlineReach() asks the server. No address, or no answer: the old P2P function runs instead. Whoever still waits for
//   somebody over P2P when the server comes back is moved over to it.
// Each game still judges its own hits, so nothing here is ranked yet.
// SAVES: ONLINE.characters() and the rest read and change the characters kept on the server. Story mode does not use them yet.
const ONLINE_LIVE = ''; // the address of a hosted server, e.g. 'https://duel.example.com'. Empty: the live game is P2P only
// The staging site alone also looks for the server on the user's PC: server/go-online.mjs posts its address, a new one every time
const ONLINE_POSTED = !ONLINE_LIVE && /^\/soulsgame-staging(\/|$)/.test(location.pathname) ? 'data/server.json' : '';
const ONLINE_SDK = { src: 'https://unpkg.com/@colyseus/sdk@0.18.11/dist/colyseus.js', spare: 'https://cdn.jsdelivr.net/npm/@colyseus/sdk@0.18.11/dist/colyseus.js', integrity: 'sha384-9L7HDedLz8r8yvGeXMnLuBKqgpXbBuOyD8muxQF11wiRgaMXzNv4Aaxs2oGA2jFb' };
const ONLINE_KEY = 'ashen_duel_online', ONLINE_SERVER_KEY = 'ashen_duel_server'; // the guest account; another server address, for testing
const ONLINE = {
  url: (() => {
    let own = null; try { own = localStorage.getItem(ONLINE_SERVER_KEY); } catch (_) {}
    if (own && /^https?:\/\/[^/]+$/.test(own)) return own;
    return ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://127.0.0.1:2567' : ONLINE_LIVE;
  })(),
  get some() { return Boolean(this.url || ONLINE_POSTED); }, // is there a server to look for at all
  get up() { return Boolean(netLine.room); }, // connected right now
  casual: null, // an arena search running over P2P for want of a server
  client: null, sdk: null, account: null, signing: null, lobby: null, rooms: [], room: null, // room: the one you wait or fight in
  characters: () => onlineCall('/characters'),
  createCharacter: (slot, head) => onlineCall('/characters', 'POST', { slot, head }),
  deleteCharacter: slot => onlineCall(`/characters/${slot}`, 'DELETE'),
  equip: (slot, gear) => onlineCall(`/characters/${slot}/equip`, 'POST', gear), // e.g. { sword: 3, shield: 'none' }
  levelUp: (slot, stat) => onlineCall(`/characters/${slot}/level`, 'POST', { stat })
};

// ---- Server, SDK and account ---------------------------------------------------------------------------------------
async function onlineFetch(path, method = 'GET', body, token, patience = 4000) {
  const res = await fetch(ONLINE.url + path, {
    method, signal: AbortSignal.timeout(patience), body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error((out && out.message) || `Server error ${res.status}`), { status: res.status });
  return out;
}
function onlineSdk() { // fetched only when there is a server to talk to
  if (window.Colyseus) return Promise.resolve();
  const load = src => new Promise((done, fail) => {
    const s = document.createElement('script'); Object.assign(s, { src, integrity: ONLINE_SDK.integrity, crossOrigin: 'anonymous' });
    s.onload = () => done(); s.onerror = () => { s.remove(); fail(new Error('Colyseus failed to load')); }; document.head.appendChild(s);
  });
  return ONLINE.sdk || (ONLINE.sdk = load(ONLINE_SDK.src).catch(() => load(ONLINE_SDK.spare)).catch(e => { ONLINE.sdk = null; throw e; }));
}
// A guest account per server: a secret this browser keeps. A server that does not know it gets a new one, and the old secret is kept in case that server comes back
function onlineAccount() {
  if (ONLINE.account) return Promise.resolve(ONLINE.account);
  return ONLINE.signing || (ONLINE.signing = signOnline().finally(() => { ONLINE.signing = null; })); // never two accounts for two questions at once
}
async function signOnline() {
  let all = {}; try { all = JSON.parse(localStorage.getItem(ONLINE_KEY) || '{}') || {}; } catch (_) {}
  const home = ONLINE_POSTED || ONLINE.url, mine = all[home]; // the posted one is always the same server, whatever its address is today
  if (mine && mine.token) {
    try { const a = await onlineFetch('/account', 'GET', undefined, mine.token); return (ONLINE.account = { ...a, token: mine.token }); }
    catch (e) { if (e.status !== 401) throw e; }
  }
  const made = await onlineFetch('/account', 'POST', {});
  all[home] = { token: made.token, was: mine ? [...(mine.was || []), mine.token].slice(-5) : [] };
  try { localStorage.setItem(ONLINE_KEY, JSON.stringify(all)); } catch (_) {}
  return (ONLINE.account = made);
}
async function onlineCall(path, method, body) { return onlineFetch(path, method, body, (await onlineAccount()).token); }
// A client ready to join rooms. Throws when the server is there but something went wrong: that is no reason for P2P
async function onlineClient() {
  await onlineSdk(); const a = await onlineAccount();
  if (!ONLINE.client) ONLINE.client = new Colyseus.Client(ONLINE.url);
  ONLINE.client.auth.token = a.token; return ONLINE.client;
}

// ---- Is the server there? The ONE question that decides between it and P2P ------------------------------------------
const netLine = { room: null, opening: null, asking: null, failedAt: -1e9, ms: null, way: '', key: Array.from(crypto.getRandomValues(new Uint32Array(4)), v => v.toString(36)).join(''), peers: new Map(), wires: new Map(), dials: new Map(), n: 0 };
async function readPosted() { // asked again with every try, so that an open game finds the new address too
  try {
    const res = await fetch(`${ONLINE_POSTED}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) }), url = res.ok ? (await res.json()).url : '';
    if (/^https:\/\/[a-z0-9.-]+$/.test(url) && url !== ONLINE.url) Object.assign(ONLINE, { url, client: null, account: null });
  } catch (_) {}
}
async function serverAnswers() {
  if (ONLINE_POSTED) await readPosted(); if (!ONLINE.url) return false;
  for (const patience of [4000, 2500]) { // one lost packet must not split the players into two worlds
    try { const t = performance.now(), hello = await onlineFetch('/health', 'GET', undefined, undefined, patience); netLine.ms = Math.round(performance.now() - t); return Boolean(hello && hello.game === 'ashen-duel'); } catch (e) { if (e.status) return false; }
  }
  return false;
}
function onlineReach(now = false) { // now: do not trust a 'no' from a moment ago
  if (!ONLINE.some) return Promise.resolve(false); if (netLine.room) return Promise.resolve(true);
  if (!now && Date.now() - netLine.failedAt < 5000) return Promise.resolve(false);
  return netLine.asking || (netLine.asking = serverAnswers().then(yes => { if (!yes) netLine.failedAt = Date.now(); return yes; }).finally(() => { netLine.asking = null; }));
}

// ---- The line ------------------------------------------------------------------------------------------------------
const serverName = () => ONLINE.url.replace(/^https?:\/\//, '');
function openNetLine(now = false) { // resolves to the room, or null when there is no server
  if (netLine.room) return Promise.resolve(netLine.room);
  return netLine.opening || (netLine.opening = (async () => {
    if (!netLine.way) setNetWay('looking'); if (!await onlineReach(now)) { setNetWay('p2p'); return null; }
    const room = await (await onlineClient()).joinOrCreate('switchboard'); room.reconnection.enabled = false; // it is opened anew instead, see keepLine()
    room.onMessage('opened', m => { const p = netLine.peers.get(m.id); if (p) p.opened(); });
    room.onMessage('taken', m => { const p = netLine.peers.get(m.id); if (p) { netLine.peers.delete(m.id); p.refused(); } });
    room.onMessage('wired', m => { const d = netLine.dials.get(m.n); netLine.dials.delete(m.n); if (d) d.wired(m.w); else tellLine('cut', { w: m.w }); });
    room.onMessage('gone', m => { const d = netLine.dials.get(m.n); netLine.dials.delete(m.n); if (d) d.nobody(); });
    room.onMessage('ring', m => { const p = netLine.peers.get(m.to); if (!p) { tellLine('cut', { w: m.w }); return; } const c = new OnlineWire(p, ''); p.emit('connection', c); c.wired(m.w); });
    room.onMessage('say', m => { const c = netLine.wires.get(m.w); if (!c) return; let out; try { out = JSON.parse(m.m); } catch (_) { return; } c.emit('data', out); });
    room.onMessage('cut', m => { const c = netLine.wires.get(m.w); if (c) { netLine.wires.delete(m.w); c.w = null; c.close(); } });
    room.onError((code, text) => logNet(`Colyseus: ${text || code}`));
    room.onLeave(() => {
      if (netLine.room !== room) return; netLine.room = null; setNetWay('looking'); logNet('Colyseus: connection lost, connecting again...');
      const wires = [...netLine.wires.values(), ...netLine.dials.values()], peers = [...netLine.peers.values()]; netLine.wires.clear(); netLine.dials.clear(); netLine.peers.clear();
      wires.forEach(c => { c.w = null; c.close(); }); peers.forEach(p => p.lose()); setTimeout(keepLine, 700);
    });
    netLine.room = room; setNetWay('online'); logNet(`Colyseus: CONNECTED to ${serverName()} (${netLine.ms} ms). Everything online runs over this server.`);
    const c = ONLINE.casual; ONLINE.casual = null; if (c && netAlive(c.gen) && (pvp.mode === 'hosting' || pvp.mode === 'searching')) { logNet('Colyseus: moving your search over from P2P.'); c.again(); }
    return room;
  })().catch(e => { setNetWay('trouble'); logNet(`Colyseus: server found, but ${e.message || 'connecting failed'}. Trying again...`); throw e; }).finally(() => { netLine.opening = null; }));
}
function tellLine(type, m) { try { if (netLine.room) netLine.room.send(type, m); } catch (_) {} }
let keepTimer = 0;
function keepLine() { // tries for as long as the game is open, so that a server that comes up later is found
  clearTimeout(keepTimer); if (!ONLINE.some) return; keepTimer = setTimeout(keepLine, netLine.room ? 5000 : 12000);
  if (!netLine.room) openNetLine(true).catch(() => {}); else if (netConsoleOpen) netLine.room.ping(ms => { netLine.ms = Math.round(ms); syncNetWay(); });
}
window.addEventListener('online', keepLine); document.addEventListener('visibilitychange', () => { if (!document.hidden) keepLine(); });

// What the Network Console and the options say about it
const netWayEl = document.getElementById('netWay'), netWayDot = document.getElementById('netWayDot');
const NET_WAYS = { online: ['matched', 'ONLINE SERVER'], looking: ['searching', ''], trouble: ['error', 'SERVER TROUBLE'], p2p: ['error', 'CASUAL (P2P)'], off: ['', 'CASUAL (P2P)'] };
function setNetWay(way) {
  if (way === 'p2p' && netLine.way !== 'p2p') logNet(`Colyseus: server ${serverName()} not found. Using P2P until it answers.`);
  netLine.way = way; syncNetWay();
}
function syncNetWay() {
  const room = ONLINE.room && ONLINE.room.room.roomId;
  netWayEl.textContent = { online: `CONNECTED TO COLYSEUS SERVER | ${serverName()} | ${netLine.ms} ms${room ? ` | ROOM ${room}` : ''}`, looking: 'LOOKING FOR THE COLYSEUS SERVER...', trouble: 'COLYSEUS SERVER FOUND, BUT CONNECTING FAILED. TRYING AGAIN...', p2p: 'COLYSEUS SERVER NOT FOUND | USING P2P', off: 'NO COLYSEUS SERVER SET | USING P2P' }[netLine.way] || '';
  const [dot, tier] = NET_WAYS[netLine.way] || ['', '']; netWayDot.className = `conn-dot ${dot}`; netTierEl.textContent = tier;
}

// ---- PeerJS, as js/net-world.js uses it, over the line --------------------------------------------------------------
class OnlineEars {
  constructor() { this.ears = {}; }
  on(type, f) { (this.ears[type] || (this.ears[type] = [])).push(f); return this; }
  emit(type, v) { [...(this.ears[type] || [])].forEach(f => f(v)); }
}
class OnlineWire extends OnlineEars { // one talk between two players
  constructor(peer, to) { super(); Object.assign(this, { peer, to, w: null, open: false, closed: false }); peer.calls.add(this); }
  get dataChannel() { return lineLoad(netLine.room); }
  wired(w) { if (this.closed) { tellLine('cut', { w }); return; } this.w = w; netLine.wires.set(w, this); this.open = true; this.emit('open'); }
  nobody() { if (!this.closed) this.peer.emit('error', { type: 'peer-unavailable', message: `Could not connect to peer ${this.to}` }); }
  send(m) { if (this.open) tellLine('say', { w: this.w, m: JSON.stringify(m) }); } // as text, like PeerJS does it
  close() { if (this.closed) return; this.closed = true; this.open = false; this.peer.calls.delete(this); if (this.w !== null) { netLine.wires.delete(this.w); tellLine('cut', { w: this.w }); } this.emit('close'); }
}
class OnlinePeer extends OnlineEars { // one name on the switchboard. Never give it a field called taken or error: that is how raisePeer() says no
  constructor(id) { super(); Object.assign(this, { online: true, id: id || `G_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`, destroyed: false, disconnected: false, known: false, downAt: 0, calls: new Set() }); this.reconnect(); }
  reconnect() {
    openNetLine(true).then(room => {
      if (this.destroyed) return; if (!room) { this.lose(); return; } const other = netLine.peers.get(this.id); if (other && other !== this) { this.refused(); return; }
      netLine.peers.set(this.id, this); tellLine('open', { id: this.id, key: netLine.key });
    }, () => this.lose());
  }
  opened() { this.known = true; this.disconnected = false; this.downAt = 0; this.emit('open', this.id); }
  refused() { if (this.known) this.destroy(); else this.emit('error', { type: 'unavailable-id' }); }
  lose() {
    if (this.destroyed) return; this.disconnected = true; if (!this.known) { this.emit('error', { type: 'network' }); return; }
    if (!this.downAt) this.downAt = Date.now(); if (Date.now() - this.downAt > 20000) this.destroy(); else this.emit('disconnected'); // given up: whoever needs the name asks again, over P2P if it must be
  }
  connect(to) { const c = new OnlineWire(this, to), n = ++netLine.n; if (netLine.room) { netLine.dials.set(n, c); tellLine('dial', { n, to }); } else setTimeout(() => c.nobody(), 0); return c; }
  destroy() { if (this.destroyed) return; this.destroyed = this.disconnected = true; this.calls.forEach(c => c.close()); if (netLine.peers.get(this.id) === this) { netLine.peers.delete(this.id); tellLine('shut', { id: this.id }); } }
}
// How much still waits to be sent, where PeerJS keeps it: positions are skipped on a slow line instead of queued
function lineLoad(room) { try { return { bufferedAmount: room.connection.transport.ws.bufferedAmount || 0 }; } catch (_) { return { bufferedAmount: 0 }; } }

// ---- A Colyseus room that looks like a PeerJS connection -----------------------------------------------------------
function roomLink(room) {
  const on = {}, link = {
    online: true, room, get dataChannel() { return lineLoad(room); }, open: true, left: false, selfDown: false, rivalDown: false,
    on(type, fn) { on[type] = fn; }, // one each: adoptLink() sets them anew when a match resumes
    send(packet) { if (link.open) room.send('relay', packet); },
    close() { if (link.left) return; link.left = true; link.open = false; if (ONLINE.room === link) ONLINE.room = null; syncOnlineUi(); room.leave().catch(() => {}); },
    hear(packet) { if (!link.left && on.data) on.data(packet); }
  };
  return link;
}

const p2pLinkLost = linkLost;
linkLost = function (conn, gen, why) {
  if (!conn || !conn.online) { p2pLinkLost(conn, gen, why); return; }
  if (!netAlive(gen) || conn !== pvp.conn || pvp.mode !== 'matched' || pvp.linkDown) return;
  pvp.linkDown = true; pvp.pingMs = null; pvp.remote.vx = 0; pvp.remote.state = 'idle'; pvp.remote.stateTime = 0;
  setPvpUi('matched', 'PVP: RECONNECTING...', 'Connection dropped, holding your match'); logNet(`Online link ${why}. Waiting for it to come back...`);
  if (!pvp.giveUpTimer) pvp.giveUpTimer = setTimeout(() => { if (netAlive(gen) && pvp.linkDown) matchOver('PVP: OPPONENT LOST', 'Could not reconnect'); }, NET.giveUp);
};

function enterRoom(room, gen, label, again) {
  const link = roomLink(room); ONLINE.room = link; pvp.pending.push(link); // pending: leavePvpMatch() closes it with the rest
  const resume = () => { if (netAlive(gen) && pvp.conn === link && pvp.linkDown && !link.selfDown && !link.rivalDown) adoptLink(link, pvp.role, { sender: pvp.remoteId, build: BUILD_VERSION }, label, gen); };
  const score = () => {
    const s = room.state; if (!netAlive(gen) || pvp.conn !== link || pvp.linkDown || !s || !s.duelists) return;
    const me = s.duelists.get(room.sessionId), foe = s.duelists.get(pvp.remoteId); if (me && foe) pvpSub.textContent = `${label} | You ${me.score} - ${foe.score} ${foe.name}${s.firstTo ? ` | first to ${s.firstTo}` : ''}`;
  };
  room.onMessage('matched', m => {
    if (!netAlive(gen)) return; pvp.pending = pvp.pending.filter(c => c !== link);
    adoptLink(link, m.role, { sender: m.sender, build: m.build }, label, gen); score(); syncOnlineUi();
  });
  room.onMessage('relay', packet => { if (netAlive(gen) && pvp.conn === link) { link.rivalDown = false; resume(); link.hear(packet); } });
  room.onMessage('rival', m => { link.rivalDown = !m.connected; if (link.rivalDown) linkLost(link, gen, 'of your opponent dropped'); else resume(); });
  room.onMessage('over', m => {
    if (!netAlive(gen)) return; const won = m.winner === room.sessionId; showWorldToast(won ? 'MATCH WON' : 'MATCH LOST', 2600);
    setTimeout(() => { if (!netAlive(gen)) return; leavePvpMatch(); setPvpUi('idle', won ? 'PVP: YOU WON' : 'PVP: YOU LOST', 'Unranked online match'); }, 2600);
  });
  room.onStateChange(() => { score(); syncOnlineUi(); });
  room.onDrop(() => { if (pvp.conn !== link) { room.reconnection.enabled = false; return; } link.selfDown = true; link.open = false; linkLost(link, gen, 'dropped'); });
  room.onReconnect(() => { link.selfDown = false; link.open = !link.left; resume(); });
  room.onLeave(() => { const mine = link.left; link.left = true; link.open = false; if (ONLINE.room === link) ONLINE.room = null; syncOnlineUi(); if (mine || !netAlive(gen)) return;
    if (pvp.mode !== 'hosting') { matchOver('PVP: CONNECTION LOST', 'The online room has closed'); return; }
    setPvpUi('searching', 'PVP: CONNECTING...', 'Connection dropped, opening your search again...'); logNet('Colyseus: the room you were waiting in is gone, opening it again...'); setTimeout(() => { if (netAlive(gen)) again(); }, 800); // nobody had come yet: just go on waiting
  });
  room.onError((code, text) => logNet(`Online room: ${text || code}`));
  logNet(`Colyseus: in arena room ${room.roomId} (${label})`);
  setPvpUi('hosting', label === 'Quick Match' ? 'PVP: IN QUEUE' : `PVP: ROOM ${room.roomId}`, label === 'Quick Match' ? 'Online: waiting for an opponent...' : `Code: ${room.roomId}. Waiting for an opponent...`);
  room.send('ready', { build: BUILD_VERSION }); syncOnlineUi(); closeLobby();
}

// ---- Server first, P2P after ---------------------------------------------------------------------------------------
// open(client) gives a room. casual: the P2P function, for when there is no server; none: say so instead
async function goOnline(open, label, casual) {
  leaveBrawl();
  const again = () => goOnline(open, label, casual), instead = () => {
    if (!casual) { matchOver('PVP: NO SERVER', 'The Colyseus server cannot be found'); return; }
    leavePvpMatch(); logNet('Colyseus: server not found, this match uses P2P.'); casual(); ONLINE.casual = { gen: pvp.generation, again };
  };
  if (!ONLINE.some && casual) { casual(); return; }
  leavePvpMatch(); const gen = pvp.generation; setPvpUi('searching', 'PVP: CONNECTING...', 'Reaching the Colyseus server...');
  const there = await onlineReach(true); if (!netAlive(gen)) return; if (!there) { instead(); return; }
  try {
    const room = await open(await onlineClient()); if (!netAlive(gen)) { room.leave().catch(() => {}); return; }
    if (room.name === 'brawl') { leavePvpMatch(); closeLobby(); enterBrawl(room); return; } // a lobby of up to 4: js/brawl.js
    enterRoom(room, gen, label || `Room ${room.roomId}`, again);
  } catch (e) {
    if (!netAlive(gen)) return; const text = String((e && e.message) || 'Could not enter the room'), full = /locked/i.test(text), missing = !full && /not found/i.test(text);
    if (!full && !missing && !await serverAnswers()) { if (netAlive(gen)) instead(); return; } if (!netAlive(gen)) return; // it went away this very moment
    matchOver('PVP: ONLINE FAILED', full ? 'That room is full' : missing ? 'There is no room with that code' : text);
  }
}
const netTierEl = document.getElementById('netTier');

// Find Match is bound to the function itself in net-p2p.js, so it is caught on the way down. While something runs the button means Cancel or Leave, as before
btnPvpMatch.parentElement.addEventListener('click', e => {
  if (e.target !== btnPvpMatch || !ONLINE.some || (pvp.mode !== 'idle' && pvp.mode !== 'error')) return;
  e.stopPropagation(); goOnline(c => c.joinOrCreate('arena', { quick: true, build: BUILD_VERSION }), 'Quick Match', findMatch);
}, true);
const p2pHost = hostMatchWithCode, p2pJoin = joinMatchWithCode, onlineCode = code => /^[A-Z0-9]{2,8}$/.test(code);
hostMatchWithCode = raw => { const code = cleanCode(raw).slice(0, 8); if (!onlineCode(code)) return p2pHost(raw); return goOnline(c => c.create('arena', { code, private: true, build: BUILD_VERSION }), `Room ${code}`, () => p2pHost(code)); };
joinMatchWithCode = raw => { const code = cleanCode(raw).slice(0, 8); if (!onlineCode(code)) return p2pJoin(raw); return goOnline(c => c.joinById(code, { build: BUILD_VERSION }), `Room ${code}`, () => p2pJoin(code)); };

// ---- Online Rooms (Options > Network) ------------------------------------------------------------------------------
const onlineBox = document.getElementById('onlineBox'), onlineForm = document.getElementById('onlineForm'), onlineList = document.getElementById('onlineList'), onlineNote = document.getElementById('onlineNote');
const onlineName = document.getElementById('onlineName'), onlineFirstTo = document.getElementById('onlineFirstTo'), onlinePrivate = document.getElementById('onlinePrivate'), onlineJoinCode = document.getElementById('onlineJoinCode');
const btnOnlineBrowse = document.getElementById('btnOnlineBrowse'), btnOnlineCreate = document.getElementById('btnOnlineCreate'), btnOnlineOpen = document.getElementById('btnOnlineOpen');
let onlineFormOpen = false, lobbyGen = 0;
const onlineMode = document.getElementById('onlineMode'); onlineMode.addEventListener('change', () => syncOnlineUi());
const onlineSettings = () => ({ name: onlineName.value, private: onlinePrivate.checked, firstTo: Number(onlineFirstTo.value) });
// Your own room, still waiting: its settings can be changed. Not a quick match, and not once the fight is on
const waitingRoom = () => { const r = ONLINE.room, s = r && r.room.state; return s && s.phase === 'waiting' && s.hostId === r.room.sessionId && s.name !== 'Quick Match' ? r.room : null; };

function syncOnlineUi() {
  syncNetWay(); onlineMode.style.display = waitingRoom() ? 'none' : ''; onlineFirstTo.style.display = waitingRoom() || onlineMode.value === 'duel' ? '' : 'none'; // a lobby is always best of 5
  onlineBox.style.display = ONLINE.some ? '' : 'none'; onlineForm.style.display = onlineFormOpen ? '' : 'none'; onlineList.style.display = ONLINE.lobby ? '' : 'none';
  btnOnlineCreate.textContent = waitingRoom() ? 'Room Settings' : 'Create Room'; btnOnlineOpen.textContent = waitingRoom() ? 'Save Settings' : 'Open Room'; btnOnlineBrowse.textContent = ONLINE.lobby ? 'Close List' : 'Browse Rooms';
  btnOnlineCreate.classList.toggle('active', onlineFormOpen); btnOnlineBrowse.classList.toggle('active', Boolean(ONLINE.lobby));
}
function renderRooms() {
  const rows = ONLINE.rooms.filter(r => ['arena', 'brawl'].includes(r.name) && r.metadata && !r.metadata.quick && !r.locked && r.clients < r.maxClients).map(r => {
    const m = r.metadata, row = document.createElement('div'), text = document.createElement('span'), b = document.createElement('button'), same = m.build === BUILD_VERSION;
    row.className = 'panel-row'; text.className = 'pvp-sub'; text.style.flex = '1'; text.textContent = `${m.name} | ${m.host} | ${r.name === 'brawl' ? `${BRAWL_MODES[m.mode] || m.mode} | ${r.clients}/${r.maxClients}` : m.firstTo ? `first to ${m.firstTo}` : 'endless'}`;
    b.type = 'button'; b.className = 'btn pvp-find'; b.textContent = same ? 'Join' : 'Other version'; b.disabled = !same; b.addEventListener('click', () => goOnline(c => c.joinById(r.roomId, { build: BUILD_VERSION })));
    row.append(text, b); return row;
  });
  onlineNote.textContent = rows.length ? '' : 'No open rooms right now.'; onlineList.replaceChildren(...rows, onlineNote);
}
function closeLobby() { lobbyGen++; const l = ONLINE.lobby; ONLINE.lobby = null; ONLINE.rooms = []; if (l) l.leave().catch(() => {}); syncOnlineUi(); }
async function openLobby() {
  const gen = ++lobbyGen; btnOnlineBrowse.textContent = 'Loading...';
  const client = await onlineReach(true) ? await onlineClient().catch(() => null) : null; let lobby = null;
  if (client && gen === lobbyGen) try { lobby = await client.joinOrCreate('lobby'); } catch (e) { logNet(`Lobby: ${e.message}`); }
  if (gen !== lobbyGen) { if (lobby) lobby.leave().catch(() => {}); return; }
  if (!lobby) { syncOnlineUi(); btnOnlineBrowse.textContent = 'No Server. Try Again'; return; }
  const mine = f => m => { if (gen === lobbyGen) { f(m); renderRooms(); } }; ONLINE.lobby = lobby;
  lobby.onMessage('rooms', mine(list => { ONLINE.rooms = list; }));
  lobby.onMessage('+', mine(([id, r]) => { ONLINE.rooms = [...ONLINE.rooms.filter(q => q.roomId !== id), r]; }));
  lobby.onMessage('-', mine(id => { ONLINE.rooms = ONLINE.rooms.filter(q => q.roomId !== id); }));
  lobby.onLeave(() => { if (gen === lobbyGen) closeLobby(); });
  renderRooms(); syncOnlineUi();
}
btnOnlineBrowse.addEventListener('click', () => { if (ONLINE.lobby) closeLobby(); else openLobby(); });
btnOnlineCreate.addEventListener('click', () => { onlineFormOpen = !onlineFormOpen; syncOnlineUi(); });
btnOnlineOpen.addEventListener('click', () => {
  const own = waitingRoom(), set = onlineSettings(); onlineFormOpen = false; syncOnlineUi(); if (own) { own.send('settings', set); return; }
  if (onlineMode.value !== 'duel') { goOnline(c => c.create('brawl', { name: set.name, private: set.private, mode: onlineMode.value, build: BUILD_VERSION }), '', null); return; }
  let code = ''; // the room keeps its code if it has to be opened again. Without a server it needs one of its own
  goOnline(c => c.create('arena', { ...set, ...(code ? { code } : {}), build: BUILD_VERSION }).then(r => { code = r.roomId; return r; }), '', () => { code = code || Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''); p2pHost(code); });
});
const joinOnlineCode = () => { const code = cleanCode(onlineJoinCode.value); if (onlineCode(code)) joinMatchWithCode(code); else onlineJoinCode.focus(); };
document.getElementById('btnOnlineJoin').addEventListener('click', joinOnlineCode);
[onlineName, onlineJoinCode].forEach(box => box.addEventListener('keydown', e => { if (e.code !== 'Escape') e.stopPropagation(); })); // typing a name must not open the bag
onlineJoinCode.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); joinOnlineCode(); } });
if (!ONLINE.some) setNetWay('off');
syncOnlineUi(); keepLine();

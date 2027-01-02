'use strict';

// NET-P2P: PeerJS matchmaking, reconnect, packets, replayed opponent effects, network console.

// Second source for PeerJS if the first one did not load
if (typeof Peer === 'undefined') {
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  document.head.appendChild(s);
}

const localHistory = [];
const pvp = {
  mode: 'idle', role: null, matchId: null, roomCode: '',
  clientId: 'p_' + Math.random().toString(36).slice(2, 10),
  generation: 0, eventSeq: 0, lastRemoteSeq: 0, lastSyncSend: 0,
  remoteSeenAt: 0, rxCount: 0, pingMs: null, peer: null, conn: null,
  mmTimer: null, mmHeartbeat: null, giveUpTimer: null, peers: [], pending: [], outbox: [], linkDown: false, redialing: false, remoteId: null, hostId: null, rejoinId: null, lastRx: 0, remoteHidden: false, label: '',
  remote: {
    x: 2180, y: 918, tx: 2180, ty: 918, vx: 0, vy: 0,
    facing: -1, hp: 100, maxHp: 100, state: 'idle', stateTime: 0, gaitPhase: 0, exploded: false,
    gear: { head: 'orc', helmet: null, chest: 1, arms: 1, legs: 1, sword: 1, shield: 's2', weight: 'medium' }
  }
};

// STUN finds a direct route; TURN relays when a router or mobile network refuses one. The relays below are PeerJS's free
// shared ones. For guaranteed cross-network play add your own TURN server to this list (e.g. from Metered or Cloudflare).
const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }
    ],
    sdpSemantics: 'unified-plan'
  }
};

const btnDummy = document.getElementById('btnDummy');
const btnPvpMatch = document.getElementById('btnPvpMatch');
const btnPvpHost = document.getElementById('btnPvpHost');
const btnPvpJoin = document.getElementById('btnPvpJoin');
const pvpCodeBox = document.getElementById('pvpCodeBox');
const pvpCodeInput = document.getElementById('pvpCodeInput');
const btnPvpCodeConfirm = document.getElementById('btnPvpCodeConfirm');
const pvpConnDot = document.getElementById('pvpConnDot');
const pvpStatusPill = document.getElementById('pvpStatusPill');
const pvpDiag = document.getElementById('pvpDiag');
const pvpSub = document.getElementById('pvpSub');

let codeActionMode = null;

function setCodePrompt(mode) {
  codeActionMode = mode;
  if (!mode) {
    pvpCodeBox.classList.remove('open');
    btnPvpHost.classList.remove('active');
    btnPvpJoin.classList.remove('active');
    return;
  }
  pvpCodeBox.classList.add('open');
  pvpCodeInput.placeholder = mode === 'host' ? 'CODE' : 'ENTER';
  btnPvpCodeConfirm.textContent = mode === 'host' ? 'Create' : 'Join';
  btnPvpHost.classList.toggle('active', mode === 'host');
  btnPvpJoin.classList.toggle('active', mode === 'join');
  pvpCodeInput.focus();
}

function syncDummyUi() {
  const inPvp = pvp.mode === 'matched' || pvp.mode === 'hosting';
  btnDummy.style.display = inPvp ? 'none' : '';
  btnDummy.textContent = enemy.enabled ? 'Remove Dummy' : 'Spawn Dummy';
  btnDummy.classList.toggle('active', !enemy.enabled);
}

function updatePvpDiag() {
  const linked = Boolean(pvp.conn && pvp.conn.open && !pvp.linkDown);
  const linkLabel = linked ? `CONNECTED (${(pvp.role || 'P?').toUpperCase()})` : (pvp.linkDown ? 'RECONNECTING' : pvp.mode === 'hosting' ? 'WAITING' : pvp.mode === 'searching' ? 'SCANNING' : 'OFF');
  const pingText = pvp.pingMs !== null ? `${pvp.pingMs}ms` : '--';
  pvpDiag.textContent = `LINK: ${linkLabel} | RX: ${pvp.rxCount} | PING: ${pingText}`;
}

function setPvpUi(mode, text, sub) {
  pvp.mode = mode;
  pvpStatusPill.textContent = text;
  pvpStatusPill.className = 'pvp-pill' + (mode === 'searching' || mode === 'hosting' ? ' searching' : mode === 'matched' ? ' matched' : mode === 'error' ? ' error' : '');
  pvpConnDot.className = 'conn-dot' + (mode === 'searching' || mode === 'hosting' ? ' searching' : mode === 'matched' ? ' matched' : mode === 'error' ? ' error' : '');
  if (sub) pvpSub.textContent = sub;
  if (mode === 'idle' || mode === 'error') { btnPvpMatch.textContent = 'Find Match'; btnPvpMatch.className = 'btn pvp-find'; }
  else if (mode === 'searching' || mode === 'hosting') { btnPvpMatch.textContent = 'Cancel'; btnPvpMatch.className = 'btn pvp-cancel'; }
  else { btnPvpMatch.textContent = 'Leave Match'; btnPvpMatch.className = 'btn pvp-cancel'; }
  syncDummyUi();
  updatePvpDiag();
}

// ---- Connection layer -----------------------------------------------------------------------------
// A match is a SESSION between two players, not one socket. If the link drops, the guest redials and the host
// keeps the door open; health, position and score carry on. Only leaving, or NET.giveUp ms without contact, ends it.
const NET = { beat: 1000, stale: 7000, staleHidden: 90000, giveUp: 45000, dial: 12000, pools: 24 };
const wait = ms => new Promise(r => setTimeout(r, ms));
const netAlive = gen => gen === pvp.generation;

function endPeers(peers, conns) {
  conns.forEach(c => { try { c.close(); } catch (_) {} });
  peers.forEach(p => { try { delete p._cleanupPeer; p.destroy(); } catch (_) {} });
}
function leavePvpMatch(instant = false) {
  const conn = pvp.conn, peers = pvp.peers || [], conns = [conn, ...(pvp.pending || [])].filter(Boolean);
  if (conn && conn.open) try { conn.send({ type: 'bye', sender: pvp.clientId }); } catch (_) {}
  pvp.generation++;
  [pvp.mmTimer, pvp.giveUpTimer].forEach(t => t && clearTimeout(t));
  if (pvp.mmHeartbeat) clearInterval(pvp.mmHeartbeat);
  pvp.mmTimer = pvp.giveUpTimer = pvp.mmHeartbeat = null;
  clearGhosts(); pvp.remote.buffs = null; pvp.remote.vineTimer = pvp.remote.chillTimer = 0;
  pvp.peers = []; pvp.pending = []; pvp.outbox = []; pvp.peer = pvp.conn = null; pvp.linkDown = false; pvp.redialing = false; pvp.ready = false;
  if (instant === true) endPeers(peers, conns); else setTimeout(() => endPeers(peers, conns), 150); // let "bye" get out first
  pvp.role = null; pvp.matchId = null; pvp.roomCode = ''; pvp.hostId = null; pvp.remoteId = null; pvp.rejoinId = null; pvp.lastRemoteSeq = 0; pvp.remoteSeenAt = 0;
  pvp.rxCount = 0; pvp.pingMs = null; localHistory.length = 0;
  setCodePrompt(null); setPvpUi('idle', 'PVP: IDLE', '1v1 Arena');
}

function sendPvpPacket(packet) {
  const c = pvp.conn; if (!packet) return;
  if (!c || !c.open) { // deaths and respawns must not get lost in a dropout
    if (pvp.mode === 'matched' && packet.type === 'event' && ['respawn', 'exploded'].includes(packet.event.kind)) pvp.outbox.push(packet);
    return;
  }
  // On a congested link skip position updates rather than queueing stale ones
  if (packet.type === 'state' && c.dataChannel && c.dataChannel.bufferedAmount > 12000) return;
  try { c.send({ ...packet, sender: pvp.clientId, sentAt: Date.now() }); } catch (_) {}
}

// Open a line to the matchmaking server. Resolves to a Peer, or { taken } / { error }.
function openPeer(id, gen) {
  return new Promise(done => {
    let p, tries = 0, settled = false; const fin = v => { if (!settled) { settled = true; clearTimeout(tm); done(v); } };
    const tm = setTimeout(() => { fin({ error: 'timeout' }); try { p.destroy(); } catch (_) {} }, 15000);
    p = id ? new Peer(id, PEER_CONFIG) : new Peer(PEER_CONFIG);
    p.dials = {};
    p.on('open', () => {
      tries = 0; if (!netAlive(gen)) { p.destroy(); return fin({ error: 'cancelled' }); }
      // The matchmaking server losing sight of a player must never close a live player-to-player link
      if (typeof p._cleanupPeer === 'function') p._cleanupPeer = who => logNet('Matchmaker lost ' + String(who).slice(-6) + '; keeping the direct link.');
      if (!pvp.peers.includes(p)) pvp.peers.push(p);
      fin(p);
    });
    p.on('error', err => {
      const type = err?.type || 'error';
      if (type === 'peer-unavailable') { const key = Object.keys(p.dials).find(k => String(err.message).includes(k)); if (key) p.dials[key]('gone'); return; }
      logNet(`Matchmaker: ${type}`); // informational: an active match does not depend on it
      if (!settled) { fin(type === 'unavailable-id' ? { taken: true } : { error: type }); try { p.destroy(); } catch (_) {} }
    });
    p.on('disconnected', () => { // matchmaker socket dropped: quietly get back on it
      if (!settled || p.released) return;
      setTimeout(() => { if (netAlive(gen) && !p.destroyed && p.disconnected && !p.released) try { p.reconnect(); } catch (_) {} }, Math.min(8000, 600 * Math.pow(1.7, tries++)));
    });
  });
}

const joinPacket = type => ({ type, sender: pvp.clientId, build: BUILD_VERSION, state: buildStatePacket().state });

// Call a host and shake hands. Resolves 'ok' (adopted), 'busy', 'gone' or 'fail'.
function dialHost(peer, hostId, gen, label) {
  return new Promise(done => {
    if (!peer || peer.destroyed) return done('fail');
    let settled = false, conn; const fin = v => { if (settled) return; settled = true; clearTimeout(tm); delete peer.dials[hostId]; if (v !== 'ok') try { conn && conn.close(); } catch (_) {} done(v); };
    const tm = setTimeout(() => fin('fail'), NET.dial); peer.dials[hostId] = fin;
    try { conn = peer.connect(hostId, { reliable: true, serialization: 'json' }); } catch (_) { return fin('fail'); }
    if (!conn) return fin('fail');
    conn.on('open', () => { if (!netAlive(gen)) return fin('fail'); conn.send(joinPacket('join')); });
    conn.on('data', msg => {
      if (settled || !msg) return;
      if (msg.type === 'busy') fin('busy');
      else if (msg.type === 'welcome' && netAlive(gen)) { pvp.hostId = msg.rejoin || hostId; adoptLink(conn, 'p2', msg, label, gen); fin('ok'); }
    });
    conn.on('close', () => fin('fail')); conn.on('error', () => fin('fail'));
  });
}

// Host side: answer callers. A returning opponent resumes, a stranger mid-match is told we're busy.
function acceptCallers(peer, gen, label, onMatched) {
  peer.on('connection', conn => {
    if (!netAlive(gen)) return conn.close();
    pvp.pending.push(conn); let greeted = false;
    setTimeout(() => { if (!greeted) try { conn.close(); } catch (_) {} }, NET.dial);
    conn.on('data', msg => {
      if (greeted || !msg || msg.type !== 'join' || !netAlive(gen)) return;
      greeted = true; pvp.pending = pvp.pending.filter(c => c !== conn);
      if (pvp.mode === 'matched' && pvp.remoteId !== msg.sender) { conn.send({ type: 'busy' }); setTimeout(() => conn.close(), 300); return; }
      conn.send({ ...joinPacket('welcome'), rejoin: pvp.rejoinId || null });
      const fresh = pvp.mode !== 'matched'; adoptLink(conn, 'p1', msg, label, gen); if (fresh && onMatched) onMatched();
    });
  });
}

function adoptLink(conn, role, hello, label, gen) {
  const resumed = pvp.mode === 'matched' && pvp.remoteId === hello.sender, old = pvp.conn;
  pvp.conn = conn; pvp.role = role; pvp.lastRx = Date.now(); pvp.linkDown = false; pvp.pingMs = null;
  if (pvp.giveUpTimer) { clearTimeout(pvp.giveUpTimer); pvp.giveUpTimer = null; }
  if (old && old !== conn) try { old.close(); } catch (_) {}
  conn.on('data', msg => { if (netAlive(gen) && conn === pvp.conn) { pvp.lastRx = Date.now(); handlePvpPacket(msg); } });
  conn.on('close', () => linkLost(conn, gen, 'closed')); conn.on('error', () => linkLost(conn, gen, 'error'));
  if (!resumed) {
    pvp.remoteId = hello.sender; pvp.lastRemoteSeq = 0; pvp.remoteSeenAt = 0; pvp.rxCount = 0; pvp.outbox = []; pvp.remoteHidden = false; pvp.label = label;
    player.x = cornerOf(role); player.y = groundY; player.vx = 0; player.vy = 0; player.onGround = true; player.facing = role === 'p2' ? -1 : 1; player.hp = player.maxHp; player.exploded = false; player.state = 'idle'; player.stateTime = 0;
    deathOverlay.classList.remove('show');
    const r = pvp.remote; if (hello.state) applyRemoteState(hello.state, true);
    r.x = r.tx = cornerOf(otherRole(role)); r.y = r.ty = groundY; r.facing = role === 'p2' ? 1 : -1; r.hp = player.maxHp; r.state = 'idle'; r.stateTime = 0; r.exploded = false;
    if (hello.build !== BUILD_VERSION) logNet(`Different game versions: you ${BUILD_VERSION}, them ${hello.build || 'older'}. Both should update.`);
    startHeartbeat(gen);
  }
  setPvpUi('matched', `PVP: MATCHED (${role.toUpperCase()})`, label);
  logNet(resumed ? 'Link restored, match continues.' : `Matched as ${role.toUpperCase()} (${label})`);
  const queued = pvp.outbox; pvp.outbox = []; queued.forEach(sendPvpPacket); sendPvpPacket(buildStatePacket());
}

function linkLost(conn, gen, why) {
  if (!netAlive(gen) || conn !== pvp.conn || pvp.mode !== 'matched' || pvp.linkDown) return;
  pvp.linkDown = true; pvp.pingMs = null; try { conn.close(); } catch (_) {}
  pvp.remote.vx = 0; pvp.remote.state = 'idle'; pvp.remote.stateTime = 0;
  setPvpUi('matched', 'PVP: RECONNECTING...', 'Connection dropped, holding your match'); logNet(`Link ${why}. Reconnecting...`);
  if (!pvp.giveUpTimer) pvp.giveUpTimer = setTimeout(() => { if (netAlive(gen) && pvp.linkDown) matchOver('PVP: OPPONENT LOST', 'Could not reconnect'); }, NET.giveUp);
  if (pvp.role === 'p2') redial(gen);
}
async function redial(gen) {
  if (pvp.redialing) return; pvp.redialing = true;
  for (let n = 0; netAlive(gen) && pvp.linkDown; n++) {
    if (n) await wait(Math.min(3000, 400 + n * 500));
    if (!netAlive(gen) || !pvp.linkDown) break;
    let p = pvp.peers.find(q => !q.destroyed && !q.disconnected);
    if (!p) { const q = await openPeer(null, gen); if (q.error || q.taken) continue; p = q; }
    await dialHost(p, pvp.hostId, gen, pvp.label);
  }
  if (netAlive(gen)) pvp.redialing = false;
}
function matchOver(title, sub) { leavePvpMatch(); setPvpUi('error', title, sub); logNet(`${title}: ${sub}`); }

function startHeartbeat(gen) {
  if (pvp.mmHeartbeat) clearInterval(pvp.mmHeartbeat);
  let last = Date.now();
  pvp.mmHeartbeat = setInterval(() => {
    if (!netAlive(gen)) return;
    const now = Date.now(); if (now - last > 4000) pvp.lastRx = now; last = now; // we were asleep, not them: give the link a moment
    if (pvp.linkDown) return;
    sendPvpPacket({ type: 'ping', hidden: document.hidden }); sendPvpPacket(buildStatePacket());
    if (now - pvp.lastRx > (pvp.remoteHidden ? NET.staleHidden : NET.stale)) linkLost(pvp.conn, gen, 'silent');
  }, NET.beat);
}
document.addEventListener('visibilitychange', () => {
  if (pvp.mode !== 'matched') return;
  pvp.lastRx = Date.now(); sendPvpPacket({ type: 'ping', hidden: document.hidden });
});

const cleanCode = raw => (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
async function hostMatchWithCode(rawCode) {
  const code = cleanCode(rawCode);
  if (code.length < 2) { setPvpUi('error', 'PVP: NEED CODE', 'Enter a room code (e.g. ABCD)'); pvpCodeInput.focus(); return; }
  if (typeof Peer === 'undefined') { setPvpUi('error', 'PVP: PEER ERR', 'PeerJS failed to load'); return; }
  leavePvpMatch(); const gen = pvp.generation; pvp.roomCode = code;
  setPvpUi('hosting', `PVP: HOST ${code}`, 'Opening room...');
  let p, why = '';
  for (let n = 0; n < 6; n++) { // a room you just left can stay reserved for a few seconds
    p = await openPeer('SOULSLIKE_ROOM_' + code, gen); if (!netAlive(gen)) return;
    if (!p.error && !p.taken) break;
    why = p.taken ? `Code ${code} is already in use` : 'Cannot reach the matchmaking server'; setPvpUi('hosting', `PVP: HOST ${code}`, why + ', retrying...'); await wait(1500 + n * 700); if (!netAlive(gen)) return; p = null;
  }
  if (!p) { matchOver('PVP: HOST FAILED', why); return; }
  pvp.peer = p; acceptCallers(p, gen, `Room ${code} (Host)`); setPvpUi('hosting', `PVP: HOST ${code}`, `Code: ${code} — waiting...`);
}

async function joinMatchWithCode(rawCode) {
  const code = cleanCode(rawCode);
  if (code.length < 2) { setPvpUi('error', 'PVP: NEED CODE', 'Type the host code and click Join'); pvpCodeInput.focus(); return; }
  if (typeof Peer === 'undefined') { setPvpUi('error', 'PVP: PEER ERR', 'PeerJS failed to load'); return; }
  leavePvpMatch(); const gen = pvp.generation; pvp.roomCode = code;
  setPvpUi('searching', `PVP: JOIN ${code}`, 'Connecting to host...');
  let res = 'fail', p = null;
  for (let n = 0; n < 4; n++) {
    if (!p || p.destroyed) { p = await openPeer(null, gen); if (!netAlive(gen)) return; if (p.error) { p = null; res = 'server'; await wait(1200); if (!netAlive(gen)) return; continue; } }
    res = await dialHost(p, 'SOULSLIKE_ROOM_' + code, gen, `Room ${code} (Guest)`); if (!netAlive(gen) || res === 'ok') return;
    if (res === 'busy') break;
    setPvpUi('searching', `PVP: JOIN ${code}`, `Trying again (${n + 2})...`); await wait(700); if (!netAlive(gen)) return;
  }
  matchOver('PVP: JOIN FAILED', { busy: `Room ${code} is full`, gone: `No host found for ${code}`, server: 'Cannot reach the matchmaking server' }[res] || 'Could not connect to the host (network may be blocking it)');
}

// Quick match: claim the first free pool and wait there; if a pool is already claimed, someone is waiting in it, so call them.
async function findMatch() {
  if (pvp.mode !== 'idle' && pvp.mode !== 'error') { leavePvpMatch(); return; }
  if (typeof Peer === 'undefined') { setPvpUi('error', 'PVP: PEER ERR', 'PeerJS failed to load'); return; }
  leavePvpMatch(); const gen = pvp.generation;
  setPvpUi('searching', 'PVP: SEARCHING...', 'Looking for an opponent...');
  let caller = null, fails = 0;
  for (let i = 0; i < NET.pools; i++) {
    const id = `ASHENDUEL_MM_${i}`, p = await openPeer(id, gen); if (!netAlive(gen)) return;
    if (p.error) { if (++fails > 3) break; await wait(1000 * fails); if (!netAlive(gen)) return; i--; continue; }
    if (p.taken) {
      setPvpUi('searching', 'PVP: CONNECTING...', 'Found someone, connecting...');
      if (!caller || caller.destroyed) { caller = await openPeer(null, gen); if (!netAlive(gen)) return; if (caller.error) { caller = null; continue; } }
      const res = await dialHost(caller, id, gen, 'Quick Match'); if (!netAlive(gen) || res === 'ok') return; continue;
    }
    pvp.peer = p; const priv = 'ASHENDUEL_S_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    const back = await openPeer(priv, gen); if (!netAlive(gen)) return; // private line for reconnects
    if (!back.error && !back.taken) { pvp.rejoinId = priv; acceptCallers(back, gen, 'Quick Match'); } else pvp.rejoinId = null;
    acceptCallers(p, gen, 'Quick Match', () => { if (pvp.rejoinId) setTimeout(() => { p.released = true; try { p.disconnect(); } catch (_) {} }, 1500); }); // free the pool for others, keep the link
    setPvpUi('hosting', 'PVP: IN QUEUE', 'Waiting for an opponent to join...'); return;
  }
  matchOver('PVP: NO SERVER', 'Could not reach matchmaking, try again');
}

function recordLocalSnapshot(now) {
  localHistory.push({ t: now, x: player.x, y: player.y, vx: player.vx, vy: player.vy, hp: player.hp, state: player.state, stateTime: player.stateTime });
  if (localHistory.length > 90) localHistory.shift();
}

function buildStatePacket() {
  return {
    type: 'state',
    state: {
      nx: clamp((player.x - 70) / Math.max(1, W - 140), 0, 1), gy: Math.min(0, player.y - groundY),
      vx: player.vx, vy: player.vy, onGround: player.onGround, facing: player.facing,
      hp: player.hp, state: player.state, stateTime: player.stateTime, gaitPhase: player.gaitPhase, gear: player.gear,
      fx: [player.buffs.redLightning, player.buffs.fire, player.buffs.invisible, player.vineTimer, player.chillTimer, player.buffs.ward, player.buffs.green, player.buffs.roar, player.buffs.drake, player.ice, ...MACE_FX(player)].map(v => Math.max(0, Math.round((v || 0) * 10) / 10)),
      pet: petPacket(player), mn: allyPacket(player), bw: [player.buffs.ride || 0, player.buffs.blue || 0], px: Math.round(player.x), py: Math.round(player.y)
    }
  };
}

function applyRemoteState(s, snapNow = false) {
  const r = pvp.remote;
  const mappedX = typeof s.nx === 'number' ? clamp(70 + s.nx * Math.max(1, W - 140), 70, W - 70) : clamp(s.x ?? r.tx, 70, W - 70);
  const mappedY = groundY + (s.onGround ? 0 : clamp(typeof s.gy === 'number' ? s.gy : 0, -Math.min(360, groundY - 80), 0));
  r.tx = mappedX; r.ty = mappedY; r.vx = s.vx ?? 0; r.vy = s.vy ?? 0;
  if (snapNow || pvp.remoteSeenAt === 0 || Math.abs(r.y - mappedY) > 180) { r.x = mappedX; r.y = mappedY; }
  pvp.remoteSeenAt = performance.now();
  if (typeof s.facing === 'number') r.facing = s.facing;
  r.onGround = s.onGround !== false;
  if (typeof s.hp === 'number') r.hp = s.hp;
  if (Array.isArray(s.fx)) { const v = i => Math.max(0, Number(s.fx[i]) || 0); r.buffs = { redLightning: v(0), fire: v(1), invisible: v(2), ward: v(5), green: v(6), roar: v(7), drake: v(8) }; r.vineTimer = v(3); r.chillTimer = v(4); r.ice = v(9); readMaceFx(r, v); }
  if (Array.isArray(s.bw)) { r.buffs.ride = Math.max(0, Number(s.bw[0]) || 0); r.buffs.blue = Math.max(0, Number(s.bw[1]) || 0); }
  readAllies(r, s.mn, mappedX - (Number(s.px) || 0), mappedY - (Number(s.py) || 0));
  readPet(r, s.pet, mappedX - (Number(s.px) || 0), mappedY - (Number(s.py) || 0)); // his arena may be wider than mine
  if (typeof s.state === 'string' && typeof s.stateTime === 'number') {
    const began = s.state !== r.state || s.stateTime < r.stateTime - 0.2;
    if (began && !snapNow) remoteActed(s.state, r.vy);
    // Small clock differences are ignored so the opponent's animation plays smoothly instead of twitching on every update
    if (began || snapNow || Math.abs(s.stateTime - r.stateTime) > 0.12) r.stateTime = s.stateTime;
    r.state = s.state;
  }
  if (typeof s.gaitPhase === 'number') r.gaitPhase = s.gaitPhase;
  if (s.gear) r.gear = { head: 'orc', helmet: null, chest: 1, arms: 1, legs: 1, sword: 1, shield: 's2', weight: 'medium', ...s.gear };
}

// Another player says his blow reached you; what becomes of it is decided here. `reply` tells him. Used by the arena and by invasions.
function takeRivalBlow(ev, foe, reply) {
  if (mirrored(player) && player.hp > 0 && isFlying(ev)) { sendBack(ev, foe); return; } // js/mace-arts.js
  if (ev.dot) { dotPlayer(typeof ev.dmg === 'number' ? ev.dmg : 5, /^#[0-9a-f]{3,8}$/i.test(ev.color) ? ev.color : undefined, foe); if (ev.fate === 'frost' && !(player.invuln > 0) && player.hp > 0) suffer(player, 'frost', foe); return; } // bleeding, burning ground, icy breath
  ghostImpact(ev.hitKind);
  if (warded(player)) { const dome = domed(player); wardFlash(player.x - foe.facing * 90, player.y - 110, Boolean(ev.heavy)); if (dome && ev.melee) { const f = player.facing; player.facing = -foe.facing; strike(foe, 1, true, { target: foe, special: true, hitKind: 'bash', vx: -foe.facing * 700, kbUp: 200 }); player.facing = f; } return; }
  if (player.invuln > 0) return;
  const dmg = (ev.fate === 'freeze' ? 0 : breakIce(player)) + (typeof ev.dmg === 'number' ? ev.dmg : 18);
  const wasBlockingRecently = localHistory.some(h => (performance.now() - h.t) < 220 && h.state === 'block');
  if (player.state === 'parry') {
    parryFx(player);
    if (!ev.shot) reply({ kind: 'parried' }); // an arrow is only knocked away: nobody near to stun
  } else if ((player.state === 'block' || wasBlockingRecently) && player.facing !== foe.facing) {
    player.stamina = Math.max(0, player.stamina - Math.round(dmg * 1.8)); player.vx = foe.facing * 120;
    AUDIO.playAttack('block');
    if (ev.shot) { wardHit(player); spawnSparks(player.x + player.facing * 40, player.y - 112, player.facing, -0.5, 14); jolt(player, foe.facing, 0.7, player.y - 112); } else bladeClash(foe, player, Boolean(ev.heavy));
  } else {
    player.hp = Math.max(0, player.hp - softened(dmg, true, ev.ty));
    if (player.hp <= 0) { const exp = Boolean(ev.heavy || ev.special); killPlayer(exp, foe.facing); if (exp) reply({ kind: 'exploded', dir: foe.facing }); }
    else { AUDIO.playHit(ev.hitKind || (ev.heavy ? 'heavy' : 'light1'), hitFeel(player, foe, { contact: ev.melee, hitKind: ev.hitKind, fate: ev.fate })); startAction(player, ev.heavy ? 'hurt_heavy' : 'hurt_light'); const km = typeof ev.kbMult === 'number' ? ev.kbMult : 1; player.vx = foe.facing * (ev.heavy ? 240 : 120) * km; if (ev.kbUp) { player.vy = -ev.kbUp; player.onGround = false; } if (Number.isFinite(ev.push) && ev.push) player.vx = clamp(ev.push, -900, 900); if (ev.vine) player.vineTimer = 1.2; if (ev.chill) player.chillTimer = 1.5;
      const tint = /^#[0-9a-f]{3,8}$/i.test(ev.color) ? ev.color : '#c92a2a'; if (!ev.melee || tint !== '#c92a2a') spawnParticles(player.x, player.y - 100, tint, 14, 180);
      if (ev.melee) bladeBite(foe, player, { x: player.x - foe.facing * 6, y: player.y - 104, dx: foe.facing * 0.9, dy: 0.2 }, Boolean(ev.heavy)), foe.buffs && foe.buffs.fire > 0 && setAlight(player, null, foe.facing); else { hitstop = ev.heavy ? 0.065 : 0.035; shake = ev.heavy ? 10 : 5; jolt(player, foe.facing, ev.heavy ? 1.4 : 0.8); }
      if (ev.fate) suffer(player, ev.fate, foe); }
  }
}

function handlePvpPacket(msg) {
  if (!msg || msg.sender === pvp.clientId) return;
  pvp.rxCount++;
  updatePvpDiag();
  if (msg.type === 'bye') { matchOver('PVP: OPPONENT LEFT', 'Your opponent left the match'); return; }
  if (msg.type === 'ping') { pvp.remoteHidden = Boolean(msg.hidden); sendPvpPacket({ type: 'pong', echoSentAt: msg.sentAt }); return; }
  if (msg.type === 'pong' && typeof msg.echoSentAt === 'number') { pvp.pingMs = Math.max(1, Math.min(999, Math.round(Date.now() - msg.echoSentAt))); updatePvpDiag(); return; }
  if (msg.type === 'state' && msg.state) applyRemoteState(msg.state, false);
  else if (msg.type === 'event' && msg.event) {
    const ev = msg.event;
    if (typeof ev.seq === 'number') { if (ev.seq <= pvp.lastRemoteSeq) return; pvp.lastRemoteSeq = ev.seq; }
    if (ev.kind === 'fx') { receiveFx(ev.t, ev.d); return; }
    if (ev.kind === 'hit') takeRivalBlow(ev, pvp.remote, e => sendPvpPacket({ type: 'event', event: { seq: ++pvp.eventSeq, ...e } }));
    else if (ev.kind === 'parried') {
      parryStun(player, pvp.remote);
    } else if (ev.kind === 'exploded') {
      explodeCharacter(pvp.remote, ev.dir || player.facing);
    } else if (ev.kind === 'respawn') {
      pvp.remote.hp = player.maxHp; pvp.remote.state = 'idle'; pvp.remote.stateTime = 0; pvp.remote.y = pvp.remote.ty = groundY; pvp.remote.exploded = false; takeCorners(); sendPvpPacket(buildStatePacket());
    }
  }
}

window.addEventListener('pagehide', () => leavePvpMatch(true));
btnPvpMatch.addEventListener('click', findMatch);
btnPvpHost.addEventListener('click', () => { if (codeActionMode === 'host') setCodePrompt(null); else { pvpCodeInput.value = ''; setCodePrompt('host'); } });
btnPvpJoin.addEventListener('click', () => { if (codeActionMode === 'join') setCodePrompt(null); else { pvpCodeInput.value = ''; setCodePrompt('join'); } });
btnPvpCodeConfirm.addEventListener('click', () => { if (codeActionMode === 'host') hostMatchWithCode(pvpCodeInput.value); else if (codeActionMode === 'join') joinMatchWithCode(pvpCodeInput.value); });
pvpCodeInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (codeActionMode === 'host') hostMatchWithCode(pvpCodeInput.value); else if (codeActionMode === 'join') joinMatchWithCode(pvpCodeInput.value); } });
btnDummy.addEventListener('click', () => { enemy.enabled = !enemy.enabled; syncDummyUi(); });

function updateGhosts(dt) {
  const me = player;
  const b = ghosts.boomerang;
  if (b) {
    const r = b.owner || pvp.remote;
    b.age += dt; b.rot += dt * 18 * Math.sign(b.vx || 1);
    if (!b.returning) {
      b.vy += 680 * dt; b.x += b.vx * dt; b.y = Math.min(getFloorYAt(b.x, b.y) - 18, b.y + b.vy * dt);
      if (b.age > 0.45 || b.x < 60 || b.x > getActiveWorldW() - 60) b.returning = true;
    } else {
      const dx = r.x - b.x, dy = r.y - 105 - b.y, n = Math.hypot(dx, dy);
      b.vx = lerp(b.vx, dx / Math.max(1, n) * 760, Math.min(1, dt * 8)); b.vy = lerp(b.vy, dy / Math.max(1, n) * 760, Math.min(1, dt * 8)); b.x += b.vx * dt; b.y += b.vy * dt;
      if (n < 42 || b.age > 2.2) ghosts.boomerang = null;
    }
  }
  for (let i = ghosts.shots.length - 1; i >= 0; i--) {
    const p = ghosts.shots[i]; if (p.delay > 0) { p.delay -= dt; continue; }
    if (isMissile(p)) { if (stepMissile(p, dt, false)) ghosts.shots.splice(i, 1); continue; }
    p.life -= dt; p.vy += p.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'lava' && p.y >= getFloorYAt(p.x, p.y)) {
      const f = getFloorYAt(p.x, p.y); shake = Math.max(shake, 8); AUDIO.playAttack('lava_explode'); spawnVfx(14, p.x, f - 62, Math.sign(p.vx) || 1, 0.45, 165, 155, false, 0, 0, 4, 6); spawnParticles(p.x, f - 6, '#ff5500', 26, 250); p.life = 0;
    }
    if (p.life <= 0 || p.x < -60 || p.x > getActiveWorldW() + 60) ghosts.shots.splice(i, 1);
  }
  for (let i = ghosts.quakes.length - 1; i >= 0; i--) { const q = ghosts.quakes[i]; q.life -= dt; q.radius += 520 * dt; if (q.life <= 0) ghosts.quakes.splice(i, 1); }
  for (let i = ghosts.allies.length - 1; i >= 0; i--) {
    const a = ghosts.allies[i]; a.life -= dt; a.attackCd -= dt; a.swingTimer -= dt;
    const prey = partyLive() || bout.on ? allyPrey(a) : me;
    if (prey && prey.hp > 0) { const dx = prey.x - a.x; a.facing = dx >= 0 ? 1 : -1; if (Math.abs(dx) > 78) { a.x += a.facing * 135 * dt; a.y = getFloorYAt(a.x, a.y); } else if (a.attackCd <= 0) { a.attackCd = 1.15; a.swingTimer = 0.28; } }
    if (a.life <= 0) { spawnParticles(a.x, a.y - 55, '#dee2e6', 14, 150); ghosts.allies.splice(i, 1); }
  }
}
// The caster says a shot connected: take that one out of the air here too
function ghostImpact(kind) {
  if (!['wave', 'vine', 'ice', 'arrow', 'spear'].includes(kind)) return;
  let best = -1, bd = 420; ghosts.shots.forEach((p, i) => { const d = Math.abs(p.x - player.x); if (p.kind === kind && d < bd) { bd = d; best = i; } });
  if (best >= 0) ghosts.shots.splice(best, 1);
}
// Hear and see the opponent's ordinary actions as they start
function remoteActed(st, vy, r = pvp.remote) {
  if (['light1', 'light2', 'light3', 'heavy', 'crouch_light', 'crouch_heavy', 'jump_light', 'jump_heavy', 'sprint_attack', 'sprint_heavy', 'roll', 'parry', 'heal'].includes(st)) AUDIO.playAttack(st);
  else if (MOVES[st]) { if (MOVES[st].snd) AUDIO.playAttack(MOVES[st].snd); if (/^bow_.*loose/.test(st)) AUDIO.playAttack('bow_loose'); }
  else if (st === 'jump') { if (vy < -350) AUDIO.playAttack('jump'); }
  else if (st === 'death') setTimeout(() => { if (r.state === 'death' && !r.exploded) { AUDIO.playAttack('death'); spawnParticles(r.x, r.y - 100, '#a81414', 32, 240); shake = Math.max(shake, 8); } }, 90);
}
const netHudFloating = document.getElementById('netHudFloating');
const btnToggleNetHud = document.getElementById('btnToggleNetHud');
const netConsole = document.getElementById('netConsole');
const netConsoleLog = document.getElementById('netConsoleLog');
const btnToggleNetConsole = document.getElementById('btnToggleNetConsole');
let showNetHudAlways = false;
let netConsoleOpen = false;

function logNet(msg) {
  const ts = new Date().toISOString().slice(11, 23);
  if (netConsoleLog) {
    const row = document.createElement('div');
    row.textContent = `[${ts}] ${msg}`;
    netConsoleLog.appendChild(row);
    while (netConsoleLog.children.length > 200) netConsoleLog.removeChild(netConsoleLog.firstChild);
    netConsoleLog.scrollTop = netConsoleLog.scrollHeight;
  }
}

function syncNetHudVisibility() {
  netHudFloating.classList.toggle('show', showNetHudAlways);
  btnToggleNetHud.textContent = `Show Network On Screen: ${showNetHudAlways ? 'ON' : 'OFF'}`;
  btnToggleNetHud.classList.toggle('active', showNetHudAlways);
}
btnToggleNetHud.addEventListener('click', () => { showNetHudAlways = !showNetHudAlways; syncNetHudVisibility(); });

function syncNetConsoleVisibility() {
  netConsole.classList.toggle('open', netConsoleOpen);
  btnToggleNetConsole.textContent = `Network Console: ${netConsoleOpen ? 'ON' : 'OFF'}`;
  btnToggleNetConsole.classList.toggle('active', netConsoleOpen);
}
btnToggleNetConsole.addEventListener('click', () => { netConsoleOpen = !netConsoleOpen; syncNetConsoleVisibility(); });
document.getElementById('btnClearNetLog').addEventListener('click', () => { netConsoleLog.innerHTML = ''; });
document.getElementById('btnCloseNetLog').addEventListener('click', () => { netConsoleOpen = false; syncNetConsoleVisibility(); });
syncNetHudVisibility();
syncNetConsoleVisibility();
logNet('Network console ready.');

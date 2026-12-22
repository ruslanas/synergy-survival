'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   SYNERGY SURVIVAL — Co-op Shift (client)
   Two transports, one protocol:
     • WebSocket  — used when the game is served by the Node co-op server
                    (server/server.js). Best for LAN / self-hosting.
     • WebRTC P2P — used everywhere else (e.g. GitHub Pages). The host's
                    browser runs the authoritative room (js/coop-room.js) over
                    PeerJS data channels. No game server required.
   Signaling uses the free PeerJS cloud by default; override with
     window.SYNERGY_PEER_CONFIG = { host, port, path, secure }  e.g. self-hosted peerjs-server.
   STUN only (no TURN): a small share of strict/symmetric-NAT networks can't
   punch through; those players need the Node server instead.
   Loads AFTER js/game.js, js/coop-room.js and (for P2P) vendor/peerjs.min.js.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  const MP = {
    connected: false,
    started: false,
    roomCode: null,
    myId: null,
    isHost: false,
    transport: null,        // 'ws' | 'p2p'
    teamTasks: 0,
    teamQuota: 0,
    peers: new Map(),       // id -> { id, name, hue, target, render }
    sendTimer: 0,
    toastTimer: null,
    // transport internals
    ws: null,               // ws transport socket
    peer: null,             // PeerJS instance (p2p)
    conns: new Map(),       // joiner peerId -> DataConnection (host side)
    conn: null,             // joiner side: single connection to host
    room: null,             // p2p host: local authoritative room (CoopRoom)
    localPlayer: null,      // p2p host: our own player record
  };
  const Room = () => window.CoopRoom; // lazy: may load after us

  const $ = (id) => document.getElementById(id);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const randId = (p) => p + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
  const PEER_PREFIX = 'synergysurv-v1-';

  const PEER_CONFIG = window.SYNERGY_PEER_CONFIG || undefined; // undefined → PeerJS default cloud

  function peerIdFor(code) { return PEER_PREFIX + code; }
  function newRoomCode() {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    return code;
  }

  /* ─────────── small UI helpers ─────────── */
  function toast(msg, kind, ms) {
    const el = $('netToast'); if (!el) return;
    el.textContent = msg;
    el.className = kind || '';
    el.style.display = 'block';
    clearTimeout(MP.toastTimer);
    MP.toastTimer = setTimeout(() => { el.style.display = 'none'; }, ms || 3600);
  }
  function logTeam(text) {
    if (window.__SS_COOP && window.__SS_COOP.log) window.__SS_COOP.log('👥 ' + text, 'ai');
  }
  function setStatus(msg, kind) {
    const el = $('coopStatus'); if (!el) return;
    el.textContent = msg || ''; el.className = kind || '';
  }
  function setLobbyStatus(msg) {
    const el = $('coopLobbyStatus'); if (el) el.textContent = msg || '';
  }
  // Build the URL another device opens to land on the join screen with the
  // room code prefilled (see handleJoinParam at the bottom).
  function joinLink(code) {
    try {
      const url = new URL(location.href);
      url.hash = '';
      url.search = '?join=' + encodeURIComponent(code);
      return url.toString();
    } catch (_) {
      return location.origin + location.pathname + '?join=' + encodeURIComponent(code);
    }
  }
  function renderRoomQr(code) {
    const wrap = $('coopQrWrap'), box = $('coopQrBox');
    if (!wrap || !box) return;
    box.innerHTML = '';
    if (!code || typeof qrcode !== 'function') { wrap.style.display = 'none'; return; }
    try {
      const qr = qrcode(0, 'M'); // auto size, medium error correction
      qr.addData(joinLink(code));
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      wrap.style.display = 'block';
    } catch (e) {
      console.warn('[coop] QR render failed', e);
      wrap.style.display = 'none';
    }
  }
  function showLobby() {
    $('coopSetupView').style.display = 'none';
    const lobby = $('coopLobbyView'); if (lobby) lobby.style.display = 'block';
    $('coopPanel').classList.add('open');
  }
  function showSetup() {
    $('coopSetupView').style.display = 'block';
    $('coopLobbyView').style.display = 'none';
    $('coopPanel').classList.add('open');
    setStatus('');
    try { const n = localStorage.getItem('coop_name'); if (n && $('coopName') && !$('coopName').value) $('coopName').value = n; } catch (_) {}
  }
  function hidePanel() { $('coopPanel').classList.remove('open'); }

  const gameState = () => window.__SS_STATE__ || null;
  function displayName() {
    const input = $('coopName');
    const fromInput = input && input.value.trim();
    let stored = null;
    try { stored = localStorage.getItem('coop_name'); } catch (_) {}
    return (fromInput || stored || 'Associate').slice(0, 16);
  }

  /* ─────────── outbound send (transport-agnostic) ─────────── */
  function rawSend(obj) {
    if (MP.transport === 'ws' && MP.ws && MP.ws.readyState === WebSocket.OPEN) {
      try { MP.ws.send(JSON.stringify(obj)); return true; } catch (_) { return false; }
    }
    if (MP.transport === 'p2p') {
      if (MP.isHost) { hostHandleLocal(obj); return true; }
      if (MP.conn && MP.conn.open) { try { MP.conn.send(obj); return true; } catch (_) { return false; } }
    }
    return false;
  }

  /* ─────────── P2P host: authoritative room in the browser ─────────── */
  function hostHandleLocal(msg) {
    const R = Room(); if (!R || !MP.room) return;
    const me = MP.localPlayer;
    const directives = R.handleMessage(MP.room, me, msg);
    hostDispatch(directives, null);
  }
  function safeHandle(payload) {
    try { handleMessage(payload); } catch (e) { console.error('[coop] local handler failed', e); }
  }
  function hostDispatch(directives, fromConn) {
    for (const d of directives) {
      const payload = d.message;
      if (d.to === '*') {
        safeHandle(payload);                       // host applies locally…
        for (const conn of MP.conns.values()) connSafeSend(conn, payload); // …and everyone else gets it
      } else if (d.to === '*others') {
        const fromId = d.from;
        if (fromId !== (MP.localPlayer && MP.localPlayer.id)) safeHandle(payload); // host applies joiner-originated relays
        for (const conn of MP.conns.values()) {
          if (fromConn && conn === fromConn) continue;
          connSafeSend(conn, payload);
        }
      } else if (typeof d.to === 'string') {
        const conn = connForPlayerId(d.to);
        if (conn) connSafeSend(conn, payload);
      }
    }
  }
  function connForPlayerId(pid) {
    for (const conn of MP.conns.values()) if (conn._playerId === pid) return conn;
    return null;
  }
  function connSafeSend(conn, obj) {
    try { if (conn && conn.open) conn.send(obj); } catch (_) { /* dropped conn */ }
  }
  function hostBroadcastRoomSnapshot() {
    const R = Room();
    const snap = R.roomSnapshot(MP.room);
    handleMessage(snap);
    for (const conn of MP.conns.values()) connSafeSend(conn, snap);
  }

  function hostOnJoinerMessage(conn, msg) {
    const R = Room(); if (!R || !MP.room) return;
    if (msg.type === 'join') {
      if (MP.room.started) { connSafeSend(conn, { type: 'error', error: 'run-already-started' }); return; }
      if (MP.room.players.length >= R.MAX_PLAYERS) { connSafeSend(conn, { type: 'error', error: 'room-full' }); return; }
      const player = {
        id: randId('p'),
        name: R.sanitizeName(msg.name),
        hue: Math.floor(Math.random() * 360),
        ready: false, isHost: false, connected: true, state: null,
      };
      MP.conns.set(conn.peer, conn);
      conn._playerId = player.id;
      R.addPlayer(MP.room, player);
      connSafeSend(conn, { type: 'joined', code: MP.room.code, id: player.id });
      for (const c of MP.conns.values()) if (c !== conn) connSafeSend(c, { type: 'presence', event: 'join', id: player.id, name: player.name });
      hostBroadcastRoomSnapshot();
      return;
    }
    const pid = conn._playerId;
    if (!pid) return;
    const player = R.findPlayer(MP.room, pid);
    if (!player) return;
    const directives = R.handleMessage(MP.room, player, msg);
    hostDispatch(directives, conn);
  }

  function hostOnJoinerGone(conn) {
    const R = Room(); if (!R || !MP.room) return;
    const pid = conn._playerId;
    MP.conns.delete(conn.peer);
    if (!pid) return;
    const p = R.findPlayer(MP.room, pid);
    if (!p) return;
    const removed = R.removePlayer(MP.room, pid);
    const name = removed.removed ? removed.removed.name : 'Associate';
    toast(name + ' clocked out.', 'warn');
    if (R.roomSnapshot && MP.room.players.length >= 0) {
      const snap = R.roomSnapshot(MP.room);
      handleMessage({ type: 'presence', event: 'leave', id: pid, name });
      handleMessage(snap);
      for (const c of MP.conns.values()) connSafeSend(c, { type: 'presence', event: 'leave', id: pid, name });
      for (const c of MP.conns.values()) connSafeSend(c, snap);
    }
  }

  /* ─────────── connection flows ─────────── */
  function connectWS() {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
        ws = new WebSocket(proto + location.host + '/ws');
      } catch (e) { reject(e); return; }
      const timer = setTimeout(() => { if (!settled) { settled = true; try { ws.close(); } catch (_) {} reject(new Error('timeout')); } }, 3500);
      ws.onopen = () => { if (settled) return; settled = true; clearTimeout(timer); MP.ws = ws; MP.transport = 'ws'; resolve(); };
      ws.onerror = () => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error('ws-unavailable')); } };
      ws.onclose = () => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error('closed')); } else { handleDisconnect(); } };
      ws.onmessage = (ev) => { try { handleMessage(JSON.parse(ev.data)); } catch (_) {} };
    });
  }

  function peerAvailable() {
    return typeof window.Peer === 'function';
  }

  function openPeer(id) {
    return new Promise((resolve, reject) => {
      let peer;
      try { peer = id ? new window.Peer(id, { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] }, ...(PEER_CONFIG_OVERRIDE()) }) : new window.Peer({ config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] }, ...(PEER_CONFIG_OVERRIDE()) }); }
      catch (e) { reject(e); return; }
      const timer = setTimeout(() => { try { peer.destroy(); } catch (_) {}; reject(new Error('peer-timeout')); }, 10000);
      peer.on('open', () => { clearTimeout(timer); resolve(peer); });
      peer.on('error', (err) => { clearTimeout(timer); reject(err || new Error('peer-error')); });
    });
  }
  function PEER_CONFIG_OVERRIDE() {
    return PEER_CONFIG || {};
  }

  async function p2pCreate(name) {
    if (!peerAvailable()) throw new Error('peerjs-missing');
    const R = Room();
    let lastErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      try {
        const peer = await openPeer(peerIdFor(code));
        const room = R.createRoom(code);
        const me = { id: randId('h'), name: R.sanitizeName(name), hue: Math.floor(Math.random() * 360), ready: true, isHost: true, connected: true, state: null };
        R.addPlayer(room, me);
        MP.peer = peer; MP.room = room; MP.localPlayer = me; MP.myId = me.id; MP.isHost = true;
        MP.transport = 'p2p'; MP.connected = true; MP.roomCode = code;
        peer.on('connection', (conn) => {
          conn.on('data', (msg) => hostOnJoinerMessage(conn, msg));
          conn.on('close', () => hostOnJoinerGone(conn));
          conn.on('error', () => hostOnJoinerGone(conn));
        });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (_) {} });
        return code;
      } catch (e) { lastErr = e; if (e && e.type === 'unavailable-id') continue; throw e; }
    }
    throw lastErr || new Error('could-not-create-room');
  }

  function p2pJoin(code, name) {
    return new Promise((resolve, reject) => {
      if (!peerAvailable()) { reject(new Error('peerjs-missing')); return; }
      let settled = false;
      openPeer(null).then((peer) => {
        MP.peer = peer;
        const conn = peer.connect(peerIdFor(code), { reliable: true });
        const timer = setTimeout(() => { if (!settled) { settled = true; try { conn.close(); peer.destroy(); } catch (_) {}; reject(new Error('room-unreachable')); } }, 9000);
        conn.on('open', () => {
          MP.conn = conn; MP.transport = 'p2p'; MP.isHost = false; MP.connected = true; MP.roomCode = code;
          conn.on('data', (msg) => handleMessage(msg));
          conn.on('close', () => handleDisconnect());
          conn.on('error', () => handleDisconnect());
          const hello = { type: 'join', name: name };
          try { conn.send(hello); } catch (e) { /* handled by close */ }
          settled = true; clearTimeout(timer); resolve(code);
        });
        conn.on('error', (err) => { if (!settled) { settled = true; clearTimeout(timer); reject(err || new Error('connect-failed')); } });
        peer.on('error', (err) => { if (!settled) { settled = true; clearTimeout(timer); reject(err || new Error('peer-error')); } });
      }).catch(reject);
    });
  }

  async function doCreate() {
    const name = ($('coopName').value || '').trim().slice(0, 16) || 'Associate';
    try { localStorage.setItem('coop_name', name); } catch (_) {}
    setStatus('Connecting…', 'info');
    try {
      const host = (location.hostname || '');
      const staticOnly = /github\.io$|gitlab\.io$|netlify\.app$|vercel\.app$|pages\.dev$/.test(host);
      let wsOk = false;
      if (!staticOnly) {
        try { await connectWS(); wsOk = true; } catch (e) { console.info('[coop] no WS server, using P2P'); }
      }
      if (wsOk) {
        rawSend({ type: 'create', name });
        return; // server responds with 'created' → showLobby()
      }
      const code = await p2pCreate(name);
      MP.roomCode = code;
      onCreatedLocally();
    } catch (e) {
      setStatus('Couldn\'t create a room. Check your connection and try again.', 'err');
    }
  }

  async function doJoin() {
    const name = ($('coopName').value || '').trim().slice(0, 16) || 'Associate';
    const code = ($('coopJoinCode').value || '').trim().toUpperCase();
    if (code.length !== 4) { setStatus('Enter the 4-character room code.', 'err'); return; }
    try { localStorage.setItem('coop_name', name); } catch (_) {}
    setStatus('Connecting…', 'info');
    const host = (location.hostname || '');
    const staticOnly = /github\.io$|gitlab\.io$|netlify\.app$|vercel\.app$|pages\.dev$/.test(host);
    let wsOk = false;
    if (!staticOnly) {
      try { await connectWS(); wsOk = true; } catch (e) { console.info('[coop] no WS server, using P2P'); }
    }
    try {
      if (wsOk) { rawSend({ type: 'join', name, code }); return; }
      await p2pJoin(code, name);
      // joined confirmation arrives as 'joined' message from host
    } catch (e) {
      setStatus(p2pErrorText(e), 'err');
    }
  }
  function p2pErrorText(e) {
    const t = (e && (e.type || e.message)) || '';
    if (/room-unreachable|connect-failed|peer-unavailable|unavailable-id/.test(t)) return 'Couldn\'t reach that room. Check the code — and note P2P needs the host to be online.';
    if (/peerjs-missing/.test(t)) return 'PeerJS failed to load. Check your connection and reload.';
    if (/timeout/.test(t)) return 'Connection timed out. The host may be behind a strict NAT — try the Node server instead.';
    return 'Couldn’t connect. ' + (t ? '(' + t + ')' : 'Try again.');
  }

  function onCreatedLocally() {
    // P2P host path: room exists locally, nothing to wait for.
    showLobby();
    const R = Room();
    $('coopCode').textContent = MP.roomCode;
    setLobbyStatus('Room open — share the code. Works over the internet, no server needed.');
    renderRoomQr(MP.roomCode);
    handleMessage(R.roomSnapshot(MP.room));
  }

  function disconnectAll() {
    try { if (MP.ws) MP.ws.close(); } catch (_) {}
    try { if (MP.conn) MP.conn.close(); } catch (_) {}
    try { if (MP.peer) MP.peer.destroy(); } catch (_) {}
    for (const c of MP.conns.values()) { try { c.close(); } catch (_) {} }
    MP.ws = null; MP.conn = null; MP.peer = null; MP.conns.clear(); MP.room = null; MP.localPlayer = null;
    MP.connected = false; MP.started = false; MP.isHost = false; MP.roomCode = null;
    MP.peers.clear(); MP.myId = null; MP.transport = null;
    renderRoomQr(null);
    document.body.classList.remove('coop-active');
    updateTeamChip();
  }

  function handleDisconnect() {
    const wasStarted = MP.started;
    const wasHost = MP.isHost;
    const code = MP.roomCode;
    disconnectAll();
    if (wasStarted) toast(wasHost ? 'Co-op session ended (this window closed the room).' : 'The host closed the co-op session.', 'bad', 5000);
    else if (code) toast('Disconnected from the room.', 'warn');
  }

  /* ─────────── server / host messages ─────────── */
  function handleMessage(msg) {
    switch (msg.type) {
      case 'hello': MP.myId = msg.id; break;
      case 'created':
        MP.roomCode = msg.code; MP.myId = msg.id || MP.myId; MP.isHost = true; MP.connected = true;
        showLobby(); setLobbyStatus('Room created. Waiting for colleagues…');
        if ($('coopCode')) $('coopCode').textContent = msg.code;
        renderRoomQr(msg.code);
        break;
      case 'joined':
        MP.roomCode = msg.code; MP.myId = msg.id || MP.myId; MP.isHost = false; MP.connected = true;
        showLobby(); setLobbyStatus('Joined. Waiting for the host to clock everyone in…');
        renderRoomQr(null);
        break;
      case 'room':
        applyRoomSnapshot(msg);
        break;
      case 'start':
        MP.started = true;
        MP.teamTasks = 0;
        MP.teamQuota = msg.teamQuota || 0;
        applyTeamQuota();
        updateTeamChip();
        hidePanel();
        document.body.classList.add('coop-active');
        toast('Co-op shift started — the whole team is on the clock.', 'good', 4200);
        launchCoopRun();
        break;
      case 'state':
        applyPeerState(msg.id, msg.state);
        break;
      case 'teamTasks':
        MP.teamTasks = msg.teamTasks;
        MP.teamQuota = msg.teamQuota || MP.teamQuota;
        applyTeamQuota();
        updateTeamChip();
        if (msg.by && msg.id !== MP.myId && msg.n > 0) logTeam(`${msg.by} shipped ${msg.n} task${msg.n > 1 ? 's' : ''}.`);
        break;
      case 'presence':
        if (msg.event === 'join') toast(`${msg.name} joined the shift.`, 'info');
        else if (msg.event === 'leave') { MP.peers.delete(msg.id); toast(`${msg.name} clocked out.`, 'warn'); }
        break;
      case 'chat':
        appendChat(msg.name, msg.text, msg.id === MP.myId);
        break;
      case 'day':
        MP.teamTasks = msg.teamTasks | 0;
        if (!msg.runOver) {
          advanceLocalDay(msg.day);
        } else {
          MP.started = false; document.body.classList.remove('coop-active');
          try { if (typeof window.endRun === 'function') window.endRun(msg.kind || 'win'); } catch (e) { /* ignore */ }
        }
        applyTeamQuota(); updateTeamChip();
        break;
      case 'error':
        // Errors before the run starts (room full / already started / not found):
        // tear down and show the reason in the lobby. Mid-run errors just toast.
        if (!MP.started) { disconnectAll(); showSetup(); setStatus(errorText(msg.error), 'err'); }
        else toast(errorText(msg.error), 'bad');
        break;
      default: break;
    }
  }
  function errorText(code) {
    switch (code) {
      case 'room-not-found': return 'No room with that code. Check the 4 letters.';
      case 'room-full': return 'That room is full (max 4 associates).';
      case 'run-already-started': return 'That shift already started. Ask them to add you next day.';
      case 'server-full': return 'Server is full. Try again later.';
      default: return 'Something went wrong. Try again.';
    }
  }

  /* ─────────── room snapshot / lobby ─────────── */
  function applyRoomSnapshot(room) {
    MP.roomCode = room.code;
    MP.isHost = room.hostId === MP.myId;
    MP.teamTasks = room.teamTasks; MP.teamQuota = room.teamQuota;
    const seen = new Set();
    for (const p of room.players) {
      seen.add(p.id);
      if (p.id === MP.myId) continue;
      const peer = MP.peers.get(p.id) || { id: p.id, target: null, render: null };
      peer.name = p.name; peer.hue = p.hue; peer.isHost = p.isHost; peer.connected = p.connected;
      if (p.state) applyPeerState(p.id, p.state, true);
      MP.peers.set(p.id, peer);
    }
    for (const id of [...MP.peers.keys()]) if (!seen.has(id)) MP.peers.delete(id);
    renderRoster(room);
    updateTeamChip();
  }
  function renderRoster(room) {
    const ul = $('coopRoster'); if (!ul) return;
    ul.innerHTML = '';
    for (const p of room.players) {
      const li = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.color = `hsl(${p.hue} 70% 55%)`;
      dot.style.background = `hsl(${p.hue} 70% 55%)`;
      const name = document.createElement('span');
      name.textContent = p.name + (p.id === MP.myId ? ' (you)' : '');
      const tag = document.createElement('span');
      tag.className = 'tag' + (p.isHost ? ' host' : '');
      tag.textContent = p.isHost ? 'HOST' : (p.ready ? 'READY' : '…');
      li.append(dot, name, tag);
      ul.appendChild(li);
    }
    const startBtn = $('coopStartBtn');
    if (startBtn) {
      startBtn.style.display = MP.isHost ? '' : 'none';
      const everyoneReady = room.players.every(p => p.ready || p.isHost);
      startBtn.disabled = !everyoneReady;
      startBtn.title = everyoneReady ? '' : 'Waiting for everyone to ready up';
    }
    const readyBtn = $('coopReadyBtn');
    if (readyBtn) readyBtn.style.display = MP.isHost ? 'none' : '';
    const codeEl = $('coopCode'); if (codeEl) codeEl.textContent = room.code || '····';
    renderRoomQr(MP.isHost ? room.code : null);
  }

  /* ─────────── presence sync / interpolation ─────────── */
  function myPresence() {
    const st = gameState();
    if (!st) return null;
    return {
      loc: st.location,
      x: +st.player.x.toFixed(2),
      y: +st.player.y.toFixed(2),
      yaw: +(st.player.yaw || 0).toFixed(3),
      moving: !!st.player.moving,
      seated: !!st.seated,
      name: displayName(),
      tasks: st.totalTasks | 0,
      day: st.day | 0,
    };
  }
  function applyPeerState(id, s, snap) {
    if (!s) return;
    const peer = MP.peers.get(id) || { id, target: null, render: null };
    peer.name = s.name || peer.name || 'Associate';
    peer.hue = hasOwn(s, 'hue') ? s.hue : (peer.hue ?? 200);
    peer.target = { loc: s.loc, x: +s.x || 0, y: +s.y || 0, yaw: +s.yaw || 0, moving: !!s.moving, seated: !!s.seated };
    if (!peer.render || snap) {
      peer.render = { loc: s.loc, x: peer.target.x, y: peer.target.y, yaw: peer.target.yaw, moving: false, bob: 0 };
    }
    MP.peers.set(id, peer);
  }
  function tickPresence(dt) {
    MP.sendTimer -= dt;
    if (MP.sendTimer <= 0 && MP.started) {
      MP.sendTimer = 1 / 12;
      const s = myPresence();
      if (s) rawSend({ type: 'state', state: s });
    }
    for (const peer of MP.peers.values()) {
      const r = peer.render, t = peer.target;
      if (!r || !t) continue;
      if (t.loc !== r.loc) { r.loc = t.loc; r.x = t.x; r.y = t.y; r.yaw = t.yaw; continue; }
      const k = 1 - Math.pow(0.0001, dt);
      const dx = t.x - r.x, dy = t.y - r.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 6) { r.x = t.x; r.y = t.y; } else { r.x += dx * k; r.y += dy * k; }
      let dyaw = t.yaw - r.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      r.yaw += dyaw * k;
      r.moving = t.moving || dist > 0.15;
      if (r.moving) r.bob = (r.bob || 0) + dt * 11;
    }
  }

  /* ─────────── team tasks / quota bridge ─────────── */
  function computedTeamQuota(day) {
    const n = MP.peers.size + 1;
    return Math.round((3 + day) * (1 + 0.6 * (n - 1)));
  }
  function applyTeamQuota() {
    const st = gameState(); if (!st) return;
    if (MP.started) {
      const q = computedTeamQuota(st.day);
      MP.teamQuota = q;
      st.quota = Math.max(1, q);
      st.tasksDone = Math.min(MP.teamTasks, st.quota);
    }
    if (window.__SS_COOP && window.__SS_COOP.refreshHUD) window.__SS_COOP.refreshHUD();
  }
  function noteLocalDayAdvance() {
    if (!MP.started) return;
    MP.teamTasks = 0;
    applyTeamQuota();
    updateTeamChip();
  }
  function updateTeamChip() {
    const chip = $('teamChip');
    const label = $('teamChipTasks');
    const show = MP.started || (MP.connected && MP.roomCode);
    if (chip) chip.style.display = show ? 'block' : 'none';
    if (label) label.textContent = `${MP.teamTasks} / ${MP.teamQuota || '—'}`;
    const chatBtn = $('teamChatBtn');
    if (chatBtn) chatBtn.style.display = show ? 'block' : 'none';
  }
  function onLocalTaskCompleted(n) {
    if (!MP.started) return;
    rawSend({ type: 'task', count: n || 1 });
    MP.teamTasks += n || 1; // optimistic; server/host echo corrects if needed
    applyTeamQuota();
    updateTeamChip();
  }
  function onDayAdvanced(day, opts) {
    if (!MP.started) return;
    rawSend({ type: 'day', day, resetQuota: !!(opts && opts.resetQuota), runOver: !!(opts && opts.runOver), kind: (opts && opts.kind) || null });
  }
  function advanceLocalDay(day) {
    const st = gameState(); if (!st) return;
    if (day <= st.day) return;
    if (st.screen === 'end') return; // dead players stay dead
    MP._autoAdvance = true;
    try {
      if (st.screen === 'review') {
        const btn = document.getElementById('btnNextDay');
        if (btn && typeof btn.click === 'function') btn.click();
      } else if (window.__SS_COOP && window.__SS_COOP.startDay) {
        window.__SS_COOP.startDay(day); // joiner who hadn't reached review yet — keep pace with host
      }
    } finally {
      MP._autoAdvance = false;
    }
  }
  function consumeAutoAdvance() {
    const v = !!MP._autoAdvance;
    MP._autoAdvance = false;
    return v;
  }

  /* ─────────── co-op run lifecycle ─────────── */
  function launchCoopRun() {
    if (window.__SS_COOP && window.__SS_COOP.startCoopRun) window.__SS_COOP.startCoopRun();
    else console.error('[coop] game bridge missing; cannot start run');
    MP.teamTasks = 0;
    applyTeamQuota();
    updateTeamChip();
    logTeam('Co-op shift started. Tasks anyone ships count for the team.');
  }

  /* ─────────── rendering hooks (2D) ─────────── */
  function peerDrawList() {
    const out = [];
    if (!MP.started && !MP.connected) return out;
    const st = gameState(); if (!st) return out;
    for (const peer of MP.peers.values()) {
      const r = peer.render; if (!r) continue;
      if (r.loc !== st.location) continue;
      if (st.location === 'commute') continue;
      out.push({ depth: r.x + r.y + 0.02, peer, r });
    }
    return out;
  }
  function drawPeer2D(peer, r) {
    if (typeof drawPerson !== 'function') return;
    drawPerson(r.x, r.y, (peer.hue ?? 200) | 0, String(peer.name || 'ASSOCIATE').split(' ')[0].toUpperCase(), false, r.bob || 0, 60);
  }

  /* ─────────── rendering hooks (3D) ─────────── */
  function syncPeers3D() {
    const G = window.Game3D;
    if (!G || !G.enabled || typeof G.syncPeers !== 'function') return;
    const st = gameState(); if (!st) return;
    const list = [];
    for (const peer of MP.peers.values()) {
      const r = peer.render; if (!r) continue;
      if (r.loc !== st.location || st.location === 'commute') continue;
      list.push({ id: peer.id, name: peer.name, hue: peer.hue ?? 200, x: r.x, y: r.y, yaw: r.yaw || 0, moving: r.moving, bob: r.bob || 0 });
    }
    G.syncPeers(list);
  }

  /* ─────────── chat ─────────── */
  function toggleChat(force) {
    const box = $('teamChatBox'); if (!box) return;
    const show = force !== undefined ? force : box.style.display !== 'block';
    box.style.display = show ? 'block' : 'none';
    if (show) { const i = $('teamChatInput'); if (i) i.focus(); }
  }
  function appendChat(name, text, mine) {
    const log = $('teamChatLog'); if (!log) return;
    const line = document.createElement('div');
    const who = document.createElement('span');
    who.className = 'who'; who.textContent = (mine ? 'You' : name) + ': ';
    line.appendChild(who);
    line.appendChild(document.createTextNode(text));
    log.appendChild(line);
    while (log.children.length > 40) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }
  function sendChat() {
    const input = $('teamChatInput'); if (!input) return;
    const text = input.value.trim(); if (!text) return;
    input.value = '';
    if (!rawSend({ type: 'chat', text })) appendChat('SYSTEM', 'Not connected.', false);
  }

  /* ─────────── UI wiring ─────────── */
  let uiWired = false;
  function wireUi() {
    if (uiWired) return;
    uiWired = true;
    const btn = $('btnCoop');
    if (btn) btn.addEventListener('click', () => { if (window.AudioSys) AudioSys.sfx('click'); showSetup(); });
    const close = $('coopClose');
    if (close) close.addEventListener('click', () => { hidePanel(); });
    const create = $('coopCreateBtn');
    if (create) create.addEventListener('click', doCreate);
    const join = $('coopJoinBtn');
    if (join) join.addEventListener('click', doJoin);
    const joinCode = $('coopJoinCode');
    if (joinCode) joinCode.addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
    const codeEl = $('coopCode');
    if (codeEl) codeEl.addEventListener('click', () => {
      const code = MP.roomCode || '';
      const done = () => setLobbyStatus('Copied! Paste it to your teammate.');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, done); else done();
    });
    const startBtn = $('coopStartBtn');
    if (startBtn) startBtn.addEventListener('click', () => { startCoopRun(); });
    const readyBtn = $('coopReadyBtn');
    if (readyBtn) readyBtn.addEventListener('click', () => {
      const next = !readyBtn.classList.contains('on');
      readyBtn.classList.toggle('on', next);
      readyBtn.textContent = next ? 'READY ✓' : 'READY UP';
      rawSend({ type: 'ready', ready: next });
    });
    const leaveBtn = $('coopLeaveBtn');
    if (leaveBtn) leaveBtn.addEventListener('click', () => {
      rawSend({ type: 'leave' });
      disconnectAll();
      showSetup();
    });
    const chatBtn = $('teamChatBtn');
    if (chatBtn) chatBtn.addEventListener('click', () => toggleChat());
    const chatSend = $('teamChatSend');
    if (chatSend) chatSend.addEventListener('click', sendChat);
    const chatInput = $('teamChatInput');
    if (chatInput) chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); e.stopPropagation(); });
    const chip = $('teamChip');
    if (chip) chip.addEventListener('click', () => toggleChat());
  }

  function startCoopRun() {
    if (MP.transport === 'p2p' && MP.isHost) {
      // Route through the local authoritative room so joiners get the same messages.
      hostHandleLocal({ type: 'start' });
      return;
    }
    rawSend({ type: 'start' }); // WS server is authoritative
  }

  // Keep chat keystrokes away from the game keys (WASD etc.)
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') e.stopPropagation();
  }, true);

  /* ─────────── per-frame tick ─────────── */
  function frame(dt) {
    if (!MP.connected && !MP.started) return;
    tickPresence(dt || 0.016);
    syncPeers3D();
  }

  window.CoopNet = {
    frame,
    onLocalTaskCompleted,
    onDayAdvanced,
    noteLocalDayAdvance,
    peerDrawList,
    drawPeer2D,
    applyTeamQuota,
    updateTeamChip,
    // status / control API used by game.js and tests
    isActive: () => MP.started,
    isRoomHost: () => MP.isHost,
    consumeAutoAdvance,
    teamTasks: () => MP.teamTasks,
    teamQuota: () => MP.teamQuota,
    transport: () => MP.transport,
    roomCode: () => MP.roomCode,
    endGame: (kind) => { MP.started = false; document.body.classList.remove('coop-active'); if (typeof window.endRun === 'function') window.endRun(kind || 'win'); },
  };

  // If the page was opened from a room-invite link (?join=CODE), jump straight
  // to the join screen with the code prefilled so scanning the QR just works.
  function handleJoinParam() {
    let code = '';
    try { code = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); } catch (_) { return; }
    if (code.length !== 4) return;
    showSetup();
    const input = $('coopJoinCode');
    if (input) { input.value = code; }
    setStatus('Room code filled in — tap JOIN ROOM.', 'info');
    const joinBtn = $('coopJoinBtn'); if (joinBtn && joinBtn.focus) joinBtn.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { wireUi(); handleJoinParam(); });
  else { wireUi(); handleJoinParam(); }
})();

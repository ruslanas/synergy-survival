'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   SYNERGY SURVIVAL — Co-op server ("Co-op Shift")
   - Serves the static game over HTTP.
   - WebSocket endpoint at /ws relays co-op traffic between room members.
   - All room logic lives in js/coop-room.js and is shared with the browser
     build (GitHub Pages), where the host's browser runs the same logic over
     WebRTC data channels instead of WebSockets.
   ═══════════════════════════════════════════════════════════════════════════ */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Room = require(path.join(__dirname, '..', 'js', 'coop-room.js'));

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8777);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

/* Paths the static file server will never serve. */
const BLOCKED = [
  /^\/server(\/|$)/,
  /(^|\/)\./,            // dotfiles & dot-directories
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)package(-lock)?\.json$/,
  /(^|\/)test(\/|$)/,
];

function safeResolve(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  const p = path.normalize(decoded).replace(/^([/\\])+/, '');
  const full = path.join(ROOT, p);
  if (!full.startsWith(ROOT)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (BLOCKED.some((re) => re.test(pathname))) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return;
  }
  let filePath = safeResolve(pathname);
  if (!filePath) { res.writeHead(400); res.end('Bad request'); return; }
  let stat = null;
  try { stat = fs.statSync(filePath); } catch { /* missing */ }
  if (stat && stat.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    try { stat = fs.statSync(filePath); } catch { stat = null; }
  }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
});

/* ── Rooms (state via shared coop-room module) ─────────────────────────── */
const MAX_ROOMS = 500;
const rooms = new Map(); // code -> room (room = { ...RoomState, sockets: Map(id -> ws), emptySince })

function makeRoomRecord(code) {
  const room = Room.createRoom(code);
  room.sockets = new Map();
  room.emptySince = null;
  return room;
}

function makeRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = Room.makeRoomCode(() => crypto.randomInt(1000000) / 1000000);
    if (!rooms.has(code)) return code;
  }
  return null;
}

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
  }
}

function broadcast(room, obj, exceptId) {
  const data = JSON.stringify(obj);
  for (const [id, ws] of room.sockets) {
    if (id === exceptId) continue;
    try { if (ws.readyState === ws.OPEN) ws.send(data); } catch { /* ignore */ }
  }
}

function route(room, directives, senderId) {
  for (const d of directives) {
    if (d.to === '*') {
      broadcast(room, d.message);
    } else if (d.to === '*others') {
      broadcast(room, d.message, d.from);
    } else {
      const ws = room.sockets.get(d.to);
      if (ws) send(ws, d.message);
    }
  }
}

function removePlayerEverywhere(room, player) {
  const res = Room.removePlayer(room, player.id);
  room.sockets.delete(player.id);
  if (res.empty) {
    if (room.started) rooms.delete(room.code);
    else room.emptySince = Date.now();
    return;
  }
  broadcast(room, { type: 'presence', event: 'leave', id: player.id, name: player.name });
  broadcast(room, Room.roomSnapshot(room));
}

/* ── WebSocket handling ─────────────────────────────────────────────────── */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

let nextId = 1;

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const player = {
    id: 'p' + Date.now().toString(36) + (nextId++).toString(36) + crypto.randomBytes(2).toString('hex'),
    name: 'Associate',
    hue: crypto.randomInt(360),
    ready: false,
    isHost: false,
    connected: true,
    state: null,
    room: null,
    lastMsgAt: 0,
    msgs: 0,
  };

  send(ws, { type: 'hello', id: player.id });

  ws.on('message', (raw) => {
    // Basic per-connection flood control: max 300 msgs / 5s window.
    const now = Date.now();
    if (now - player.lastMsgAt > 5000) { player.msgs = 0; player.lastMsgAt = now; }
    if (++player.msgs > 300) { ws.close(1008, 'rate limit'); return; }

    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'create': {
        if (player.room) return;
        if (rooms.size >= MAX_ROOMS) { send(ws, { type: 'error', error: 'server-full' }); return; }
        const code = makeRoomCode();
        if (!code) { send(ws, { type: 'error', error: 'server-full' }); return; }
        const room = makeRoomRecord(code);
        rooms.set(code, room);
        player.name = Room.sanitizeName(msg.name);
        player.room = room;
        room.sockets.set(player.id, ws);
        Room.addPlayer(room, player);
        player.ready = true; // host is implicitly ready
        send(ws, { type: 'created', code, id: player.id });
        broadcast(room, Room.roomSnapshot(room));
        break;
      }
      case 'join': {
        if (player.room) return;
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        const room = rooms.get(code);
        if (!room) { send(ws, { type: 'error', error: 'room-not-found' }); return; }
        if (room.started) { send(ws, { type: 'error', error: 'run-already-started' }); return; }
        if (room.players.length >= Room.MAX_PLAYERS) { send(ws, { type: 'error', error: 'room-full' }); return; }
        player.name = Room.sanitizeName(msg.name);
        player.room = room;
        room.sockets.set(player.id, ws);
        Room.addPlayer(room, player);
        room.emptySince = null;
        send(ws, { type: 'joined', code, id: player.id });
        broadcast(room, { type: 'presence', event: 'join', id: player.id, name: player.name }, player.id);
        broadcast(room, Room.roomSnapshot(room));
        break;
      }
      case 'leave': {
        const room = player.room;
        if (!room) return;
        player.room = null;
        removePlayerEverywhere(room, player);
        send(ws, { type: 'left' });
        break;
      }
      default: {
        // In-room messages go through the shared room core.
        const room = player.room;
        if (!room) return;
        const directives = Room.handleMessage(room, player, msg);
        route(room, directives, player.id);
        break;
      }
    }
  });

  ws.on('close', () => {
    const room = player.room;
    if (!room) return;
    player.connected = false;
    player.room = null;
    removePlayerEverywhere(room, player);
  });
});

// Heartbeat: terminate dead connections so rooms don't leak.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
  // Reap empty rooms older than 2 minutes.
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.players.length === 0 && room.emptySince && now - room.emptySince > 2 * 60 * 1000) {
      rooms.delete(code);
    }
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, HOST, () => {
  console.log('Synergy Survival co-op server listening on http://' + HOST + ':' + PORT);
  console.log('WebSocket endpoint: ws://' + HOST + ':' + PORT + '/ws');
});

module.exports = { server, rooms };

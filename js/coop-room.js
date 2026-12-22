'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   SYNERGY SURVIVAL — Co-op room core (shared, transport-agnostic)
   Pure room/state logic used by BOTH:
     · server/server.js  (Node WebSocket relay, self-hosted)
     · js/multiplayer.js (in-browser host over PeerJS/WebRTC, GitHub Pages)
   No I/O, no timers, no sockets — just state + message handling, so the two
   transports behave identically. Exposed as a CommonJS module for the server
   and as window.CoopRoom for the browser.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CoopRoom = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  var MAX_PLAYERS = 4;
  var ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/L/O/0/1

  function makeRoomCode(rng) {
    rng = rng || Math.random;
    var code = '';
    for (var j = 0; j < 4; j++) code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)];
    return code;
  }

  var CONTROL_CHARS = new RegExp('[\\u0000-\\u001f<>&"\']', 'g');
  function sanitizeName(raw) {
    var s = String(raw == null ? '' : raw).replace(CONTROL_CHARS, '').trim().slice(0, 16);
    return s || 'Associate';
  }

  function clampNum(v, min, max, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function teamQuotaFor(day, count) {
    // Same formula everywhere: more than solo, less than N× solo.
    return Math.round((3 + day) * (1 + 0.6 * (count - 1)));
  }

  function publicPlayer(p) {
    return {
      id: p.id, name: p.name, hue: p.hue, ready: p.ready,
      isHost: p.isHost, connected: p.connected, state: p.state,
    };
  }

  function createRoom(code) {
    return {
      code: code,
      players: [],          // array of player records (plain objects)
      hostId: null,
      started: false,
      day: 1,
      teamTasks: 0,
      teamQuota: 4,
    };
  }

  function findPlayer(room, id) {
    for (var i = 0; i < room.players.length; i++) if (room.players[i].id === id) return room.players[i];
    return null;
  }

  function roomSnapshot(room) {
    return {
      type: 'room',
      code: room.code,
      hostId: room.hostId,
      started: room.started,
      day: room.day,
      teamTasks: room.teamTasks,
      teamQuota: room.teamQuota,
      players: room.players.map(publicPlayer),
    };
  }

  function addPlayer(room, player) {
    room.players.push(player);
    if (!room.hostId) { room.hostId = player.id; player.isHost = true; }
    return player;
  }

  function removePlayer(room, playerId) {
    var idx = -1;
    for (var i = 0; i < room.players.length; i++) if (room.players[i].id === playerId) { idx = i; break; }
    if (idx === -1) return { removed: null, newHostId: room.hostId, empty: room.players.length === 0 };
    var removed = room.players.splice(idx, 1)[0];
    if (room.players.length === 0) {
      room.hostId = null;
      return { removed: removed, newHostId: null, empty: true };
    }
    if (room.hostId === playerId) {
      var next = null;
      for (var j = 0; j < room.players.length; j++) if (room.players[j].connected) { next = room.players[j]; break; }
      if (!next) next = room.players[0];
      room.hostId = next.id;
      next.isHost = true;
    }
    return { removed: removed, newHostId: room.hostId, empty: false };
  }

  /* Handle one inbound message. `player` is the sender (must already be in the
     room, except for 'create'/'join' which are handled by the caller).
     `sink(toId, message)` is called for each outbound message; use toId === null
     to broadcast to everyone including the sender's peers (server decides).
     Returns an array of { to, message } directives for the caller to route.   */
  function handleMessage(room, player, msg) {
    var out = [];
    if (!msg || typeof msg.type !== 'string') return out;
    switch (msg.type) {
      case 'ready': {
        if (room.started) return out;
        player.ready = !!msg.ready;
        out.push({ to: '*', message: roomSnapshot(room) });
        return out;
      }
      case 'start': {
        if (room.hostId !== player.id || room.started) return out;
        room.started = true;
        room.day = 1;
        room.teamTasks = 0;
        room.teamQuota = teamQuotaFor(1, room.players.length);
        for (var i = 0; i < room.players.length; i++) room.players[i].state = null;
        out.push({ to: '*', message: { type: 'start', day: room.day, teamQuota: room.teamQuota } });
        out.push({ to: '*', message: roomSnapshot(room) });
        return out;
      }
      case 'state': {
        if (!room.started) return out;
        var s = msg.state;
        if (!s || typeof s !== 'object') return out;
        var loc = ['home', 'office', 'commute', 'burger', 'park'].indexOf(s.loc) !== -1 ? s.loc : 'home';
        player.state = {
          loc: loc,
          x: Math.round(clampNum(s.x, -2, 40, 6) * 100) / 100,
          y: Math.round(clampNum(s.y, -2, 40, 6) * 100) / 100,
          yaw: Math.round(clampNum(s.yaw, -Math.PI * 2, Math.PI * 2, 0) * 1000) / 1000,
          moving: !!s.moving,
          seated: !!s.seated,
          name: player.name,
          hue: player.hue,
          tasks: clampNum(s.tasks, 0, 9999, 0) | 0,
          day: clampNum(s.day, 1, 99, room.day) | 0,
        };
        // Broadcast to everyone EXCEPT the sender (caller passes senderId to filter).
        out.push({ to: '*others', from: player.id, message: { type: 'state', id: player.id, state: player.state } });
        return out;
      }
      case 'task': {
        if (!room.started) return out;
        var n = clampNum(msg.count, 1, 10, 1) | 0;
        room.teamTasks += n;
        out.push({ to: '*', message: { type: 'teamTasks', teamTasks: room.teamTasks, teamQuota: room.teamQuota, by: player.name, n: n, id: player.id } });
        return out;
      }
      case 'chat': {
        var text = String(msg.text || '').replace(CONTROL_CHARS, ' ').trim().slice(0, 140);
        if (!text) return out;
        out.push({ to: '*', message: { type: 'chat', id: player.id, name: player.name, text: text } });
        return out;
      }
      case 'day': {
        var runOver = !!msg.runOver;
        var fromHost = room.hostId === player.id;
        if (!fromHost && !runOver) return out; // only the host advances the calendar
        var day = clampNum(msg.day, 1, 99, room.day) | 0;
        if (fromHost && day > room.day) {
          room.day = day;
          if (msg.resetQuota !== false) room.teamTasks = 0;
          room.teamQuota = teamQuotaFor(day, room.players.length);
        }
        if (runOver) room.started = false;
        out.push({ to: '*others', from: player.id, message: { type: 'day', day: room.day, teamTasks: room.teamTasks, teamQuota: room.teamQuota, runOver: runOver, kind: typeof msg.kind === 'string' ? msg.kind : undefined, from: player.id } });
        return out;
      }
      default:
        return out;
    }
  }

  return {
    MAX_PLAYERS: MAX_PLAYERS,
    makeRoomCode: makeRoomCode,
    sanitizeName: sanitizeName,
    clampNum: clampNum,
    teamQuotaFor: teamQuotaFor,
    createRoom: createRoom,
    addPlayer: addPlayer,
    removePlayer: removePlayer,
    findPlayer: findPlayer,
    roomSnapshot: roomSnapshot,
    handleMessage: handleMessage,
  };
}));

'use strict';
/* Integration test for the co-op server: spins up the real HTTP+WS server on an
   ephemeral port and drives two clients through a full room lifecycle. */
const assert = require('assert');
const path = require('path');
process.env.PORT = '0'; // ephemeral
const { server, rooms } = require(path.join('..', 'server', 'server.js'));
const WebSocket = require('ws');

let failures = 0;
function check(name, cond) {
  if (cond) console.log('  ok  ' + name);
  else { failures++; console.error('FAIL  ' + name); }
}

function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    inbox.push(msg);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(msg)) { waiters[i].resolve(msg); waiters.splice(i, 1); }
    }
  });
  return {
    ws,
    send: (o) => ws.send(JSON.stringify(o)),
    open: () => new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); }),
    waitFor: (pred, timeout = 3000) => new Promise((resolve, reject) => {
      const hit = inbox.find(pred);
      if (hit) return resolve(hit);
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => reject(new Error('timeout waiting for message; got: ' + JSON.stringify(inbox))), timeout);
    }),
  };
}

(async () => {
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  console.log('test server on port', port);

  // static file serving
  const indexRes = await fetch(`http://127.0.0.1:${port}/index.html`);
  check('serves index.html', indexRes.status === 200 && (await indexRes.text()).includes('SYNERGY'));
  const blocked = await fetch(`http://127.0.0.1:${port}/server/server.js`);
  check('blocks /server/', blocked.status === 404);
  const blockedPkg = await fetch(`http://127.0.0.1:${port}/package.json`);
  check('blocks package.json', blockedPkg.status === 404);
  const traversal = await fetch(`http://127.0.0.1:${port}/../package.json`);
  check('blocks path traversal', traversal.status === 404 || traversal.status === 400);

  const a = client(port); await a.open();
  const b = client(port); await b.open();

  const helloA = await a.waitFor(m => m.type === 'hello');
  check('hello received', !!helloA.id);

  // A creates room
  a.send({ type: 'create', name: 'Alice' });
  const created = await a.waitFor(m => m.type === 'created');
  check('room created with 4-char code', /^[A-Z2-9]{4}$/.test(created.code));

  // B joins with lowercase code (should normalize)
  b.send({ type: 'join', name: 'Bob', code: created.code.toLowerCase() });
  const joined = await b.waitFor(m => m.type === 'joined');
  check('join works (case-insensitive code)', joined.code === created.code);

  // Both should now see a 2-player roster
  const roomA = await a.waitFor(m => m.type === 'room' && m.players.length === 2);
  check('roster shows 2 players', roomA.players.length === 2);
  check('host flagged', roomA.players.find(p => p.isHost).name === 'Alice');

  // Non-host cannot start
  b.send({ type: 'start' });
  await new Promise(r => setTimeout(r, 150));
  check('non-host cannot start', !rooms.get(created.code).started);

  // Host starts
  a.send({ type: 'start' });
  const startB = await b.waitFor(m => m.type === 'start');
  check('start broadcast with team quota', startB.teamQuota > 0 && startB.day === 1);

  // State relay
  a.send({ type: 'state', state: { loc: 'office', x: 3.2, y: 4.1, yaw: 1.2, moving: true, name: 'Alice', tasks: 0, day: 1 } });
  const st = await b.waitFor(m => m.type === 'state');
  check('state relayed with validation', st.state.loc === 'office' && Math.abs(st.state.x - 3.2) < 0.01 && st.state.name === 'Alice');

  // Garbage state is sanitized
  a.send({ type: 'state', state: { loc: 'moon', x: 99999, y: -99999, yaw: 99, moving: 'yes' } });
  const st2 = await b.waitFor(m => m.type === 'state' && m.state.loc === 'home');
  check('invalid location clamped to safe default', st2.state.loc === 'home' && st2.state.x <= 40 && st2.state.y >= -2);

  // Task accounting
  a.send({ type: 'task', count: 2 });
  b.send({ type: 'task', count: 1 });
  const t1 = await b.waitFor(m => m.type === 'teamTasks' && m.teamTasks === 2);
  const t2 = await a.waitFor(m => m.type === 'teamTasks' && m.teamTasks === 3);
  check('team task counter accumulates', t1.teamTasks === 2 && t2.teamTasks === 3);

  // Chat relay + sanitization
  a.send({ type: 'chat', text: 'hello <b>team</b>' });
  const chat = await b.waitFor(m => m.type === 'chat');
  check('chat relayed', chat.text.includes('hello'));

  // Host day advance resets team counter
  a.send({ type: 'day', day: 2, resetQuota: true });
  const dayMsg = await b.waitFor(m => m.type === 'day');
  check('day advanced resets quota', dayMsg.day === 2 && dayMsg.teamTasks === 0 && dayMsg.teamQuota > 0);

  // Disconnect cleanup
  a.ws.close();
  await new Promise(r => setTimeout(r, 300));
  const room = rooms.get(created.code);
  check('host left, room keeps remaining player or empty room cleaned', !room || room.players.length <= 1);

  a.ws.terminate(); b.ws.terminate();
  server.close();
  console.log(failures === 0 ? '\nALL SERVER TESTS PASSED' : `\n${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST ERROR:', e); process.exit(1); });

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
after(() => server.close());
const { createGame, stepGame, startSecondHalf, buildHud } = await server.ssrLoadModule('/src/game/engine.ts');
const { createInput, BALL_R, CY, PITCH } = await server.ssrLoadModule('/src/game/config.ts');
const { buildSnapshot, applySnapshot, NetSession } = await server.ssrLoadModule('/src/game/netplay.ts');
const { saveProfiles, loadProfiles } = await server.ssrLoadModule('/src/game/friends.ts');

function advance(game, until, limit = 12000) {
  const p1 = createInput();
  const p2 = createInput();
  for (let n = 0; n < limit && !until(); n++) stepGame(game, p1, 1 / 60, p2);
  assert.ok(until(), `simulation did not reach target (phase: ${game.phase})`);
}

test('live match starts, halts at halftime, flips kickoff and reaches full-time', () => {
  const game = createGame({ minutes: 0.15, twoPlayer: true });
  assert.equal(game.phase, 'kickoff');
  const kickoff = game.kickoffTeam;
  advance(game, () => game.phase === 'halftime');
  const pausedClock = game.matchTime;
  stepGame(game, createInput(), 1 / 60, createInput());
  assert.equal(game.matchTime, pausedClock);
  startSecondHalf(game);
  assert.equal(game.half, 2);
  assert.equal(game.kickoffTeam, 1 - kickoff);
  advance(game, () => game.phase === 'fulltime');
  const hud = buildHud(game);
  assert.equal(hud.phase, 'fulltime');
  const finalClock = game.matchTime;
  stepGame(game, createInput(), 1 / 60, createInput());
  assert.equal(game.matchTime, finalClock);
});

test('live engine waits for the entire ball to cross the goal line', () => {
  const game = createGame({ twoPlayer: true });
  advance(game, () => game.phase === 'playing');
  Object.assign(game.ball, {
    x: PITCH.right + BALL_R / 2, y: CY, z: 0,
    ownerId: null, vx: 0, vy: 0, vz: 0, noCatchUntil: Infinity,
  });
  stepGame(game, createInput(), 1 / 60, createInput());
  assert.equal(game.stats.goals[0], 0);
  game.ball.x = PITCH.right + BALL_R + 1;
  stepGame(game, createInput(), 1 / 60, createInput());
  assert.equal(game.stats.goals[0], 1);
  assert.equal(game.phase, 'goal');
});

test('resetting a held shot cancels its charge without taking a shot', () => {
  const game = createGame({ twoPlayer: true });
  advance(game, () => game.phase === 'playing');
  const player = game.players.find(p => p.id === game.ctrl[0].controlledId);
  assert.ok(player);
  Object.assign(game.ball, { ownerId: player.id, x: player.x, y: player.y, z: 0 });
  const held = createInput();
  held.shootHeld = true;
  stepGame(game, held, 1 / 60, createInput());
  assert.equal(game.ctrl[0].charging, true);
  stepGame(game, createInput(), 1 / 60, createInput());
  assert.equal(game.ctrl[0].charging, false);
  assert.equal(game.ctrl[0].charge, 0);
  assert.equal(game.stats.shots[0], 0);
});

test('guest finds host-controlled roster IDs even after unrelated local matches', () => {
  const host = createGame({ twoPlayer: true });
  createGame();
  createGame();
  const guest = createGame({ twoPlayer: true });
  host.goalScorerId = host.players[3].id;
  host.ctrl[0].controlledId = host.players[2].id;
  host.ctrl[1].controlledId = host.players[9].id;
  host.phase = 'playing';
  host.matchTime = 23;
  host.stats.goals = [2, 1];
  host.ball.ownerId = host.players[9].id;
  host.ctrl[1].charging = true;
  host.ctrl[1].charge = 0.64;
  const events = [{ type: 'kick', power: 0.5 }];
  const snapshot = JSON.parse(JSON.stringify(buildSnapshot(host, events)));
  applySnapshot(guest, snapshot);
  assert.equal(guest.phase, 'playing');
  assert.equal(guest.matchTime, 23);
  assert.deepEqual(guest.stats.goals, [2, 1]);
  assert.equal(guest.ball.ownerId, guest.players[9].id);
  assert.equal(guest.ctrl[1].charging, true);
  assert.equal(guest.ctrl[1].charge, 0.64);
  assert.deepEqual(snapshot.ev, events);
  assert.equal(guest.players.find(p => p.id === guest.goalScorerId), guest.players[3]);
  assert.equal(guest.players.find(p => p.id === guest.ctrl[0].controlledId), guest.players[2]);
  assert.equal(guest.players.find(p => p.id === guest.ctrl[1].controlledId), guest.players[9]);
});

test('device-local profiles are not reused by another signed-in account', () => {
  const original = globalThis.localStorage;
  const map = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem: (key, value) => map.set(key, value),
    getItem: (key) => map.get(key) ?? null,
  } });
  try {
    saveProfiles([{ name: 'Guest' }]);
    saveProfiles([{ name: 'Account A' }], 'a');
    assert.equal(loadProfiles('a')[0].name, 'Account A');
    assert.equal(loadProfiles()[0].name, 'Guest');
    assert.deepEqual(loadProfiles('b'), []);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
  }
});


test('peer transport orders start, pause, snapshots and input edges and releases handlers on close', () => {
  const sent = [];
  const channel = { readyState: 'open', bufferedAmount: 0, send: (data) => sent.push(JSON.parse(data)), close() { this.readyState = 'closed'; } };
  const options = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, 'RTCPeerConnection');
  Object.defineProperty(globalThis, 'RTCPeerConnection', { configurable: true, value: class {
    createDataChannel(label, opts) { options.push(label, opts); return channel; }
    close() { this.closed = true; }
  } });
  try {
    const host = new NetSession('host', 'Home');
    channel.onopen();
    assert.deepEqual(options, ['gr26-reliable', { ordered: true }]);
    const start = { t: 'start', cfg: { home: 0, away: 1, minutes: 3, difficulty: 'pro', weather: 'day', formation: '2-3-1' } };
    const snap = { t: 'snap', s: buildSnapshot(createGame(), []) };
    host.send(start);
    host.send(snap);
    channel.bufferedAmount = 65536;
    assert.equal(host.send(snap), false);
    assert.equal(host.send({ t: 'in', d: [0, 0, 0, 0] }), false);
    assert.equal(host.send({ t: 'pause', v: true }), true);
    assert.equal(host.send({ t: 'pause', v: false }), true);
    assert.equal(host.send({ t: 'e', k: 'rel' }), true);
    assert.deepEqual(sent.map(m => m.t), ['hello', 'start', 'snap', 'pause', 'pause', 'e']);
    assert.deepEqual(sent.filter(m => m.t === 'pause').map(m => m.v), [true, false]);
    let delivered = 0;
    host.onMsg = () => delivered++;
    const receive = channel.onmessage;
    receive({ data: JSON.stringify({ t: 'pause', v: true }) });
    assert.equal(delivered, 1);
    host.close();
    host.close();
    receive({ data: JSON.stringify(start) });
    assert.equal(delivered, 1);
    assert.equal(host.send({ t: 'pause', v: false }), false);
    assert.equal(host.pc.closed, true);
    assert.equal(channel.onmessage, null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'RTCPeerConnection', original);
    else delete globalThis.RTCPeerConnection;
  }
});

test('peer transport drops oversized and malformed payloads and fails a message flood', () => {
  const closed = [];
  const channel = {
    readyState: 'open', bufferedAmount: 0, send() {},
    close() { this.readyState = 'closed'; },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'RTCPeerConnection');
  const originalNow = Date.now;
  Date.now = () => 1_000_000;
  Object.defineProperty(globalThis, 'RTCPeerConnection', {
    configurable: true,
    value: class {
      createDataChannel() { return channel; }
      close() { this.closed = true; }
    },
  });
  try {
    const host = new NetSession('host', 'Home');
    channel.onopen();
    let delivered = 0;
    host.onMsg = () => delivered++;
    host.onClose = () => closed.push(host.status);
    const receive = channel.onmessage;
    receive({ data: 'x'.repeat(250001) });
    receive({ data: '{not json' });
    receive({ data: JSON.stringify({ t: 'ping', ts: 1 }) });
    assert.equal(delivered, 1, 'oversized and malformed payloads are ignored');
    for (let i = 0; i < 257; i++) receive({ data: JSON.stringify({ t: 'ping', ts: i }) });
    assert.equal(host.status, 'connected', 'messages up to the limit still arrive');
    assert.equal(delivered, 258);
    receive({ data: JSON.stringify({ t: 'ping', ts: 999 }) });
    assert.equal(host.status, 'error');
    assert.equal(host.errorReason, 'Peer sent too many network messages');
    assert.equal(delivered, 258, 'the message over the limit is not delivered');
    assert.deepEqual(closed, ['error']);
    assert.equal(host.pc.closed, true);
  } finally {
    Date.now = originalNow;
    if (original) Object.defineProperty(globalThis, 'RTCPeerConnection', original);
    else delete globalThis.RTCPeerConnection;
  }
});

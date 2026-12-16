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
const { buildSnapshot, applySnapshot } = await server.ssrLoadModule('/src/game/netplay.ts');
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

test('guest finds host-controlled roster IDs even after unrelated local matches', () => {
  const host = createGame({ twoPlayer: true });
  createGame();
  createGame();
  const guest = createGame({ twoPlayer: true });
  host.goalScorerId = host.players[3].id;
  host.ctrl[0].controlledId = host.players[2].id;
  host.ctrl[1].controlledId = host.players[9].id;
  applySnapshot(guest, buildSnapshot(host, []));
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

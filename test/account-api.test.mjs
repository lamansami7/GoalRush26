import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { accountMiddleware, normalizeUsername } from '../server/accounts.mjs';
import { makeAccountFixture } from './auth-fixture.mjs';

async function run(t) {
  const fixture = makeAccountFixture();
  const middleware = accountMiddleware(fixture.backend, { secure: true, origin: 'https://game.example.test' });
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {
    fixture,
    async request(action, body, cookie, origin = 'https://game.example.test') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/account/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { ...(body ? { 'Content-Type': 'application/json', Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: body && JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      return { status: response.status, data: await response.json(), cookie: setCookie?.split(';')[0], setCookie, cache: response.headers.get('cache-control') };
    },
  };
}

const pw = 'fixture-only-1234';

test('usernames have a canonical ASCII format', () => {
  assert.equal(normalizeUsername('  Player_007 '), 'player_007');
  for (const input of [undefined, 'ab', 'a'.repeat(21), 'two words', 'façade', 'test@example.test']) assert.equal(normalizeUsername(input), null);
});

test('username signup is unique, rotates opaque sessions and login preserves identity and progress across devices', async t => {
  const { fixture, request } = await run(t);
  const create = { username: 'Home_10', password: pw, confirmation: pw };
  assert.equal((await request('signup', { ...create, confirmation: 'unmatched' })).status, 400);
  const [first, duplicate] = (await Promise.all([request('signup', create), request('signup', { ...create, username: 'home_10' })])).sort((a, b) => a.status - b.status);
  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 409);
  assert.match(first.setCookie, /HttpOnly; Secure/);
  assert.match(first.setCookie, /SameSite=Strict/);
  assert.equal(first.cache, 'no-store');
  assert.doesNotMatch(JSON.stringify(first.data), /email|password|token/i);
  assert.notEqual([...fixture.sessions.keys()][0], first.cookie.split('=')[1]);
  assert.equal((await request('session', undefined, first.cookie)).data.profile.username, 'home_10');
  const playerId = first.data.profile.id;
  await request('profile', { playerId, avatar: 'glove', favoriteClub: 'azure' }, first.cookie);
  const result = { id: randomUUID(), kind: 'match', scored: 2, conceded: 1, playerId };
  assert.equal((await request('progress', result, first.cookie)).status, 200);
  assert.equal((await request('progress', result, first.cookie)).status, 200);
  const second = await request('login', { username: 'HOME_10', password: pw });
  assert.notEqual(first.cookie, second.cookie);
  assert.equal(second.data.profile.id, playerId);
  assert.equal(second.data.profile.favorite_club, 'azure');
  assert.equal(second.data.profile.total_matches, 1);
  assert.equal(second.data.profile.goals, 2);
  assert.equal((await request('logout', { playerId: randomUUID() }, first.cookie)).status, 403);
  assert.equal((await request('logout', { playerId }, first.cookie)).status, 200);
  assert.equal((await request('session', undefined, first.cookie)).data.profile, null);
  assert.equal((await request('session', undefined, second.cookie)).data.profile.id, playerId);
  const retained = [...fixture.sessions.values()][0];
  retained.expiresAt = new Date(0).toISOString();
  assert.equal((await request('session', undefined, second.cookie)).data.profile, null);
});

test('linked accounts keep their identifier; invalid credentials, origin violations and foreign progress are rejected', async t => {
  const { fixture, request } = await run(t);
  const legacy = fixture.seed('original', 'old-pass');
  const other = fixture.seed('another', pw);
  const bad = await request('login', { username: 'original', password: 'wrong' });
  const missing = await request('login', { username: 'missing', password: 'wrong' });
  assert.equal(bad.status, 401);
  assert.deepEqual(bad.data, missing.data);
  assert.equal((await request('login', { username: 'original', password: 'old-pass' }, undefined, 'https://not-the-game.test')).status, 403);
  const loggedIn = await request('login', { username: 'original', password: 'old-pass' });
  assert.equal(loggedIn.data.profile.id, legacy.id);
  assert.equal((await request('progress', { playerId: other.id, id: randomUUID(), kind: 'trophy', scored: 0, conceded: 0 }, loggedIn.cookie)).status, 403);
  assert.equal(other.trophies, 0);
  assert.equal((await request('profile', { playerId: legacy.id, avatar: 'ball', favoriteClub: 'azure' })).status, 401);
  assert.equal((await request('recover', { username: 'original' })).status, 404);
  for (let i = 0; i < 27; i++) await request('login', { username: 'original', password: 'wrong' });
  assert.equal((await request('login', { username: 'original', password: 'old-pass' })).status, 429);
});

test('password guessing is limited per account, not only per source address', async t => {
  const { fixture, request } = await run(t);
  fixture.seed('guarded', 'correct-horse-1234');
  fixture.seed('bystander', pw);
  for (let i = 0; i < 10; i++) assert.equal((await request('login', { username: 'guarded', password: `wrong-${i}` })).status, 401);
  // The source address still has budget, but the account bucket is exhausted:
  // even the correct password must wait out the window.
  assert.equal((await request('login', { username: 'guarded', password: 'correct-horse-1234' })).status, 429);
  // Another name from the same address is unaffected, proving the lock is
  // keyed to the account rather than the address.
  assert.equal((await request('login', { username: 'bystander', password: pw })).status, 200);
  // The limit applies to unknown names too, so 429s never confirm existence.
  for (let i = 0; i < 10; i++) await request('login', { username: 'ghost_player', password: 'wrong' });
  assert.equal((await request('login', { username: 'ghost_player', password: 'anything-guess' })).status, 429);
});

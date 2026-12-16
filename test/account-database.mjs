import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL semantics in WASM; the Supabase auth.users boundary is stubbed.
// This runs the exact migration, not a reimplementation of the SQL policies.
test('username migration preserves legacy users, creates profiles atomically and restricts database access', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const legacy = 'ac85d2b5-5895-49ed-8e01-214215a91780';
  const newPlayer = '06fe01e2-683f-4db2-9957-4aa275acfe7b';
  const second = '48aa41a8-f2e3-4ae2-873e-7c7dbf1397ff';
  const resultId = '4bda494e-5a55-4638-9234-6ad6532a4f19';
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    insert into auth.users (id, raw_app_meta_data) values ('${legacy}', '{}');
  `);
  const migration = new URL('../supabase/migrations/202612160001_username_accounts.sql', import.meta.url);
  await db.exec(await readFile(migration, 'utf8'));
  assert.equal((await db.query('select id from auth.users')).rows[0].id, legacy);
  assert.equal((await db.query('select id from public.player_profiles')).rows.length, 0);
  await db.query('insert into auth.users values ($1, $2, $3)', [newPlayer, { goal_rush_username: 'pitch_7' }, {}]);
  // User-controlled metadata is not a provisioning or account-linking credential.
  await db.query('insert into auth.users values ($1, $2, $3)', [second, {}, { goal_rush_username: 'injected' }]);
  await assert.rejects(db.query('insert into auth.users values ($1, $2, $3)', [resultId, { goal_rush_username: 'pitch_7' }, {}]), error => error.code === '23505');
  assert.equal((await db.query('select id from auth.users where id = $1', [resultId])).rows.length, 0);
  assert.deepEqual((await db.query('select id, username from public.player_profiles')).rows, [{ id: newPlayer, username: 'pitch_7' }]);

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    for (const table of ['player_profiles', 'player_sessions', 'player_auth_limits', 'player_progress_events']) {
      await assert.rejects(db.query(`select * from public.${table}`), error => error.code === '42501');
    }
    await assert.rejects(db.query('select public.record_player_progress($1, $2, $3, 1, 0)', [newPlayer, resultId, 'match']), error => error.code === '42501');
    await db.exec('reset role');
  }
  assert.equal((await db.query("select count(*)::int as n from pg_class where relname like 'player_%' and relrowsecurity")).rows[0].n, 4);
  await db.exec('set role service_role');
  for (let i = 0; i < 2; i++) await db.query('select public.record_player_progress($1, $2, $3, 3, 0)', [newPlayer, resultId, 'match']);
  const result = await db.query('select total_matches, wins, goals, achievements from public.player_profiles where id = $1', [newPlayer]);
  assert.deepEqual(result.rows[0], { total_matches: 1, wins: 1, goals: 3, achievements: ['first-win'] });
  const attempts = [];
  for (let i = 0; i < 3; i++) attempts.push((await db.query("select public.consume_player_auth_attempt('test', 2) as allowed")).rows[0].allowed);
  assert.deepEqual(attempts, [true, true, false]);
});

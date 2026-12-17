/**
 * Instant-replay playback tests (Category 5). Pure logic from src/game/replay.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceReplay } from '../src/game/replay.ts';

const mk = (n, extra = {}) => ({ i: 0, speed: 0.44, paused: false, frames: new Array(n).fill(0), ...extra });

test('replay advances at speed * 60 frames per second', () => {
  const rp = mk(200);
  advanceReplay(rp, 1 / 60);
  assert.ok(Math.abs(rp.i - 0.44) < 1e-9);
});

test('paused replay does not move, and resumes from the same cursor', () => {
  const rp = mk(200);
  for (let k = 0; k < 10; k++) advanceReplay(rp, 1 / 60);
  const at = rp.i;
  rp.paused = true;
  for (let k = 0; k < 100; k++) assert.equal(advanceReplay(rp, 1 / 60), false);
  assert.equal(rp.i, at);
  rp.paused = false;
  advanceReplay(rp, 1 / 60);
  assert.ok(rp.i > at);
});

test('replay reports completion at the final frame', () => {
  const rp = mk(10, { i: 8.9 });
  assert.equal(advanceReplay(rp, 1 / 60), true);
});

test('a large time step reaches the end and reports completion', () => {
  const rp = mk(50);
  assert.equal(advanceReplay(rp, 0.1), false);
  assert.equal(advanceReplay(rp, 10), true);
});

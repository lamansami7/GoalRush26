/**
 * Audio level settings tests (Category 6). Pure logic from src/game/audioSettings.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUDIO_LEVELS_KEY,
  DEFAULT_AUDIO_LEVELS,
  clampLevel,
  parseAudioLevels,
  setLevel,
} from '../src/game/audioSettings.ts';

test('clampLevel keeps values in [0, 1] and falls back on junk', () => {
  assert.equal(clampLevel(0.5, 0.2), 0.5);
  assert.equal(clampLevel(-3, 0.2), 0);
  assert.equal(clampLevel(9, 0.2), 1);
  assert.equal(clampLevel('0.4', 0.2), 0.4);
  assert.equal(clampLevel(NaN, 0.2), 0.2);
  assert.equal(clampLevel(undefined, 0.2), 0.2);
});

test('parseAudioLevels returns defaults for missing or corrupt storage', () => {
  assert.deepEqual(parseAudioLevels(null), DEFAULT_AUDIO_LEVELS);
  assert.deepEqual(parseAudioLevels(''), DEFAULT_AUDIO_LEVELS);
  assert.deepEqual(parseAudioLevels('{not json'), DEFAULT_AUDIO_LEVELS);
  assert.deepEqual(parseAudioLevels('null'), DEFAULT_AUDIO_LEVELS);
  assert.deepEqual(parseAudioLevels('42'), DEFAULT_AUDIO_LEVELS);
});

test('parseAudioLevels reads valid saved levels and clamps bad fields per key', () => {
  const out = parseAudioLevels(JSON.stringify({ master: 0.3, crowd: 2, sfx: 'x', commentary: 0 }));
  assert.equal(out.master, 0.3);
  assert.equal(out.crowd, 1);
  assert.equal(out.sfx, DEFAULT_AUDIO_LEVELS.sfx);
  assert.equal(out.commentary, 0);
});

test('setLevel changes one channel and leaves the others alone', () => {
  const next = setLevel(DEFAULT_AUDIO_LEVELS, 'crowd', 0.25);
  assert.equal(next.crowd, 0.25);
  assert.equal(next.master, DEFAULT_AUDIO_LEVELS.master);
  assert.equal(next.sfx, DEFAULT_AUDIO_LEVELS.sfx);
  assert.equal(next.commentary, DEFAULT_AUDIO_LEVELS.commentary);
  assert.notEqual(next, DEFAULT_AUDIO_LEVELS);
});

test('settings key is namespaced and stable', () => {
  assert.equal(AUDIO_LEVELS_KEY, 'goalrush26_audio');
});

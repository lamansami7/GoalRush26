/**
 * UI preference tests (Category 7). Pure logic from src/game/uiPrefs.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  UI_PREFS_KEY,
  defaultUiPrefs,
  parseUiPrefs,
  resolveTouch,
  serializeUiPrefs,
} from '../src/game/uiPrefs.ts';

test('defaults follow the system reduced-motion preference', () => {
  assert.equal(defaultUiPrefs(true).reducedMotion, true);
  assert.equal(defaultUiPrefs(false).reducedMotion, false);
  assert.equal(defaultUiPrefs(false).screenShake, true);
  assert.equal(defaultUiPrefs(false).touchControls, 'auto');
});

test('missing or corrupt storage yields defaults', () => {
  assert.deepEqual(parseUiPrefs(null, false), defaultUiPrefs(false));
  assert.deepEqual(parseUiPrefs('{bad', true), defaultUiPrefs(true));
  assert.deepEqual(parseUiPrefs('[]', false), defaultUiPrefs(false));
});

test('valid saved values round-trip', () => {
  const p = { reducedMotion: true, screenShake: false, touchControls: 'on' };
  assert.deepEqual(parseUiPrefs(serializeUiPrefs(p), false), p);
});

test('bad fields fall back individually', () => {
  const out = parseUiPrefs(JSON.stringify({ reducedMotion: 'yes', screenShake: false, touchControls: 'maybe' }), true);
  assert.equal(out.reducedMotion, true);
  assert.equal(out.screenShake, false);
  assert.equal(out.touchControls, 'auto');
});

test('touch preference: explicit choice overrides device detection', () => {
  assert.equal(resolveTouch('on', false), true);
  assert.equal(resolveTouch('off', true), false);
  assert.equal(resolveTouch('auto', true), true);
  assert.equal(resolveTouch('auto', false), false);
});

test('storage key is namespaced', () => {
  assert.equal(UI_PREFS_KEY, 'goalrush26_ui');
});

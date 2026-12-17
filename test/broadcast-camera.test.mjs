/**
 * Broadcast camera tests (Category 5). Pure logic from src/game/camera.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMERA_LABEL, CAMERA_ORDER, CAMERA_PRESETS, nextCameraMode, stepCamera } from '../src/game/camera.ts';

test('V-key cycle visits all four modes and wraps', () => {
  assert.deepEqual(CAMERA_ORDER, ['broadcast', 'wide', 'close', 'tactical']);
  let m = 'broadcast';
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(m);
    m = nextCameraMode(m);
  }
  assert.deepEqual(seen, CAMERA_ORDER);
  assert.equal(m, 'broadcast');
});

test('every mode has a label and sane preset values', () => {
  for (const m of CAMERA_ORDER) {
    assert.ok(CAMERA_LABEL[m].length > 0);
    const p = CAMERA_PRESETS[m];
    assert.ok(p.zoom >= 1 && p.zoom <= 2, `${m} zoom`);
    assert.ok(p.smooth > 0 && p.maxSpeed > 0, `${m} rates`);
    assert.ok(p.followX >= 0 && p.followX <= 1 && p.followY >= 0 && p.followY <= 1, `${m} follow`);
  }
  // Broadcast keeps its original framing values
  assert.equal(CAMERA_PRESETS.broadcast.zoom, 1.13);
  assert.equal(CAMERA_PRESETS.broadcast.followX, 0.42);
  assert.equal(CAMERA_PRESETS.broadcast.followY, 0.28);
});

test('stepCamera converges on the target without overshoot', () => {
  const cam = { x: 0, y: 0 };
  for (let i = 0; i < 600; i++) stepCamera(cam, 500, -200, 1 / 60, 4.2, 1100);
  assert.ok(Math.abs(cam.x - 500) < 0.01);
  assert.ok(Math.abs(cam.y + 200) < 0.01);
});

test('stepCamera never moves faster than maxSpeed', () => {
  const cam = { x: 0, y: 0 };
  const dt = 1 / 60;
  let prev = { ...cam };
  for (let i = 0; i < 200; i++) {
    stepCamera(cam, 1e6, 0, dt, 50, 600);
    const d = Math.hypot(cam.x - prev.x, cam.y - prev.y);
    assert.ok(d <= 600 * dt + 1e-9, `step ${d} exceeds cap`);
    prev = { ...cam };
  }
});

test('stepCamera with zero or invalid dt is a no-op and never produces NaN', () => {
  const cam = { x: 10, y: 20 };
  stepCamera(cam, 500, 500, 0, 4.2, 1100);
  assert.deepEqual(cam, { x: 10, y: 20 });
  stepCamera(cam, 500, 500, NaN, 4.2, 1100);
  assert.deepEqual(cam, { x: 10, y: 20 });
  stepCamera(cam, 500, 500, 1 / 60, 4.2, 1100);
  assert.ok(Number.isFinite(cam.x) && Number.isFinite(cam.y));
});

test('a large target jump is eased, not snapped', () => {
  const cam = { x: 0, y: 0 };
  stepCamera(cam, 1000, 0, 1 / 60, 4.2, 1100);
  assert.ok(cam.x > 0 && cam.x < 100, `first step ${cam.x}`);
});

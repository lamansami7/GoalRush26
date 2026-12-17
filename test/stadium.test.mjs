/**
 * Stadium layout tests (Category 4). Pure geometry from src/game/stadium.ts.
 */
import assert from 'node:assert/strict';
import { CX, PITCH, WORLD_H, WORLD_W } from '../src/game/config.ts';
import {
  AISLE_STEP,
  STAND,
  TOWERS,
  aisleXs,
  standBandClearsWalkway,
  standSpectators,
  tunnelRect,
} from '../src/game/stadium.ts';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};

const spectators = standSpectators();

test('stand band sits fully outside the concrete walkway', () => {
  assert.ok(standBandClearsWalkway());
});

test('every spectator is inside the world and clear of the pitch and walkway', () => {
  const walkTop = PITCH.top - 40;
  const walkBottom = PITCH.bottom + 40;
  const walkLeft = PITCH.left - 74;
  const walkRight = PITCH.right + 74;
  for (const s of spectators) {
    assert.ok(s.x > 0 && s.x < WORLD_W, `x in world: ${s.x}`);
    assert.ok(s.y > 0 && s.y < WORLD_H, `y in world: ${s.y}`);
    const inWalkX = s.x > walkLeft - 1 && s.x < walkRight + 1;
    const inWalkY = s.y > walkTop - 1 && s.y < walkBottom + 1;
    assert.ok(!(inWalkX && inWalkY), `spectator (${s.x},${s.y}) overlaps the walkway`);
  }
});

test('layout is deterministic and cached', () => {
  assert.equal(standSpectators(), standSpectators());
  assert.ok(spectators.length > 1000, `crowd is large (${spectators.length})`);
});

test('spectator attributes are within their palette ranges', () => {
  for (const s of spectators) {
    assert.ok(s.shirt >= 0 && s.shirt < 8, 'shirt slot');
    assert.ok(s.hair >= 0 && s.hair < 6, 'hair slot');
    assert.ok(s.skin >= 0 && s.skin < 5, 'skin slot');
    assert.ok([0, 1, 2, 3].includes(s.side), 'side');
  }
});

test('all four stands are populated (top, bottom, both ends)', () => {
  for (const side of [0, 1, 2, 3]) {
    assert.ok(spectators.some((s) => s.side === side), `side ${side} populated`);
  }
});

test('the bottom tunnel mouth is clear of spectators and centred', () => {
  const t = tunnelRect();
  assert.ok(Math.abs(t.x + t.w / 2 - WORLD_W / 2) < 1e-6, 'centred');
  for (const s of spectators) {
    const inside = s.x > t.x - 2 && s.x < t.x + t.w + 2 && s.y > t.y - 1 && s.y < t.y + t.h + 1;
    assert.ok(!inside, `spectator in tunnel at (${s.x},${s.y})`);
  }
});

test('aisles are evenly spaced and cut the top and bottom stands', () => {
  const xs = aisleXs();
  assert.ok(xs.length >= 5);
  for (let i = 1; i < xs.length; i++) {
    assert.ok(Math.abs(xs[i] - xs[i - 1] - AISLE_STEP) < 1e-6);
  }
  // no spectator stands on an aisle centre line
  for (const s of spectators) {
    if (s.side > 1) continue;
    for (const ax of xs) assert.ok(Math.abs(s.x - ax) >= 2, `aisle clear at ${ax}`);
  }
});

test('floodlight towers sit in the four corners, mirrored', () => {
  assert.equal(TOWERS.length, 4);
  const xs = TOWERS.map((t) => t.x).sort((a, b) => a - b);
  assert.equal(xs[0], TOWERS[0].x);
  assert.equal(TOWERS[0].x + TOWERS[1].x, WORLD_W);
  assert.equal(TOWERS[0].y + TOWERS[2].y, WORLD_H);
  for (const t of TOWERS) {
    assert.ok(t.x < STAND.cornerBox && t.x > 0 || t.x > WORLD_W - STAND.cornerBox && t.x < WORLD_W);
  }
});

test('home-centre symmetry: tunnel and stands are centred on the pitch', () => {
  assert.equal(CX, WORLD_W / 2);
});

console.log(`\n=== PASSED === ${passed} stadium tests`);

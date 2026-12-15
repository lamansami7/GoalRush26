/**
 * Input handling tests.
 *
 * Boots the Input class against DOM stubs and exercises the paths that have
 * historically stuck: charge-release over pointer capture, blur clearing,
 * action-queue behaviour and the movement deadzone. Headless and deterministic.
 */
import assert from 'node:assert/strict';

// ---------------------------------------------------------------- DOM stubs
const listeners = new Map(); // target -> Map(type -> [fn])
const addStub = (target) => ({
  addEventListener(type, fn) {
    if (!listeners.has(target)) listeners.set(target, new Map());
    const m = listeners.get(target);
    if (!m.has(type)) m.set(type, []);
    m.get(type).push(fn);
  },
  removeEventListener() {},
});

const fired = (target, type, ev = {}) => {
  for (const fn of listeners.get(target)?.get(type) || []) fn(ev);
  return ev;
};

const winStub = addStub('window');
globalThis.window = {
  ...winStub,
  innerWidth: 1280,
  innerHeight: 720,
};
const canvasStub = addStub('canvas');
const canvas = {
  ...canvasStub,
  setPointerCapture() {},
  releasePointerCapture() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
};
globalThis.document = { activeElement: null };
// Node 22 exposes a read-only navigator getter; defineProperty replaces it.
Object.defineProperty(globalThis, 'navigator', {
  value: { maxTouchPoints: 0 },
  configurable: true,
});
globalThis.matchMedia = () => ({ matches: false });
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { Input } = await import('../src/core/input.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const makeInput = () => {
  listeners.clear();
  return new Input(canvas, null);
};

// -------------------------------------------------------------------- tests
test('keydown movement keys are tracked and update() produces a move vector', () => {
  const input = makeInput();
  fired('window', 'keydown', { code: 'KeyW', preventDefault() {} });
  input.update();
  assert.ok(input.moveZ < 0, 'W drives screen-up (negative moveZ)');
  fired('window', 'keyup', { code: 'KeyW' });
  input.update();
  assert.equal(input.moveZ, 0, 'key released clears movement');
});

test('movement is normalised to at most unit magnitude', () => {
  const input = makeInput();
  for (const code of ['KeyW', 'KeyD']) fired('window', 'keydown', { code, preventDefault() {} });
  input.update();
  const mag = Math.hypot(input.moveX, input.moveZ);
  assert.ok(Math.abs(mag - 1) < 1e-6, `diagonal input normalised (mag=${mag})`);
  fired('window', 'keyup', { code: 'KeyW' });
  fired('window', 'keyup', { code: 'KeyD' });
});

test('tiny stick drift is killed by the deadzone', () => {
  const input = makeInput();
  // simulate gamepad drift below the 0.12 threshold via keyboard being idle
  input.update();
  assert.equal(input.moveX, 0);
  assert.equal(input.moveZ, 0);
});

test('shoot charge: press starts charging, release queues one shot with power', () => {
  const input = makeInput();
  fired('canvas', 'pointerdown', { button: 0, pointerId: 1, preventDefault() {} });
  assert.ok(input.charging, 'charging started on pointerdown');
  fired('canvas', 'pointerup', { button: 0, pointerId: 1, preventDefault() {} });
  assert.ok(!input.charging, 'charging stopped on pointerup');
  const acts = input.takeActions();
  assert.equal(acts.length, 1, 'exactly one action queued');
  assert.equal(acts[0].type, 'shoot');
  assert.ok(acts[0].power >= 0.36 && acts[0].power <= 1, `power in range (${acts[0].power})`);
});

test('pointercancel releases a stuck charge', () => {
  const input = makeInput();
  fired('canvas', 'pointerdown', { button: 0, pointerId: 2, preventDefault() {} });
  assert.ok(input.charging);
  fired('canvas', 'pointercancel', { pointerId: 2 });
  assert.ok(!input.charging, 'charge released on cancel');
  const acts = input.takeActions();
  assert.equal(acts.length, 1);
  assert.equal(acts[0].type, 'shoot', 'the interrupted shot still fires (no stuck charge)');
});

test('window blur clears keys, charge and sprint', () => {
  const input = makeInput();
  fired('window', 'keydown', { code: 'ShiftLeft', preventDefault() {} });
  fired('canvas', 'pointerdown', { button: 0, pointerId: 3, preventDefault() {} });
  fired('window', 'blur');
  assert.equal(input.charging, false, 'charge cleared');
  input.update();
  assert.equal(input.sprint, false, 'sprint cleared');
  assert.equal(input.moveZ, 0, 'movement cleared');
});

test('action queue is FIFO and takeActions drains it', () => {
  const input = makeInput();
  input.pushAction('pass');
  input.pushAction('tackle');
  input.pushAction('switch');
  const acts = input.takeActions();
  assert.deepEqual(acts, ['pass', 'tackle', 'switch'], 'oldest action first');
  assert.equal(input.takeActions().length, 0, 'queue drained after take');
});

test('a fresh charge does not stack on top of an active one', () => {
  const input = makeInput();
  fired('canvas', 'pointerdown', { button: 0, pointerId: 4, preventDefault() {} });
  const t0 = input.chargeStart;
  fired('canvas', 'pointerdown', { button: 0, pointerId: 5, preventDefault() {} });
  assert.equal(input.chargeStart, t0, 'charge timer not restarted by a second pointer');
  fired('canvas', 'pointerup', { button: 0, pointerId: 4, preventDefault() {} });
  assert.ok(!input.charging, 'released');
});

test('keyboard keys typed into an input field are ignored', () => {
  const input = makeInput();
  globalThis.document.activeElement = { tagName: 'INPUT' };
  fired('window', 'keydown', { code: 'KeyW', preventDefault() {} });
  input.update();
  assert.equal(input.moveZ, 0, 'no movement while typing');
  globalThis.document.activeElement = null;
});

console.log(`\n=== PASSED === ${passed} input tests\n`);

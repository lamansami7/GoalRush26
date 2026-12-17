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
const { applyHeldInput, sanitizeAxis } = await server.ssrLoadModule('/src/game/netplay.ts');

const blank = () => ({ mx: 0, my: 0, sprint: false, shootHeld: false });

test('valid held input is copied unchanged', () => {
  const i = blank();
  applyHeldInput(i, [0.5, -1, 1, 0]);
  assert.deepEqual(i, { mx: 0.5, my: -1, sprint: true, shootHeld: false });
});

test('out-of-range axes are clamped to [-1, 1]', () => {
  const i = blank();
  applyHeldInput(i, [1e9, -50, 0, 1]);
  assert.equal(i.mx, 1);
  assert.equal(i.my, -1);
  assert.equal(i.shootHeld, true);
});

test('NaN and non-numeric axes become zero, never NaN', () => {
  const i = blank();
  applyHeldInput(i, [NaN, Infinity, 0, 0]);
  assert.equal(i.mx, 0);
  assert.equal(i.my, 0);
  assert.equal(sanitizeAxis('x'), 0);
  assert.equal(sanitizeAxis(undefined), 0);
});

test('malformed payloads leave the state untouched', () => {
  for (const bad of [null, undefined, 'abc', {}, [1, 2], 42]) {
    const i = { mx: 0.3, my: 0.3, sprint: true, shootHeld: true };
    applyHeldInput(i, bad);
    assert.deepEqual(i, { mx: 0.3, my: 0.3, sprint: true, shootHeld: true });
  }
});

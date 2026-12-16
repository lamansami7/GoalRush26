import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { makeAccountFixture } from './auth-fixture.mjs';
import { createGameServer } from '../server/http.mjs';
import { once } from 'node:events';

// No browser download or sandbox override: use a local Chrome/Chromium executable.
const browserPath = process.env.CHROME_BIN || 'chromium';
const profile = await mkdtemp(join(tmpdir(), 'goal-rush-browser-'));
const controller = new AbortController();
let server;
let authFixture;
let fixtureServer;
let browser;
let nextId = 0;
let pendingText = '';
const requests = new Map();
const browserErrors = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let url = process.env.GOAL_RUSH_URL;
  if (process.env.GOAL_RUSH_AUTH_FIXTURE === '1') {
    assert.ok(!url, 'The auth fixture cannot target an external URL');
    authFixture = makeAccountFixture();
    authFixture.seed('legacy_player', 'existing-password-1');
  }
  if (!url) {
    // Never use the developer's account service for a local smoke test.
    for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY']) process.env[key] = '';
    if (authFixture) {
      fixtureServer = createGameServer(authFixture.backend, { secure: false });
      fixtureServer.listen(0, '127.0.0.1');
      await once(fixtureServer, 'listening');
      url = `http://127.0.0.1:${fixtureServer.address().port}/`;
      assert.ok((await fetch(url)).ok, 'Run npm run build before the browser account fixture.');
    } else {
      server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
      await server.listen();
      url = server.resolvedUrls.local[0];
    }
    const session = await fetch(new URL('/api/account/session', url));
    assert.deepEqual(await session.json(), { enabled: Boolean(authFixture), profile: null });
  }

  browser = spawn(browserPath, [
    '--headless', '--remote-debugging-pipe', '--no-first-run', '--mute-audio',
    '--window-size=1280,800', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], signal: controller.signal });
  const rejectRequests = (error) => {
    for (const request of requests.values()) request.reject(error);
    requests.clear();
  };
  browser.on('error', rejectRequests);
  browser.on('exit', (code) => rejectRequests(new Error(`Chromium exited (${code})`)));
  browser.stdio[3].on('error', rejectRequests);
  browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    pendingText += chunk;
    let split;
    while ((split = pendingText.indexOf('\0')) !== -1) {
      const message = JSON.parse(pendingText.slice(0, split));
      pendingText = pendingText.slice(split + 1);
      if (message.id && requests.has(message.id)) {
        const { resolve, reject } = requests.get(message.id);
        requests.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
      if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        browserErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
      }
    }
  });

  function send(method, params = {}, sessionId) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error(`Chromium command timed out: ${method}`));
      }, 15000);
      requests.set(id, {
        resolve: (result) => { clearTimeout(timer); resolve(result); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
  };
  const waitFor = async (expression, label) => {
    const deadline = Date.now() + 30000;
    do {
      try {
        const value = await evaluate(expression);
        if (value) return value;
      } catch (error) {
        // A navigation can discard the old execution context during this poll.
        if (!/Inspected target navigated or closed|Cannot find context|Execution context was destroyed/.test(error.message)) throw error;
      }
      await delay(100);
    } while (Date.now() < deadline);
    throw new Error(`Browser did not show ${label}. ${browserErrors.join('\n')}`);
  };
  const text = (value) => `document.body?.innerText.includes(${JSON.stringify(value)})`;
  const click = async (label) => {
    const button = `[...document.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(label)})`;
    await waitFor(`!!(${button})`, label);
    await evaluate(`(${button}).click()`);
  };
  const press = async (key, code) => {
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key, code });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  };
  const shot = async (name) => {
    const { data } = await command('Page.captureScreenshot', { format: 'png' });
    await mkdir('test/shots', { recursive: true });
    await writeFile(`test/shots/${name}.png`, Buffer.from(data, 'base64'));
  };

  await command('Page.enable');
  await command('Runtime.enable');
  await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'] });
  await command('Page.navigate', { url });
  if (authFixture) {
    const fill = async (selector, value) => {
      const field = `document.querySelector(${JSON.stringify(selector)})`;
      await waitFor(`!!${field}`, selector);
      await evaluate(`${field}.focus(); ${field}.select()`);
      await command('Input.insertText', { text: value });
    };
    await waitFor(text('Sign in to play'), 'account gate');
    assert.equal(await evaluate('document.querySelector("input[type=email], .game-canvas") === null'), true);
    await evaluate(`document.querySelector('details').open = true`);
    await waitFor(text('we can’t securely reset a forgotten password'), 'honest recovery guidance');
    await click('New player? Create an account');
    await fill('#username', 'Football_10');
    await fill('#password', 'match-day-demo-123');
    await fill('#confirmation', 'not-the-same');
    await click('Create account');
    await waitFor(text('Passwords do not match.'), 'password confirmation validation');
    await fill('#confirmation', 'match-day-demo-123');
    await click('Create account');
    await waitFor(text('@football_10'), 'the profile for the new account');
    assert.equal(await evaluate(`document.cookie.includes('gr26_session')`), false);
    await evaluate(`document.querySelector('summary').click()`);
    await evaluate(`document.querySelector('select[name="club"]').value = 'azure'`);
    await click('Save profile');
    await waitFor(`document.querySelector('button:disabled') === null`, 'profile save to finish');
    await command('Page.reload');
    await waitFor(text('@football_10'), 'session restoration after reload');
    assert.equal(await evaluate(`document.querySelector('select[name="club"]').value`), 'azure');
    await click('Sign out');
    await click('New player? Create an account');
    await fill('#username', 'FOOTBALL_10');
    await fill('#password', 'match-day-demo-123');
    await fill('#confirmation', 'match-day-demo-123');
    await click('Create account');
    await waitFor(text('That username is taken.'), 'duplicate username validation');
    await click('Back to sign in');
    await fill('#username', 'legacy_player');
    await fill('#password', 'wrong-password-1');
    await click('Sign in');
    await waitFor(text('Username or password is incorrect.'), 'generic incorrect-password feedback');
    await fill('#password', 'existing-password-1');
    await click('Sign in');
    await waitFor(text('@legacy_player'), 'sign in to an existing linked account');
    await click('Sign out');
    await waitFor(text('Sign in to play'), 'account gate after logout');
    assert.deepEqual(browserErrors, []);
    console.log('Browser account contract passed against the in-memory backend.');
  } else {
    await waitFor(text('CHAMPIONSHIP EDITION'), 'the main menu');
    await waitFor(`(() => { const c = document.querySelector('.game-canvas');
      return c && c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3] === 255; })()`, 'a rendered pitch');
    const geometry = `(() => { const c = document.querySelector('.game-canvas');
      return [c.width, c.height, c.clientHeight, innerHeight, getComputedStyle(c).position]; })()`;
    const dimensions = await evaluate(geometry);
    assert.equal(dimensions[2], dimensions[3]);
    assert.equal(dimensions[4], 'absolute');
    assert.ok(dimensions[0] * dimensions[1] <= 2_000_000);
    await delay(150);
    assert.deepEqual(await evaluate(geometry), dimensions);
    await press('Tab', 'Tab');
    assert.equal(await evaluate('document.activeElement.tagName'), 'BUTTON');
    await shot('react-menu');
    await evaluate(`document.querySelector('details').open = true`);
    await evaluate(`(() => { const s = document.querySelector('details select'); s.value = 'economy'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(`(${geometry})[0] * (${geometry})[1] <= 1_000_000`, 'the Economy backing-store limit');

    await click('KICK OFF');
    await waitFor('!!document.querySelector(\'button[aria-label="Pause"]\')', 'the match HUD');
    await waitFor(`!!document.querySelector('[aria-label="Match clock"]') && document.querySelector('[aria-label="Match clock"]').textContent.trim() !== '00:00'`, 'the clock to advance after kickoff');
    await shot('react-match');
    await press('p', 'KeyP');
    await waitFor(text('RESUME'), 'pause controls');
    const clock = `document.querySelector('[aria-label="Match clock"]').textContent.trim()`;
    const pausedClock = await evaluate(clock);
    await press('k', 'KeyK');
    await delay(450);
    assert.equal(await evaluate(clock), pausedClock, 'the paused clock remains frozen');
    await click('RESUME');
    await waitFor(`!(${text('RESUME')})`, 'resumed play');
    await press('Escape', 'Escape');
    const quit = await evaluate(`[...document.querySelectorAll('button')].find(b => /QUIT TO MENU|QUIT MATCH|BACK TO MENU/.test(b.innerText))?.innerText.trim()`);
    assert.ok(quit, 'pause provides a route back to the menu');
    await click(quit);
    await waitFor(text('CHAMPIONSHIP EDITION'), 'the main menu after quitting');

    await command('Emulation.setDeviceMetricsOverride', { width: 414, height: 896, deviceScaleFactor: 2, mobile: true });
    await command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    await waitFor('innerWidth === 414', 'mobile viewport');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const pickerFits = `[...document.querySelectorAll('button[aria-label^="Next "]')].every(b => b.getBoundingClientRect().right <= innerWidth)`;
    assert.ok(await evaluate(pickerFits), 'club navigation fits within the mobile viewport');
    await shot('react-mobile-menu');
    await evaluate(`document.querySelector('.game-canvas').dispatchEvent(new Event('contextlost'))`);
    await waitFor(text('The browser could not draw the pitch.'), 'render-failure recovery controls');
    assert.deepEqual(browserErrors, []);
    console.log('Browser smoke passed: painted menu, bounded canvas, keyboard focus, kickoff, pause/resume, return and mobile layout.');
  }
} finally {
  if (browser && browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise((resolve) => browser.once('close', resolve));
    controller.abort();
    await exited;
  }
  await server?.close();
  if (fixtureServer) await new Promise(resolve => fixtureServer.close(resolve));
  await rm(profile, { force: true, recursive: true, maxRetries: 3 });
}

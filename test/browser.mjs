import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { startAuthFixture } from './auth-fixture.mjs';

// No browser download or sandbox override: use a local Chrome/Chromium executable.
const browserPath = process.env.CHROME_BIN || 'chromium';
const profile = await mkdtemp(join(tmpdir(), 'goal-rush-browser-'));
const controller = new AbortController();
let server;
let authFixture;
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
    authFixture = await startAuthFixture();
  }
  if (!url) {
    // Never use the developer's account service for a local smoke test.
    process.env.VITE_SUPABASE_URL = authFixture?.url || '';
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = authFixture ? 'sb_publishable_local-test' : '';
    server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
    await server.listen();
    url = server.resolvedUrls.local[0];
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
    const deadline = Date.now() + 15000;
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
    await waitFor(text('Create your account'), 'account gate');
    assert.equal(await evaluate('document.querySelector(".game-canvas") === null'), true);
    await fill('#account-email', 'player@example.test');
    await fill('#account-password', 'old-pass-123');
    await click('CREATE ACCOUNT');
    await waitFor(text('Check your email to confirm your account.'), 'unverified signup notice');
    assert.equal(await evaluate('document.querySelector(".game-canvas") === null'), true);
    const confirmation = new URL(authFixture.state.confirmationRedirect);
    assert.equal(confirmation.origin, new URL(url).origin);
    confirmation.searchParams.set('fixture', 'expired');
    confirmation.hash = 'error=access_denied&error_code=otp_expired';
    await command('Page.navigate', { url: confirmation.href });
    await waitFor(text('This email confirmation link could not be verified.'), 'expired email confirmation notice');
    await click('Continue');
    await waitFor(text('Create your account'), 'the signup page after a failed callback');
    confirmation.searchParams.set('fixture', 'confirmed');
    confirmation.hash = authFixture.confirmationHash;
    await command('Page.navigate', { url: confirmation.href });
    await waitFor(text('CHAMPIONSHIP EDITION'), 'the match menu after email confirmation');
    await click('Sign out');
    await click('Already have an account? Sign in');
    await click('Forgot password?');
    await fill('#account-email', 'player@example.test');
    await click('SEND RESET LINK');
    await waitFor(text('a password reset link has been sent'), 'password reset notice');
    const recovery = new URL(authFixture.state.resetRedirect);
    assert.equal(recovery.origin, new URL(url).origin);
    assert.equal(recovery.searchParams.get('account'), 'recover');

    const invalidRecovery = new URL(recovery);
    invalidRecovery.searchParams.set('fixture', 'invalid');
    await command('Page.navigate', { url: invalidRecovery.href });
    await waitFor(text('This password reset link could not be verified.'), 'invalid link feedback');
    assert.equal(await evaluate('document.querySelector("#new-password") === null'), true);
    recovery.hash = authFixture.recoveryHash;
    // Full navigation, as when the link is opened from an email.
    await command('Page.navigate', { url: recovery.href });
    await waitFor(text('Create a new password'), 'the verified reset form');
    await fill('#new-password', 'new-pass-456');
    await fill('#confirm-password', 'new-pass-456');
    await click('Update password');
    await waitFor(text('Your password has been updated.'), 'password update confirmation');
    assert.equal(authFixture.state.updates, 1);
    await click('Continue');
    await waitFor(text('CHAMPIONSHIP EDITION'), 'the game after recovery');
    await click('Sign out');
    await waitFor(text('Create your account'), 'the account gate after signing out');
    assert.equal(authFixture.state.logouts, 2);
    await click('Already have an account? Sign in');
    await fill('#account-email', 'player@example.test');
    await fill('#account-password', 'old-pass-123');
    await click('SIGN IN');
    await waitFor(text('Invalid login credentials'), 'the old password to be rejected');
    await fill('#account-password', 'new-pass-456');
    await click('SIGN IN');
    await waitFor(text('CHAMPIONSHIP EDITION'), 'sign-in with the new password');
    await command('Page.reload');
    await waitFor(text('CHAMPIONSHIP EDITION'), 'session restoration after reload');
    assert.deepEqual(browserErrors, []);
    console.log('Browser auth contract passed: signup gate, confirmation success and expiry, reset request, invalid/recovery callback, update, sign-out, old-password rejection, sign-in and reload.');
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
  await authFixture?.close();
  await rm(profile, { force: true, recursive: true, maxRetries: 3 });
}

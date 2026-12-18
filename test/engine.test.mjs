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

const { createGame, stepGame } = await server.ssrLoadModule('/src/game/engine.ts');
const { createInput, BALL_R, CX, CY, GOAL, PITCH } = await server.ssrLoadModule('/src/game/config.ts');
const laws = await server.ssrLoadModule('/src/game/laws.ts');
const net = await server.ssrLoadModule('/src/game/netplay.ts');
const penalty = await server.ssrLoadModule('/src/game/penalty.ts');

const DT = 1 / 60;
const idle = () => createInput();

/** Put a game straight into live play with a clean event log. */
function quietPlaying(opts = {}) {
  const g = createGame({ twoPlayer: true, minutes: 3, ...opts });
  g.phase = 'playing';
  g.restart = null;
  g.kickGrace = 0;
  g.offside = null;
  g.offsideExempt = false;
  g.events.length = 0;
  return g;
}

/** Move everyone except `keep` to the far-left corner and briefly stun them. */
function parkAll(g, keep = []) {
  let k = 0;
  for (const p of g.players) {
    if (p.sentOff || keep.includes(p.id)) continue;
    p.x = 170 + (k % 5) * 28;
    p.y = 145 + Math.floor(k / 5) * 34;
    p.vx = 0;
    p.vy = 0;
    p.fx = 1;
    p.fy = 0;
    p.slideT = 0;
    p.diveT = 0;
    p.stunT = 5;
    k++;
  }
}

function byId(g, id) {
  const p = g.players.find((pl) => pl.id === id);
  assert.ok(p, `player ${id} exists`);
  return p;
}

function emptyEvents(g) {
  g.events.length = 0;
}

// ---------------------------------------------------------------- rules

test('offside helpers judge depth, all offside attackers and restart exemptions', () => {
  const g = createGame({ twoPlayer: true });
  for (const p of g.players) {
    p.x = 400;
    p.y = 145 + (p.id - 1) * 30;
    p.sentOff = false;
  }
  const gk = byId(g, 8);
  const d1 = byId(g, 9);
  const d2 = byId(g, 10);
  gk.x = 1250;
  gk.y = CY;
  d1.x = 1000;
  d1.y = 330;
  d2.x = 980;
  d2.y = 510;
  const kicker = byId(g, 4);
  kicker.x = 700;
  kicker.y = CY;
  g.ball.x = 722;
  g.ball.y = CY;
  const onside = byId(g, 5);
  onside.x = 950;
  const off1 = byId(g, 6);
  off1.x = 1040;
  off1.y = 300;
  const off2 = byId(g, 7);
  off2.x = 1060;
  off2.y = 540;

  assert.equal(laws.offsideLineDepth(g, 0), 280, 'second-last defender is the offside line');
  const ids = laws.offsidePositionIds(g, kicker).sort((a, b) => a - b);
  assert.deepEqual(ids, [6, 7], 'every attacker beyond the line and ball is tracked');

  // Law 11 does not exempt goalkeepers, either as kicker or as an attacker.
  const gk0 = byId(g, 1);
  gk0.x = 1100;
  gk0.y = 180;
  assert.ok(laws.offsidePositionIds(g, kicker).includes(1), 'an advanced goalkeeper can be offside');
  gk0.x = 700;
  gk0.y = CY;
  assert.deepEqual(
    laws.offsidePositionIds(g, gk0).sort((a, b) => a - b),
    [6, 7],
    'a goalkeeper kicker still has offside teammates',
  );

  const pending = { team: 0, ids, time: 10 };
  assert.equal(laws.isOffsideOffence(pending, { id: 6, team: 0 }, 11), true);
  assert.equal(laws.isOffsideOffence(pending, { id: 5, team: 0 }, 11), false, 'onside player is not flagged');
  assert.equal(laws.isOffsideOffence(pending, { id: 6, team: 1 }, 11), false, 'opponent cannot be offside');
  assert.equal(laws.isOffsideOffence(pending, { id: 6, team: 0 }, 10 + laws.OFFSIDE_WINDOW + 0.1), false);

  assert.equal(laws.isOffsideExemptRestart('throw'), true);
  assert.equal(laws.isOffsideExemptRestart('corner'), true);
  assert.equal(laws.isOffsideExemptRestart('goalkick'), true);
  assert.equal(laws.isOffsideExemptRestart('freekick'), false);
  assert.equal(laws.isOffsideExemptRestart('kickoff'), false);
  assert.equal(laws.isOffsideExemptRestart('penalty'), false);

  // Fewer than two active opponents falls back to the deepest defender, then zero.
  for (const p of g.players) if (p.team === 1 && p.id !== 8) p.sentOff = true;
  assert.equal(laws.offsideLineDepth(g, 0), 530);
  byId(g, 8).sentOff = true;
  assert.equal(laws.offsideLineDepth(g, 0), 0);

  assert.equal(laws.laneBlocked(0, 0, 100, 0, 50, 6, 10), true);
  assert.equal(laws.laneBlocked(0, 0, 100, 0, 50, 20, 10), false);
  assert.equal(laws.laneBlocked(0, 0, 100, 0, 160, 0, 10), false);
});

// ---------------------------------------------------------------- offside through the engine

function setupOffsidePass(g) {
  parkAll(g, [4, 5, 6, 7, 8, 9, 10]);
  const kicker = byId(g, 4);
  const onside = byId(g, 5);
  const offA = byId(g, 6);
  const offB = byId(g, 7);
  const gk1 = byId(g, 8);
  const d1 = byId(g, 9);
  const d2 = byId(g, 10);
  for (const p of [kicker, onside, offA, offB]) {
    p.stunT = 0;
    p.vx = 0;
    p.vy = 0;
    p.slideT = 0;
    p.kickCd = 0;
  }
  for (const p of [gk1, d1, d2]) {
    p.stunT = 5;
    p.vx = 0;
    p.vy = 0;
    p.diveT = 0;
  }
  kicker.x = 650;
  kicker.y = CY;
  kicker.fx = 1;
  kicker.fy = 0;
  onside.x = 880;
  onside.y = CY;
  onside.fx = 1;
  onside.fy = 0;
  offA.x = 1070;
  offA.y = 200;
  offB.x = 1070;
  offB.y = 640;
  gk1.x = 1260;
  gk1.y = CY;
  d1.x = 1000;
  d1.y = 330;
  d2.x = 1000;
  d2.y = 510;
  Object.assign(g.ball, {
    x: kicker.x + 22, y: CY, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    ownerId: kicker.id, lastKickerId: null, noCatchUntil: 0, noCatchPlayerId: null,
  });
  g.ctrl[0].controlledId = kicker.id;
  g.lastPassTeam = null;
  g.lastPassTime = -10;
  g.offside = null;
  g.offsideExempt = false;
  g.kickGrace = 0;
  return { kicker, onside, offA, offB };
}

test('offside is flagged for the offside attacker who touches the ball, not the intended receiver', () => {
  const g = quietPlaying();
  const { onside, offB } = setupOffsidePass(g);
  const pass = idle();
  pass.mx = 1;
  pass.passQueued = true;
  stepGame(g, pass, DT, idle());

  assert.ok(g.offside, 'passing to an onside player while others are offside records a pending flag');
  assert.deepEqual([...g.offside.ids].sort((a, b) => a - b), [6, 7]);
  assert.equal(g.ctrl[0].passLockId, onside.id, 'cursor locks onto the intended receiver');
  assert.equal(g.ctrl[0].controlledId, onside.id);

  // Let the no-catch window from the kick expire while the ball travels.
  for (let i = 0; i < 5; i++) stepGame(g, idle(), DT, idle());
  assert.equal(g.ctrl[0].controlledId, onside.id, 'auto-switch does not abandon the receiver during flight');

  // Move the second offside attacker onto the ball: he touches it and must be flagged.
  offB.x = g.ball.x;
  offB.y = g.ball.y;
  offB.stunT = 0;
  stepGame(g, idle(), DT, idle());
  assert.equal(g.phase, 'restart');
  assert.equal(g.restart?.kind, 'freekick');
  assert.equal(g.restart?.team, 1);
  assert.equal(g.toast?.title, 'OFFSIDE!');
  assert.equal(g.stats.goals[0], 0);
  assert.equal(g.stats.passesCompleted[0], 0, 'an offside pass is not a completed pass');
});

test('an onside receiver takes the pass without an offside call', () => {
  const g = quietPlaying();
  const { onside } = setupOffsidePass(g);
  const pass = idle();
  pass.mx = 1;
  pass.passQueued = true;
  stepGame(g, pass, DT, idle());
  assert.ok(g.offside);
  assert.equal(g.ctrl[0].passLockId, onside.id);

  let steps = 0;
  while (g.ball.ownerId !== onside.id && g.phase === 'playing' && steps < 90) {
    stepGame(g, idle(), DT, idle());
    steps++;
  }
  assert.equal(g.ball.ownerId, onside.id, 'onside receiver controls the pass');
  assert.equal(g.phase, 'playing');
  assert.equal(g.offside, null);
  assert.ok(g.stats.passesCompleted[0] >= 1);
  assert.equal(g.ctrl[0].passLockId, null);
});

test('the first kick after a throw-in is offside-exempt and a throw-in sets the exemption', () => {
  const g = quietPlaying();
  setupOffsidePass(g);
  g.offsideExempt = true;
  const pass = idle();
  pass.mx = 1;
  pass.passQueued = true;
  stepGame(g, pass, DT, idle());
  assert.equal(g.offside, null, 'no offside snapshot from an exempt restart');
  assert.equal(g.offsideExempt, false, 'exemption is consumed by the first kick');

  const t = quietPlaying();
  parkAll(t);
  Object.assign(t.ball, {
    x: 600, y: PITCH.top - BALL_R - 1, z: 0, vx: 0, vy: -80, vz: 0,
    ownerId: null, lastTouchTeam: 0, noCatchUntil: Infinity,
  });
  stepGame(t, idle(), DT, idle());
  assert.equal(t.phase, 'restart');
  assert.equal(t.restart?.kind, 'throw');
  assert.equal(t.restart?.team, 1);
  assert.equal(t.offsideExempt, true);
});

// ---------------------------------------------------------------- ball physics

test('high ball over the post is not a post hit, while a low ball collides and emits one event', () => {
  const g = quietPlaying();
  parkAll(g);
  const px = PITCH.right;
  const py = CY + GOAL.half;
  emptyEvents(g);

  // Above the top of the post and bar: no woodwork contact.
  Object.assign(g.ball, {
    x: px - 1, y: py, z: GOAL.height + 30, vx: 200, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 1, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g, idle(), DT, idle());
  assert.equal(g.events.filter((e) => e.type === 'post').length, 0, 'high ball clears the post');
  assert.equal(g.stats.goals[0], 0);

  // Low ball into the post: rebounds and only fires one event thanks to the cooldown.
  const g2 = quietPlaying();
  parkAll(g2);
  emptyEvents(g2);
  Object.assign(g2.ball, {
    x: px - 12, y: py, z: 20, vx: 600, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 1, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g2, idle(), DT, idle());
  assert.equal(g2.events.filter((e) => e.type === 'post').length, 1);
  assert.ok(g2.ball.vx < 0, 'ball rebounds off the post');
  assert.ok(g2.woodworkCd > 0);
  stepGame(g2, idle(), DT, idle());
  assert.equal(g2.events.filter((e) => e.type === 'post').length, 1, 'one hit gives one event');
});

test('crossbar blocks a shot at bar height, under-bar shots score and over-bar shots go out', () => {
  // Crossbar hit
  const g = quietPlaying();
  parkAll(g);
  emptyEvents(g);
  Object.assign(g.ball, {
    x: PITCH.right - 8, y: CY, z: GOAL.height - 2, vx: 500, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 0, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g, idle(), DT, idle());
  assert.equal(g.events.filter((e) => e.type === 'post').length, 1, 'crossbar event fires');
  assert.ok(g.ball.vx < 0, 'ball is pushed back off the bar');
  assert.equal(g.stats.goals[0], 0);
  assert.ok(g.particles.some((p) => p.kind === 'callout' && p.text === 'CROSSBAR!'));
  assert.equal(g.phase, 'playing');

  // Under the bar and inside the posts: goal.
  const g2 = quietPlaying();
  parkAll(g2);
  Object.assign(g2.ball, {
    x: PITCH.right + BALL_R - 2, y: CY, z: 40, vx: 400, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 0, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g2, idle(), DT, idle());
  assert.equal(g2.phase, 'goal');
  assert.equal(g2.stats.goals[0], 1);

  // Over the bar: no goal, goal kick to the defending team.
  const g3 = quietPlaying();
  parkAll(g3);
  Object.assign(g3.ball, {
    x: PITCH.right + BALL_R - 2, y: CY, z: GOAL.height + 20, vx: 400, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 0, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g3, idle(), DT, idle());
  assert.equal(g3.stats.goals[0], 0);
  assert.notEqual(g3.phase, 'goal');
  assert.equal(g3.restart?.kind, 'goalkick');
  assert.equal(g3.restart?.team, 1);
});

test('goalkeeper catches a slow ball played straight at him', () => {
  const g = quietPlaying();
  parkAll(g, [8]);
  const gk = byId(g, 8);
  gk.x = PITCH.right - 20;
  gk.y = CY;
  gk.stunT = 0;
  gk.diveT = 0;
  gk.kickCd = 0;
  gk.vx = 0;
  gk.vy = 0;
  g.ctrl[0].controlledId = 7;
  Object.assign(g.ball, {
    x: gk.x - 30, y: CY, z: 0, vx: 140, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastTouchTeam: 0, noCatchUntil: 0, trail: [],
  });
  stepGame(g, idle(), DT, idle());
  assert.equal(g.ball.ownerId, gk.id);
  assert.equal(g.ball.z, 0);
});

// ---------------------------------------------------------------- movement, camera, AI

test('acceleration ramps up, releasing the stick decelerates quickly and sprinting drains stamina', () => {
  const g = createGame({ twoPlayer: false, minutes: 3 });
  g.phase = 'playing';
  g.restart = null;
  g.kickGrace = 0;
  g.events.length = 0;
  parkAll(g, [7]);
  const p = byId(g, 7);
  p.x = 380;
  p.y = 610;
  p.fx = 1;
  p.fy = 0;
  p.vx = 0;
  p.vy = 0;
  p.stunT = 0;
  p.kickCd = 0;
  g.ctrl[0].controlledId = p.id;
  Object.assign(g.ball, {
    x: p.x + 22, y: p.y, z: 0, vx: 0, vy: 0, vz: 0, ownerId: p.id,
    lastKickerId: null, noCatchUntil: 0, trail: [],
  });

  const run = idle();
  run.mx = 1;
  run.sprint = true;
  stepGame(g, run, DT, idle());
  const firstSpeed = Math.hypot(p.vx, p.vy);
  assert.ok(firstSpeed > 10 && firstSpeed < 220, `first-step speed ramps (${firstSpeed.toFixed(1)})`);

  for (let i = 0; i < 64; i++) stepGame(g, run, DT, idle());
  const topSpeed = Math.hypot(p.vx, p.vy);
  assert.ok(topSpeed > 260, `reaches sprint speed (${topSpeed.toFixed(1)})`);
  assert.ok(p.stamina < 0.95, 'sprinting drains stamina');
  const tired = p.stamina;

  const stop = idle();
  for (let i = 0; i < 24; i++) stepGame(g, stop, DT, idle());
  assert.ok(Math.hypot(p.vx, p.vy) < 30, 'releasing input decelerates the player');
  assert.ok(p.stamina > tired, 'stamina recovers when not sprinting');
});

test('broadcast camera follows the ball in Local VS instead of staying fixed', () => {
  const g = createGame({ twoPlayer: true, cameraMode: 'close', minutes: 3 });
  g.phase = 'playing';
  g.restart = null;
  g.kickGrace = 0;
  g.events.length = 0;
  parkAll(g);
  Object.assign(g.ball, {
    x: 1130, y: 310, z: 0, vx: 0, vy: 0, vz: 0, ownerId: null,
    lastTouchTeam: 0, noCatchUntil: Infinity, trail: [],
  });
  const startX = g.camera.x;
  for (let i = 0; i < 50; i++) stepGame(g, idle(), DT, idle());
  assert.ok(g.camera.x > startX + 200, `camera pans toward the ball (${g.camera.x.toFixed(1)})`);
  assert.ok(g.camera.zoom > 1.3, `close mode zooms in (${g.camera.zoom.toFixed(2)})`);
});

test('human-team AI teammates press loose balls and chaser ids exclude the controlled player', () => {
  const g = createGame({ twoPlayer: false, minutes: 3 });
  g.phase = 'playing';
  g.restart = null;
  g.kickGrace = 0;
  g.events.length = 0;
  parkAll(g, [4, 7]);
  // Keep the human-controlled player near the ball so auto-switch stays on him.
  const ctrl = byId(g, 7);
  ctrl.x = 780;
  ctrl.y = 520;
  ctrl.stunT = 0;
  ctrl.kickCd = 0;
  g.ctrl[0].controlledId = ctrl.id;
  const mate = byId(g, 4);
  mate.x = 700;
  mate.y = 420;
  mate.stunT = 0;
  mate.kickCd = 0;
  mate.vx = 0;
  mate.vy = 0;
  Object.assign(g.ball, {
    x: 800, y: 420, z: 0, vx: 0, vy: 0, vz: 0, ownerId: null, noCatchUntil: Infinity, trail: [],
  });
  stepGame(g, idle(), DT, idle());
  for (const team of [0, 1]) {
    assert.ok(g.aiChaser[team] >= 1, `team ${team} has a chaser`);
  }
  assert.equal(g.aiChaser[0], mate.id);
  assert.notEqual(g.aiChaser[0], ctrl.id);
  assert.notEqual(g.aiSecond[0], ctrl.id);
  for (let i = 0; i < 18; i++) stepGame(g, idle(), DT, idle());
  assert.ok(mate.x > 710, `AI teammate closes down the loose ball (x=${mate.x.toFixed(1)})`);
});

test('a charged shot uses a solved arc, registers as a perfect strike and can score without bouncing', () => {
  const g = quietPlaying({ twoPlayer: false });
  parkAll(g, [7]);
  const shooter = byId(g, 7);
  shooter.x = 900;
  shooter.y = CY;
  shooter.fx = 1;
  shooter.fy = 0;
  shooter.vx = 0;
  shooter.vy = 0;
  shooter.stunT = 0;
  shooter.kickCd = 0;
  g.ctrl[0].controlledId = shooter.id;
  Object.assign(g.ball, {
    x: shooter.x + 22, y: CY, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    ownerId: shooter.id, lastKickerId: null, noCatchUntil: 0, trail: [],
  });
  const held = idle();
  held.shootHeld = true;
  for (let i = 0; i < 32; i++) stepGame(g, held, DT, idle());
  assert.ok(g.ctrl[0].charge >= 0.72 && g.ctrl[0].charge <= 0.88, `charge in perfect window (${g.ctrl[0].charge})`);
  const release = idle();
  release.shootReleaseQueued = true;
  stepGame(g, release, DT, idle());
  assert.equal(g.stats.shots[0], 1);
  assert.ok(g.events.some((e) => e.type === 'perfectShoot'));
  assert.equal(g.ball.ownerId, null);
  assert.ok(g.ball.vz > 100, 'shot has a real launch angle');
  assert.ok(g.stats.onTarget[0] >= 1);

  let steps = 0;
  while (g.phase !== 'goal' && steps < 90) {
    stepGame(g, idle(), DT, idle());
    steps++;
  }
  assert.equal(g.phase, 'goal', 'shot reaches the goal');
  assert.equal(g.stats.goals[0], 1);
  assert.ok(g.ball.z > 0 && g.ball.z < GOAL.height, `ball crosses the line in the air (z=${g.ball.z.toFixed(1)})`);
  assert.equal(g.goalLog[0]?.tag, 'PERFECT');
});

test('a standing-tackle foul ends the live tick before the new taker can pass', () => {
  const g = quietPlaying({ twoPlayer: false });
  parkAll(g, [4, 14]);
  const defender = byId(g, 4);
  const carrier = byId(g, 14);
  Object.assign(defender, { x: 618, y: 300, vx: 0, vy: 0, fx: 1, fy: 0, stunT: 0, tackleCd: 0, kickCd: 0, slideT: 0 });
  Object.assign(carrier, { x: 600, y: 300, vx: 0, vy: 0, fx: -1, fy: 0, stunT: 0, kickCd: 0, slideT: 0 });
  g.ctrl[0].controlledId = defender.id;
  Object.assign(g.ball, {
    x: carrier.x - 22, y: carrier.y, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    ownerId: carrier.id, lastKickerId: carrier.id, lastTouchTeam: 1, noCatchUntil: 0, trail: [],
  });
  g.kickGrace = 0;
  g.lastPassTeam = null;
  g.offside = null;

  // First roll misses the ball, second commits the mistimed challenge.
  const original = Math.random;
  const rolls = [0.99, 0];
  Math.random = () => (rolls.length ? rolls.shift() : 0);
  const pick = idle();
  pick.passQueued = true;
  try {
    stepGame(g, pick, DT, idle());
  } finally {
    Math.random = original;
  }

  assert.equal(g.phase, 'restart');
  assert.equal(g.restart?.kind, 'freekick');
  assert.equal(g.restart?.team, 1);
  assert.equal(g.stats.fouls[0], 1);
  assert.equal(g.stats.passes[1], 0, 'the new taker must not pass during the same tick');
  assert.equal(g.ball.ownerId, g.restart?.takerId, 'ball waits on the free-kick spot');
});

test('a shot records an offside snapshot so a rebound to an offside attacker is flagged', () => {
  const g = quietPlaying({ twoPlayer: false });
  parkAll(g, [6, 7, 8, 9, 10]);
  const lurker = byId(g, 6);
  const shooter = byId(g, 7);
  const gk = byId(g, 8);
  const d1 = byId(g, 9);
  const d2 = byId(g, 10);
  for (const p of [lurker, shooter, gk, d1, d2]) {
    p.stunT = 0;
    p.vx = 0;
    p.vy = 0;
    p.kickCd = 0;
    p.slideT = 0;
    p.diveT = 0;
  }
  Object.assign(shooter, { x: 900, y: CY, fx: 1, fy: 0 });
  Object.assign(lurker, { x: 1110, y: 280, fx: 1, fy: 0 });
  Object.assign(gk, { x: 1260, y: CY });
  Object.assign(d1, { x: 1000, y: 330 });
  Object.assign(d2, { x: 1000, y: 510 });
  g.ctrl[0].controlledId = shooter.id;
  Object.assign(g.ball, {
    x: shooter.x + 22, y: CY, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    ownerId: shooter.id, lastKickerId: null, lastTouchTeam: 0,
    noCatchUntil: 0, noCatchPlayerId: null, trail: [],
  });
  g.lastPassTeam = null;
  g.lastPassTime = -10;
  g.offside = null;
  g.offsideExempt = false;
  g.kickGrace = 0;

  const shoot = idle();
  shoot.shootReleaseQueued = true;
  stepGame(g, shoot, DT, idle());
  assert.equal(g.phase, 'playing');
  assert.equal(g.stats.shots[0], 1);
  assert.equal(g.ball.ownerId, null);
  assert.ok(g.offside, 'the shot registers an offside snapshot');
  assert.ok(g.offside.ids.includes(lurker.id), 'the offside attacker is in the snapshot');
  assert.ok(!g.offside.ids.includes(shooter.id), 'the shooter is not in his own snapshot');

  // The rebound drops to the offside attacker, who touches it.
  Object.assign(g.ball, {
    x: lurker.x, y: lurker.y + 8, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    ownerId: null, noCatchUntil: 0, noCatchPlayerId: null, trail: [],
  });
  lurker.stunT = 0;
  lurker.kickCd = 0;
  stepGame(g, idle(), DT, idle());
  assert.equal(g.phase, 'restart');
  assert.equal(g.restart?.kind, 'freekick');
  assert.equal(g.restart?.team, 1);
  assert.equal(g.toast?.title, 'OFFSIDE!');
  assert.equal(g.stats.goals[0], 0);
});

test('an outfield block clears the pass-receiver lock and pass state', () => {
  const g = quietPlaying({ twoPlayer: false });
  parkAll(g, [9]);
  const blocker = byId(g, 9);
  Object.assign(blocker, { x: 922, y: 300, vx: 0, vy: 0, fx: 1, fy: 0, stunT: 0.1, slideT: 0, diveT: 0 });
  const receiver = byId(g, 5);
  g.ctrl[0].controlledId = receiver.id;
  g.ctrl[0].passLockId = receiver.id;
  g.ctrl[0].passLockT = 1.1;
  g.lastPassTeam = 0;
  g.lastPassTime = g.time - 0.2;
  g.passTargetId = receiver.id;
  g.offside = null;
  g.kickGrace = 0;
  Object.assign(g.ball, {
    x: 900, y: 300, z: 0, vx: 800, vy: 0, vz: 0, spin: 0,
    ownerId: null, lastKickerId: 4, lastTouchTeam: 0, noCatchUntil: 0, trail: [],
  });
  stepGame(g, idle(), DT, idle());
  assert.ok(g.particles.some((p) => p.kind === 'callout' && p.text === 'BLOCKED!'), 'defender blocks the pass');
  assert.equal(g.ball.ownerId, null);
  assert.ok(g.ball.vx < 0, 'ball rebounds off the blocker');
  assert.equal(g.ctrl[0].passLockId, null);
  assert.equal(g.ctrl[0].passLockT, 0);
  assert.equal(g.lastPassTeam, null);
  assert.equal(g.passTargetId, null);
});

// ---------------------------------------------------------------- netplay

test('netplay rejects malformed held input, invalid edges, stale sequences and bad configs', () => {
  const i = idle();
  assert.equal(net.applyHeldInput(i, [0.25, -0.5, 1, 0]), true);
  assert.equal(i.mx, 0.25);
  assert.equal(i.my, -0.5);
  assert.equal(i.sprint, true);
  assert.equal(i.shootHeld, false);

  for (const bad of [
    [NaN, 0, 0, 0], [Infinity, 0, 0, 0], ['1', 0, 0, 0], [0, 0, 2, 0], [0, 0, 0, true], [0, 0, 0], null, 'x',
  ]) {
    assert.equal(net.applyHeldInput(i, bad), false);
  }
  assert.equal(i.mx, 0.25, 'rejected input leaves the previous state untouched');
  assert.equal(net.applyHeldInput(i, [-9, 9, 1, 1]), true);
  assert.equal(i.mx, -1);
  assert.equal(i.my, 1);
  assert.equal(i.shootHeld, true);

  const e = idle();
  e.shootHeld = true;
  assert.equal(net.applyEdge(e, 'drop'), false);
  assert.equal(e.passQueued, false);
  assert.equal(net.applyEdge(e, 'rel'), true);
  assert.equal(e.shootHeld, false);
  assert.equal(e.shootReleaseQueued, true);
  assert.equal(net.applyEdge(e, 'pass'), true);
  assert.equal(e.passQueued, true);
  assert.equal(e.skipQueued, true);

  assert.equal(net.acceptSequence(0, 1), true);
  assert.equal(net.acceptSequence(1, 1), false);
  assert.equal(net.acceptSequence(1, 0), false);
  assert.equal(net.acceptSequence(1, 2), true);
  assert.equal(net.acceptSequence(2, 2.5), false);
  assert.equal(net.acceptSequence(2, NaN), false);
  assert.equal(net.acceptSequence(2, '3'), false);

  const cfg = { home: 2, away: 5, difficulty: 'legend', minutes: 4, weather: 'rain', formation: '2-2-2' };
  assert.deepEqual(net.sanitizeNetConfig(cfg), cfg);
  for (const bad of [
    null,
    { ...cfg, home: -1 },
    { ...cfg, away: 99 },
    { ...cfg, difficulty: 'impossible' },
    { ...cfg, weather: 'snow' },
    { ...cfg, formation: '4-4-2' },
    { ...cfg, minutes: 0 },
    { ...cfg, minutes: 500 },
    { ...cfg, minutes: '3' },
  ]) {
    assert.equal(net.sanitizeNetConfig(bad), null);
  }
});

test('snapshots validate, sync camera mode, rebuild guest replay from snapshots and reject tampering', () => {
  const host = createGame({ twoPlayer: true, cameraMode: 'close', minutes: 3 });
  host.phase = 'playing';
  host.restart = null;
  host.kickGrace = 0;
  host.events.length = 0;
  parkAll(host);
  host.ctrl[0].controlledId = byId(host, 4).id;
  Object.assign(host.ball, {
    x: CX, y: CY, z: 0, vx: 0, vy: 0, vz: 0, ownerId: null, noCatchUntil: Infinity, trail: [],
  });
  const guest = createGame({ twoPlayer: true, cameraMode: 'broadcast', minutes: 3 });
  const history = [];

  // Stream 20 Hz snapshots while the match runs; the guest records replay history.
  for (let k = 0; k < 50; k++) {
    for (let i = 0; i < 3; i++) stepGame(host, idle(), DT, idle());
    host.phase = 'playing';
    host.restart = null;
    host.ball.ownerId = null;
    const snap = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
    assert.equal(net.validateSnapshot(snap, guest.players.length), true);
    assert.equal(net.applySnapshot(guest, snap, history), true);
  }
  assert.ok(history.length >= 45, `guest recorded snapshots (${history.length})`);
  assert.equal(guest.cameraMode, 'close');

  // Host enters replay using real recorded frames.
  const frames = host.snapBuf.slice(-24);
  assert.ok(frames.length >= 12);
  assert.ok(frames.every((f) => typeof f.time === 'number'));
  host.phase = 'goal';
  host.goalTeam = 0;
  host.goalStage = 'replay';
  host.goalCelebrate = 1.9;
  host.camera.x = 800.5;
  host.camera.y = 430;
  host.camera.zoom = 1.2;
  host.replay = { frames, i: 0, speed: 0.44, goalTeam: 0, paused: false };

  let snap = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
  assert.ok(snap.rep);
  assert.equal(snap.rep.len, frames.length);
  assert.equal(net.applySnapshot(guest, snap, history), true);
  assert.ok(guest.replay, 'guest enters replay with the host');
  const guestFrames = guest.replay.frames;
  assert.ok(guestFrames.length >= 2, `guest replay rebuilt from recorded snapshots (${guestFrames.length} frames)`);
  assert.equal(guest.phase, 'goal');
  assert.equal(guest.replay.goalTeam, 0);
  assert.equal(guest.replay.paused, false);
  assert.equal(guest.replay.i, 0);
  assert.ok(Math.abs(guest.camera.x - 800.5) < 0.2);
  assert.equal(guest.cameraMode, 'close');
  assert.ok(guestFrames.every((f) => f.time >= snap.rep.t0 - 0.07 && f.time <= snap.rep.t1 + 0.07));

  // Cursor and pause follow the host; frames are reused, not replaced with a frozen frame.
  const historyLen = history.length;
  host.replay.i = (frames.length - 1) * 0.5;
  host.replay.paused = true;
  snap = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
  assert.equal(net.applySnapshot(guest, snap, history), true);
  assert.equal(guest.replay.paused, true);
  assert.equal(guest.replay.frames, guestFrames);
  assert.ok(Math.abs(guest.replay.i - 0.5 * (guestFrames.length - 1)) < 1e-6);
  assert.equal(history.length, historyLen, 'no history recorded while in replay');

  host.replay.i = frames.length - 1;
  host.replay.paused = false;
  snap = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
  assert.equal(net.applySnapshot(guest, snap, history), true);
  assert.equal(guest.replay.i, guestFrames.length - 1, 'guest replay reaches its last frame');
  assert.equal(guest.replay.paused, false);

  // Host returns to play: guest leaves replay too.
  host.phase = 'kickoff';
  host.goalTeam = null;
  host.replay = null;
  snap = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
  assert.equal(net.applySnapshot(guest, snap, history), true);
  assert.equal(guest.replay, null);

  // Tampered snapshots are rejected without changing any guest state.
  const valid = JSON.parse(JSON.stringify(net.buildSnapshot(host, [])));
  const before = {
    x: guest.ball.x, phase: guest.phase, goals: [...guest.stats.goals], cam: guest.cameraMode,
    half: guest.half, mt: guest.matchTime,
  };
  const tampered = [];
  let b = JSON.parse(JSON.stringify(valid)); b.ball[0] = null; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.ball[0] = 'fast'; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.pl = b.pl.slice(0, 40); tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.pl[5] = NaN; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.stats[0] = '9'; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.ph = 'hacked'; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.cm = 'zoomed'; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.ownerId = 999; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.ctrl[0] = 0.5; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.ev = [{ type: 'notARealEvent' }]; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.h = 3; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.rep = { i: 0, len: 5, team: 0, t0: 0, t1: 1, paused: 'yes', speed: 0.4 }; tampered.push(b);
  b = JSON.parse(JSON.stringify(valid)); b.toast = { id: 1, title: 'x', sub: 'y', kind: 'bogus', t: 1, dur: 1 }; tampered.push(b);
  for (const bad of tampered) {
    assert.equal(net.validateSnapshot(bad, guest.players.length), false);
    assert.equal(net.applySnapshot(guest, bad, history), false);
  }
  assert.equal(guest.ball.x, before.x);
  assert.equal(guest.phase, before.phase);
  assert.deepEqual([...guest.stats.goals], before.goals);
  assert.equal(guest.cameraMode, before.cam);
  assert.equal(guest.half, before.half);
  assert.equal(guest.matchTime, before.mt);
});

// ---------------------------------------------------------------- penalties

test('penalty shootout alternates attempts and ends with a consistent winner', () => {
  const s = penalty.createPenalty({ home: 0, away: 1, difficulty: 'pro', twoPlayer: true });
  const order = [];
  let guard = 0;
  while (s.stage !== 'finished' && guard < 40000) {
    guard++;
    if (s.stage === 'aim') {
      order.push(s.turnTeam);
      penalty.penaltyAction(s); // aim -> power
      penalty.penaltyAction(s); // lock the shot
    }
    penalty.stepPenalty(s, 0, 0, DT);
  }
  assert.equal(s.stage, 'finished', 'shootout finishes');
  assert.ok(s.winner === 0 || s.winner === 1);
  const n0 = s.history[0].length;
  const n1 = s.history[1].length;
  assert.ok(Math.abs(n0 - n1) <= 1, `teams took alternating kicks (${n0} vs ${n1})`);
  for (let i = 0; i < Math.min(order.length, 6); i++) {
    assert.equal(order[i], i % 2, 'attempts alternate starting with the home team');
  }
  const scored0 = s.history[0].filter((o) => o === 'goal').length;
  const scored1 = s.history[1].filter((o) => o === 'goal').length;
  assert.deepEqual(s.score, [scored0, scored1]);
  assert.ok(s.score[s.winner] > s.score[1 - s.winner], 'winner has the higher score');
  const hud = penalty.buildPenaltyHud(s);
  assert.equal(hud.winner, s.winner);
  assert.equal(hud.suddenDeath, s.round > 5);

  const tie = penalty.createPenalty({ home: 3, away: 6, difficulty: 'worldclass', isTiebreaker: true });
  const tieHud = penalty.buildPenaltyHud(tie);
  assert.equal(tieHud.isTiebreaker, true);
  assert.equal(tieHud.home.id, 'noir');
  assert.equal(tieHud.away.id, 'viola');
  assert.equal(tieHud.turnTeam, 0);
});

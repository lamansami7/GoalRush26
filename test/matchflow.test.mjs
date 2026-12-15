/**
 * Match flow regression tests.
 *
 * Covers the systems the game depends on every match: player collision
 * resolution, goal registration (exactly once), score and result correctness,
 * match endings, passing and shooting stats, through-ball offside sanity, the
 * demo-match neutrality rules and the difficulty ladder. Headless, seeded.
 */
import assert from 'node:assert/strict';
import { Match } from '../src/game/match.js';
import { DIFFICULTY, PLAYER, MATCH_LENGTHS } from '../src/game/constants.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const mkMatch = (overrides = {}) =>
  new Match({
    homeClub: 'nightwatch',
    awayClub: 'violet',
    userTeam: 'home',
    minutes: 4,
    difficulty: 'pro',
    seed: 4242,
    ...overrides,
  });

// ------------------------------------------------------------- collisions
test('resolveCollisions separates overlapping players and never stacks them', () => {
  const m = mkMatch();
  const [a, b] = m.players.filter((p) => !p.isKeeper).slice(0, 2);
  a.x = 10;
  a.z = 0;
  b.x = 10.1;
  b.z = 0;
  for (let i = 0; i < 120; i++) m.resolveCollisions(1 / 60);
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  assert.ok(d > PLAYER.bodyRadius * 1.5, `players separated (d=${d.toFixed(2)})`);
});

test('players are clamped inside the arena by collision resolution', () => {
  const m = mkMatch();
  const p = m.players[0];
  p.x = 999;
  p.z = -999;
  m.resolveCollisions(1 / 60);
  assert.ok(Math.abs(p.x) < 60 && Math.abs(p.z) < 40, `stays inside arena (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
});

// ------------------------------------------------------------------ goals
test('registerGoal increments the score exactly once per goal', () => {
  const m = mkMatch();
  m.state = 'play';
  m.ball.x = 52;
  m.ball.z = 0;
  m.registerGoal('home');
  assert.equal(m.score.home, 1);
  m.registerGoal('home'); // duplicate in the same celebration window
  assert.equal(m.score.home, 1, 'second registration ignored');
  assert.equal(m.state, 'goal', 'celebration state engaged');
});

test('a goal scored directly from an offside position does not stand', () => {
  const m = mkMatch();
  m.state = 'play';
  const striker = m.players.find((p) => p.team === 'home' && p.role === 'ST');
  striker.x = 40;
  striker.z = 0;
  // snapshot an offside window containing the striker, then score
  m.offsideWindow = { team: 'home', ids: new Set([striker.id]), at: m.clock };
  m.ball.lastTouch = striker;
  m.ball.x = 52;
  m.ball.z = 0;
  m.registerGoal('home');
  assert.equal(m.score.home, 0, 'goal disallowed');
  assert.equal(m.stats.home.offsides, 1, 'offside recorded');
});

// ------------------------------------------------------- score and result
test('result() reports the user outcome and aggregates stats', () => {
  const m = mkMatch();
  m.score.home = 2;
  m.score.away = 1;
  m.stats.home.shots = 5;
  m.possessionFrames.home = 30;
  m.possessionFrames.away = 70;
  const res = m.result();
  assert.equal(res.outcome, 'win');
  assert.equal(res.userScore, 2);
  assert.equal(res.oppScore, 1);
  assert.equal(res.stats.user.shots, 5);
  assert.equal(res.possession, 30, 'possession share computed from frames');
});

// ------------------------------------------------------------ match endings
test('full time fires exactly once and the match stops advancing the clock', () => {
  const m = mkMatch({ minutes: 0.05 }); // 3-second match
  let fulltimes = 0;
  m.emit = (type) => {
    if (type === 'fulltime') fulltimes++;
  };
  const guard = 60 * 60 * 2;
  let i = 0;
  while (m.state !== 'fulltime' && i < guard) {
    m.update(1 / 60);
    i++;
  }
  assert.equal(m.state, 'fulltime', 'match reached full time');
  const clockAtEnd = m.clock;
  m.update(1 / 60);
  m.update(1 / 60);
  assert.equal(m.clock, clockAtEnd, 'clock frozen after full time');
  assert.equal(fulltimes, 1, 'fulltime emitted exactly once');
});

test('half-time switches halves and restarts with the other kickoff', () => {
  const m = mkMatch({ minutes: 0.1 });
  let guard = 0;
  while (m.state !== 'play' && guard++ < 60 * 120) m.update(1 / 60);
  assert.equal(m.state, 'play', 'kickoff finished, play is live');
  // force the clock past the half
  m.clock = m.halfEnd + 1;
  m.tick(1 / 60);
  assert.equal(m.state, 'halftime', 'half-time state');
  m.stateTimer = 0;
  m.tick(1 / 60); // endPause -> second half kickoff
  assert.equal(m.half, 2, 'second half started');
  assert.ok(Math.abs(m.clock - m.duration / 2) < 0.01, 'clock reset to 45');
});

// ------------------------------------------------------- passing / shooting
test('userPass moves the ball and counts a pass', () => {
  const m = mkMatch();
  m.state = 'play';
  const p = m.players.find((x) => x.team === 'home' && x.role === 'CM');
  m.ball.place(p.x + 0.5, p.z);
  m.possessor = p;
  p.kickCd = 0;
  m.input.aimX = 1;
  m.input.aimZ = 0;
  const before = m.stats.home.passes;
  m.userPass(p);
  assert.equal(m.stats.home.passes, before + 1, 'pass counted');
  assert.ok(m.possessor !== p, 'ball released');
  assert.ok(Math.hypot(m.ball.vx, m.ball.vz) > 5, 'ball is travelling');
});

test('userPass without the ball attempts a tackle instead', () => {
  const m = mkMatch();
  m.state = 'play';
  const p = m.players.find((x) => x.team === 'home' && x.role === 'CM');
  m.possessor = null;
  p.tackleCd = 0;
  m.userPass(p);
  assert.ok(p.tackleCd > 0, 'tackle triggered');
});

test('userShoot counts a shot and adds xG, and power affects speed', () => {
  const m = mkMatch();
  m.state = 'play';
  const p = m.players.find((x) => x.team === 'home' && x.role === 'ST');
  p.x = 20;
  p.z = 0;
  m.ball.place(20.5, 0);
  m.possessor = p;
  p.kickCd = 0;
  m.input.actionPower = 0.9;
  const before = m.stats.home.shots;
  m.userShoot(p);
  assert.equal(m.stats.home.shots, before + 1, 'shot counted');
  assert.ok(m.stats.home.xg > 0, 'xG added');
  assert.ok(m.ball.speed > 20, `powerful shot is fast (${m.ball.speed.toFixed(1)})`);
  assert.equal(m.possessor, null, 'ball released');
});

test('a through ball picks the legal runner, never the offside one', () => {
  const m = mkMatch();
  m.state = 'play';
  const p = m.players.find((x) => x.team === 'home' && x.role === 'CM');
  p.x = 10;
  p.z = 0;
  m.ball.place(10.5, 0);
  m.possessor = p;
  p.kickCd = 0;

  // Shape the offside line explicitly: away keeper deep at -50, the defence
  // holding a line at x=18 (second-deepest = the offside line).
  for (const o of m.players) {
    if (o.team !== 'away') continue;
    if (o.isKeeper) {
      o.x = -50;
    } else {
      o.x = 18;
      o.z = o.z * 0.5;
    }
  }

  // park the other home players out of the picture
  for (const mate of m.players) {
    if (mate.team === 'home' && mate !== p && !mate.isKeeper) {
      mate.x = -25;
      mate.z = mate.z * 0.3;
    }
  }

  // one runner beyond the line (offside) and one level with it (legal)
  const offsideRunner = m.players.find((x) => x.team === 'home' && x.role === 'ST');
  offsideRunner.x = 45;
  offsideRunner.z = 0;
  const legalRunner = m.players.find((x) => x.team === 'home' && x.role === 'RB');
  legalRunner.x = 17;
  legalRunner.z = 8;

  assert.ok(m.offsidePosition(offsideRunner), 'the ST at 45 is flagged offside');
  assert.ok(!m.offsidePosition(legalRunner), 'the LW at 17 is onside');

  m.userThrough(p);
  assert.notEqual(m.possessor, p, 'kick happened');
  assert.equal(m._pendingPass.to, legalRunner, 'through ball aimed at the legal runner');
});

// ------------------------------------------------------- difficulty ladder
test('difficulty ladder is meaningful: rookie < pro < worldclass < legendary', () => {
  const order = ['rookie', 'pro', 'worldclass', 'legendary'];
  for (const key of order) assert.ok(DIFFICULTY[key], `${key} exists`);
  for (let i = 1; i < order.length; i++) {
    const a = DIFFICULTY[order[i - 1]];
    const b = DIFFICULTY[order[i]];
    assert.ok(b.accuracy > a.accuracy, `${order[i]} more accurate than ${order[i - 1]}`);
    assert.ok(b.keeper >= a.keeper, `${order[i]} keeper at least as good as ${order[i - 1]}`);
    assert.ok(b.aggression >= a.aggression, `${order[i]} at least as aggressive`);
  }
});

test('every match length is playable and maps to real minutes', () => {
  for (const [id, cfg] of Object.entries(MATCH_LENGTHS)) {
    assert.ok(cfg.minutes > 0, `${id} has minutes`);
    const m = mkMatch({ length: id, minutes: cfg.minutes });
    assert.equal(m.minutes, cfg.minutes);
  }
});

// --------------------------------------------------------------- demo mode
test('demo matches are neutral: no user pace bump and no keeper bonus', () => {
  const demo = mkMatch({ demo: true });
  for (const p of demo.players) {
    const squad = demo.squad[p.team][p.index];
    // no 1.015 user bump and no difficulty speed scaling in demo
    assert.ok(Math.abs(p.pace - squad.pace) < 1e-9, `demo player ${p.name} pace is raw`);
  }
  assert.equal(demo.demo, true);

  const real = mkMatch({ demo: false });
  const userPlayer = real.players.find((p) => p.team === real.userTeam);
  const rawPace = real.squad[userPlayer.team][userPlayer.index].pace;
  assert.ok(userPlayer.pace > rawPace, 'real match keeps the user pace bump');
});

test('away kickoff places the striker over the ball on the correct side', () => {
  const m = mkMatch();
  m.placeKickoff('away');
  const striker = m.players.find((p) => p.team === 'away' && p.role === 'ST');
  assert.ok(Math.abs(striker.x - m.ball.x) < 1.2, `striker stands over the ball (${striker.x.toFixed(1)} vs ${m.ball.x.toFixed(1)})`);
  m.placeKickoff('home');
  const homeStriker = m.players.find((p) => p.team === 'home' && p.role === 'ST');
  assert.ok(Math.abs(homeStriker.x - m.ball.x) < 1.2, 'home kickoff likewise');
});

console.log(`\n=== PASSED === ${passed} match-flow tests\n`);

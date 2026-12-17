/**
 * Player pose solver tests (Category 3). Pure math, no DOM.
 */
import assert from 'node:assert/strict';
import {
  GROUND_Y,
  FOREARM,
  POSE_LEN,
  SHIN,
  THIGH,
  UPPER_ARM,
  solvePlayerPose,
} from '../src/game/playerpose.ts';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};
const EPS = 1e-6;
const base = (over = {}) => ({
  anim: 0,
  moveBlend: 0,
  sprinting: false,
  fx: 1,
  fy: 0,
  kickAnim: 0,
  jumpZ: 0,
  celebrating: false,
  time: 0,
  isGk: false,
  ...over,
});
let out = new Float32Array(POSE_LEN);
const run = (inp) => solvePlayerPose(base(inp), out);

test('standing: feet rest on the ground under the hips, no stride', () => {
  run({ moveBlend: 0, anim: 1.3 });
  for (const [ankleIdx, hipIdx] of [[4, 0], [10, 6]]) {
    assert.ok(Math.abs(out[ankleIdx + 1] - GROUND_Y) < 1e-3, 'foot on ground');
    assert.ok(Math.abs(out[ankleIdx] - out[hipIdx]) < 1e-3, 'foot under hip');
  }
});

test('bone lengths are preserved by IK (legs and arms)', () => {
  for (let k = 0; k < 40; k++) {
    run({ moveBlend: 1, anim: k * 0.37, fx: Math.cos(k), fy: Math.sin(k), sprinting: k % 2 === 0 });
    // legs: hip(0,1)->knee(2,3) THIGH, knee->ankle(4,5) SHIN
    const lt = Math.hypot(out[2] - out[0], out[3] - out[1]);
    const ls = Math.hypot(out[4] - out[2], out[5] - out[3]);
    assert.ok(Math.abs(lt - THIGH) < 1e-3, `thigh ${lt}`);
    assert.ok(Math.abs(ls - SHIN) < 1e-3, `shin ${ls}`);
    const au = Math.hypot(out[14] - out[12], out[15] - out[13]);
    const af = Math.hypot(out[16] - out[14], out[17] - out[15]);
    assert.ok(Math.abs(au - UPPER_ARM) < 1e-3, `upper arm ${au}`);
    assert.ok(Math.abs(af - FOREARM) < 1e-3, `forearm ${af}`);
  }
});

test('running: the planted foot stays on the ground; swing foot lifts', () => {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let k = 0; k < 64; k++) {
    run({ moveBlend: 1, anim: k * (Math.PI / 32), fx: 1 });
    minY = Math.min(minY, out[5], out[11]);
    maxY = Math.max(maxY, out[5], out[11]);
    assert.ok(out[5] <= GROUND_Y + EPS && out[11] <= GROUND_Y + EPS, 'never below ground');
  }
  assert.ok(Math.abs(maxY - GROUND_Y) < 1e-3, 'a foot is planted at some point');
  assert.ok(minY < GROUND_Y - 2, 'a foot lifts during swing');
});

test('sprinting strides wider than jogging', () => {
  const span = (sprint) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 64; k++) {
      run({ moveBlend: 1, anim: k * (Math.PI / 32), fx: 1, sprinting: sprint });
      lo = Math.min(lo, out[4]);
      hi = Math.max(hi, out[4]);
    }
    return hi - lo;
  };
  assert.ok(span(true) > span(false) + 1, 'sprint stride is longer');
});

test('arms swing opposite to the same-side leg', () => {
  // Sample at the phases where the gait is at full swing (sin = +1 / -1)
  run({ moveBlend: 1, anim: Math.PI / 2, fx: 1 });
  const legLeft1 = out[4];
  const armLeft1 = out[16];
  run({ moveBlend: 1, anim: -Math.PI / 2, fx: 1 });
  const legLeft2 = out[4];
  const armLeft2 = out[16];
  assert.ok(Math.abs(legLeft1 - legLeft2) > 3, 'leg moves');
  assert.ok((legLeft1 - legLeft2) * (armLeft1 - armLeft2) < 0, 'left arm opposes left leg');
});

test('kick: winds back, strikes forward, and the kicking leg is the forward one', () => {
  run({ kickAnim: 1, fx: 1 }); // windup
  const windupX = out[10]; // right leg ankle (fx>=0 kick side = 1)
  run({ kickAnim: 0.45, fx: 1 }); // strike phase
  const strikeX = out[10];
  assert.ok(windupX < strikeX - 6, 'windup behind, strike forward');
  assert.equal(solvePlayerPose(base({ kickAnim: 1, fx: 1 }), out).kickLeg, 1);
  assert.equal(solvePlayerPose(base({ kickAnim: 1, fx: -1 }), out).kickLeg, 0);
  assert.equal(solvePlayerPose(base({ kickAnim: 0, fx: 1 }), out).kickLeg, -1);
});

test('jump raises the hands above the shoulders and tucks the legs', () => {
  run({ jumpZ: 16, fx: 1 });
  assert.ok(out[17] < -18 && out[23] < -18, 'hands above shoulders');
  assert.ok(out[5] < GROUND_Y - 2 && out[11] < GROUND_Y - 2, 'feet tucked up');
});

test('celebration raises both arms overhead', () => {
  run({ celebrating: true, time: 0.4 });
  assert.ok(out[17] < -24 && out[23] < -24, 'both hands overhead');
});

test('goalkeeper ready stance brings the hands forward at chest height', () => {
  run({ isGk: true, moveBlend: 0, fx: 1 });
  assert.ok(out[16] - out[12] > 0 && out[22] - out[18] > 0, 'hands forward of their shoulders');
  assert.ok(out[17] < 0 && out[23] < 0, 'hands at chest height');
});

test('no NaN for zero facing, zero speed or extreme inputs', () => {
  for (const inp of [
    { fx: 0, fy: 0 },
    { fx: 0, fy: 0, moveBlend: 1, anim: 1e6 },
    { fx: 1, kickAnim: 1, moveBlend: 1 },
    { fx: -1, jumpZ: 400, celebrating: true },
  ]) {
    solvePlayerPose(base(inp), out);
    for (let i = 0; i < out.length; i++) assert.ok(Number.isFinite(out[i]), `finite at ${i}`);
  }
});

test('deterministic: identical input gives identical pose', () => {
  const a = new Float32Array(POSE_LEN);
  const b = new Float32Array(POSE_LEN);
  solvePlayerPose(base({ moveBlend: 0.6, anim: 2.2, fx: 0.4 }), a);
  solvePlayerPose(base({ moveBlend: 0.6, anim: 2.2, fx: 0.4 }), b);
  assert.deepEqual(Array.from(a), Array.from(b));
});

console.log(`\n=== PASSED === ${passed} pose tests`);

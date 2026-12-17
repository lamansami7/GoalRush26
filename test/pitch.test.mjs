/**
 * Premium pitch specification tests (Category 1).
 *
 * Exercises src/game/pitch.ts headlessly: mowing-band tiling and
 * phase, marking geometry (penalty arcs must land exactly on the
 * box edge), patch determinism/bounds, per-weather styling and
 * grain budgets. pitch.ts is pure (no DOM), so it imports
 * directly under Node's type stripping.
 */
import assert from 'node:assert/strict';
import {
  CENTER_CIRCLE_R,
  CX,
  CY,
  PENALTY_BOX,
  PITCH,
  PITCH_H,
  PITCH_W,
  WEATHER_PRESETS,
} from '../src/game/config.ts';
import {
  PITCH_WEATHER,
  STRIPE_COUNT,
  cornerArcs,
  generatePitchPatches,
  grainCounts,
  mulberry32,
  penaltyArcAngle,
  penaltyBoxRects,
  pitchSpots,
  stripeBands,
  stripeBandWidth,
} from '../src/game/pitch.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const EPS = 1e-9;

test('pitch dimensions are consistent with the gameplay bounds', () => {
  assert.equal(PITCH_W, PITCH.right - PITCH.left);
  assert.equal(PITCH_H, PITCH.bottom - PITCH.top);
  assert.equal(CX, (PITCH.left + PITCH.right) / 2);
  assert.equal(CY, (PITCH.top + PITCH.bottom) / 2);
});

test('mowing bands tile the pitch exactly (16 bands, no gaps/overlaps)', () => {
  const bands = stripeBands(PITCH.left, PITCH.right);
  assert.equal(bands.length, STRIPE_COUNT, '16 bands across the pitch');
  assert.ok(Math.abs(bands[0].x - PITCH.left) < EPS, 'first band starts at left touchline');
  const last = bands[bands.length - 1];
  assert.ok(Math.abs(last.x + last.w - PITCH.right) < EPS, 'last band ends at right touchline');
  for (let i = 0; i < bands.length; i++) {
    assert.ok(Math.abs(bands[i].w - stripeBandWidth()) < EPS, `band ${i} width`);
    assert.equal(bands[i].light, i % 2 === 0, `band ${i} alternates light/dark`);
    if (i > 0) {
      assert.ok(
        Math.abs(bands[i].x - (bands[i - 1].x + bands[i - 1].w)) < EPS,
        `band ${i} contiguous with previous`,
      );
    }
  }
});

test('run-off apron bands share the pitch phase (stripes continue seamlessly)', () => {
  const apronX = PITCH.left - 56;
  const apronX1 = PITCH.right + 56;
  const bands = stripeBands(apronX, apronX1);
  // PITCH.left must be exactly a band edge so pitch/apron stripes align.
  const edges = bands.map((b) => b.x);
  assert.ok(edges.some((x) => Math.abs(x - PITCH.left) < EPS), 'left touchline is a band edge');
  assert.ok(edges.some((x) => Math.abs(x - PITCH.right) < EPS), 'right touchline is a band edge');
  // Alternation continues across the apron (no double light/dark at the seam).
  for (let i = 1; i < bands.length; i++) {
    assert.notEqual(bands[i].light, bands[i - 1].light, `bands ${i - 1}/${i} alternate`);
  }
});

test('penalty arc endpoints land exactly on the penalty-box edge', () => {
  const ang = penaltyArcAngle();
  const reach = PENALTY_BOX.spotDist + PENALTY_BOX.arcR * Math.cos(ang);
  assert.ok(Math.abs(reach - PENALTY_BOX.w) < 1e-6, `arc meets box edge (reach ${reach})`);
  assert.ok(ang > 0 && ang < Math.PI / 2, 'arc half-angle is acute');
});

test('penalty and six-yard boxes are symmetric and correctly nested', () => {
  const b = penaltyBoxRects();
  assert.equal(b.leftPenalty.x, PITCH.left);
  assert.equal(b.rightPenalty.x + b.rightPenalty.w, PITCH.right);
  assert.equal(b.leftPenalty.w, b.rightPenalty.w);
  assert.equal(b.leftPenalty.h, b.rightPenalty.h);
  assert.equal(b.leftPenalty.y, CY - b.leftPenalty.h / 2);
  assert.equal(b.rightPenalty.y, CY - b.rightPenalty.h / 2);
  // Six-yard boxes sit inside the penalty boxes, mirrored.
  assert.ok(b.leftSix.w <= b.leftPenalty.w && b.leftSix.h <= b.leftPenalty.h);
  assert.ok(b.rightSix.w <= b.rightPenalty.w && b.rightSix.h <= b.rightPenalty.h);
  assert.equal(b.leftSix.x, PITCH.left);
  assert.equal(b.rightSix.x + b.rightSix.w, PITCH.right);
  // Boxes are centered on the goal mouth.
  assert.equal(b.leftPenalty.y + b.leftPenalty.h / 2, CY);
  assert.equal(b.rightPenalty.y + b.rightPenalty.h / 2, CY);
});

test('spots sit at the center and penalty marks, inside the boxes', () => {
  const spots = pitchSpots();
  assert.equal(spots.length, 3);
  assert.deepEqual([spots[0].x, spots[0].y], [CX, CY], 'center spot');
  assert.equal(spots[1].x, PITCH.left + PENALTY_BOX.spotDist);
  assert.equal(spots[2].x, PITCH.right - PENALTY_BOX.spotDist);
  const b = penaltyBoxRects();
  assert.ok(spots[1].x < b.leftPenalty.x + b.leftPenalty.w, 'left spot inside left box');
  assert.ok(spots[2].x > b.rightPenalty.x, 'right spot inside right box');
  assert.equal(CENTER_CIRCLE_R, 92, 'center circle radius preserved');
});

test('corner arcs are quarter circles at the four pitch corners', () => {
  const corners = cornerArcs();
  assert.equal(corners.length, 4);
  const expected = [
    [PITCH.left, PITCH.top, 0, Math.PI / 2],
    [PITCH.right, PITCH.top, Math.PI / 2, Math.PI],
    [PITCH.right, PITCH.bottom, Math.PI, (Math.PI * 3) / 2],
    [PITCH.left, PITCH.bottom, (Math.PI * 3) / 2, Math.PI * 2],
  ];
  corners.forEach((c, i) => {
    assert.deepEqual([c.x, c.y, c.start, c.end], expected[i], `corner ${i}`);
    assert.equal(c.r, 14, `corner ${i} radius`);
  });
});

test('procedural patches are deterministic (same seed, same turf)', () => {
  const a = generatePitchPatches();
  const b = generatePitchPatches();
  assert.deepEqual(a, b, 'two generations are identical');
  assert.ok(a.mottle.length >= 30, 'mottling layer present');
  assert.ok(a.density.length >= 20, 'density layer present');
  assert.ok(a.wear.length >= 15, 'wear layer present');
  assert.ok(a.damp.length >= 10 && a.sheen.length >= 8, 'rain layers present');
});

test('all patch centers sit inside the pitch with sane sizes/alphas', () => {
  const p = generatePitchPatches();
  const inside = (x, y) => x >= PITCH.left && x <= PITCH.right && y >= PITCH.top && y <= PITCH.bottom;
  for (const m of p.mottle) {
    assert.ok(inside(m.x, m.y), `mottle (${m.x},${m.y}) inside pitch`);
    assert.ok(m.rx > 0 && m.ry > 0, 'mottle radii positive');
    assert.ok(m.alpha > 0 && m.alpha <= 0.12, 'mottle alpha subtle');
  }
  for (const d of p.density) {
    assert.ok(inside(d.x, d.y), `density (${d.x},${d.y}) inside pitch`);
    assert.ok(d.r > 0 && d.alpha > 0 && d.alpha <= 0.12, 'density sane');
  }
  for (const d of [...p.damp, ...p.sheen]) {
    assert.ok(inside(d.x, d.y), `damp/sheen (${d.x},${d.y}) inside pitch`);
    assert.ok(d.rx > 0 && d.ry > 0 && d.alpha > 0 && d.alpha <= 0.16, 'damp/sheen sane');
  }
  for (const w of p.wear) {
    assert.ok(w.alpha > 0 && w.alpha <= 0.2, `wear alpha subtle (${w.alpha})`);
    if (w.kind === 'blob') {
      assert.ok(inside(w.x, w.y), `wear blob (${w.x},${w.y}) inside pitch`);
      assert.ok(w.rx > 0 && w.ry > 0, 'wear radii positive');
    }
  }
});

test('wear covers both goalmouths, the center circle and the corridor', () => {
  const p = generatePitchPatches();
  const near = (x, y, r) => p.wear.some((w) => Math.hypot(w.x - x, w.y - y) < r);
  assert.ok(near(PITCH.left + 20, CY, 40), 'left goalmouth wear');
  assert.ok(near(PITCH.right - 20, CY, 40), 'right goalmouth wear');
  assert.ok(near(CX, CY, 40), 'center wear');
  assert.ok(p.wear.some((w) => w.kind === 'ring'), 'center-circle ring wear');
  assert.ok(p.wear.some((w) => w.kind === 'rect'), 'halfway-line wear');
});

test('every weather has pitch styling with sane ranges', () => {
  for (const w of ['day', 'sunset', 'night', 'rain']) {
    const s = PITCH_WEATHER[w];
    assert.ok(s, `style for ${w}`);
    for (const k of ['warm', 'flood', 'damp', 'sheen']) {
      assert.ok(s[k] >= 0 && s[k] <= 1, `${w}.${k} in [0,1]`);
    }
    assert.ok(s.wear >= 1 && s.wear <= 1.3, `${w}.wear sane`);
    assert.ok(s.grain > 0 && s.grain <= 1, `${w}.grain sane`);
    // Colors still come from the existing presets.
    assert.ok(WEATHER_PRESETS[w].grassTop.startsWith('#'), `${w} grass preset intact`);
  }
  assert.equal(PITCH_WEATHER.day.warm, 0, 'day has no warm overlay');
  assert.ok(PITCH_WEATHER.sunset.warm > 0, 'sunset warms the grass');
  assert.ok(PITCH_WEATHER.night.flood > 0, 'night floods the grass');
  assert.ok(PITCH_WEATHER.rain.damp > 0 && PITCH_WEATHER.rain.sheen > 0, 'rain damps + sheens');
});

test('grain budgets are positive and economy never exceeds balanced', () => {
  const b = grainCounts(false);
  const e = grainCounts(true);
  for (const k of ['blades', 'speckles', 'blend']) {
    assert.ok(b[k] > 0, `balanced ${k} positive`);
    assert.ok(e[k] > 0 && e[k] <= b[k], `economy ${k} <= balanced`);
  }
});

test('mulberry32 is deterministic and in [0,1)', () => {
  const r1 = mulberry32(123);
  const r2 = mulberry32(123);
  for (let i = 0; i < 100; i++) {
    const a = r1();
    const b = r2();
    assert.equal(a, b, `draw ${i} deterministic`);
    assert.ok(a >= 0 && a < 1, `draw ${i} in range`);
  }
});

console.log(`\n=== PASSED === ${passed} pitch tests`);

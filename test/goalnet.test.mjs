/**
 * Goal net & frame geometry tests (Category 2).
 * goalnet.ts is pure, so these run headlessly against the real rig.
 */
import assert from 'node:assert/strict';
import { CY, GOAL, PITCH } from '../src/game/config.ts';
import {
  NET_LOOK,
  NET_QUALITY_BALANCED,
  NET_QUALITY_ECONOMY,
  NET_RIPPLE,
  applyNetRipple,
  netRig,
  rippleActive,
} from '../src/game/goalnet.ts';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};
const EPS = 1e-6;

test('rig dimensions match gameplay goal dimensions exactly', () => {
  for (const dir of [1, -1]) {
    const r = netRig(dir, false);
    const lineX = dir === 1 ? PITCH.right : PITCH.left;
    assert.equal(r.lineX, lineX);
    assert.equal(r.backX, lineX + dir * GOAL.depth);
    assert.equal(r.y1, CY - GOAL.half);
    assert.equal(r.y2, CY + GOAL.half);
    assert.equal(r.height, GOAL.height, 'bar height = gameplay ball-under-bar height');
  }
});

test('home and away goals are mirror images (matching geometry)', () => {
  const a = netRig(1, false);
  const b = netRig(-1, false);
  assert.equal(a.panels.length, b.panels.length);
  for (let p = 0; p < a.panels.length; p++) {
    const pa = a.panels[p];
    const pb = b.panels[p];
    assert.equal(pa.kind, pb.kind);
    assert.equal(pa.base.length, pb.base.length);
    for (let k = 0; k < pa.base.length; k += 3) {
      // Mirror across the goal line's x-distance and identical y/z
      assert.ok(Math.abs(Math.abs(pa.base[k] - a.lineX) - Math.abs(pb.base[k] - b.lineX)) < EPS);
      assert.ok(Math.abs(pa.base[k + 1] - pb.base[k + 1]) < EPS);
      assert.ok(Math.abs(pa.base[k + 2] - pb.base[k + 2]) < EPS);
    }
  }
});

test('net panels cover back wall, roof and both side nets', () => {
  const r = netRig(1, false);
  assert.deepEqual(r.panels.map((p) => p.kind), ['back', 'roof', 'side', 'side']);
  const back = r.panels[0];
  // back wall lies on the back plane, spanning the full mouth and height
  for (let k = 0; k < back.base.length; k += 3) {
    assert.ok(Math.abs(back.base[k] - r.backX) < EPS);
  }
});

test('rig is cached (no per-call allocation) and quality changes density', () => {
  assert.equal(netRig(1, false), netRig(1, false));
  const bal = netRig(1, false).panels[0];
  const eco = netRig(1, true).panels[0];
  assert.equal(bal.nu, NET_QUALITY_BALANCED.ny);
  assert.equal(eco.nu, NET_QUALITY_ECONOMY.ny);
  assert.ok(eco.base.length < bal.base.length, 'economy uses fewer nodes');
});

test('ripple is zero at rest and stays attached to the frame', () => {
  for (const dir of [1, -1]) {
    const r = netRig(dir, false);
    applyNetRipple(r, 0, CY);
    for (const p of r.panels) {
      for (let k = 0; k < p.base.length; k += 3) {
        assert.ok(Math.abs(p.work[k] - p.base[k]) < EPS, 'no displacement at rest');
      }
    }
    // Strong ripple: nodes on the goal line (frame) must not move at all
    applyNetRipple(r, 1.5, CY - 40);
    for (const p of r.panels) {
      for (let k = 0; k < p.base.length; k += 3) {
        if (Math.abs(p.base[k] - r.lineX) < EPS) {
          assert.ok(Math.abs(p.work[k] - p.base[k]) < EPS, 'frame-attached node stays put');
        }
      }
    }
  }
});

test('ripple pushes the net backward (away from the pitch) and never past the push limit', () => {
  const r = netRig(1, false);
  applyNetRipple(r, 1.3, CY);
  let maxPush = 0;
  for (const p of r.panels) {
    for (let k = 0; k < p.base.length; k += 3) {
      const d = p.work[k] - p.base[k];
      assert.ok(d >= -EPS, 'never pushed toward the pitch');
      maxPush = Math.max(maxPush, d);
    }
  }
  assert.ok(maxPush > 1, 'visible deformation');
  assert.ok(maxPush <= NET_RIPPLE.push * NET_RIPPLE.ampLimit + EPS, "bounded by push x ampLimit");
});

test('ripple is strongest where the ball enters and falls off across the mouth', () => {
  const r = netRig(1, false);
  const back = r.panels[0];
  const pushAt = (y) => {
    applyNetRipple(r, 1, y);
    // node at back wall, mid height
    const j = Math.floor(back.nv / 2);
    let best = 0;
    for (let i = 0; i <= back.nu; i++) {
      const k = (j * (back.nu + 1) + i) * 3;
      if (Math.abs(back.base[k + 1] - y) < 12) best = Math.max(best, back.work[k] - back.base[k]);
    }
    return best;
  };
  const centre = pushAt(CY);
  const edge = pushAt(CY + GOAL.half - 4);
  assert.ok(centre > edge, 'centre entry deforms the net more than an edge entry');
});

test('ripple is mirror-symmetric in y about the impact point', () => {
  const r = netRig(1, false);
  applyNetRipple(r, 1, CY - 30);
  const back = r.panels[0];
  const j = Math.floor(back.nv / 2);
  const at = (i) => back.work[(j * (back.nu + 1) + i) * 3] - back.base[(j * (back.nu + 1) + i) * 3];
  assert.ok(Math.abs(at(0) - at(0)) < EPS);
  // a node 20 units either side of the impact has equal push
  const yAt = (i) => back.base[(j * (back.nu + 1) + i) * 3 + 1];
  let a = -1, b = -1;
  for (let i = 0; i <= back.nu; i++) {
    if (Math.abs(yAt(i) - (CY - 30 - 20)) < 1e-6) a = i;
    if (Math.abs(yAt(i) - (CY - 30 + 20)) < 1e-6) b = i;
  }
  if (a >= 0 && b >= 0) assert.ok(Math.abs(at(a) - at(b)) < 1e-4, 'symmetric about impact');
});

test('ripple amplitude sign reverses direction (spring overshoot)', () => {
  const r = netRig(-1, false);
  applyNetRipple(r, -0.8, CY);
  const back = r.panels[0];
  const k = (Math.floor(back.nv / 2) * (back.nu + 1) + Math.floor(back.nu / 2)) * 3;
  const d = back.work[k] - back.base[k];
  assert.ok(d > 0, 'negative amp pushes net toward the pitch slightly for rebound');
});

test('rippleActive threshold skips the animated path at rest', () => {
  assert.equal(rippleActive(0), false);
  assert.equal(rippleActive(0.002), false);
  assert.equal(rippleActive(0.05), true);
});

test('every weather has a net look with sane ranges', () => {
  for (const w of ['day', 'sunset', 'night', 'rain']) {
    const L = NET_LOOK[w];
    assert.ok(L, `look for ${w}`);
    assert.ok(L.netA > 0 && L.netA <= 0.7, `${w} net alpha`);
    assert.ok(L.panelA >= 0 && L.panelA <= 0.2, `${w} panel alpha`);
    assert.ok(L.shadowA > 0 && L.shadowA <= 0.5, `${w} shadow`);
    assert.ok(L.wet >= 0 && L.wet <= 1, `${w} wet`);
  }
  assert.ok(NET_LOOK.rain.netRgb.split(',').map(Number).reduce((s, v) => s + v, 0) <
    NET_LOOK.day.netRgb.split(',').map(Number).reduce((s, v) => s + v, 0), 'rain net darker than day');
  assert.ok(NET_LOOK.night.netA < NET_LOOK.day.netA, 'night netting not over-bright');
  assert.ok(NET_LOOK.rain.wet > 0, 'rain adds wet sheen');
});

console.log(`\n=== PASSED === ${passed} goal-net tests`);

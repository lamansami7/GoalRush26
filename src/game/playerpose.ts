// ============================================================
// Player pose solver (pure, DOM-free, allocation-free per call).
//
// Turns existing engine state (speed-driven gait phase, facing,
// kick timer, jump height, celebration) into joint positions for the
// Canvas 2D athlete. Gameplay is never read or written here: the pose
// is purely visual and derived from state the engine already publishes,
// so multiplayer guests and replays get the same motion.
//
// Local space: x is screen-right, y is down; feet rest on GROUND_Y and
// facing (fx) sets the forward direction.
// ============================================================

/** Standing foot height (local units). */
export const GROUND_Y = 17.1;
/** Hip joint height. */
export const HIP_Y = 1.5;
/** Shoulder joint height. */
export const SHOULDER_Y = -14.5;
/** Bone lengths (local units). */
export const THIGH = 8.4;
export const SHIN = 8.4;
export const UPPER_ARM = 6.2;
export const FOREARM = 5.6;
/** Hip / shoulder half-spacing. */
export const HIP_X = 4.5;
export const SHOULDER_X = 9.5;

/**
 * Output layout (Float32Array, length POSE_LEN):
 *   legs: side 0 (left) at 0..5, side 1 (right) at 6..11 — [hip, knee, ankle] as x,y pairs
 *   arms: side 0 at 12..17, side 1 at 18..23 — [shoulder, elbow, hand] as x,y pairs
 */
export const POSE_LEN = 24;

export interface PoseInput {
  /** Gait phase (radians), advanced by the engine from speed */
  anim: number;
  /** 0..1 smoothed speed */
  moveBlend: number;
  sprinting: boolean;
  /** Facing */
  fx: number;
  fy: number;
  /** 1 at strike, decays to 0 */
  kickAnim: number;
  /** Jump height (headers, celebrations) */
  jumpZ: number;
  celebrating: boolean;
  /** Visual clock (seconds) */
  time: number;
  isGk: boolean;
}

export interface PoseMeta {
  /** Vertical body bob (positive = up) */
  bob: number;
  /** Forward lean used for torso/head shift */
  lean: number;
  /** 0..1 chest rise for idle breathing */
  breathe: number;
  /** Kicking leg index (0 = left, 1 = right), -1 if none */
  kickLeg: number;
}

const metaOut: PoseMeta = { bob: 0, lean: 0, breathe: 0, kickLeg: -1 };
const knee = new Float64Array(2);

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/**
 * Two-bone IK: writes the middle joint (knee / elbow) into `knee`.
 * The joint is chosen on the `forwardX` side so legs fold forward and
 * elbows fold toward the way the player faces.
 */
function solveTwoBone(
  hx: number,
  hy: number,
  tx: number,
  ty: number,
  l1: number,
  l2: number,
  forwardX: number,
) {
  const dx = tx - hx;
  const dy = ty - hy;
  let d = Math.sqrt(dx * dx + dy * dy);
  const maxD = l1 + l2 - 1e-3;
  if (d > maxD) d = maxD;
  if (d < 1e-3) d = 1e-3;
  const base = Math.atan2(dy, dx);
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const a = Math.acos(cosA);
  const aPlus = base + a;
  const aMinus = base - a;
  const k1x = hx + l1 * Math.cos(aPlus);
  const k2x = hx + l1 * Math.cos(aMinus);
  const useFirst = (k1x - hx) * forwardX >= (k2x - hx) * forwardX;
  const ang = useFirst ? aPlus : aMinus;
  knee[0] = hx + l1 * Math.cos(ang);
  knee[1] = hy + l1 * Math.sin(ang);
}

/**
 * Compute the athlete pose into `out` (length POSE_LEN) and return meta.
 * No allocation: both `out` and the returned meta object are reused.
 */
export function solvePlayerPose(inp: PoseInput, out: Float32Array): PoseMeta {
  const fx = inp.fx;
  const fwd = fx >= 0 ? 1 : -1;
  const mb = clamp(inp.moveBlend, 0, 1);
  const sprint = inp.sprinting ? 1 : 0;
  // Stride is kept inside leg reach (the foot must stay planted on the ground)
  const stepLen = 5.0 * (0.45 + 0.55 * mb) * (1 + 0.12 * sprint);
  const liftH = (3.2 + 1.4 * sprint) * mb;
  const jump = clamp(inp.jumpZ / 18, 0, 1);
  const kick = clamp(inp.kickAnim, 0, 1);
  const kickPhase = 1 - kick; // 0 = windup, 1 = settled
  const kickActive = kick > 0.001;
  // The kicking leg is the one on the facing side
  const kickSide = fx >= 0 ? 1 : 0;

  metaOut.bob = mb * 1.4 * Math.abs(Math.sin(inp.anim * 2.1)) + jump * 2.5;
  metaOut.lean = fx * mb * (sprint ? 2.6 : 1.5);
  metaOut.breathe = (1 - mb) * (0.5 + 0.5 * Math.sin(inp.time * 2.6));
  metaOut.kickLeg = kickActive ? kickSide : -1;

  // ---------------- legs ----------------
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? -1 : 1;
    const hx = side * HIP_X;
    const hy = HIP_Y;
    // Legs alternate half a cycle apart
    const phi = inp.anim + (s === 0 ? 0 : Math.PI);
    const u = Math.sin(phi) * mb;
    // Foot lifts while swinging forward (cos > 0), slides back in stance
    const lift = liftH * Math.max(0, Math.cos(phi));

    let fX = hx + fx * u * stepLen;
    let fY = GROUND_Y - lift;

    if (kickActive && s === kickSide) {
      // Windup (back) -> strike (through the ball) -> follow-through
      const backX = -fx * 7;
      const strikeX = fx * 10.5;
      const strikeY = GROUND_Y - 3;
      const followX = fx * 8.5;
      const followY = GROUND_Y - 6;
      let kx: number;
      let ky: number;
      if (kickPhase < 0.3) {
        const t = smooth(kickPhase / 0.3);
        kx = lerpN(0, backX, t);
        ky = lerpN(GROUND_Y, GROUND_Y - 2, t);
      } else if (kickPhase < 0.52) {
        const t = smooth((kickPhase - 0.3) / 0.22);
        kx = lerpN(backX, strikeX, t);
        ky = lerpN(GROUND_Y - 2, strikeY, t);
      } else {
        const t = smooth((kickPhase - 0.52) / 0.48);
        kx = lerpN(strikeX, followX, t);
        ky = lerpN(strikeY, followY, t);
      }
      fX = hx + kx;
      fY = ky;
    } else if (kickActive) {
      // Support leg plants beside the ball line
      fX = hx - fx * 1.5;
      fY = GROUND_Y;
    }

    // Jump: tuck the legs up
    if (jump > 0) {
      fY = lerpN(fY, GROUND_Y - 6, jump);
      fX = lerpN(fX, hx, jump * 0.6);
    }

    solveTwoBone(hx, hy, fX, fY, THIGH, SHIN, fwd);
    const o = s * 6;
    out[o] = hx;
    out[o + 1] = hy;
    out[o + 2] = knee[0];
    out[o + 3] = knee[1];
    out[o + 4] = fX;
    out[o + 5] = fY;
  }

  // ---------------- arms ----------------
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? -1 : 1;
    const sx = side * SHOULDER_X;
    const sy = SHOULDER_Y;
    // Arms swing opposite the same-side leg
    const phi = inp.anim + (s === 0 ? 0 : Math.PI);
    const armU = -Math.sin(phi) * mb;

    let hX = sx + fx * armU * 5.2;
    let hY = sy + 10.2 - Math.abs(armU) * 1.6;
    let elbowSide = fwd;

    if (inp.celebrating) {
      hX = sx + side * 6;
      hY = -30 + Math.sin(inp.time * 14 + side) * 2;
      elbowSide = side;
    } else if (jump > 0) {
      // Arms reach up with the jump (headers, volleys)
      hX = lerpN(hX, sx + side * 3, jump);
      hY = lerpN(hY, -26, jump);
      elbowSide = side;
    } else if (inp.isGk && mb < 0.3) {
      // Goalkeeper ready stance: hands forward, chest high
      const ready = 1 - mb / 0.3;
      hX = lerpN(hX, sx + fx * 8 + side * 2, ready);
      hY = lerpN(hY, -6, ready);
    }

    solveTwoBone(sx, sy, hX, hY, UPPER_ARM, FOREARM, elbowSide);
    const o = 12 + s * 6;
    out[o] = sx;
    out[o + 1] = sy;
    out[o + 2] = knee[0];
    out[o + 3] = knee[1];
    out[o + 4] = hX;
    out[o + 5] = hY;
  }

  return metaOut;
}

// ============================================================
// Broadcast camera presets and smoothing (pure, DOM-free).
//
// Modes cycle with V (or the HUD button) without interrupting play.
// Live-play camera motion is exponentially smoothed toward a target and
// additionally limited in speed, so a fast shot or a long pass never
// makes the view snap. Goal and replay framing keeps its own logic in
// the engine (unchanged).
// ============================================================

import type { CameraMode } from "./config.ts";

export const CAMERA_ORDER: readonly CameraMode[] = ["broadcast", "wide", "close", "tactical"];

export const CAMERA_LABEL: Record<CameraMode, string> = {
  broadcast: "TV",
  wide: "WIDE",
  close: "CLOSE",
  tactical: "TACTICAL",
};

export interface CameraPreset {
  /** Zoom multiplier applied on top of the fitted scale */
  zoom: number;
  /** Fraction of the ball offset from centre the camera follows (x, y) */
  followX: number;
  followY: number;
  /** Look-ahead seconds applied to ball velocity */
  lead: number;
  /** Exponential smoothing rate (higher = snappier) */
  smooth: number;
  /** Maximum camera travel speed in world units per second */
  maxSpeed: number;
  /** Fit the whole stadium instead of the zoomed pitch view */
  fitWorld: boolean;
}

export const CAMERA_PRESETS: Record<CameraMode, CameraPreset> = {
  broadcast: { zoom: 1.13, followX: 0.42, followY: 0.28, lead: 0.08, smooth: 4.2, maxSpeed: 1100, fitWorld: false },
  wide: { zoom: 1, followX: 0, followY: 0, lead: 0, smooth: 4.2, maxSpeed: 900, fitWorld: true },
  close: { zoom: 1.55, followX: 0.66, followY: 0.56, lead: 0.1, smooth: 5.2, maxSpeed: 1400, fitWorld: false },
  tactical: { zoom: 1, followX: 0, followY: 0, lead: 0, smooth: 2.4, maxSpeed: 600, fitWorld: true },
};

/** Next mode in the V-key cycle. */
export function nextCameraMode(m: CameraMode): CameraMode {
  const i = CAMERA_ORDER.indexOf(m);
  return CAMERA_ORDER[(i + 1) % CAMERA_ORDER.length];
}

/**
 * Move the camera toward (tx, ty): exponential smoothing first, then a
 * speed cap. Mutates cam in place (no allocation). dt <= 0 is a no-op.
 */
export function stepCamera(
  cam: { x: number; y: number },
  tx: number,
  ty: number,
  dt: number,
  smooth: number,
  maxSpeed: number,
): void {
  if (!(dt > 0)) return;
  const k = Math.min(1, smooth * dt);
  let dx = (tx - cam.x) * k;
  let dy = (ty - cam.y) * k;
  const maxStep = maxSpeed * dt;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > maxStep && d > 0) {
    const s = maxStep / d;
    dx *= s;
    dy *= s;
  }
  cam.x += dx;
  cam.y += dy;
}

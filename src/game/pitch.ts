// ============================================================
// Goal Rush 26 — premium pitch specification (pure, DOM-free)
//
// Deterministic procedural layout for the Canvas 2D pitch:
// mowing bands, turf mottling / density / wear patches and
// per-weather pitch styling. Consumed by render.ts at bake
// time only (the background canvas is cached), so there is
// zero per-frame cost. All randomness is seeded — the pitch
// looks identical on every load and every machine.
//
// Coordinate system: world units, identical to gameplay.
// PITCH / PENALTY_BOX / CENTER_CIRCLE_R come from config.ts
// so markings can never drift from the physics boundaries.
// ============================================================

import {
  CENTER_CIRCLE_R,
  CX,
  CY,
  PENALTY_BOX,
  PITCH,
  PITCH_H,
  PITCH_W,
} from "./config.ts";
import type { Weather } from "./config.ts";

// ----------------------------- seeded RNG -----------------------------

/** Deterministic PRNG (mulberry32). Same seed -> same sequence, always. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fixed seeds so the baked turf is identical on every bake. */
export const GRAIN_SEED = 424242;
export const BLEND_SEED = 777001;
export const WALKWAY_SEED = 99173;

// ----------------------------- mowing bands -----------------------------

/**
 * Professional broadcast mowing: 16 bands alternating along the
 * pitch length, each spanning the full width (touchline to
 * touchline). Bands are anchored to PITCH.left so the run-off
 * apron stripes continue the same phase seamlessly.
 */
export const STRIPE_COUNT = 16;

export function stripeBandWidth(): number {
  return PITCH_W / STRIPE_COUNT;
}

export interface StripeBand {
  index: number;
  x: number;
  w: number;
  light: boolean;
}

/** Bands overlapping [x0, x1], anchored to the PITCH.left grid. */
export function stripeBands(x0: number, x1: number): StripeBand[] {
  const bw = stripeBandWidth();
  const i0 = Math.floor((x0 - PITCH.left) / bw);
  const i1 = Math.ceil((x1 - PITCH.left) / bw) - 1;
  const out: StripeBand[] = [];
  for (let i = i0; i <= i1; i++) {
    out.push({
      index: i,
      x: PITCH.left + i * bw,
      w: bw,
      light: (((i % 2) + 2) % 2) === 0,
    });
  }
  return out;
}

// ----------------------------- marking geometry -----------------------------

export interface PitchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function penaltyBoxRects(): {
  leftPenalty: PitchRect;
  rightPenalty: PitchRect;
  leftSix: PitchRect;
  rightSix: PitchRect;
} {
  const pb = PENALTY_BOX;
  return {
    leftPenalty: { x: PITCH.left, y: CY - pb.h / 2, w: pb.w, h: pb.h },
    rightPenalty: { x: PITCH.right - pb.w, y: CY - pb.h / 2, w: pb.w, h: pb.h },
    leftSix: { x: PITCH.left, y: CY - pb.sixH / 2, w: pb.sixW, h: pb.sixH },
    rightSix: { x: PITCH.right - pb.sixW, y: CY - pb.sixH / 2, w: pb.sixW, h: pb.sixH },
  };
}

/**
 * Half-angle of the penalty arc. The arc is drawn outside the
 * penalty box, so its endpoints land exactly on the box edge:
 * spotDist + arcR * cos(angle) === box width.
 */
export function penaltyArcAngle(): number {
  return Math.acos((PENALTY_BOX.w - PENALTY_BOX.spotDist) / PENALTY_BOX.arcR);
}

export interface CornerArc {
  x: number;
  y: number;
  r: number;
  start: number;
  end: number;
}

export function cornerArcs(): CornerArc[] {
  const r = 14;
  return [
    { x: PITCH.left, y: PITCH.top, r, start: 0, end: Math.PI / 2 },
    { x: PITCH.right, y: PITCH.top, r, start: Math.PI / 2, end: Math.PI },
    { x: PITCH.right, y: PITCH.bottom, r, start: Math.PI, end: (Math.PI * 3) / 2 },
    { x: PITCH.left, y: PITCH.bottom, r, start: (Math.PI * 3) / 2, end: Math.PI * 2 },
  ];
}

export interface PitchSpot {
  x: number;
  y: number;
  r: number;
}

export function pitchSpots(): PitchSpot[] {
  return [
    { x: CX, y: CY, r: 5.5 },
    { x: PITCH.left + PENALTY_BOX.spotDist, y: CY, r: 4.5 },
    { x: PITCH.right - PENALTY_BOX.spotDist, y: CY, r: 4.5 },
  ];
}

// ----------------------------- per-weather pitch styling -----------------------------

export interface PitchWeatherStyle {
  /** Warm golden overlay strength (sunset). 0 = none. */
  warm: number;
  /** Floodlight pool strength (night / sunset / rain). */
  flood: number;
  /** Damp patch strength (rain). */
  damp: number;
  /** Puddle sheen strength (rain). */
  sheen: number;
  /** Turf-wear alpha multiplier (rain slightly heavier). */
  wear: number;
  /** Fine-grain alpha multiplier (night slightly softer). */
  grain: number;
}

/**
 * How each weather preset dresses the grass. Colors themselves
 * still come from WEATHER_PRESETS in config.ts; this table only
 * controls the baked overlays, so gameplay physics (ballDrag,
 * slideBoost) are untouched.
 */
export const PITCH_WEATHER: Record<Weather, PitchWeatherStyle> = {
  day: { warm: 0, flood: 0, damp: 0, sheen: 0, wear: 1, grain: 1 },
  sunset: { warm: 0.1, flood: 0.35, damp: 0, sheen: 0.04, wear: 1, grain: 1 },
  night: { warm: 0, flood: 1, damp: 0, sheen: 0.06, wear: 1, grain: 0.9 },
  rain: { warm: 0, flood: 0.7, damp: 1, sheen: 0.14, wear: 1.15, grain: 1 },
};

// ----------------------------- procedural turf patches -----------------------------

export interface MottlePatch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
  dark: boolean;
}

export interface DensityPatch {
  x: number;
  y: number;
  r: number;
  alpha: number;
  kind: "thin" | "dense";
}

export interface DampPatch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

export type WearTone = "bare" | "thin" | "dense";

export interface WearPatch {
  kind: "blob" | "ring" | "rect";
  /** blob/ring: center. rect: top-left. */
  x: number;
  y: number;
  /** blob radii; ring radius. */
  rx: number;
  ry: number;
  /** rect size; ring line width. */
  w: number;
  h: number;
  alpha: number;
  tone: WearTone;
}

export interface PitchPatches {
  mottle: MottlePatch[];
  density: DensityPatch[];
  damp: DampPatch[];
  sheen: DampPatch[];
  wear: WearPatch[];
}

/**
 * Generate every procedural turf patch deterministically.
 * Random patches use fixed seeds; wear patches are hand-placed
 * from the pitch constants (goalmouths, six-yard boxes, center
 * circle, high-traffic corridor) so they always sit correctly.
 */
export function generatePitchPatches(): PitchPatches {
  // Large-scale natural mottling (low frequency, no tiling).
  const mottle: MottlePatch[] = [];
  {
    const rng = mulberry32(20261217);
    for (let i = 0; i < 34; i++) {
      mottle.push({
        x: PITCH.left + 40 + rng() * (PITCH_W - 80),
        y: PITCH.top + 30 + rng() * (PITCH_H - 60),
        rx: 70 + rng() * 160,
        ry: 50 + rng() * 110,
        alpha: 0.04 + rng() * 0.05,
        dark: rng() < 0.55,
      });
    }
  }

  // Small density variation (thin vs dense grass).
  const density: DensityPatch[] = [];
  {
    const rng = mulberry32(5551212);
    for (let i = 0; i < 22; i++) {
      density.push({
        x: PITCH.left + 24 + rng() * (PITCH_W - 48),
        y: PITCH.top + 20 + rng() * (PITCH_H - 40),
        r: 16 + rng() * 42,
        alpha: 0.05 + rng() * 0.05,
        kind: rng() < 0.5 ? "thin" : "dense",
      });
    }
  }

  // Rain damp patches + puddle sheen glints.
  const damp: DampPatch[] = [];
  const sheen: DampPatch[] = [];
  {
    const rng = mulberry32(909090);
    for (let i = 0; i < 16; i++) {
      damp.push({
        x: PITCH.left + 60 + rng() * (PITCH_W - 120),
        y: PITCH.top + 40 + rng() * (PITCH_H - 80),
        rx: 60 + rng() * 120,
        ry: 40 + rng() * 80,
        alpha: 0.08 + rng() * 0.06,
      });
    }
    for (let i = 0; i < 10; i++) {
      sheen.push({
        x: PITCH.left + 50 + rng() * (PITCH_W - 100),
        y: PITCH.top + 36 + rng() * (PITCH_H - 72),
        rx: 14 + rng() * 26,
        ry: 8 + rng() * 14,
        alpha: 0.06 + rng() * 0.06,
      });
    }
  }

  // Hand-placed wear: subtle, never muddy.
  const pb = PENALTY_BOX;
  const wear: WearPatch[] = [
    // Goalmouths (outer + inner, both ends)
    { kind: "blob", x: PITCH.left + 30, y: CY, rx: 54, ry: 80, w: 0, h: 0, alpha: 0.14, tone: "bare" },
    { kind: "blob", x: PITCH.left + 16, y: CY, rx: 30, ry: 54, w: 0, h: 0, alpha: 0.18, tone: "bare" },
    { kind: "blob", x: PITCH.right - 30, y: CY, rx: 54, ry: 80, w: 0, h: 0, alpha: 0.14, tone: "bare" },
    { kind: "blob", x: PITCH.right - 16, y: CY, rx: 30, ry: 54, w: 0, h: 0, alpha: 0.18, tone: "bare" },
    // Six-yard boxes (thinner grass from keeper traffic)
    { kind: "blob", x: PITCH.left + pb.sixW / 2, y: CY, rx: pb.sixW / 2, ry: pb.sixH / 2, w: 0, h: 0, alpha: 0.07, tone: "thin" },
    { kind: "blob", x: PITCH.right - pb.sixW / 2, y: CY, rx: pb.sixW / 2, ry: pb.sixH / 2, w: 0, h: 0, alpha: 0.07, tone: "thin" },
    // Penalty boxes (compressed grass)
    { kind: "blob", x: PITCH.left + pb.w / 2, y: CY, rx: pb.w / 2, ry: pb.h / 2, w: 0, h: 0, alpha: 0.04, tone: "dense" },
    { kind: "blob", x: PITCH.right - pb.w / 2, y: CY, rx: pb.w / 2, ry: pb.h / 2, w: 0, h: 0, alpha: 0.04, tone: "dense" },
    // Penalty spots
    { kind: "blob", x: PITCH.left + pb.spotDist, y: CY, rx: 18, ry: 18, w: 0, h: 0, alpha: 0.1, tone: "bare" },
    { kind: "blob", x: PITCH.right - pb.spotDist, y: CY, rx: 18, ry: 18, w: 0, h: 0, alpha: 0.1, tone: "bare" },
    // Center circle ring + center spot
    { kind: "ring", x: CX, y: CY, rx: CENTER_CIRCLE_R, ry: CENTER_CIRCLE_R, w: 30, h: 0, alpha: 0.05, tone: "thin" },
    { kind: "blob", x: CX, y: CY, rx: 24, ry: 24, w: 0, h: 0, alpha: 0.1, tone: "bare" },
    // High-traffic central corridor (compressed)
    { kind: "blob", x: CX - 280, y: CY, rx: 190, ry: 36, w: 0, h: 0, alpha: 0.04, tone: "dense" },
    { kind: "blob", x: CX + 280, y: CY, rx: 190, ry: 36, w: 0, h: 0, alpha: 0.04, tone: "dense" },
    { kind: "blob", x: CX, y: CY, rx: 150, ry: 30, w: 0, h: 0, alpha: 0.035, tone: "dense" },
    // Halfway line wear
    { kind: "rect", x: CX - 5, y: PITCH.top + 50, rx: 0, ry: 0, w: 10, h: PITCH_H - 100, alpha: 0.03, tone: "dense" },
    // Penalty-arc areas
    { kind: "blob", x: PITCH.left + pb.spotDist + 40, y: CY, rx: 46, ry: 70, w: 0, h: 0, alpha: 0.05, tone: "thin" },
    { kind: "blob", x: PITCH.right - pb.spotDist - 40, y: CY, rx: 46, ry: 70, w: 0, h: 0, alpha: 0.05, tone: "thin" },
  ];

  return { mottle, density, damp, sheen, wear };
}

/** Pre-generated patch sets (generated once at module load). */
export const MOTTLE_PATCHES: MottlePatch[] = generatePitchPatches().mottle;
export const DENSITY_PATCHES: DensityPatch[] = generatePitchPatches().density;
export const DAMP_PATCHES: DampPatch[] = generatePitchPatches().damp;
export const SHEEN_PATCHES: DampPatch[] = generatePitchPatches().sheen;
export const WEAR_PATCHES: WearPatch[] = generatePitchPatches().wear;

// ----------------------------- fine grain budgets -----------------------------

export interface GrainCounts {
  blades: number;
  speckles: number;
  blend: number;
}

/**
 * Bake-time grain budgets. Economy (low-powered hardware) bakes
 * fewer blades — the per-frame cost is identical either way
 * because everything is baked into the cached background.
 */
export function grainCounts(economy: boolean): GrainCounts {
  return economy
    ? { blades: 3600, speckles: 1400, blend: 500 }
    : { blades: 7000, speckles: 2600, blend: 900 };
}

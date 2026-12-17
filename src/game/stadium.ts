// ============================================================
// Stadium layout (pure, DOM-free, deterministic).
//
// The playable world is fixed (WORLD_W x WORLD_H), so the stands
// live in the band between the world edge and the concrete walkway.
// This module decides where every spectator, aisle, tunnel and
// floodlight tower sits. The renderer bakes the static parts once
// per cache key and only animates a small subset each frame.
// ============================================================

import { PITCH, WORLD_H, WORLD_W } from "./config.ts";
import { mulberry32 } from "./pitch.ts";

/** Stand band geometry (world units). */
export const STAND = {
  /** Roof canopy thickness at each world edge */
  roofH: 9,
  /** Terrace row pitch */
  rowH: 14,
  /** Spectator rows in the top and bottom stands */
  rows: 4,
  /** Spectator columns in the end stands */
  cols: 3,
  /** Column pitch in the end stands */
  colW: 14,
  /** Corner square reserved for floodlight towers */
  cornerBox: 74,
} as const;

/** Bottom-stand tunnel behind the centre of the pitch. */
export const TUNNEL = {
  x: 0,
  w: 56,
  /** Tunnel mouth height (rows it covers) */
  rows: 2,
} as const;

/** Concourse aisles (gaps) in the top/bottom stands. */
export const AISLE_STEP = 240;

export const SHIRT_SLOTS = 8;
export const HAIR_SLOTS = 6;
export const SKIN_SLOTS = 5;

export type StandSide = 0 | 1 | 2 | 3; // 0 top, 1 bottom, 2 left end, 3 right end

export interface Spectator {
  x: number;
  y: number;
  side: StandSide;
  /** Shirt slot (0..SHIRT_SLOTS-1). Slots 0-3 wear the kit colours. */
  shirt: number;
  hair: number;
  skin: number;
  /** Animation phase (radians) */
  phase: number;
}

let cached: Spectator[] | null = null;

/** Deterministic spectator layout. Built once, reused forever. */
export function standSpectators(): Spectator[] {
  if (cached) return cached;
  const rand = mulberry32(7002);
  const out: Spectator[] = [];
  const push = (x: number, y: number, side: StandSide) => {
    out.push({
      x,
      y,
      side,
      shirt: Math.floor(rand() * SHIRT_SLOTS),
      hair: Math.floor(rand() * HAIR_SLOTS),
      skin: Math.floor(rand() * SKIN_SLOTS),
      phase: rand() * Math.PI * 2,
    });
  };

  const topY = (r: number) => STAND.roofH + 10 + r * STAND.rowH;
  const botY = (r: number) => WORLD_H - (STAND.roofH + 10 + r * STAND.rowH);
  const tunnelL = WORLD_W / 2 - TUNNEL.w / 2;
  const tunnelR = WORLD_W / 2 + TUNNEL.w / 2;
  const tun = tunnelRect();

  // Top and bottom stands: rows of spectators, skipping aisles and the tunnel
  for (let r = 0; r < STAND.rows; r++) {
    for (const y of [topY(r), botY(r)]) {
      const bottom = y > WORLD_H / 2;
      for (let x = STAND.cornerBox; x < WORLD_W - STAND.cornerBox; x += 6.4 + rand() * 1.6) {
        if (rand() < 0.1) continue;
        if (Math.abs((x % AISLE_STEP) - AISLE_STEP / 2) < 4) continue;
        if (bottom && y > tun.y - 3 && x > tunnelL - 4 && x < tunnelR + 4) continue;
        push(x + (rand() - 0.5) * 2, y + (rand() - 0.5) * 1.2, bottom ? 1 : 0);
      }
    }
  }

  // End stands: columns of spectators behind the goal lines
  for (let c = 0; c < STAND.cols; c++) {
    const xL = STAND.roofH + 10 + c * STAND.colW;
    const xR = WORLD_W - (STAND.roofH + 10 + c * STAND.colW);
    for (let y = STAND.cornerBox; y < WORLD_H - STAND.cornerBox; y += 6.8 + rand() * 1.2) {
      if (rand() < 0.14) continue;
      push(xL + (rand() - 0.5) * 1.6, y, 2);
      push(xR + (rand() - 0.5) * 1.6, y, 3);
    }
  }

  cached = out;
  return out;
}

/** Floodlight tower positions (world corners, inside the stand band). */
export const TOWERS: readonly { x: number; y: number; flipX: 1 | -1; flipY: 1 | -1 }[] = [
  { x: 14, y: 14, flipX: 1, flipY: 1 },
  { x: WORLD_W - 14, y: 14, flipX: -1, flipY: 1 },
  { x: 14, y: WORLD_H - 14, flipX: 1, flipY: -1 },
  { x: WORLD_W - 14, y: WORLD_H - 14, flipX: -1, flipY: -1 },
];

/** Tunnel mouth rectangle (bottom stand, centred). */
export function tunnelRect(): { x: number; y: number; w: number; h: number } {
  const h = STAND.roofH + 10 + TUNNEL.rows * STAND.rowH;
  return {
    x: WORLD_W / 2 - TUNNEL.w / 2,
    y: WORLD_H - h,
    w: TUNNEL.w,
    h: h - STAND.roofH,
  };
}

/** Aisle x positions in the top/bottom stands. */
export function aisleXs(): number[] {
  const xs: number[] = [];
  for (let x = AISLE_STEP / 2; x < WORLD_W; x += AISLE_STEP) xs.push(x);
  return xs;
}

/** Sanity: the terrace bands sit fully outside the playable walkway. */
export function standBandClearsWalkway(): boolean {
  const walkTop = PITCH.top - 40;
  const walkBottom = PITCH.bottom + 40;
  const walkLeft = PITCH.left - 74;
  const walkRight = PITCH.right + 74;
  // Terrace band edges match the renderer: row centre -7 .. +rowH
  const rowCentre = (r: number) => STAND.roofH + 10 + r * STAND.rowH;
  const topBandBottom = rowCentre(STAND.rows - 1) - 7 + STAND.rowH;
  const endCentre = (c: number) => STAND.roofH + 10 + c * STAND.colW;
  const endBandInner = endCentre(STAND.cols - 1) - 7 + STAND.colW;
  return (
    topBandBottom <= walkTop + 1 &&
    WORLD_H - topBandBottom >= walkBottom - 1 &&
    endBandInner <= walkLeft + 1 &&
    WORLD_W - endBandInner >= walkRight - 1
  );
}

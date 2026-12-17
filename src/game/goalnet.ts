// ============================================================
// Goal net geometry, frame geometry and net-ripple field.
//
// Pure (DOM-free) so it can be unit-tested headlessly. The
// renderer projects 3D points with the same convention the
// engine uses for ball height: screen = (x, y - z).
//   x : along the pitch (goal line at lineX, net extends `depth`
//       behind it in direction `dir`)
//   y : across the goal mouth (y1..y2 = CY -/+ GOAL.half)
//   z : height (0..GOAL.height — the same units as ball.z, so the
//       visible crossbar sits exactly where gameplay says the ball
//       passes under)
// Rigs are built once per (direction, quality) and reused; a ripple
// writes into preallocated buffers, so animation allocates nothing.
// ============================================================

import { CY, GOAL, PITCH } from "./config.ts";
import type { Weather } from "./config.ts";

export type NetPanelKind = "back" | "roof" | "side";

export interface NetPanel {
  kind: NetPanelKind;
  /** Quad divisions along u (x for roof/side, y for back) */
  nu: number;
  /** Quad divisions along v (z for back/side, y for roof) */
  nv: number;
  /** Rest positions, (nu+1)*(nv+1) nodes of x,y,z */
  base: Float32Array;
  /** Preallocated deformed positions (same layout) */
  work: Float32Array;
}

export interface NetRig {
  dir: 1 | -1;
  lineX: number;
  backX: number;
  y1: number;
  y2: number;
  height: number;
  depth: number;
  panels: NetPanel[];
}

/** Ripple tuning. amp is the engine's damped-spring amplitude. */
export const NET_RIPPLE = {
  /** Max backward displacement at full amplitude (world units) */
  push: 24,
  /** Spread across the mouth (y) */
  spreadY: 38,
  /** Height where the net bulges most (z) and its width */
  zCenter: 46,
  spreadZ: 72,
  /** Vertical sag as the net is pushed back */
  sag: 0.22,
  /** Clamp on the spring amplitude so the net can never fold over */
  ampLimit: 1.6,
} as const;

export interface NetQuality {
  ny: number;
  nz: number;
  nd: number;
}

export const NET_QUALITY_BALANCED: NetQuality = { ny: 16, nz: 10, nd: 4 };
export const NET_QUALITY_ECONOMY: NetQuality = { ny: 8, nz: 5, nd: 2 };

const rigCache = new Map<string, NetRig>();

/** Shared rig for one goal. Cached; never rebuilt per frame. */
export function netRig(dir: 1 | -1, economy: boolean): NetRig {
  const key = `${dir}|${economy ? "e" : "b"}`;
  const hit = rigCache.get(key);
  if (hit) return hit;

  const q = economy ? NET_QUALITY_ECONOMY : NET_QUALITY_BALANCED;
  const lineX = dir === 1 ? PITCH.right : PITCH.left;
  const depth = GOAL.depth;
  const backX = lineX + dir * depth;
  const y1 = CY - GOAL.half;
  const y2 = CY + GOAL.half;
  const H = GOAL.height;
  const span = y2 - y1;

  const make = (
    kind: NetPanelKind,
    nu: number,
    nv: number,
    fn: (u: number, v: number) => [number, number, number],
  ): NetPanel => {
    const n = (nu + 1) * (nv + 1) * 3;
    const base = new Float32Array(n);
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [x, y, z] = fn(i / nu, j / nv);
        const k = (j * (nu + 1) + i) * 3;
        base[k] = x;
        base[k + 1] = y;
        base[k + 2] = z;
      }
    }
    return { kind, nu, nv, base, work: new Float32Array(n) };
  };

  const panels: NetPanel[] = [
    // Back wall: u runs across the mouth (y), v up the height (z)
    make("back", q.ny, q.nz, (u, v) => [backX, y1 + u * span, v * H]),
    // Roof: u runs back from the bar (depth), v across the mouth (y)
    make("roof", q.nd, q.ny, (u, v) => [lineX + dir * u * depth, y1 + v * span, H]),
    // Side nets: u back from the goal line, v up the height
    make("side", q.nd, q.nz, (u, v) => [lineX + dir * u * depth, y1, v * H]),
    make("side", q.nd, q.nz, (u, v) => [lineX + dir * u * depth, y2, v * H]),
  ];

  const rig: NetRig = { dir, lineX, backX, y1, y2, height: H, depth, panels };
  rigCache.set(key, rig);
  return rig;
}

/**
 * Ripple field. Displacement grows with depth into the net
 * (zero at the frame, so the netting stays attached to posts and
 * bar), peaks around the impact height, and falls off across the
 * mouth. One continuous field over the whole net volume means the
 * back wall, roof and sides always meet at shared edges.
 */
export function applyNetRipple(rig: NetRig, amp: number, impactY: number): void {
  const a = Math.max(-NET_RIPPLE.ampLimit, Math.min(NET_RIPPLE.ampLimit, amp));
  const { dir, lineX, depth } = rig;
  const { push, spreadY, zCenter, spreadZ, sag } = NET_RIPPLE;
  for (const p of rig.panels) {
    const src = p.base;
    const dst = p.work;
    for (let k = 0; k < src.length; k += 3) {
      const x = src[k];
      const y = src[k + 1];
      const z = src[k + 2];
      const f = Math.min(1, Math.abs(x - lineX) / depth);
      const dy = (y - impactY) / spreadY;
      const dz = (z - zCenter) / spreadZ;
      const g = Math.exp(-dy * dy);
      const h = 0.45 + 0.55 * Math.exp(-dz * dz);
      const phi = a * push * g * h * f;
      dst[k] = x + dir * phi;
      dst[k + 1] = y;
      dst[k + 2] = z - sag * phi;
    }
  }
}

/** Whether a ripple amplitude is large enough to need deformed geometry. */
export function rippleActive(amp: number): boolean {
  return Math.abs(amp) > 0.004;
}

// ---------------- weather look (appearance only) ----------------

export interface NetLook {
  /** Net strand color, "r,g,b" */
  netRgb: string;
  /** Strand alpha */
  netA: number;
  /** Translucent panel fill alpha */
  panelA: number;
  /** Ground shadow color, "r,g,b" and alpha */
  shadowRgb: string;
  shadowA: number;
  /** Frame highlight color, "r,g,b" and alpha */
  frameRgb: string;
  frameA: number;
  /** 0..1 wet-surface sheen on the frame */
  wet: number;
}

export const NET_LOOK: Record<Weather, NetLook> = {
  day: {
    netRgb: "236,244,250",
    netA: 0.5,
    panelA: 0.1,
    shadowRgb: "0,12,6",
    shadowA: 0.3,
    frameRgb: "255,255,255",
    frameA: 0.95,
    wet: 0,
  },
  sunset: {
    netRgb: "255,236,206",
    netA: 0.5,
    panelA: 0.1,
    shadowRgb: "44,22,0",
    shadowA: 0.26,
    frameRgb: "255,236,190",
    frameA: 0.92,
    wet: 0,
  },
  night: {
    // Floodlit: keep the net readable without washing it out
    netRgb: "214,226,240",
    netA: 0.4,
    panelA: 0.08,
    shadowRgb: "0,8,4",
    shadowA: 0.34,
    frameRgb: "230,245,255",
    frameA: 0.85,
    wet: 0,
  },
  rain: {
    // Darker, damper net; wet frame sheen
    netRgb: "168,188,198",
    netA: 0.56,
    panelA: 0.12,
    shadowRgb: "0,10,6",
    shadowA: 0.36,
    frameRgb: "220,235,245",
    frameA: 0.72,
    wet: 0.7,
  },
};

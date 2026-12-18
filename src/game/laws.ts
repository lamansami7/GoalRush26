// ============================================================
// Goal Rush 26 — pure match-law helpers for the shipped engine.
//
// Offside is judged at the moment the ball is played. A snapshot
// records every attacker in an offside position, so the flag is
// raised for the player who actually touches the ball, not only
// the intended receiver. Restarts that cannot be offside (throw-in,
// corner, goal kick) are exempt for their first kick.
// ============================================================

import {
  ATTACK_DIR,
  CX,
  type Game,
  type Player,
  type RestartInfo,
} from "./config";

/** A boot's width of tolerance keeps marginal calls onside. */
export const OFFSIDE_LINE_TOLERANCE = 12;
/** Margin inside the opponent half before an attacker can be offside. */
export const OFFSIDE_HALF_MARGIN = 18;
/** An attacker must be clearly ahead of the ball to be penalised. */
export const OFFSIDE_BALL_TOLERANCE = 18;
/** Pending flags expire after this many seconds of play. */
export const OFFSIDE_WINDOW = 3;

/** Restart kinds whose first kick is exempt from offside (Laws 11, 15, 16, 17). */
export function isOffsideExemptRestart(kind: RestartInfo["kind"]): boolean {
  return kind === "throw" || kind === "corner" || kind === "goalkick";
}

/**
 * Oriented depth of the second-last opponent (positive = deeper toward the
 * goal the attacking team faces), relative to the halfway line. With fewer
 * than two active opponents the deepest opponent is used; with none, 0.
 */
export function offsideLineDepth(g: Game, team: 0 | 1): number {
  const dir = ATTACK_DIR(team);
  let first = -Infinity;
  let second = -Infinity;
  for (const p of g.players) {
    if (p.sentOff || p.team === team) continue;
    const d = (p.x - CX) * dir;
    if (d > first) {
      second = first;
      first = d;
    } else if (d > second) {
      second = d;
    }
  }
  if (Number.isFinite(second)) return second;
  if (Number.isFinite(first)) return first;
  return 0;
}

/** Absolute world x of the offside line, optionally shifted by a tolerance. */
export function offsideLineX(g: Game, team: 0 | 1, tolerance = 0): number {
  return CX + ATTACK_DIR(team) * (offsideLineDepth(g, team) + tolerance);
}

/**
 * Teammates of `kicker` who are in an offside position at the moment the
 * ball is played. Goalkeepers are excluded because this 7-a-side game never
 * sends them forward; sent-off players are excluded as well.
 */
export function offsidePositionIds(g: Game, kicker: Player): number[] {
  const ids: number[] = [];
  if (kicker.role === "gk") return ids;
  const dir = ATTACK_DIR(kicker.team);
  const line = offsideLineDepth(g, kicker.team);
  const ballDepth = (g.ball.x - CX) * dir;
  const kickerDepth = (kicker.x - CX) * dir;
  const ballLine = Math.max(ballDepth, kickerDepth);
  for (const p of g.players) {
    if (p.sentOff || p.team !== kicker.team || p.id === kicker.id || p.role === "gk") continue;
    const depth = (p.x - CX) * dir;
    if (
      depth > OFFSIDE_HALF_MARGIN &&
      depth > line + OFFSIDE_LINE_TOLERANCE &&
      depth > ballLine + OFFSIDE_BALL_TOLERANCE
    ) {
      ids.push(p.id);
    }
  }
  return ids;
}

/** True when a pending offside snapshot should be given against `toucher`. */
export function isOffsideOffence(
  pending: { team: 0 | 1; ids: readonly number[]; time: number },
  toucher: { id: number; team: 0 | 1 },
  now: number,
): boolean {
  return (
    pending.team === toucher.team &&
    now - pending.time <= OFFSIDE_WINDOW &&
    pending.ids.includes(toucher.id)
  );
}

/** True when a touched pass from an offside snapshot is no longer pending. */
export function resolvesOffsideOnTouch(
  pending: { team: 0 | 1; ids: readonly number[] },
  toucher: { id: number; team: 0 | 1 },
): "offside" | "clear" | "none" {
  if (pending.team !== toucher.team) return "clear";
  return pending.ids.includes(toucher.id) ? "offside" : "clear";
}

/** Blocked-view check for a pass lane (distance from opponent to segment). */
export function laneBlocked(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  oppX: number,
  oppY: number,
  radius: number,
): boolean {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0.0001) {
    t = ((oppX - fromX) * dx + (oppY - fromY) * dy) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const px = fromX + dx * t;
  const py = fromY + dy * t;
  return Math.hypot(oppX - px, oppY - py) <= radius;
}

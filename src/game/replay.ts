// ============================================================
// Instant-replay playback state (pure, DOM-free).
//
// Replay playback only advances a visual cursor over a copied frame
// history. It never reads or writes live players, ball, score or
// multiplayer state.
// ============================================================

export interface ReplayPlayback {
  /** Fractional frame cursor */
  i: number;
  /** Frames advanced per 1/60 s of wall time */
  speed: number;
  paused: boolean;
  frames: unknown[];
}

/**
 * Advance the replay cursor by dt seconds. Returns true when the replay
 * has reached its last frame. Paused replays do not move.
 */
export function advanceReplay(rp: ReplayPlayback, dt: number): boolean {
  if (!rp.paused) rp.i += dt * 60 * rp.speed;
  return rp.i >= rp.frames.length - 1;
}

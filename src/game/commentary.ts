// ============================================================
// Event-based match commentary (pure, DOM-free).
//
// Maps gameplay events to short, ORIGINAL spoken lines. Lines are
// chosen from in-house phrase banks with anti-repeat memory, and
// spoken lines are gated by priority so important moments are never
// talked over by minor ones. No recorded or cloned voices are used.
// ============================================================

export type CommentaryCategory =
  | "kickoff"
  | "goal"
  | "save"
  | "post"
  | "miss"
  | "shot"
  | "perfect"
  | "card"
  | "tackle"
  | "skill"
  | "half"
  | "full";

export interface CommentaryVars {
  team?: string;
  home?: string;
  away?: string;
  hs?: number;
  as?: number;
}

/** Original phrase banks. Placeholders: {team} {home} {away} {hs} {as}. */
export const PHRASES: Record<CommentaryCategory, readonly string[]> = {
  kickoff: [
    "We're underway! {home} against {away} gets us going.",
    "And here we go, {home} versus {away}!",
    "The whistle has blown, and {home} and {away} are off!",
  ],
  goal: [
    "Goal! {team} find the net!",
    "It's in! {team} score and the crowd erupts!",
    "What a finish from {team}! Make no mistake about it.",
    "{team} have scored! The net is rippling!",
    "Goal for {team}! The scoreline now reads {hs} to {as}.",
  ],
  save: [
    "Huge save! The keeper says no.",
    "Spectacular stop from the goalkeeper!",
    "Strong hands, and that is a save!",
    "Denied at the last moment!",
  ],
  post: [
    "Off the woodwork! So unlucky!",
    "It cracks the frame of the goal!",
    "Off the post, and it comes back into play!",
  ],
  miss: [
    "So close! Just wide of the target.",
    "The crowd gasps, but it drifts past the post!",
    "Agonising miss, and the chance is gone.",
  ],
  shot: ["Strike from distance!", "A powerful effort there!", "That was struck with real intent!"],
  perfect: ["Pure timing! That is a perfect strike!", "Unstoppable! Sweetly struck!", "Textbook technique, and the ball is flying!"],
  card: ["Booked! That's a yellow card.", "A card for that challenge."],
  tackle: ["Strong challenge in the middle of the park.", "Big hit there, and the referee lets play go on."],
  skill: ["Lovely skill, and the crowd loves it!", "Quick feet and a clever turn!"],
  half: [
    "Half-time! The score is {hs} to {as}.",
    "The referee blows for the break, {hs} to {as} at the interval.",
  ],
  full: [
    "Full-time! The final score is {hs} to {as}.",
    "That's the final whistle! It finishes {hs} to {as}.",
  ],
};

/** Speech priority: higher can interrupt lower. */
export const PRIORITY: Record<CommentaryCategory, number> = {
  goal: 4,
  kickoff: 3,
  half: 3,
  full: 3,
  save: 2,
  post: 2,
  perfect: 2,
  card: 2,
  miss: 2,
  shot: 1,
  tackle: 0,
  skill: 0,
};

/** Minimum seconds between spoken lines for a given priority (0 = immediate). */
export function minGapFor(priority: number): number {
  if (priority >= 3) return 0;
  if (priority === 2) return 1.5;
  if (priority === 1) return 2.5;
  return 6;
}

const HISTORY = 3;

export interface PhraseMemory {
  recent: Partial<Record<CommentaryCategory, string[]>>;
}

export function createPhraseMemory(): PhraseMemory {
  return { recent: {} };
}

/**
 * Pick a line for a category, avoiding the last few used lines for that
 * category. `rand` returns values in [0, 1). Never allocates more than the
 * short candidate list.
 */
export function pickLine(
  mem: PhraseMemory,
  cat: CommentaryCategory,
  vars: CommentaryVars,
  rand: () => number,
): string {
  const bank = PHRASES[cat];
  const recent = mem.recent[cat] ?? [];
  let pool = bank.filter((p) => !recent.includes(p));
  if (pool.length === 0) pool = bank.slice();
  const raw = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  const next = [...recent, raw].slice(-HISTORY);
  mem.recent[cat] = next;
  return fill(raw, vars);
}

export function fill(template: string, v: CommentaryVars): string {
  return template
    .replace("{team}", v.team ?? "")
    .replace("{home}", v.home ?? "")
    .replace("{away}", v.away ?? "")
    .replace("{hs}", String(v.hs ?? 0))
    .replace("{as}", String(v.as ?? 0));
}

export interface SpeechState {
  /** Time (seconds, monotonic) until which an utterance is expected to be speaking */
  speakingUntil: number;
  speakingPriority: number;
  lastSpokenAt: number;
}

export function createSpeechState(): SpeechState {
  return { speakingUntil: -Infinity, speakingPriority: -1, lastSpokenAt: -Infinity };
}

/**
 * Decide whether a line of priority `p` should be spoken now.
 * - A line never interrupts a line of equal or higher priority that is still speaking.
 * - Lower-priority lines respect a minimum gap since the last spoken line.
 * Returns "speak" (possibly cutting off a lower-priority line) or "skip".
 */
export function decideSpeech(s: SpeechState, priority: number, now: number): "speak" | "skip" {
  const speaking = now < s.speakingUntil;
  if (speaking && priority <= s.speakingPriority) return "skip";
  if (!speaking && now - s.lastSpokenAt < minGapFor(priority)) return "skip";
  return "speak";
}

export interface CommentaryContext {
  home: string;
  away: string;
  teamNames: readonly [string, string];
  scoreHome: number;
  scoreAway: number;
}

export interface CommentaryPick {
  cat: CommentaryCategory;
  vars: CommentaryVars;
}

/** Map a gameplay event to a commentary category (or null for silence). */
export function eventToCommentary(
  ev: { type: string; power?: number; team?: 0 | 1; dur?: number },
  ctx: CommentaryContext,
): CommentaryPick | null {
  const score: CommentaryVars = { hs: ctx.scoreHome, as: ctx.scoreAway, home: ctx.home, away: ctx.away };
  switch (ev.type) {
    case "goal":
      return { cat: "goal", vars: { ...score, team: ctx.teamNames[ev.team ?? 0] } };
    case "save":
      return { cat: "save", vars: score };
    case "post":
      return { cat: "post", vars: score };
    case "gasp":
      return { cat: "miss", vars: score };
    case "perfectShoot":
      return { cat: "perfect", vars: score };
    case "shoot":
      return (ev.power ?? 0) >= 0.7 ? { cat: "shot", vars: score } : null;
    case "card":
      return { cat: "card", vars: score };
    case "tackle":
      return { cat: "tackle", vars: score };
    case "skill":
      return { cat: "skill", vars: score };
    case "whistleHalf":
      return { cat: "half", vars: score };
    case "whistleFull":
      return { cat: "full", vars: score };
    default:
      return null;
  }
}

// ============================================================
// UI preferences (pure, DOM-free). Persisted as JSON in localStorage.
// Each field here changes real behaviour; nothing is decorative.
// ============================================================

export type TouchPref = "auto" | "on" | "off";

export interface UiPrefs {
  /** Calm the interface: no decorative CSS motion and no screen shake */
  reducedMotion: boolean;
  /** Camera shake on heavy hits (independent of reduced motion) */
  screenShake: boolean;
  /** Touch control overlay: follow the device, or force it on/off */
  touchControls: TouchPref;
}

export const UI_PREFS_KEY = "goalrush26_ui";

export function defaultUiPrefs(systemPrefersReducedMotion: boolean): UiPrefs {
  return { reducedMotion: systemPrefersReducedMotion, screenShake: true, touchControls: "auto" };
}

const TOUCH_VALUES: readonly TouchPref[] = ["auto", "on", "off"];

/** Parse saved preferences; any bad or missing field falls back to its default. Never throws. */
export function parseUiPrefs(raw: string | null | undefined, systemPrefersReducedMotion: boolean): UiPrefs {
  const base = defaultUiPrefs(systemPrefersReducedMotion);
  if (!raw) return base;
  try {
    const o = JSON.parse(raw) as Partial<Record<keyof UiPrefs, unknown>> | null;
    if (!o || typeof o !== "object") return base;
    const touch = TOUCH_VALUES.includes(o.touchControls as TouchPref) ? (o.touchControls as TouchPref) : base.touchControls;
    return {
      reducedMotion: typeof o.reducedMotion === "boolean" ? o.reducedMotion : base.reducedMotion,
      screenShake: typeof o.screenShake === "boolean" ? o.screenShake : base.screenShake,
      touchControls: touch,
    };
  } catch {
    return base;
  }
}

export function serializeUiPrefs(p: UiPrefs): string {
  return JSON.stringify({ reducedMotion: p.reducedMotion, screenShake: p.screenShake, touchControls: p.touchControls });
}

/** Effective touch-control state: an explicit choice wins over device detection. */
export function resolveTouch(pref: TouchPref, detectedTouch: boolean): boolean {
  if (pref === "on") return true;
  if (pref === "off") return false;
  return detectedTouch;
}

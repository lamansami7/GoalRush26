// ============================================================
// Audio level settings (pure). Persisted as JSON in localStorage.
// Mute is handled by the existing match sound toggle (config.sound).
// ============================================================

export interface AudioLevels {
  master: number;
  crowd: number;
  sfx: number;
  commentary: number;
}

export const DEFAULT_AUDIO_LEVELS: AudioLevels = {
  master: 0.85,
  crowd: 0.9,
  sfx: 1,
  commentary: 0.9,
};

export const AUDIO_LEVELS_KEY = "goalrush26_audio";

/** Clamp to [0, 1]; non-finite input falls back. */
export function clampLevel(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

/** Parse saved JSON, falling back per field to defaults. Never throws. */
export function parseAudioLevels(raw: string | null | undefined): AudioLevels {
  const d = DEFAULT_AUDIO_LEVELS;
  if (!raw) return { ...d };
  try {
    const o = JSON.parse(raw) as Partial<Record<keyof AudioLevels, unknown>> | null;
    if (!o || typeof o !== "object") return { ...d };
    return {
      master: clampLevel(o.master, d.master),
      crowd: clampLevel(o.crowd, d.crowd),
      sfx: clampLevel(o.sfx, d.sfx),
      commentary: clampLevel(o.commentary, d.commentary),
    };
  } catch {
    return { ...d };
  }
}

export function setLevel(levels: AudioLevels, key: keyof AudioLevels, value: number): AudioLevels {
  return { ...levels, [key]: clampLevel(value, levels[key]) };
}

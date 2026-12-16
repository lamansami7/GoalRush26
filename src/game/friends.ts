// ============================================================
// Goal Rush 26 — Clubhouse: player profiles, friend records &
// persistent match history (localStorage-backed, no accounts).
// ============================================================

import type { CrestStyle } from "./config";

export interface FriendProfile {
  id: string;
  name: string;
  color: string;
  crest: CrestStyle;
  createdAt: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  lastPlayedAt: number | null;
}

export interface MatchRecord {
  id: string;
  ts: number;
  mode: "local" | "online" | "cup";
  p1Name: string;
  p2Name: string;
  s1: number;
  s2: number;
}

export const PROFILE_COLORS = [
  "#fde047",
  "#fb7185",
  "#38bdf8",
  "#4ade80",
  "#f97316",
  "#a78bfa",
  "#2dd4bf",
  "#e2e8f0",
];

export const PROFILE_CRESTS: CrestStyle[] = ["lion", "crown", "star", "eagle", "bolt", "diamond", "flame", "wave"];

const FRIENDS_KEY = "goalrush26_profiles_v1";
const RECORDS_KEY = "goalrush26_records_v1";

// Scope browser-local saves by account without migrating guest data into an account.
// This is display isolation, not a substitute for database access control.
export function localSaveKey(key: string, scope?: string): string {
  return scope ? `${key}:account:${scope}` : key;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadProfiles(scope?: string): FriendProfile[] {
  try {
    return safeParse<FriendProfile[]>(localStorage.getItem(localSaveKey(FRIENDS_KEY, scope)), []);
  } catch {
    return [];
  }
}

export function saveProfiles(list: FriendProfile[], scope?: string) {
  try {
    localStorage.setItem(localSaveKey(FRIENDS_KEY, scope), JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

export function loadRecords(scope?: string): MatchRecord[] {
  try {
    return safeParse<MatchRecord[]>(localStorage.getItem(localSaveKey(RECORDS_KEY, scope)), []);
  } catch {
    return [];
  }
}

export function saveRecords(list: MatchRecord[], scope?: string) {
  try {
    localStorage.setItem(localSaveKey(RECORDS_KEY, scope), JSON.stringify(list.slice(0, 24)));
  } catch {
    /* storage unavailable */
  }
}

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Deterministic shareable tag like #KIRA-7F3K from a profile name. */
export function makeTag(name: string): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "PLAYER";
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const salt = (h % 46656).toString(36).toUpperCase().padStart(3, "0");
  return `#${clean}-${salt}`;
}

export function createProfile(name: string, color: string, crest: CrestStyle): FriendProfile {
  return {
    id: makeId(),
    name: name.trim().slice(0, 14) || "PLAYER",
    color,
    crest,
    createdAt: Date.now(),
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    lastPlayedAt: null,
  };
}

/** Record a head-to-head result, updating both profiles' career stats. */
export function recordResult(
  profiles: FriendProfile[],
  p1Id: string,
  p2Id: string,
  s1: number,
  s2: number,
  mode: MatchRecord["mode"],
  scope?: string,
): { profiles: FriendProfile[]; records: MatchRecord[] } {
  const now = Date.now();
  const next = profiles.map((p) => {
    if (p.id === p1Id) {
      return {
        ...p,
        played: p.played + 1,
        wins: p.wins + (s1 > s2 ? 1 : 0),
        draws: p.draws + (s1 === s2 ? 1 : 0),
        losses: p.losses + (s1 < s2 ? 1 : 0),
        goalsFor: p.goalsFor + s1,
        goalsAgainst: p.goalsAgainst + s2,
        lastPlayedAt: now,
      };
    }
    if (p.id === p2Id) {
      return {
        ...p,
        played: p.played + 1,
        wins: p.wins + (s2 > s1 ? 1 : 0),
        draws: p.draws + (s1 === s2 ? 1 : 0),
        losses: p.losses + (s2 < s1 ? 1 : 0),
        goalsFor: p.goalsFor + s2,
        goalsAgainst: p.goalsAgainst + s1,
        lastPlayedAt: now,
      };
    }
    return p;
  });
  const p1 = profiles.find((p) => p.id === p1Id);
  const p2 = profiles.find((p) => p.id === p2Id);
  const rec: MatchRecord = {
    id: makeId(),
    ts: now,
    mode,
    p1Name: p1?.name ?? "P1",
    p2Name: p2?.name ?? "P2",
    s1,
    s2,
  };
  const records = [rec, ...loadRecords(scope)].slice(0, 24);
  saveProfiles(next, scope);
  saveRecords(records, scope);
  return { profiles: next, records };
}

export function formLabel(p: FriendProfile): string {
  if (p.played === 0) return "NEW";
  const ratio = p.wins / p.played;
  if (ratio >= 0.65) return "ON FIRE";
  if (ratio >= 0.4) return "IN FORM";
  return "BUILDING";
}

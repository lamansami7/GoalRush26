export type Avatar = "ball" | "glove" | "boot" | "star";

export interface PlayerProfile {
  id: string;
  username: string;
  avatar: Avatar;
  favorite_club: string | null;
  total_matches: number;
  wins: number;
  losses: number;
  goals: number;
  trophies: number;
  career_progress: Record<string, unknown>;
  achievements: string[];
}

export interface ProgressEvent {
  id: string;
  kind: "match" | "trophy";
  scored: number;
  conceded: number;
}

export async function accountRequest<T>(action: string, body?: object): Promise<T> {
  const response = await fetch(`/api/account/${action}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Account service is not available on this host.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Account request failed.");
  return data as T;
}

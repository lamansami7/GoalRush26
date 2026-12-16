import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { TEAMS } from "../game/config";
import { accountRequest, type PlayerProfile, type ProgressEvent } from "../lib/account";

const avatarIcons = { ball: "⚽", glove: "🧤", boot: "👟", star: "⭐" };
const outboxKey = (id: string) => `goalrush26_pending:v1:${id}`;
function readOutbox(id: string): ProgressEvent[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(outboxKey(id)) ?? "[]");
    return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry.id === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(entry.id) &&
      (entry.kind === "match" || entry.kind === "trophy") && [entry.scored, entry.conceded].every((score) => Number.isInteger(score) && score >= 0 && score <= 99)) : [];
  } catch { return []; }
}
function writeOutbox(id: string, entries: ProgressEvent[]) {
  try { localStorage.setItem(outboxKey(id), JSON.stringify(entries)); } catch { /* optional retry cache */ }
}
const achievementTitles: Record<string, string> = { "first-win": "First win", "cup-winner": "Cup winner" };

export default function PlayerAccount({ initialProfile, onSignOut, children }: {
  initialProfile: PlayerProfile;
  onSignOut: () => void;
  children: (profile: PlayerProfile, actions: ReactNode, save: (event: ProgressEvent) => void) => ReactNode;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [initialOutbox] = useState(() => readOutbox(initialProfile.id));
  const [pending, setPending] = useState(initialOutbox.length);
  const queue = useRef(initialOutbox);
  const syncing = useRef(false);
  const playerId = initialProfile.id;

  const flush = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    setError("");
    try {
      while (queue.current.length) {
        const { profile } = await accountRequest<{ profile: PlayerProfile }>("progress", { ...queue.current[0], playerId });
        queue.current.shift();
        writeOutbox(playerId, queue.current);
        setPending(queue.current.length);
        setProfile(profile);
      }
    } catch {
      setError("Progress hasn’t synced yet. Retry when the account service is available.");
    } finally { syncing.current = false; }
  }, [playerId]);

  useEffect(() => { if (queue.current.length) void flush(); }, [flush]);

  const save = useCallback((event: ProgressEvent) => {
    queue.current.push(event);
    writeOutbox(playerId, queue.current);
    setPending(queue.current.length);
    void flush();
  }, [flush, playerId]);

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { profile } = await accountRequest<{ profile: PlayerProfile }>("profile", { playerId, avatar: fields.get("avatar"), favoriteClub: fields.get("club") || null });
      setProfile(profile);
    } catch (error) { setError(error instanceof Error ? error.message : "Profile could not be saved."); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    setError("");
    try {
      await accountRequest("logout", { playerId });
      onSignOut();
    } catch (error) { setError(error instanceof Error ? error.message : "Sign-out failed."); }
    finally { setBusy(false); }
  }

  const actions = (
    <div className="flex flex-wrap items-start gap-2 text-sm">
      <details className="rounded-xl border border-white/20 bg-[#091e15] px-3 py-2">
        <summary className="cursor-pointer font-bold">{avatarIcons[profile.avatar]} @{profile.username} · Profile</summary>
        <p className="mt-2 text-xs text-white/65">Player ID: {profile.id}</p>
        <dl className="my-3 flex flex-wrap gap-3 text-xs">
          {[["Played", profile.total_matches], ["Wins", profile.wins], ["Losses", profile.losses], ["Goals", profile.goals], ["Trophies", profile.trophies]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-bold">{value}</dd></div>)}
        </dl>
        <p className="mb-3 text-xs">Achievements: {profile.achievements.map((id) => achievementTitles[id] ?? id).join(", ") || "None yet"}</p>
        <form onSubmit={update} className="flex flex-wrap items-center gap-2">
          <label>Avatar <select name="avatar" defaultValue={profile.avatar} className="rounded border border-white/20 bg-slate-950 p-1">
            {Object.entries(avatarIcons).map(([key, value]) => <option key={key} value={key}>{value} {key}</option>)}
          </select></label>
          <label>Favorite club <select name="club" defaultValue={profile.favorite_club ?? ""} className="rounded border border-white/20 bg-slate-950 p-1">
            <option value="">None</option>{TEAMS.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select></label>
          <button disabled={busy} className="rounded bg-emerald-400 px-2 py-1 font-bold text-black">Save profile</button>
        </form>
      </details>
      <button type="button" disabled={busy} onClick={logout} className="rounded-lg border border-white/20 px-3 py-2 font-bold disabled:opacity-50">Sign out</button>
      {pending > 0 && <button type="button" onClick={flush} className="rounded-lg border border-amber-300/40 px-3 py-2">Retry cloud sync ({pending})</button>}
      {error && <p role="alert" className="w-full text-rose-300">{error}</p>}
    </div>
  );
  return children(profile, actions, save);
}

// In-memory boundary fixture, not a Supabase Auth or PostgreSQL emulator.
// Passwords below are synthetic. Production delegates password checks to Supabase.
import { randomUUID } from 'node:crypto';

export function makeAccountFixture() {
  const players = new Map();
  const sessions = new Map();
  const events = new Set();
  const attempts = new Map();
  function seed(username, password, id = randomUUID()) {
    const profile = { id, username, avatar: 'ball', favorite_club: null, total_matches: 0, wins: 0, losses: 0, goals: 0, trophies: 0, career_progress: {}, achievements: [] };
    players.set(username, { password, profile });
    return profile;
  }
  function profile(id) { return [...players.values()].find(entry => entry.profile.id === id)?.profile ?? null; }
  return {
    seed,
    sessions,
    backend: {
      profile,
      attempt(bucket, max) { const n = (attempts.get(bucket) || 0) + 1; attempts.set(bucket, n); return n <= max; },
      register(username, password) { return players.has(username) ? null : seed(username, password); },
      authenticate(username, password) { const entry = players.get(username); return entry?.password === password ? entry.profile : null; },
      startSession(tokenHash, playerId, expiresAt) { sessions.set(tokenHash, { player_id: playerId, expiresAt }); },
      loadSession(tokenHash) { const session = sessions.get(tokenHash); return session && session.expiresAt > new Date().toISOString() ? session : null; },
      endSession(tokenHash) { sessions.delete(tokenHash); },
      updateProfile(id, avatar, club) { return Object.assign(profile(id), { avatar, favorite_club: club }); },
      record(id, event) {
        const current = profile(id);
        const key = `${id}:${event.id}`;
        if (events.has(key)) return current;
        events.add(key);
        if (event.kind === 'trophy') current.trophies++;
        else {
          current.total_matches++;
          current.wins += Number(event.scored > event.conceded);
          current.losses += Number(event.scored < event.conceded);
          current.goals += event.scored;
        }
        return current;
      },
    },
  };
}

import { useState, type FormEvent } from "react";
import { accountRequest, type PlayerProfile } from "../lib/account";

export default function AuthScreen({ onSignedIn }: { onSignedIn: (profile: PlayerProfile) => void }) {
  const [signup, setSignup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const username = String(fields.get("username") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    const confirmation = String(fields.get("confirmation") ?? "");
    setError("");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return setError("Use 3–20 letters, numbers or underscores.");
    if (new TextEncoder().encode(password).length > 72) return setError("Use at most 72 password bytes; some characters use more than one byte.");
    if (signup && Array.from(password).length < 12) return setError("Use at least 12 password characters.");
    if (signup && password !== confirmation) return setError("Passwords do not match.");
    setLoading(true);
    try {
      const { profile } = await accountRequest<{ profile: PlayerProfile }>(signup ? "signup" : "login", { username, password, ...(signup ? { confirmation } : {}) });
      onSignedIn(profile);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }

  const field = "mb-4 block w-full rounded-xl border border-white/20 bg-black/35 px-3 py-2.5 text-white focus:border-emerald-400";
  return (
    <main className="h-dvh overflow-auto bg-[radial-gradient(ellipse_at_top,#145a39,#061510_60%,#030b08)] px-4 py-8 text-white">
      <div className="mx-auto w-full max-w-md rounded-3xl border border-emerald-400/25 bg-[#081b13] p-5 shadow-2xl sm:p-8">
        <p className="text-xs font-bold tracking-[0.25em] text-emerald-300">PLAYER TUNNEL</p>
        <h1 className="font-display mt-2 text-5xl leading-none">GOAL RUSH 26</h1>
        <h2 className="mt-6 text-xl font-bold">{signup ? "Create your account" : "Sign in to play"}</h2>
        <p className="mt-1 text-sm text-white/65">Your club, stats and trophies follow your account.</p>
        <form key={String(signup)} className="mt-5" onSubmit={handleSubmit}>
          <fieldset disabled={loading}>
            <label htmlFor="username" className="mb-1 block text-sm font-bold">Username</label>
            <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required aria-describedby="username-help" className={field} />
            <p id="username-help" className="-mt-2 mb-4 text-xs text-white/65">3–20 letters, numbers or underscores. Case doesn’t matter.</p>
            <label htmlFor="password" className="mb-1 block text-sm font-bold">Password</label>
            <input id="password" name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} required className={field} />
            {signup && <>
              <label htmlFor="confirmation" className="mb-1 block text-sm font-bold">Confirm password</label>
              <input id="confirmation" name="confirmation" type="password" autoComplete="new-password" required className={field} />
              <p className="mb-4 text-sm text-amber-200/90">Use at least 12 characters. Save your password in a password manager: there is no self-service reset.</p>
            </>}
            {error && <p role="alert" className="mb-3 text-sm text-rose-300">{error}</p>}
            <button className="w-full rounded-xl bg-emerald-400 p-3 font-bold text-black disabled:opacity-55">{loading ? "Working…" : signup ? "Create account" : "Sign in"}</button>
          </fieldset>
        </form>
        <button type="button" disabled={loading} onClick={() => { setSignup(!signup); setError(""); }} className="mt-4 text-sm font-bold text-emerald-300 underline">
          {signup ? "Back to sign in" : "New player? Create an account"}
        </button>
        {!signup && <details className="mt-5 text-sm text-white/70"><summary className="cursor-pointer">Forgot your password?</summary><p className="mt-2">Check your password manager. Username-only accounts have no recovery inbox, so we can’t securely reset a forgotten password.</p></details>}
      </div>
    </main>
  );
}

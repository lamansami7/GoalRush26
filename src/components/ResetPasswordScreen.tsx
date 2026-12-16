import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export default function ResetPasswordScreen({ client, onDone }: { client: SupabaseClient; onDone: () => void }) {
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const password = String(fields.get("password") ?? "");
    if (password.length < 8 || password !== fields.get("confirmation")) {
      setMessage(password.length < 8 ? "Use at least eight characters." : "Passwords do not match.");
      return;
    }

    setLoading(true);
    setMessage("");
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      setDone(true);
      setMessage("Your password has been updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Password update failed. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex h-dvh items-start justify-center overflow-auto bg-[#030d09] p-5 text-white sm:items-center">
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-3xl border border-emerald-400/20 bg-[#071a12] p-8">
        <p className="mb-3 text-center text-3xl font-black text-emerald-400">GOAL RUSH 26</p>
        <h1 className="mb-6 text-center text-2xl font-bold">Create a new password</h1>
        {!done && (
          <fieldset disabled={loading}>
            <label className="mb-2 block text-sm" htmlFor="new-password">New password</label>
            <input id="new-password" name="password" type="password" autoComplete="new-password" required minLength={8}
              className="mb-4 w-full rounded-xl border border-white/10 bg-black/30 p-3" />
            <label className="mb-2 block text-sm" htmlFor="confirm-password">Confirm new password</label>
            <input id="confirm-password" name="confirmation" type="password" autoComplete="new-password" required minLength={8}
              className="mb-4 w-full rounded-xl border border-white/10 bg-black/30 p-3" />
          </fieldset>
        )}
        {message && <p role="status" className="mb-4 text-sm text-emerald-300">{message}</p>}
        {done ? (
          <button type="button" onClick={onDone} className="w-full rounded-xl bg-emerald-500 p-3 font-bold text-black">Continue</button>
        ) : (
          <button disabled={loading} className="w-full rounded-xl bg-emerald-500 p-3 font-bold text-black disabled:opacity-50">
            {loading ? "Updating…" : "Update password"}
          </button>
        )}
      </form>
    </main>
  );
}

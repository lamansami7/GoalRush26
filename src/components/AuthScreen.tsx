import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountCallback } from "../lib/supabase";

type Mode = "signup" | "login" | "forgot";

export default function AuthScreen({ client, initialMode = "signup", onBack }: { client: SupabaseClient; initialMode?: Mode; onBack?: () => void }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (mode === "forgot") {
        const { error } = await client.auth.resetPasswordForEmail(
          email,
          { redirectTo: accountCallback(true) }
        );

        if (error) throw error;

        setMessage(
          "If an account exists for this email, a password reset link has been sent."
        );
      } else if (mode === "signup") {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: accountCallback(),
          },
        });

        if (error) throw error;

        setMessage(
          data.session
            ? "Account created successfully!"
            : "Check your email to confirm your account."
        );
      } else {
        const { error } = await client.auth.signInWithPassword({
          email,
          password,
        });

        if (error) throw error;
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex h-dvh items-start justify-center overflow-auto sm:items-center bg-[#030d09] p-5 text-white">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl border border-emerald-400/20 bg-[#071a12] p-8 shadow-2xl"
      >
        <h1 className="text-center text-4xl font-black text-emerald-400">
          GOAL RUSH 26
        </h1>

        <p className="mb-8 mt-2 text-center text-sm text-white/50">
          Your football journey starts here.
        </p>

        <h2 className="mb-5 text-2xl font-bold">
          {mode === "signup"
            ? "Create your account"
            : mode === "login"
              ? "Welcome back"
              : "Forgot your password?"}
        </h2>

        <label htmlFor="account-email" className="mb-2 block text-sm">Email address</label>
        <input
          id="account-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="mb-5 w-full rounded-xl border border-white/10 bg-black/30 p-3 outline-none focus:border-emerald-400"
        />

        {mode !== "forgot" && (
          <>
            <label htmlFor="account-password" className="mb-2 block text-sm">Password</label>
            <input
              id="account-password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={mode === "signup" ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "At least 8 characters" : undefined}
              className="mb-5 w-full rounded-xl border border-white/10 bg-black/30 p-3 outline-none focus:border-emerald-400"
            />
          </>
        )}

        {mode === "login" && (
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setMode("forgot");
              setPassword("");
              setMessage("");
            }}
            className="mb-5 block text-sm text-emerald-400 hover:text-emerald-300"
          >
            Forgot password?
          </button>
        )}

        {message && (
          <p role="status" className="mb-4 text-sm text-emerald-300">
            {message}
          </p>
        )}

        <button
          disabled={loading}
          className="w-full rounded-xl bg-emerald-500 p-3 font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
        >
          {loading
            ? "PLEASE WAIT..."
            : mode === "signup"
              ? "CREATE ACCOUNT"
              : mode === "login"
                ? "SIGN IN"
                : "SEND RESET LINK"}
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => {
            if (mode === "forgot" && onBack) {
              onBack();
              return;
            }
            setMode(mode === "forgot" ? "login" : mode === "signup" ? "login" : "signup");
            setPassword("");
            setMessage("");
          }}
          className="mt-5 w-full text-sm text-white/60 hover:text-emerald-300"
        >
          {mode === "forgot"
            ? "Back to sign in"
            : mode === "signup"
              ? "Already have an account? Sign in"
              : "New player? Create an account"}
        </button>
      </form>
    </main>
  );
}

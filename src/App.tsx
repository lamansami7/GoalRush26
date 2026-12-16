import { lazy, Suspense, useEffect, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { accountCallback, initializeAccounts, isRecoveryLocation } from "./lib/supabase";
import AuthScreen from "./components/AuthScreen";
import ResetPasswordScreen from "./components/ResetPasswordScreen";

const SoccerGame = lazy(() => import("./components/SoccerGame"));
const recoveryLocation = isRecoveryLocation();
const accounts = initializeAccounts();

function Notice({ title, action }: { title: string; action?: { label: string; run: () => void } }) {
  return (
    <main className="grid min-h-dvh place-content-center gap-4 bg-[#030d09] p-5 text-center text-white">
      <h1 className="text-2xl font-bold">{title}</h1>
      {action && <button className="rounded-lg bg-emerald-400 p-3 font-bold text-black" onClick={action.run}>{action.label}</button>}
    </main>
  );
}

function AccountGame({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [recoveryLink, setRecoveryLink] = useState(recoveryLocation);
  const [resetting, setResetting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timeout = window.setTimeout(() => setTimedOut(true), 10000);
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      window.clearTimeout(timeout);
      setReady(true);
      setSession(nextSession);
      // Broadcast auth events from another tab must not change this tab's route.
      if (event === "PASSWORD_RECOVERY" && recoveryLocation) setResetting(true);
    });
    return () => {
      window.clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, [client]);

  function leaveRecovery() {
    window.history.replaceState(null, "", accountCallback());
    setRecoveryLink(false);
    setResetting(false);
  }

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
    } catch {
      setError("Sign-out failed. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  if (!ready) {
    return timedOut
      ? <Notice title="The account service is taking too long to respond." action={{ label: "Retry", run: () => window.location.reload() }} />
      : <Notice title="Checking your account…" />;
  }
  if (resetting && session) return <ResetPasswordScreen client={client} onDone={leaveRecovery} />;
  if (recoveryLink || resetting) {
    return <Notice title="This password reset link could not be verified." action={{ label: "Return to sign in", run: leaveRecovery }} />;
  }
  if (!session) return <AuthScreen client={client} />;

  return (
    <SoccerGame key={session.user.id} storageScope={session.user.id} accountActions={(
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={signingOut} onClick={signOut} className="rounded-lg border border-white/20 bg-white/[0.06] px-3 py-2 text-xs font-bold hover:bg-white/12 disabled:opacity-55">
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
        {error && <span role="alert" className="text-sm text-rose-300">{error}</span>}
      </div>
    )} />
  );
}

export default function App() {
  if (accounts.mode === "invalid") return <Notice title="Account configuration is incomplete. Check the Supabase URL and publishable key." />;
  if (accounts.mode === "offline" && recoveryLocation) return <Notice title="Password recovery requires a configured account service." />;
  return (
    <Suspense fallback={<Notice title="Loading Goal Rush 26…" />}>
      {accounts.mode === "configured" ? <AccountGame client={accounts.client} /> : <SoccerGame />}
    </Suspense>
  );
}

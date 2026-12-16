import { lazy, Suspense, useEffect, useState } from "react";
import AuthScreen from "./components/AuthScreen";
import PlayerAccount from "./components/PlayerAccount";
import { accountRequest, type PlayerProfile } from "./lib/account";

const SoccerGame = lazy(() => import("./components/SoccerGame"));
type AccountState = { enabled: boolean; profile: PlayerProfile | null };

function Notice({ title, retry }: { title: string; retry?: () => void }) {
  return <main className="grid min-h-dvh place-content-center gap-4 p-5 text-center">
    <h1 className="text-2xl font-bold">{title}</h1>
    {retry && <button className="rounded-lg bg-emerald-400 p-3 font-bold text-black" onClick={retry}>Retry</button>}
  </main>;
}

export default function App() {
  const [state, setState] = useState<AccountState | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    accountRequest<AccountState>("session").then((result) => {
      if (current) setState(result);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [retry]);

  if (failed) return <Notice title="The account service is unavailable." retry={() => { setFailed(false); setRetry((value) => value + 1); }} />;
  if (!state) return <Notice title="Checking your account…" />;
  if (state.enabled && !state.profile) return <AuthScreen onSignedIn={(profile) => setState({ enabled: true, profile })} />;
  return (
    <Suspense fallback={<Notice title="Loading Goal Rush 26…" />}>
      {state.profile ? (
        <PlayerAccount key={state.profile.id} initialProfile={state.profile} onSignOut={() => setState({ enabled: true, profile: null })}>
          {(profile, actions, save) => <SoccerGame storageScope={profile.id} accountActions={actions} cloudTrophies={profile.trophies} onProgress={save} />}
        </PlayerAccount>
      ) : <SoccerGame />}
    </Suspense>
  );
}

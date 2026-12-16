import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

class StartupBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="grid min-h-dvh place-content-center gap-4 p-5 text-center">
        <h1 className="text-2xl font-bold">Goal Rush 26 could not start.</h1>
        <button className="rounded-lg bg-emerald-400 p-3 font-bold text-black" onClick={() => window.location.reload()}>Reload game</button>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <StartupBoundary><App /></StartupBoundary>
  </StrictMode>
);

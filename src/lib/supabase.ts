import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

type AccountSetup =
  | { mode: "offline" }
  | { mode: "invalid" }
  | { mode: "configured"; client: SupabaseClient };

export function initializeAccounts(): AccountSetup {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url && !key) return { mode: "offline" };
  if (!url || !key || !/^sb_publishable_[\w-]+$/.test(key)) return { mode: "invalid" };

  try {
    const parsed = new URL(url);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) return { mode: "invalid" };
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return { mode: "invalid" };
    return { mode: "configured", client: createClient(url, key, { auth: { flowType: "implicit" } }) };
  } catch {
    return { mode: "invalid" };
  }
}

export function accountCallback(recovery = false): string {
  const url = new URL(window.location.pathname, window.location.origin);
  if (recovery) url.searchParams.set("account", "recover");
  return url.href;
}

export function isRecoveryLocation(): boolean {
  const url = new URL(window.location.href);
  return url.searchParams.get("account") === "recover" ||
    new URLSearchParams(url.hash.slice(1)).get("type") === "recovery";
}

// Capture before the SDK consumes the URL. The marker alone does not prove that
// this tab received a recovery session, including when another tab recovers.
export function recoveryAccessToken(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.get("type") === "recovery" ? params.get("access_token") : null;
}

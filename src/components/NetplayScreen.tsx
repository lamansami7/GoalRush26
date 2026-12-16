// ============================================================
// Goal Rush 26 — Online Friend Match lobby (serverless P2P).
// Share invite codes over any chat app — WebRTC does the rest.
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { NetMatchConfig, NetSession, NetStatus } from "../game/netplay";
import { makeTag } from "../game/friends";
import { ClubCrest } from "./Icons";
import { TEAMS } from "../game/config";

interface Props {
  myName: string;
  myColor: string;
  cfg: NetMatchConfig;
  onBack: () => void;
  onConnected: (session: NetSession, isHost: boolean, cfg: NetMatchConfig, peerName: string) => void;
}

const STATUS_TEXT: Record<NetStatus, string> = {
  idle: "Ready when you are.",
  preparing: "Building secure connection…",
  "awaiting-reply": "Waiting for your friend's reply code…",
  "awaiting-connect": "Handshaking with your friend…",
  connected: "Connected! Locked in.",
  closed: "Connection closed.",
  error: "Connection failed.",
};

function CodeBox({
  label,
  value,
  placeholder,
  onChange,
  readOnly,
  hint,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  hint?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[10px] font-black tracking-[0.24em] text-white/55">{label}</span>
        {readOnly && value && (
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
              } catch {
                /* clipboard unavailable */
              }
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="rounded-lg border border-emerald-300/30 bg-emerald-400/15 px-3 py-0.5 text-[10px] font-black tracking-widest text-emerald-300 hover:bg-emerald-400/25"
          >
            {copied ? "COPIED ✓" : "COPY CODE"}
          </button>
        )}
      </div>
      <textarea
        value={value}
        placeholder={placeholder}
        readOnly={readOnly}
        onChange={(e) => onChange?.(e.target.value)}
        spellCheck={false}
        rows={4}
        className="nice-scroll w-full resize-none rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-emerald-200/90 outline-none placeholder:text-white/20 focus:border-emerald-300/60"
      />
      {hint && <p className="mt-1 text-[10px] font-semibold text-white/40">{hint}</p>}
    </div>
  );
}

export default function NetplayScreen({ myName, myColor, cfg, onBack, onConnected }: Props) {
  const [tab, setTab] = useState<"host" | "join">("host");
  const [status, setStatus] = useState<NetStatus>("idle");
  const [errText, setErrText] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [replyCode, setReplyCode] = useState("");
  const [hostCodeInput, setHostCodeInput] = useState("");
  const [peerName, setPeerName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef<NetSession | null>(null);
  const startedRef = useRef(false);

  const teardown = useCallback(() => {
    if (sessionRef.current) {
      if (startedRef.current) {
        // Match has started — hand the session off to the game; do NOT close it.
        sessionRef.current.onStatus = sessionRef.current.onOpen = () => {};
        sessionRef.current = null;
        return;
      }
      sessionRef.current.onClose = sessionRef.current.onMsg = () => {};
      sessionRef.current.close();
      sessionRef.current = null;
    }
  }, []);

  useEffect(() => () => teardown(), [teardown]);

  const wire = useCallback(
    (s: NetSession, isHost: boolean) => {
      s.onStatus = (st) => {
        if (sessionRef.current !== s) return;
        setStatus(st);
        if (st === "error") setErrText(s.errorReason || "Connection failed. Swap codes again and retry.");
      };
      s.onOpen = () => { if (sessionRef.current === s) setPeerName(s.peerName); };
      s.onClose = () => {
        if (!startedRef.current) setStatus((cur) => (cur === "connected" ? "error" : cur));
      };
      s.onMsg = (m) => {
        if (sessionRef.current !== s) return;
        if (m.t === "hello") setPeerName(s.peerName);
        if (m.t === "start" && !isHost && !startedRef.current) {
          startedRef.current = true;
          onConnected(s, false, m.cfg, s.peerName);
        }
      };
    },
    [onConnected],
  );

  const switchTab = (t: "host" | "join") => {
    if (t === tab) return;
    teardown();
    setTab(t);
    setStatus("idle");
    setErrText("");
    setInviteCode("");
    setReplyCode("");
    setHostCodeInput("");
    setPeerName(null);
    setBusy(false);
  };

  const hostCreate = async () => {
    setBusy(true);
    setErrText("");
    try {
      teardown();
      const s = new NetSession("host", myName);
      sessionRef.current = s;
      wire(s, true);
      const code = await s.createInviteCode();
      if (sessionRef.current === s) setInviteCode(code);
    } catch (e) {
      setErrText(e instanceof Error ? e.message : "Could not create invite code.");
    }
    setBusy(false);
  };

  const hostAccept = async () => {
    const s = sessionRef.current;
    if (!s || !replyCode.trim()) return;
    setBusy(true);
    setErrText("");
    try {
      await s.acceptReplyCode(replyCode);
    } catch (e) {
      setErrText(e instanceof Error ? e.message : "That reply code is invalid.");
    }
    setBusy(false);
  };

  const guestJoin = async () => {
    if (!hostCodeInput.trim()) return;
    setBusy(true);
    setErrText("");
    try {
      teardown();
      const s = new NetSession("guest", myName);
      sessionRef.current = s;
      wire(s, false);
      const reply = await s.joinWithInviteCode(hostCodeInput);
      if (sessionRef.current === s) setReplyCode(reply);
    } catch (e) {
      setErrText(e instanceof Error ? e.message : "That invite code is invalid.");
    }
    setBusy(false);
  };

  const hostStart = () => {
    const s = sessionRef.current;
    if (!s || s.status !== "connected") return;
    if (!s.send({ t: "start", cfg })) {
      setErrText("Could not start the friend match. Reconnect and try again.");
      return;
    }
    startedRef.current = true;
    onConnected(s, true, cfg, s.peerName);
  };

  const home = TEAMS[cfg.home] ?? TEAMS[0];
  const away = TEAMS[cfg.away] ?? TEAMS[1];
  const connected = status === "connected";

  return (
    <div className="anim-overlay absolute inset-0 z-30 overflow-y-auto bg-gradient-to-b from-[#040b18]/92 via-[#03100c]/88 to-[#020906]/95 nice-scroll">
      <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:py-8">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-black tracking-[0.38em] text-sky-300/90">PEER-TO-PEER · NO ACCOUNTS · NO SERVER</p>
            <h2 className="font-display text-5xl leading-none text-white sm:text-6xl">ONLINE FRIEND MATCH</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              teardown();
              onBack();
            }}
            className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-[11px] font-black tracking-[0.2em] text-white hover:bg-white/15"
          >
            BACK
          </button>
        </div>

        {/* Match settings strip */}
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/12 bg-slate-950/60 px-3.5 py-2.5">
          <ClubCrest team={home} size={26} />
          <span className="font-display text-2xl leading-none text-white">{home.short}</span>
          <span className="font-display text-xl text-yellow-300">VS</span>
          <span className="font-display text-2xl leading-none text-white">{away.short}</span>
          <ClubCrest team={away} size={26} />
          <span className="ml-auto flex flex-wrap gap-1.5">
            {[`${cfg.minutes} MIN`, cfg.difficulty.toUpperCase(), cfg.weather.toUpperCase(), `FORM ${cfg.formation}`].map((chip) => (
              <span key={chip} className="rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 text-[9px] font-black tracking-widest text-white/65">
                {chip}
              </span>
            ))}
          </span>
        </div>
        <p className="mt-1.5 text-[10px] font-semibold text-white/40">
          Match settings come from the QUICK MATCH tab. You play as <span className="font-black text-yellow-300">{home.short}</span> when hosting,{" "}
          <span className="font-black text-sky-300">{away.short}</span> when joining.
        </p>

        {/* Tabs */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-black/35 p-1.5">
          {(["host", "join"] as const).map((t) => (
            <button
              key={t}
              type="button"
              data-active={tab === t}
              onClick={() => switchTab(t)}
              className="seg-btn rounded-xl px-2 py-2 text-center"
            >
              <span className="font-display block text-2xl leading-none tracking-wider text-white">
                {t === "host" ? "HOST A MATCH" : "JOIN A FRIEND"}
              </span>
              <span className="mt-0.5 block text-[9px] font-bold tracking-widest text-white/55">
                {t === "host" ? "STEP 1 · CREATE THE ROOM" : "STEP 1 · PASTE THEIR CODE"}
              </span>
            </button>
          ))}
        </div>

        {/* Status line */}
        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/12 bg-slate-950/60 px-3.5 py-2.5">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              connected ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" : status === "error" ? "bg-rose-500" : "bg-yellow-400 anim-soft-pulse"
            }`}
          />
          <span className="text-xs font-bold text-white/80">{STATUS_TEXT[status]}</span>
          {peerName && (
            <span className="ml-auto flex items-center gap-1.5 rounded-full border border-sky-300/30 bg-sky-400/15 px-3 py-0.5 text-[10px] font-black tracking-widest text-sky-300">
              <span className="h-2 w-2 rounded-full" style={{ background: myColor }} />
              FRIEND: {peerName.toUpperCase()}
            </span>
          )}
        </div>
        {errText && (
          <div className="mt-2 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200">{errText}</div>
        )}

        {/* HOST flow */}
        {tab === "host" && (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[11px] font-black tracking-[0.24em] text-white/70">1 · CREATE YOUR INVITE CODE</h3>
                <span className="text-[10px] font-bold text-white/40">{myName} {makeTag(myName)}</span>
              </div>
              {inviteCode ? (
                <CodeBox label="SEND THIS CODE TO YOUR FRIEND" value={inviteCode} readOnly hint="Paste it into any chat — WhatsApp, Discord, SMS. It contains everything needed to connect." />
              ) : (
                <button
                  type="button"
                  onClick={hostCreate}
                  disabled={busy}
                  className="btn-kickoff font-display w-full rounded-xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3 text-3xl tracking-[0.16em] text-white disabled:opacity-60"
                >
                  {busy ? "BUILDING…" : "GENERATE INVITE CODE"}
                </button>
              )}
            </div>

            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
              <h3 className="mb-2 text-[11px] font-black tracking-[0.24em] text-white/70">2 · PASTE YOUR FRIEND'S REPLY CODE</h3>
              <CodeBox
                label="THEIR REPLY CODE"
                value={replyCode}
                onChange={setReplyCode}
                placeholder="Paste the reply code your friend sends back…"
              />
              <button
                type="button"
                onClick={hostAccept}
                disabled={busy || !replyCode.trim() || !inviteCode}
                className="font-display mt-3 w-full rounded-xl border-b-4 border-sky-800 bg-gradient-to-b from-sky-400 to-sky-600 py-2.5 text-2xl tracking-[0.16em] text-white disabled:opacity-40"
              >
                CONNECT
              </button>
            </div>

            {connected && (
              <button
                type="button"
                onClick={hostStart}
                className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-4 text-4xl tracking-[0.16em] text-white"
              >
                KICK OFF VS {peerName ? peerName.toUpperCase() : "FRIEND"}
              </button>
            )}
          </div>
        )}

        {/* JOIN flow */}
        {tab === "join" && (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
              <h3 className="mb-2 text-[11px] font-black tracking-[0.24em] text-white/70">1 · PASTE YOUR FRIEND'S INVITE CODE</h3>
              <CodeBox
                label="THEIR INVITE CODE"
                value={hostCodeInput}
                onChange={setHostCodeInput}
                placeholder="Paste the invite code your friend sent you…"
              />
              <button
                type="button"
                onClick={guestJoin}
                disabled={busy || !hostCodeInput.trim()}
                className="font-display mt-3 w-full rounded-xl border-b-4 border-sky-800 bg-gradient-to-b from-sky-400 to-sky-600 py-2.5 text-2xl tracking-[0.16em] text-white disabled:opacity-40"
              >
                {busy ? "JOINING…" : "JOIN & CREATE REPLY CODE"}
              </button>
            </div>

            {replyCode && (
              <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
                <h3 className="mb-2 text-[11px] font-black tracking-[0.24em] text-white/70">2 · SEND YOUR REPLY CODE BACK</h3>
                <CodeBox
                  label="YOUR REPLY CODE"
                  value={replyCode}
                  readOnly
                  hint="Send this back to the host the same way. Once they paste it, you'll connect automatically."
                />
              </div>
            )}

            {connected && (
              <div className="anim-card-up rounded-2xl border border-emerald-300/30 bg-emerald-400/10 p-4 text-center">
                <div className="font-display text-4xl tracking-wider text-emerald-300">CONNECTED!</div>
                <p className="mt-1 text-xs font-bold text-white/70">
                  Waiting for <span className="text-white">{peerName ?? "the host"}</span> to kick off…
                </p>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-[11px] font-semibold leading-relaxed text-white/50">
          <strong className="text-white/75">HOW IT WORKS:</strong> Goal Rush connects your browsers directly (peer-to-peer WebRTC). The codes carry
          the connection handshake — nothing touches a server, and no accounts exist. Both players need this page open; one HOSTS, one JOINS.
          Works over the same Wi-Fi instantly, and usually across the internet via STUN.
        </div>
      </div>
    </div>
  );
}

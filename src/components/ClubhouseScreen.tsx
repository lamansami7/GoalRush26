// ============================================================
// Goal Rush 26 — The Clubhouse: your squad of local friends.
// Create your player identity, add friends on this device,
// challenge them to Local VS and track your head-to-heads.
// ============================================================

import { useState } from "react";
import {
  createProfile,
  formLabel,
  FriendProfile,
  makeTag,
  MatchRecord,
  PROFILE_COLORS,
  PROFILE_CRESTS,
} from "../game/friends";
import { ClubCrest } from "./Icons";
import { TEAMS } from "../game/config";

interface Props {
  you: FriendProfile | null;
  friends: FriendProfile[];
  records: MatchRecord[];
  onCreateYou: (p: FriendProfile) => void;
  onAddFriend: (p: FriendProfile) => void;
  onDeleteFriend: (id: string) => void;
  onPlayLocal: (friendId: string) => void;
  onBack: () => void;
}

function AvatarBuilder({
  initialName,
  onDone,
  cta,
}: {
  initialName: string;
  onDone: (name: string, color: string, crest: FriendProfile["crest"]) => void;
  cta: string;
}) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(PROFILE_COLORS[Math.floor(Math.random() * PROFILE_COLORS.length)]);
  const [crest, setCrest] = useState<FriendProfile["crest"]>(PROFILE_CRESTS[Math.floor(Math.random() * PROFILE_CRESTS.length)]);
  const [shake, setShake] = useState(0);

  return (
    <div key={shake} className="anim-card-up rounded-2xl border border-white/12 bg-white/[0.04] p-4">
      <div className="flex items-center gap-3">
        <span
          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20"
          style={{ background: `linear-gradient(160deg, ${color}33, #020617)` }}
        >
          <ClubCrest
            team={{
              ...TEAMS[0],
              primary: color,
              primaryDark: "#0f172a",
              secondary: "#ffffff",
              crest,
            }}
            size={40}
          />
        </span>
        <div className="flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 14))}
            placeholder="Enter a name…"
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 font-display text-2xl tracking-wider text-white outline-none placeholder:text-white/25 focus:border-emerald-300/60"
          />
          {name.trim() && <div className="mt-1 text-[10px] font-black tracking-[0.22em] text-white/40">{makeTag(name)}</div>}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {PROFILE_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Color ${c}`}
            onClick={() => setColor(c)}
            className={`h-7 w-7 rounded-full border-2 transition ${color === c ? "scale-110 border-white" : "border-white/20 hover:scale-105"}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-8 gap-1.5">
        {PROFILE_CRESTS.map((cr) => (
          <button
            key={cr}
            type="button"
            aria-label={`Crest ${cr}`}
            onClick={() => setCrest(cr)}
            className={`flex items-center justify-center rounded-xl border p-1 transition ${
              crest === cr ? "border-yellow-300 bg-yellow-400/15" : "border-white/10 bg-white/[0.04] hover:bg-white/10"
            }`}
          >
            <ClubCrest team={{ ...TEAMS[0], primary: color, primaryDark: "#0f172a", secondary: "#fff", crest: cr }} size={24} />
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          if (!name.trim()) {
            setShake((s) => s + 1);
            return;
          }
          onDone(name, color, crest);
        }}
        className="btn-kickoff font-display mt-4 w-full rounded-xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-2.5 text-2xl tracking-[0.18em] text-white"
      >
        {cta}
      </button>
    </div>
  );
}

function ProfileCard({ p, accent }: { p: FriendProfile; accent: string }) {
  const winRate = p.played > 0 ? Math.round((p.wins / p.played) * 100) : 0;
  return (
    <div className="relative flex flex-col rounded-2xl border border-white/12 bg-slate-950/60 p-3.5">
      <div className="flex items-center gap-2.5">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20"
          style={{ background: `linear-gradient(160deg, ${p.color}33, #020617)` }}
        >
          <ClubCrest team={{ ...TEAMS[0], primary: p.color, primaryDark: "#0f172a", secondary: "#fff", crest: p.crest }} size={32} />
        </span>
        <div className="min-w-0">
          <div className="truncate font-display text-2xl leading-none" style={{ color: accent }}>
            {p.name}
          </div>
          <div className="text-[9px] font-black tracking-[0.2em] text-white/40">{makeTag(p.name)}</div>
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-4 gap-1 text-center">
        {[
          ["W", p.wins, "text-emerald-300"],
          ["D", p.draws, "text-white/60"],
          ["L", p.losses, "text-rose-300"],
          ["GF", p.goalsFor, "text-yellow-300"],
        ].map(([label, val, col]) => (
          <div key={label as string} className="rounded-lg bg-white/[0.05] py-1">
            <div className={`font-display text-xl leading-none ${col}`}>{val}</div>
            <div className="text-[8px] font-black tracking-widest text-white/40">{label}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-lime-300" style={{ width: `${winRate}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[9px] font-black tracking-widest text-white/45">
        <span>{p.played} PLAYED · {winRate}% WIN</span>
        <span className="text-yellow-300/80">{formLabel(p)}</span>
      </div>
    </div>
  );
}

export default function ClubhouseScreen({
  you,
  friends,
  records,
  onCreateYou,
  onAddFriend,
  onDeleteFriend,
  onPlayLocal,
  onBack,
}: Props) {
  const [adding, setAdding] = useState(false);

  return (
    <div className="anim-overlay absolute inset-0 z-30 overflow-y-auto bg-gradient-to-b from-[#030d09]/92 via-[#04120c]/88 to-[#020906]/95 nice-scroll">
      <div className="mx-auto w-full max-w-4xl px-4 py-5 sm:py-7">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-black tracking-[0.38em] text-emerald-300/90">YOUR SQUAD · SAVED ON THIS DEVICE</p>
            <h2 className="font-display text-5xl leading-none text-white sm:text-6xl">THE CLUBHOUSE</h2>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-[11px] font-black tracking-[0.2em] text-white hover:bg-white/15"
          >
            BACK
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-[1.1fr_1fr]">
          <div>
            <h3 className="mb-2 text-[11px] font-black tracking-[0.28em] text-yellow-300/90">YOUR PLAYER ID</h3>
            {you ? (
              <div className="rounded-2xl border border-yellow-300/25 bg-yellow-400/[0.06] p-3.5">
                <ProfileCard p={you} accent="#fde047" />
                <p className="mt-2 text-[11px] font-semibold leading-relaxed text-white/55">
                  Challenge a friend below for a Local VS on this device — every result is written to both career records.
                  For matches over the internet, open <strong className="text-white">ONLINE</strong> from the main menu and share invite codes.
                </p>
              </div>
            ) : (
              <AvatarBuilder
                initialName=""
                cta="CREATE MY ID"
                onDone={(n, c, cr) => onCreateYou(createProfile(n, c, cr))}
              />
            )}

            <h3 className="mb-2 mt-5 flex items-center justify-between text-[11px] font-black tracking-[0.28em] text-white/60">
              <span>FRIENDS ON THIS DEVICE</span>
              <button
                type="button"
                onClick={() => setAdding((v) => !v)}
                className="rounded-lg border border-emerald-300/30 bg-emerald-400/15 px-3 py-1 text-[10px] font-black tracking-widest text-emerald-300 hover:bg-emerald-400/25"
              >
                {adding ? "CLOSE" : "+ ADD FRIEND"}
              </button>
            </h3>

            {adding && (
              <div className="mb-3">
                <AvatarBuilder
                  initialName=""
                  cta="ADD FRIEND"
                  onDone={(n, c, cr) => {
                    onAddFriend(createProfile(n, c, cr));
                    setAdding(false);
                  }}
                />
              </div>
            )}

            {friends.length === 0 && !adding ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-5 text-center text-xs font-semibold text-white/45">
                No friends yet. Add someone who plays on this device, then hit CHALLENGE to settle it on the pitch.
              </div>
            ) : (
              <div className="space-y-2.5">
                {friends.map((f) => (
                  <div key={f.id} className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <ProfileCard p={f} accent="#ffffff" />
                    <div className="flex flex-row gap-2 sm:flex-col">
                      <button
                        type="button"
                        onClick={() => onPlayLocal(f.id)}
                        className="btn-kickoff font-display flex-1 rounded-xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 px-4 text-xl tracking-[0.14em] text-white sm:flex-none"
                      >
                        CHALLENGE
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFriend(f.id)}
                        className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 text-[10px] font-black tracking-widest text-rose-300 hover:bg-rose-500/20"
                      >
                        REMOVE
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-[11px] font-black tracking-[0.28em] text-white/60">RECENT RESULTS</h3>
            {records.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-5 text-center text-xs font-semibold text-white/45">
                No matches recorded yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {records.map((r) => (
                  <div key={r.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/55 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold text-white/90">
                        {r.p1Name} <span className="text-white/35">vs</span> {r.p2Name}
                      </div>
                      <div className="text-[9px] font-black tracking-widest text-white/40">
                        {r.mode.toUpperCase()} · {new Date(r.ts).toLocaleDateString()} {new Date(r.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    <div className="font-display text-2xl leading-none text-white tabular">
                      {r.s1}<span className="mx-1 text-white/30">–</span>{r.s2}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

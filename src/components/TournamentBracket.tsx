// ============================================================
// Goal Rush 26 — 8-Team Championship Cup Bracket Screen
// ============================================================

import { CupMatch, TEAMS, TournamentState } from "../game/config";
import { ClubCrest, TrophyIcon } from "./Icons";

interface Props {
  cup: TournamentState;
  onPlayNext: () => void;
  onExit: () => void;
  onNewCup: () => void;
}

function MatchCard({ m, playerIdx, highlight }: { m: CupMatch | null; playerIdx: number; highlight?: boolean }) {
  if (!m) {
    return (
      <div className="flex h-[74px] flex-col justify-center rounded-xl border border-dashed border-white/12 bg-white/[0.02] px-3 text-center text-[11px] font-bold tracking-widest text-white/30">
        TBD
      </div>
    );
  }
  const h = TEAMS[m.homeIdx];
  const a = TEAMS[m.awayIdx];
  const row = (teamIdx: number, score: number | null, pen?: number) => {
    const t = TEAMS[teamIdx];
    const isWin = m.winnerIdx === teamIdx;
    const isYou = teamIdx === playerIdx;
    return (
      <div
        className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
          isWin ? "bg-emerald-400/15 text-white" : m.winnerIdx != null ? "text-white/40" : "text-white/85"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ClubCrest team={t} size={20} />
          <span className="truncate text-xs font-extrabold">{t.short}</span>
          {isYou && (
            <span className="rounded bg-yellow-400/20 px-1 text-[9px] font-black tracking-wider text-yellow-300">
              YOU
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 font-display text-xl leading-none tabular">
          {score != null ? score : "–"}
          {pen != null && <span className="text-xs text-yellow-300">({pen})</span>}
        </div>
      </div>
    );
  };
  return (
    <div
      className={`rounded-xl border p-1.5 transition ${
        highlight
          ? "border-yellow-400/80 bg-yellow-400/[0.08] shadow-[0_0_24px_-6px_rgba(250,204,21,0.5)]"
          : "border-white/12 bg-slate-900/75"
      }`}
      title={`${h.name} vs ${a.name}`}
    >
      {row(m.homeIdx, m.scoreHome, m.penHome)}
      <div className="my-0.5 h-px bg-white/8" />
      {row(m.awayIdx, m.scoreAway, m.penAway)}
    </div>
  );
}

export function getNextPlayerMatch(cup: TournamentState): CupMatch | null {
  if (cup.eliminated || cup.championIdx != null) return null;
  const list = cup.round === 0 ? cup.qf : cup.round === 1 ? cup.sf : cup.final ? [cup.final] : [];
  return list.find((m) => m.winnerIdx == null && (m.homeIdx === cup.playerTeamIdx || m.awayIdx === cup.playerTeamIdx)) ?? null;
}

export default function TournamentBracket({ cup, onPlayNext, onExit, onNewCup }: Props) {
  const next = getNextPlayerMatch(cup);
  const roundLabel = cup.round === 0 ? "QUARTER-FINAL" : cup.round === 1 ? "SEMI-FINAL" : "GRAND FINAL";
  const champ = cup.championIdx != null ? TEAMS[cup.championIdx] : null;
  const playerWon = cup.championIdx === cup.playerTeamIdx;

  return (
    <div className="anim-overlay absolute inset-0 z-30 overflow-y-auto bg-gradient-to-b from-[#040e1a]/92 via-[#04130b]/88 to-[#03090c]/95 p-4 backdrop-blur-md nice-scroll">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center py-6">
        <div className="flex items-center gap-3">
          <TrophyIcon size={44} className="drop-shadow-[0_6px_18px_rgba(250,204,21,0.45)]" />
          <div className="text-left">
            <p className="text-[10px] font-black tracking-[0.38em] text-yellow-300/85">GOAL RUSH 26</p>
            <h2 className="font-display text-5xl leading-none text-white sm:text-6xl">CHAMPIONSHIP CUP</h2>
          </div>
        </div>

        {/* Champion / Eliminated banner */}
        {champ && (
          <div className="anim-card-up mt-5 flex flex-col items-center rounded-3xl border border-yellow-300/40 bg-gradient-to-b from-yellow-400/15 to-slate-950/80 px-8 py-5 text-center shadow-2xl">
            <ClubCrest team={champ} size={68} />
            <div className="font-display mt-2 text-5xl leading-none text-yellow-300 sm:text-6xl">
              {playerWon ? "CHAMPIONS!" : `${champ.short} WIN THE CUP`}
            </div>
            <p className="mt-1 text-xs font-bold tracking-widest text-white/70">
              {playerWon ? `${champ.name} lift the trophy!` : "Better luck next season."}
            </p>
          </div>
        )}
        {cup.eliminated && !champ && (
          <div className="mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/15 px-6 py-2.5 text-center">
            <span className="font-display text-3xl tracking-wider text-rose-200">KNOCKED OUT</span>
          </div>
        )}

        {/* Bracket grid */}
        <div className="mt-6 grid w-full gap-4 md:grid-cols-[1fr_1fr_1fr]">
          <div>
            <h3 className="mb-2 text-center text-[10px] font-black tracking-[0.3em] text-white/50">QUARTER-FINALS</h3>
            <div className="space-y-2.5">
              {cup.qf.map((m) => (
                <MatchCard key={m.id} m={m} playerIdx={cup.playerTeamIdx} highlight={next?.id === m.id} />
              ))}
            </div>
          </div>
          <div className="flex flex-col">
            <h3 className="mb-2 text-center text-[10px] font-black tracking-[0.3em] text-white/50">SEMI-FINALS</h3>
            <div className="flex flex-1 flex-col justify-around gap-3">
              {[0, 1].map((i) => (
                <MatchCard key={i} m={cup.sf[i] ?? null} playerIdx={cup.playerTeamIdx} highlight={next?.id === cup.sf[i]?.id} />
              ))}
            </div>
          </div>
          <div className="flex flex-col">
            <h3 className="mb-2 text-center text-[10px] font-black tracking-[0.3em] text-yellow-300/75">GRAND FINAL</h3>
            <div className="flex flex-1 flex-col items-center justify-center gap-3">
              <div className="w-full">
                <MatchCard m={cup.final} playerIdx={cup.playerTeamIdx} highlight={next?.id === cup.final?.id} />
              </div>
              <TrophyIcon size={48} className="opacity-75" />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {next ? (
            <button
              type="button"
              onClick={onPlayNext}
              className="btn-kickoff font-display rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 px-10 py-3.5 text-3xl tracking-[0.16em] text-white transition active:translate-y-0.5 sm:text-4xl"
            >
              PLAY {roundLabel}
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewCup}
              className="btn-kickoff font-display rounded-2xl border-b-4 border-yellow-700 bg-gradient-to-b from-yellow-400 to-amber-500 px-9 py-3.5 text-3xl tracking-[0.16em] text-slate-950 transition active:translate-y-0.5"
            >
              NEW TOURNAMENT
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="rounded-2xl border border-white/15 bg-white/10 px-6 py-3.5 text-xs font-black tracking-[0.22em] text-white transition hover:bg-white/15"
          >
            MAIN MENU
          </button>
        </div>
      </div>
    </div>
  );
}

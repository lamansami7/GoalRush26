// ============================================================
// Goal Rush 26 — Sleek Broadcast Menu Screen
// ============================================================

import { useState, type ReactNode } from "react";
import type { AudioLevels } from "../game/audioSettings";
import {
  CameraMode,
  DIFFICULTY,
  Difficulty,
  FORMATIONS,
  FormationId,
  GameMode,
  type GraphicsQuality,
  MatchConfig,
  TEAMS,
  WEATHER_PRESETS,
  Weather,
  resolveKits,
} from "../game/config";
import { BallIcon, ChevronIcon, ClubCrest, ShirtIcon, TrophyIcon, WeatherIcon } from "./Icons";

interface Props {
  config: MatchConfig;
  setConfig: (c: MatchConfig) => void;
  onStart: () => void;
  cupsWon: number;
  onOpenClubhouse: () => void;
  accountActions?: ReactNode;
  graphics: GraphicsQuality;
  onChangeGraphics: (value: GraphicsQuality) => void;
  onToggleSound: () => void;
  audioLevels: AudioLevels;
  onAudioLevelChange: (key: keyof AudioLevels, value: number) => void;
}

const AUDIO_SLIDERS: { key: keyof AudioLevels; label: string }[] = [
  { key: "master", label: "Master" },
  { key: "crowd", label: "Crowd" },
  { key: "sfx", label: "Effects" },
  { key: "commentary", label: "Commentary" },
];

const MODES: { id: GameMode; label: string; tag: string }[] = [
  { id: "quick", label: "QUICK MATCH", tag: "1P vs AI" },
  { id: "2p", label: "LOCAL VS", tag: "Shared keyboard" },
  { id: "cup", label: "CUP", tag: "8-team knockout" },
  { id: "penalties", label: "PENALTIES", tag: "Shootout" },
  { id: "online", label: "ONLINE", tag: "Friend Match" },
];

const DIFFS: Difficulty[] = ["amateur", "pro", "worldclass", "legend"];
const LENGTHS = [2, 3, 5, 8];
const WEATHERS: Weather[] = ["day", "sunset", "night", "rain"];
const FORMATION_IDS: FormationId[] = ["2-3-1", "3-2-1", "2-2-2", "1-3-2"];

function StatBar({ label, val, color }: { label: string; val: number; color: string }) {
  const pct = Math.max(20, Math.min(100, ((val - 65) / 32) * 100));
  return (
    <div className="flex items-center gap-2 text-[10px] font-black tracking-wider">
      <span className="w-7 text-white/50">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full transition-all duration-300" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="w-6 text-right tabular text-white/85">{val}</span>
    </div>
  );
}

function FormationMini({ id, active }: { id: FormationId; active: boolean }) {
  const slots = FORMATIONS[id].slots;
  return (
    <svg width="36" height="24" viewBox="0 0 36 24" className="mx-auto mb-0.5" aria-hidden>
      <rect
        x="0.75"
        y="0.75"
        width="34.5"
        height="22.5"
        rx="3"
        fill={active ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.05)"}
        stroke="rgba(255,255,255,0.25)"
        strokeWidth="1"
      />
      {slots.map((s, i) => {
        const nx = 4 + ((s.x - 160) / 520) * 28;
        const ny = 3 + ((s.y - 190) / 460) * 18;
        return <circle key={i} cx={nx} cy={ny} r={s.role === "gk" ? 2.1 : 1.9} fill={s.role === "gk" ? "#facc15" : "#ffffff"} />;
      })}
    </svg>
  );
}

export default function MenuScreen({ config, setConfig, onStart, cupsWon, onOpenClubhouse, accountActions, graphics, onChangeGraphics, onToggleSound, audioLevels, onAudioLevelChange }: Props) {
  const [showControls, setShowControls] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");

  async function toggleFullscreen() {
    setFullscreenError("");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setFullscreenError("This browser could not switch fullscreen mode.");
    }
  }
  const home = TEAMS[config.home] ?? TEAMS[0];
  const away = TEAMS[config.away] ?? TEAMS[1];
  const [homeKit, awayKit] = resolveKits(home, away);

  const cycle = (which: "home" | "away", delta: number) => {
    const cur = config[which];
    const next = (cur + delta + TEAMS.length) % TEAMS.length;
    setConfig({ ...config, [which]: next });
  };

  const renderClubPicker = (which: "home" | "away") => {
    const team = which === "home" ? home : away;
    const kit = which === "home" ? homeKit : awayKit;
    const isCupAway = config.mode === "cup" && which === "away";
    const label =
      which === "home"
        ? config.mode === "2p"
          ? "PLAYER 1 · HOME"
          : "YOUR CLUB"
        : config.mode === "2p"
          ? "PLAYER 2 · AWAY"
          : "OPPONENT";

    if (isCupAway) {
      return (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-yellow-300/20 bg-gradient-to-b from-yellow-400/[0.08] to-slate-950/60 p-4 text-center">
          <TrophyIcon size={58} className="anim-float drop-shadow-[0_8px_22px_rgba(250,204,21,0.4)]" />
          <div className="font-display mt-2 text-3xl leading-none text-yellow-300">8-TEAM KNOCKOUT</div>
          <p className="mt-1.5 max-w-[220px] text-xs font-semibold leading-relaxed text-white/65">
            Quarter-Final, Semi-Final &amp; Grand Final. Draws go straight to a Penalty Shootout!
          </p>
          {cupsWon > 0 && (
            <span className="mt-2.5 rounded-full border border-yellow-300/30 bg-yellow-400/15 px-3 py-0.5 text-[10px] font-black tracking-widest text-yellow-200">
              TROPHIES WON: {cupsWon}
            </span>
          )}
        </div>
      );
    }

    return (
      <div className="flex min-w-0 flex-col rounded-2xl border border-white/12 bg-slate-950/55 p-3.5 sm:p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-black tracking-[0.24em] text-white/65">
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: which === "home" ? "#fde047" : config.mode === "2p" ? "#22d3ee" : "#fb7185" }}
            />
            {label}
          </span>
          <span className="rounded-md bg-yellow-400/15 px-2 py-0.5 text-[10px] font-black tracking-wider text-yellow-300">
            {team.rating} OVR
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => cycle(which, -1)}
            aria-label={`Previous ${which} club`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/5 text-white/80 transition hover:bg-white/15 active:scale-90"
          >
            <ChevronIcon dir="left" />
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-3">
            <ClubCrest team={team} size={54} className="shrink-0 drop-shadow-[0_6px_14px_rgba(0,0,0,0.5)]" />
            <div className="min-w-0 flex-1 text-left">
              <div className="font-display text-lg leading-tight text-white sm:text-xl xl:text-2xl">{team.name}</div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-widest text-white/45">{team.city.toUpperCase()}</span>
                {kit.isAway && (
                  <span className="rounded bg-sky-400/20 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-sky-300">
                    AWAY KIT
                  </span>
                )}
              </div>
            </div>
            <div className="hidden shrink-0 xl:block"><ShirtIcon
              primary={kit.primary}
              secondary={kit.secondary}
              pattern={kit.pattern}
              num={which === "home" ? 9 : 10}
              size={38}
            /></div>
          </div>

          <button
            type="button"
            onClick={() => cycle(which, 1)}
            aria-label={`Next ${which} club`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/5 text-white/80 transition hover:bg-white/15 active:scale-90"
          >
            <ChevronIcon dir="right" />
          </button>
        </div>

        {/* Stat bars */}
        <div className="mt-3 space-y-1">
          <StatBar label="ATT" val={team.att} color="#f43f5e" />
          <StatBar label="MID" val={team.mid} color="#38bdf8" />
          <StatBar label="DEF" val={team.def} color="#4ade80" />
        </div>

        {/* Quick-pick crest strip */}
        <div className="mt-3 grid grid-cols-8 gap-1">
          {TEAMS.map((t, i) => {
            const active = config[which] === i;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setConfig({ ...config, [which]: i })}
                title={t.name}
                data-selected={active}
                className={`team-card flex min-w-0 items-center justify-center rounded-lg border p-1 [&>svg]:max-w-full ${
                  active ? "border-yellow-400 bg-yellow-400/15" : "border-white/10 bg-white/[0.03] opacity-70 hover:opacity-100"
                }`}
              >
                <ClubCrest team={t} size={22} />
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const ctaLabel =
    config.mode === "cup"
      ? "ENTER CUP"
      : config.mode === "penalties"
        ? "START SHOOTOUT"
        : config.mode === "online"
          ? "PLAY A FRIEND"
          : "KICK OFF";

  return (
    <div className="absolute inset-0 z-20 overflow-x-hidden overflow-y-auto overscroll-contain bg-gradient-to-b from-[#030d09]/85 via-[#04120c]/58 to-[#020906]/92 nice-scroll">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center px-3 py-4 sm:px-5 sm:py-6">
        {/* Compact hero header */}
        <div className="flex w-full flex-wrap items-center justify-center gap-3">
          <BallIcon size={46} className="anim-float drop-shadow-[0_8px_20px_rgba(250,204,21,0.35)]" />
          <div className="text-left">
            <h1 className="title-gradient font-display text-[clamp(1.85rem,7vw,4.25rem)] leading-none">GOAL RUSH 26</h1>
            <p className="mt-0.5 text-[10px] font-black tracking-[0.22em] text-emerald-300/90 sm:text-[11px]">
              CHAMPIONSHIP EDITION
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenClubhouse}
            className="ml-3 flex flex-col items-center gap-0.5 rounded-2xl border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 transition hover:bg-emerald-400/20 active:scale-95 sm:ml-6"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-300" aria-hidden>
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span className="text-[8px] font-black tracking-[0.2em] text-emerald-300">CLUBHOUSE</span>
          </button>
        </div>

        {accountActions && <div className="mt-3 self-end">{accountActions}</div>}

        {/* Main glass card */}
        <div className="anim-card-up mt-4 w-full rounded-[26px] border border-white/12 bg-slate-950/62 p-3.5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl sm:p-6">
          {/* Mode selector tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-black/35 p-1.5 md:grid-cols-5">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                data-active={config.mode === m.id}
                aria-pressed={config.mode === m.id}
                onClick={() => setConfig({ ...config, mode: m.id })}
                className="seg-btn rounded-xl px-2 py-2 text-center"
              >
                <span className="font-display block text-base leading-tight text-white lg:text-lg">
                  {m.label}
                </span>
                <span className="mt-0.5 block text-[9px] font-bold tracking-widest text-white/55">{m.tag}</span>
              </button>
            ))}
          </div>

          {/* Side-by-side club selector */}
          <div className="mt-4 grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            {renderClubPicker("home")}
            <div className="hidden flex-col items-center justify-center px-1 md:flex">
              <span
                className="font-display text-5xl leading-none text-yellow-300"
                style={{ textShadow: "0 4px 24px rgba(250,204,21,0.45)" }}
              >
                VS
              </span>
              <span className="mt-1 text-[8px] font-black tracking-[0.28em] text-white/40">MATCH DAY</span>
            </div>
            {renderClubPicker("away")}
          </div>

          {/* Match settings grid */}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Difficulty */}
            {config.mode !== "2p" && (
              <div>
                <h3 className="mb-1.5 text-[10px] font-black tracking-[0.24em] text-white/55">DIFFICULTY</h3>
                <div className="grid min-h-[60px] grid-cols-2 items-stretch gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                  {DIFFS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      data-active={config.difficulty === d}
                      onClick={() => setConfig({ ...config, difficulty: d })}
                      className="seg-btn rounded-lg px-1.5 py-1.5 text-[11px] font-extrabold text-white/80"
                    >
                      {DIFFICULTY[d].label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Match length */}
            {config.mode !== "penalties" && (
              <div>
                <h3 className="mb-1.5 text-[10px] font-black tracking-[0.24em] text-white/55">MATCH LENGTH</h3>
                <div className="grid min-h-[60px] grid-cols-4 items-stretch gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                  {LENGTHS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-active={config.minutes === m}
                      onClick={() => setConfig({ ...config, minutes: m })}
                      className="seg-btn rounded-lg py-1.5 text-center"
                    >
                      <span className="font-display block text-xl leading-none text-white">{m}</span>
                      <span className="block text-[8px] font-bold text-white/50">MIN</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Formation */}
            {config.mode !== "penalties" && (
              <div>
                <h3 className="mb-1.5 text-[10px] font-black tracking-[0.24em] text-white/55">FORMATION</h3>
                <div className="grid min-h-[60px] grid-cols-4 items-stretch gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                  {FORMATION_IDS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      data-active={config.formation === f}
                      onClick={() => setConfig({ ...config, formation: f })}
                      className="seg-btn rounded-lg py-1 text-center"
                    >
                      <FormationMini id={f} active={config.formation === f} />
                      <span className="block text-[10px] font-black text-white/90">{f}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Weather & Camera */}
            {config.mode !== "penalties" && (
              <div>
                <h3 className="mb-1.5 text-[10px] font-black tracking-[0.24em] text-white/55">STADIUM &amp; WEATHER</h3>
                <div className="grid min-h-[60px] grid-cols-4 items-stretch gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                  {WEATHERS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      data-active={config.weather === w}
                      onClick={() => setConfig({ ...config, weather: w })}
                      className="seg-btn flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-white/85"
                    >
                      <WeatherIcon weather={w} size={14} />
                      <span className="text-[9px] font-extrabold">{WEATHER_PRESETS[w].label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Camera toggle shown in 2P slot or penalties info */}
            {config.mode === "2p" && (
              <div>
                <h3 className="mb-1.5 text-[10px] font-black tracking-[0.24em] text-white/55">CAMERA</h3>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                  {(["wide", "broadcast"] as CameraMode[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      data-active={config.camera === c}
                      onClick={() => setConfig({ ...config, camera: c })}
                      className="seg-btn rounded-lg py-2 text-[11px] font-extrabold uppercase text-white/85"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Primary CTA + controls toggle */}
          <div className="mt-5 flex flex-col items-center gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={onStart}
              className="btn-kickoff font-display flex w-full items-center justify-center gap-3 rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 px-3 py-3.5 text-2xl sm:px-10 tracking-[0.16em] text-white transition-transform active:translate-y-0.5 sm:w-auto sm:min-w-[320px] sm:text-5xl"
            >
              <BallIcon size={30} />
              {ctaLabel}
            </button>
            <button
              type="button"
              onClick={() => setShowControls((v) => !v)}
              className="rounded-2xl border border-white/15 bg-white/[0.06] px-5 py-3 text-[11px] font-black tracking-[0.22em] text-white/75 transition hover:bg-white/12"
            >
              {showControls ? "HIDE CONTROLS" : "CONTROLS"}
            </button>
          </div>

          <details className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <summary className="cursor-pointer text-sm font-bold">Settings</summary>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                Graphics
                <select value={graphics} onChange={(e) => onChangeGraphics(e.target.value === "economy" ? "economy" : "balanced")}
                  className="rounded-lg border border-white/20 bg-slate-950 px-2 py-1.5 text-white">
                  <option value="economy">Economy</option>
                  <option value="balanced">Balanced</option>
                </select>
              </label>
              <button type="button" onClick={onToggleSound} aria-pressed={config.sound} className="rounded-lg border border-white/20 px-3 py-1.5">
                Sound {config.sound ? "on" : "off"}
              </button>
              {AUDIO_SLIDERS.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-2">
                  <span className="w-20 text-white/80">{label}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(audioLevels[key] * 100)}
                    onChange={(e) => onAudioLevelChange(key, Number(e.target.value) / 100)}
                    aria-label={`${label} volume`}
                    className="w-28 accent-yellow-300"
                  />
                  <span className="w-9 text-right text-xs tabular-nums text-white/60">{Math.round(audioLevels[key] * 100)}</span>
                </label>
              ))}
              {document.fullscreenEnabled && (
                <button type="button" onClick={toggleFullscreen} className="rounded-lg border border-white/20 px-3 py-1.5">Toggle fullscreen</button>
              )}
              {fullscreenError && <p role="status">{fullscreenError}</p>}
            </div>
          </details>

          {/* Collapsible Controls Reference */}
          {showControls && (
            <div className="anim-card-up mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                <h4 className="mb-2 text-[10px] font-black tracking-[0.24em] text-yellow-300">
                  {config.mode === "2p" ? "PLAYER 1 (GOLD)" : "KEYBOARD CONTROLS"}
                </h4>
                <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[12px] font-semibold text-white/75">
                  <span className="flex gap-1">
                    <span className="kbd">WASD</span>
                    {config.mode !== "2p" && <span className="kbd">Arrows</span>}
                  </span>
                  <span>Move / Aim shot corner</span>
                  <span className="kbd w-fit">Shift</span>
                  <span>Sprint</span>
                  <span className="kbd w-fit">{config.mode === "2p" ? "F" : "Space / J"}</span>
                  <span>Pass (or switch/poke off-ball)</span>
                  <span className="kbd w-fit">{config.mode === "2p" ? "G" : "K / X"}</span>
                  <span>Shoot · release in green zone for PERFECT!</span>
                  <span className="kbd w-fit">{config.mode === "2p" ? "H" : "L / C"}</span>
                  <span>Through ball / Cross from wide</span>
                  <span className="kbd w-fit">E</span>
                  <span>Slide tackle (or Skill Feint on-ball!)</span>
                  <span className="kbd w-fit">Q</span>
                  <span>Switch player · 1/2/3 Tactics · V Camera</span>
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                {config.mode === "2p" ? (
                  <>
                    <h4 className="mb-2 text-[10px] font-black tracking-[0.24em] text-cyan-300">PLAYER 2 (CYAN)</h4>
                    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[12px] font-semibold text-white/75">
                      <span className="kbd w-fit">Arrows</span>
                      <span>Move / Aim shot corner</span>
                      <span className="kbd w-fit">RShift</span>
                      <span>Sprint</span>
                      <span className="kbd w-fit">J</span>
                      <span>Pass (or switch/poke off-ball)</span>
                      <span className="kbd w-fit">K</span>
                      <span>Shoot · hold &amp; release in green zone</span>
                      <span className="kbd w-fit">L</span>
                      <span>Through ball / Cross</span>
                      <span className="kbd w-fit">U</span>
                      <span>Slide tackle / Skill Feint</span>
                      <span className="kbd w-fit">O</span>
                      <span>Switch player</span>
                    </div>
                  </>
                ) : (
                  <>
                    <h4 className="mb-2 text-[10px] font-black tracking-[0.24em] text-sky-300">PRO TIPS &amp; TOUCH</h4>
                    <div className="space-y-1.5 text-[12px] font-semibold leading-relaxed text-white/75">
                      <p>Hold <strong className="text-white">Shoot</strong> and release inside the <strong className="text-emerald-300">green sweet spot</strong> for a golden curving rocket.</p>
                      <p>Press <strong className="text-white">E</strong> on the ball for a <strong className="text-cyan-300">Skill Feint</strong> that dodges slide tackles. Avoid sliding from behind to dodge cards!</p>
                      <p>In <strong className="text-white">Penalties</strong>, click/tap or use WASD + Space to aim, lock power, and dive your keeper.</p>
                      <p>On mobile, push the left stick to the rim to sprint; buttons adapt automatically.</p>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

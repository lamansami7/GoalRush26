// ============================================================
// Goal Rush 26 — Main React Orchestrator
// Manages canvas, fixed-step loop, 1P/2P/touch input, menu,
// Championship Cup, Full Match HUD, and Penalty Shootout HUD.
// ============================================================

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  CupMatch,
  Game,
  GameEvent,
  type GraphicsQuality,
  HudSnapshot,
  InputState,
  MatchConfig,
  Mentality,
  TEAMS,
  TournamentState,
  WEATHER_PRESETS,
  clamp,
  createInput,
} from "../game/config";
import {
  buildHud,
  createAttractGame,
  createGame,
  setTeamMentality,
  skipReplay,
  startSecondHalf,
  stepGame,
  toggleCameraMode,
  toggleReplayPause,
} from "../game/engine";
import { CAMERA_LABEL } from "../game/camera";
import { renderScene } from "../game/render";
import {
  PenaltyHud,
  PenaltyState,
  buildPenaltyHud,
  createPenalty,
  penaltyAction,
  penaltyPointerSelect,
  penaltySetDive,
  renderPenalty,
  screenToGoal,
  stepPenalty,
} from "../game/penalty";
import { SoundFX } from "../game/audio";
import { CommentaryVoice } from "../game/speech";
import {
  PRIORITY,
  createPhraseMemory,
  eventToCommentary,
  pickLine,
  type CommentaryContext,
  type PhraseMemory,
} from "../game/commentary";
import { AUDIO_LEVELS_KEY, parseAudioLevels, setLevel, type AudioLevels } from "../game/audioSettings";
import { UI_PREFS_KEY, defaultUiPrefs, parseUiPrefs, resolveTouch, serializeUiPrefs, type UiPrefs } from "../game/uiPrefs";
import SettingsPanel from "./SettingsPanel";
import ControlsPanel from "./ControlsPanel";

/** Commentary context read from the live game (used only for spoken lines). */
function commentaryContext(g: Game): CommentaryContext {
  return {
    home: g.teams[0].name,
    away: g.teams[1].name,
    teamNames: [g.teams[0].name, g.teams[1].name],
    scoreHome: g.stats.goals[0],
    scoreAway: g.stats.goals[1],
  };
}
import {
  EdgeKey,
  NetMatchConfig,
  NetSession,
  acceptSequence,
  applyEdge,
  applyGuestFx,
  applyHeldInput,
  applySnapshot,
  buildSnapshot,
  isEdgeKey,
  packInput,
  sanitizeNetConfig,
  type GuestReplaySample,
} from "../game/netplay";
import {
  FriendProfile,
  MatchRecord,
  createProfile,
  loadProfiles,
  loadRecords,
  localSaveKey,
  recordResult,
  saveProfiles,
} from "../game/friends";
import { CameraIcon, ClubCrest, PauseIcon, SoundIcon } from "./Icons";
import MenuScreen from "./MenuScreen";
import TournamentBracket, { getNextPlayerMatch } from "./TournamentBracket";
import ClubhouseScreen from "./ClubhouseScreen";
import NetplayScreen from "./NetplayScreen";

import type { ProgressEvent } from "../lib/account";

type Screen = "menu" | "cup" | "match" | "penalties" | "clubhouse" | "netplay";

const CUP_STORAGE_KEY = "goalrush26_cups_won";
const YOU_ID_KEY = "goalrush26_you_id";

// ----------------------------- tournament helpers -----------------------------

function createTournament(playerTeamIdx: number): TournamentState {
  const others = TEAMS.map((_, i) => i).filter((i) => i !== playerTeamIdx);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const order = [playerTeamIdx, ...others];
  const qf: CupMatch[] = [
    { id: "qf0", homeIdx: order[0], awayIdx: order[1], scoreHome: null, scoreAway: null, winnerIdx: null },
    { id: "qf1", homeIdx: order[2], awayIdx: order[3], scoreHome: null, scoreAway: null, winnerIdx: null },
    { id: "qf2", homeIdx: order[4], awayIdx: order[5], scoreHome: null, scoreAway: null, winnerIdx: null },
    { id: "qf3", homeIdx: order[6], awayIdx: order[7], scoreHome: null, scoreAway: null, winnerIdx: null },
  ];
  return { playerTeamIdx, round: 0, qf, sf: [], final: null, championIdx: null, eliminated: false };
}

function simulateAiCupMatch(m: CupMatch): CupMatch {
  const h = TEAMS[m.homeIdx];
  const a = TEAMS[m.awayIdx];
  const bias = (h.rating - a.rating) * 0.08;
  const sh = Math.max(0, Math.round(Math.random() * 3.1 + bias));
  const sa = Math.max(0, Math.round(Math.random() * 3.1 - bias));
  if (sh !== sa) {
    return { ...m, scoreHome: sh, scoreAway: sa, winnerIdx: sh > sa ? m.homeIdx : m.awayIdx };
  }
  const hWinsPen = Math.random() < 0.5 + bias * 0.1;
  return {
    ...m,
    scoreHome: sh,
    scoreAway: sa,
    penHome: hWinsPen ? 4 : 3,
    penAway: hWinsPen ? 3 : 4,
    winnerIdx: hWinsPen ? m.homeIdx : m.awayIdx,
  };
}

function advanceTournament(
  cup: TournamentState,
  matchId: string,
  scoreHome: number,
  scoreAway: number,
  winnerIdx: number,
  penHome?: number,
  penAway?: number,
): TournamentState {
  const next: TournamentState = {
    ...cup,
    qf: cup.qf.map((m) => ({ ...m })),
    sf: cup.sf.map((m) => ({ ...m })),
    final: cup.final ? { ...cup.final } : null,
  };

  const apply = (list: CupMatch[]) =>
    list.map((m) => {
      if (m.id === matchId) return { ...m, scoreHome, scoreAway, penHome, penAway, winnerIdx };
      if (m.winnerIdx == null) return simulateAiCupMatch(m);
      return m;
    });

  if (next.round === 0) {
    next.qf = apply(next.qf);
    next.sf = [
      { id: "sf0", homeIdx: next.qf[0].winnerIdx!, awayIdx: next.qf[1].winnerIdx!, scoreHome: null, scoreAway: null, winnerIdx: null },
      { id: "sf1", homeIdx: next.qf[2].winnerIdx!, awayIdx: next.qf[3].winnerIdx!, scoreHome: null, scoreAway: null, winnerIdx: null },
    ];
    next.round = 1;
  } else if (next.round === 1) {
    next.sf = apply(next.sf);
    next.final = {
      id: "fin",
      homeIdx: next.sf[0].winnerIdx!,
      awayIdx: next.sf[1].winnerIdx!,
      scoreHome: null,
      scoreAway: null,
      winnerIdx: null,
    };
    next.round = 2;
  } else if (next.final) {
    next.final = { ...next.final, scoreHome, scoreAway, penHome, penAway, winnerIdx };
    next.championIdx = winnerIdx;
  }

  if (winnerIdx !== next.playerTeamIdx && next.championIdx == null) {
    next.eliminated = true;
    // Simulate remaining bracket for closure
    if (next.round === 1) {
      next.sf = next.sf.map((m) => (m.winnerIdx == null ? simulateAiCupMatch(m) : m));
      next.final = simulateAiCupMatch({
        id: "fin",
        homeIdx: next.sf[0].winnerIdx!,
        awayIdx: next.sf[1].winnerIdx!,
        scoreHome: null,
        scoreAway: null,
        winnerIdx: null,
      });
      next.championIdx = next.final.winnerIdx;
      next.round = 2;
    } else if (next.round === 2 && next.final && next.final.winnerIdx == null) {
      next.final = simulateAiCupMatch(next.final);
      next.championIdx = next.final.winnerIdx;
    }
  }
  return next;
}

// ----------------------------- virtual joystick -----------------------------

function Joystick({ onVector }: { onVector: (x: number, y: number, active: boolean) => void }) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pidRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const update = useCallback(
    (clientX: number, clientY: number) => {
      const el = baseRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const max = r.width / 2 - 12;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > max) {
        dx = (dx / d) * max;
        dy = (dy / d) * max;
      }
      setKnob({ x: dx, y: dy });
      onVector(dx / max, dy / max, true);
    },
    [onVector],
  );

  const end = useCallback(() => {
    pidRef.current = null;
    setKnob({ x: 0, y: 0 });
    onVector(0, 0, false);
  }, [onVector]);

  return (
    <div
      ref={baseRef}
      className="joy-base relative h-32 w-32 rounded-full sm:h-36 sm:w-36"
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        pidRef.current = e.pointerId;
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pidRef.current === e.pointerId) update(e.clientX, e.clientY);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="h-2 w-2 rounded-full bg-white/25" />
      </div>
      <div
        className="joy-knob absolute left-1/2 top-1/2 h-14 w-14 rounded-full sm:h-16 sm:w-16"
        style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
      />
    </div>
  );
}

function TouchButton({
  label,
  className,
  onDown,
  onUp,
  onCancel,
  small,
}: {
  label: string;
  className: string;
  onDown: () => void;
  onUp?: () => void;
  onCancel?: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`touch-btn pointer-events-auto select-none ${small ? "text-[10px] tracking-wide" : "text-xs tracking-wider"} ${className}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        onDown();
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        onUp?.();
      }}
      onPointerCancel={onCancel}
      onLostPointerCapture={onCancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

// ----------------------------- dual stat bar -----------------------------

function DualStat({
  label,
  left,
  right,
  leftText,
  rightText,
  cL,
  cR,
}: {
  label: string;
  left: number;
  right: number;
  leftText?: string;
  rightText?: string;
  cL: string;
  cR: string;
}) {
  const total = left + right;
  const pctL = total > 0 ? (left / total) * 100 : 50;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-black tabular">
        <span className="text-white">{leftText ?? left}</span>
        <span className="text-[10px] tracking-[0.2em] text-white/45">{label}</span>
        <span className="text-white">{rightText ?? right}</span>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full transition-all duration-500" style={{ width: `${pctL}%`, background: cL }} />
        <div className="h-full flex-1 transition-all duration-500" style={{ background: cR }} />
      </div>
    </div>
  );
}

// ----------------------------- main component -----------------------------

export default function SoccerGame({ storageScope, accountActions, cloudTrophies, onProgress }: {
  storageScope?: string; accountActions?: ReactNode; cloudTrophies?: number;
  onProgress?: (event: ProgressEvent) => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [graphics, setGraphics] = useState<GraphicsQuality>(() => {
    try {
      const saved = localStorage.getItem("goalrush26_graphics");
      if (saved === "economy" || saved === "balanced") return saved;
    } catch { /* preferences are optional */ }
    return navigator.hardwareConcurrency <= 4 ? "economy" : "balanced";
  });
  const graphicsRef = useRef(graphics);
  graphicsRef.current = graphics;
  const changeGraphics = (value: GraphicsQuality) => {
    setGraphics(value);
    try { localStorage.setItem("goalrush26_graphics", value); } catch { /* preferences are optional */ }
  };
  const gameRef = useRef<Game | null>(null);
  const cloudRecordedRef = useRef(new WeakSet<Game>());
  const penRef = useRef<PenaltyState | null>(null);
  const input1Ref = useRef<InputState>(createInput());
  const input2Ref = useRef<InputState>(createInput());
  const audioRef = useRef<SoundFX | null>(null);
  if (!audioRef.current && typeof window !== "undefined") audioRef.current = new SoundFX();
  const voiceRef = useRef<CommentaryVoice | null>(null);
  if (!voiceRef.current && typeof window !== "undefined") voiceRef.current = new CommentaryVoice();
  const phraseMemRef = useRef<PhraseMemory>(createPhraseMemory());
  const kickoffAnnouncedRef = useRef<unknown>(null);
  const [audioLevels, setAudioLevels] = useState<AudioLevels>(() => {
    try {
      return parseAudioLevels(localStorage.getItem(AUDIO_LEVELS_KEY));
    } catch {
      return parseAudioLevels(null);
    }
  });

  const [screen, setScreen] = useState<Screen>("menu");
  const screenRef = useRef<Screen>("menu");
  screenRef.current = screen;

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [penHud, setPenHud] = useState<PenaltyHud | null>(null);
  const [cup, setCup] = useState<TournamentState | null>(null);
  const cupAwardId = useRef<string | null>(null);
  const [activeCupMatch, setActiveCupMatch] = useState<CupMatch | null>(null);
  const [pendingTieScore, setPendingTieScore] = useState<[number, number] | null>(null);
  const [cupsWon, setCupsWon] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(localSaveKey(CUP_STORAGE_KEY, storageScope)) || "0") || 0;
    } catch {
      return 0;
    }
  });

  const [config, setConfig] = useState<MatchConfig>({
    mode: "quick",
    home: 0,
    away: 1,
    difficulty: "pro",
    minutes: 3,
    weather: "night",
    formation: "2-3-1",
    camera: "broadcast",
    sound: true,
  });

  // ---- Clubhouse (local friend profiles) ----
  const [you, setYou] = useState<FriendProfile | null>(() => {
    const all = loadProfiles(storageScope);
    try {
      const youId = localStorage.getItem(localSaveKey(YOU_ID_KEY, storageScope));
      return all.find((p) => p.id === youId) ?? null;
    } catch {
      return null;
    }
  });
  const [friends, setFriends] = useState<FriendProfile[]>(() => {
    const all = loadProfiles(storageScope);
    let youId: string | null = null;
    try {
      youId = localStorage.getItem(localSaveKey(YOU_ID_KEY, storageScope));
    } catch {
      youId = null;
    }
    return all.filter((p) => p.id !== youId);
  });
  const [records, setRecords] = useState<MatchRecord[]>(() => loadRecords(storageScope));

  // ---- Online friend match ----
  const netRef = useRef<NetSession | null>(null);
  const netPeerInputRef = useRef<InputState>(createInput());
  const netSnapCountRef = useRef(0);
  const netSentCountRef = useRef(0);
  const evOutboxRef = useRef<GameEvent[]>([]);
  const snapAccRef = useRef(0);
  const guestSendAccRef = useRef(0);
  const prevPhaseRef = useRef<string>("");
  // Sequence numbers reject duplicated or reordered inputs/snapshots.
  const netOutSeqRef = useRef(0);
  const netInSeqRef = useRef(0);
  const netSnapSeqRef = useRef(0);
  const guestReplayHistoryRef = useRef<GuestReplaySample[]>([]);
  const [netInfo, setNetInfo] = useState<{ isHost: boolean; peerName: string } | null>(null);
  const [netPing, setNetPing] = useState<number | null>(null);
  const [netNotice, setNetNotice] = useState<string | null>(null);

  const [detectedTouch, setDetectedTouch] = useState(false);
  // Interface preferences: reduced motion, screen shake and the touch-control override
  const [prefs, setPrefs] = useState<UiPrefs>(() => {
    let reduced = false;
    try {
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      /* matchMedia unavailable */
    }
    try {
      return parseUiPrefs(localStorage.getItem(UI_PREFS_KEY), reduced);
    } catch {
      return defaultUiPrefs(reduced);
    }
  });
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const isTouch = resolveTouch(prefs.touchControls, detectedTouch);
  const isTouchRef = useRef(false);
  isTouchRef.current = isTouch;
  const [pauseSub, setPauseSub] = useState<"settings" | "controls" | null>(null);
  const pauseSubRef = useRef(pauseSub);
  pauseSubRef.current = pauseSub;
  const [portrait, setPortrait] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  const joyRef = useRef({ active: false, x: 0, y: 0 });
  const k1Ref = useRef({ x: 0, y: 0, shift: false });
  const k2Ref = useRef({ x: 0, y: 0, shift: false });
  const lastUiRef = useRef(-1);
  const lastPenUiRef = useRef(-1);
  const togglePauseRef = useRef<(() => void) | null>(null);

  const keysRef = useRef(new Set<string>());
  const resetInputs = useCallback(() => {
    keysRef.current.clear();
    k1Ref.current = { x: 0, y: 0, shift: false };
    k2Ref.current = { x: 0, y: 0, shift: false };
    joyRef.current = { active: false, x: 0, y: 0 };
    input1Ref.current = createInput();
    input2Ref.current = createInput();
  }, []);
  const setPausedBoth = useCallback((v: boolean) => {
    resetInputs();
    netPeerInputRef.current = createInput();
    pausedRef.current = v;
    setPaused(v);
    if (v) {
      audioRef.current?.silenceCrowd();
      voiceRef.current?.stop();
    }
  }, [resetInputs]);

  // Volume levels glide smoothly and persist; mute follows the match sound toggle
  useEffect(() => {
    audioRef.current?.setLevels(audioLevels);
    voiceRef.current?.setVolume(audioLevels.commentary);
    try {
      localStorage.setItem(AUDIO_LEVELS_KEY, JSON.stringify(audioLevels));
    } catch {
      /* preferences are optional */
    }
  }, [audioLevels]);
  useEffect(() => {
    audioRef.current?.setEnabled(config.sound);
    voiceRef.current?.setEnabled(config.sound);
  }, [config.sound]);

  // Interface preferences: persist, and calm CSS motion when requested
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", prefs.reducedMotion);
    try {
      localStorage.setItem(UI_PREFS_KEY, serializeUiPrefs(prefs));
    } catch {
      /* preferences are optional */
    }
  }, [prefs]);

  useEffect(() => {
    if (!paused) setPauseSub(null);
  }, [paused]);

  // Touch & orientation detection
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const forceTouch = new URLSearchParams(window.location.search).has("touch");
    const update = () => {
      setDetectedTouch(forceTouch || mq.matches || navigator.maxTouchPoints > 0);
    };
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    const update = () => setPortrait(isTouchRef.current && window.innerHeight > window.innerWidth);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [isTouch]);

  useEffect(() => {
    if (!portrait) setPortraitDismissed(false);
  }, [portrait]);

  const setMatchPaused = useCallback((paused: boolean) => {
    setPausedBoth(paused);
    netRef.current?.send({ t: "pause", v: paused });
  }, [setPausedBoth]);

  const togglePause = useCallback(() => {
    if (screenRef.current !== "match") return;
    const g = gameRef.current;
    if (!g || g.phase === "halftime" || g.phase === "fulltime") return;
    // In online matches only the host can pause (guests are told why).
    if (netRef.current && netRef.current.role !== "host") return;
    const v = !pausedRef.current;
    setMatchPaused(v);
    audioRef.current?.uiClick();
  }, [setMatchPaused]);
  togglePauseRef.current = togglePause;

  // Broadcast "MATCH DAY" intro card at each kickoff launch
  const [matchIntro, setMatchIntro] = useState<{ label: string } | null>(null);
  const introTimerRef = useRef<number | null>(null);
  const showMatchIntro = useCallback((label: string) => {
    setMatchIntro({ label });
    if (introTimerRef.current) window.clearTimeout(introTimerRef.current);
    introTimerRef.current = window.setTimeout(() => setMatchIntro(null), 2200);
  }, []);

  const composeMove = useCallback(() => {
    const k1 = k1Ref.current;
    const j = joyRef.current;
    input1Ref.current.mx = j.active ? j.x : k1.x;
    input1Ref.current.my = j.active ? j.y : k1.y;
    input1Ref.current.sprint = k1.shift || (j.active && Math.hypot(j.x, j.y) > 0.9);
    const k2 = k2Ref.current;
    input2Ref.current.mx = k2.x;
    input2Ref.current.my = k2.y;
    input2Ref.current.sprint = k2.shift;
  }, []);

  // Keyboard listener (handles 1P, 2P local VS, and Penalty Shootout)
  useEffect(() => {
    if (renderFailed) return;
    const keys = keysRef.current;
    const recompute = () => {
      const twoP = gameRef.current?.twoPlayer && !netRef.current && screenRef.current === "match";
      let x1 = 0;
      let y1 = 0;
      if (keys.has("KeyA") || (!twoP && keys.has("ArrowLeft"))) x1 -= 1;
      if (keys.has("KeyD") || (!twoP && keys.has("ArrowRight"))) x1 += 1;
      if (keys.has("KeyW") || (!twoP && keys.has("ArrowUp"))) y1 -= 1;
      if (keys.has("KeyS") || (!twoP && keys.has("ArrowDown"))) y1 += 1;
      k1Ref.current = {
        x: x1,
        y: y1,
        shift: keys.has("ShiftLeft") || (!twoP && keys.has("ShiftRight")),
      };

      let x2 = 0;
      let y2 = 0;
      if (twoP) {
        if (keys.has("ArrowLeft")) x2 -= 1;
        if (keys.has("ArrowRight")) x2 += 1;
        if (keys.has("ArrowUp")) y2 -= 1;
        if (keys.has("ArrowDown")) y2 += 1;
      }
      k2Ref.current = { x: x2, y: y2, shift: keys.has("ShiftRight") };
      composeMove();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((screenRef.current !== "match" && screenRef.current !== "penalties") || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.code === "Tab") return;
      // Escape closes an open pause sub-panel first; the match stays paused
      if (pauseSubRef.current && e.code === "Escape") {
        setPauseSub(null);
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, select, textarea, [contenteditable]")) return;
      if ((e.code === "Space" || e.code === "Enter") && target?.closest("button, a")) return;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      if (e.code === "KeyP" || e.code === "Escape") {
        if (!e.repeat) togglePauseRef.current?.();
        return;
      }
      if (pausedRef.current || e.repeat) return;
      keys.add(e.code);

      // Penalty shootout shortcut
      if (screenRef.current === "penalties" && penRef.current) {
        if (e.code === "Space" || e.code === "Enter" || e.code === "KeyK" || e.code === "KeyG") {
          penaltyAction(penRef.current);
        }
        recompute();
        return;
      }

      const g = gameRef.current;
      const twoP = !!(g?.twoPlayer && !netRef.current && screenRef.current === "match");
      const i1 = input1Ref.current;
      const i2 = input2Ref.current;

      // Live tactics & camera hotkeys
      if (screenRef.current === "match" && g) {
        if (e.code === "Digit1") setTeamMentality(g, 0, "defensive");
        else if (e.code === "Digit2") setTeamMentality(g, 0, "balanced");
        else if (e.code === "Digit3") setTeamMentality(g, 0, "attacking");
        else if (e.code === "KeyV" && netRef.current?.role !== "guest") toggleCameraMode(g);
        else if (e.code === "KeyR" && g.replay && netRef.current?.role !== "guest") toggleReplayPause(g);
      }

      if (twoP) {
        switch (e.code) {
          case "KeyF":
          case "Space":
            i1.passQueued = true;
            i1.skipQueued = true;
            break;
          case "KeyG":
            i1.shootHeld = true;
            break;
          case "KeyH":
            i1.throughQueued = true;
            break;
          case "KeyE":
            i1.tackleQueued = true;
            break;
          case "KeyQ":
            i1.switchQueued = true;
            break;
          case "KeyJ":
            i2.passQueued = true;
            i2.skipQueued = true;
            break;
          case "KeyK":
            i2.shootHeld = true;
            break;
          case "KeyL":
            i2.throughQueued = true;
            break;
          case "KeyU":
            i2.tackleQueued = true;
            break;
          case "KeyO":
            i2.switchQueued = true;
            break;
        }
      } else {
        switch (e.code) {
          case "Space":
          case "KeyJ":
            i1.passQueued = true;
            i1.skipQueued = true;
            break;
          case "KeyK":
          case "KeyX":
            if (!i1.shootHeld) i1.shootReleaseQueued = false;
            i1.shootHeld = true;
            break;
          case "KeyL":
          case "KeyC":
            i1.throughQueued = true;
            break;
          case "KeyQ":
            i1.switchQueued = true;
            break;
          case "KeyE":
          case "KeyF":
            i1.tackleQueued = true;
            break;
          case "KeyZ":
            i1.skillQueued = true;
            break;
        }
      }
      recompute();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!keys.delete(e.code)) return;
      const twoP = !!(gameRef.current?.twoPlayer && !netRef.current && screenRef.current === "match");
      if (twoP) {
        if (e.code === "KeyG") {
          input1Ref.current.shootHeld = false;
          input1Ref.current.shootReleaseQueued = true;
        }
        if (e.code === "KeyK") {
          input2Ref.current.shootHeld = false;
          input2Ref.current.shootReleaseQueued = true;
        }
      } else if ((e.code === "KeyK" || e.code === "KeyX") && !keys.has("KeyK") && !keys.has("KeyX")) {
        if (input1Ref.current.shootHeld) input1Ref.current.shootReleaseQueued = true;
        input1Ref.current.shootHeld = false;
      }
      recompute();
    };

    const onBlur = () => {
      resetInputs();
      // Online matches must never auto-pause on blur (the sim streams to a friend).
      if (screenRef.current === "match" && !netRef.current) setPausedBoth(true);
    };

    const onVisibility = () => { if (document.hidden) onBlur(); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [composeMove, renderFailed, resetInputs, setPausedBoth]);

  // Drain synthesized audio events
  const drainEvents = useCallback((events: GameEvent[], g?: Game | null) => {
    const sfx = audioRef.current;
    if (sfx) {
      for (const e of events) {
        switch (e.type) {
          case "kick":
            sfx.kick(e.power ?? 0.6);
            break;
          case "pass":
            sfx.pass(e.power ?? 0.5);
            break;
          case "shoot":
            sfx.shoot(e.power ?? 0.8);
            break;
          case "perfectShoot":
            sfx.perfectShoot();
            break;
          case "whistle":
            sfx.whistle(e.dur ?? 0.24);
            break;
          case "whistleFoul":
            sfx.whistleFoul();
            break;
          case "whistleHalf":
            sfx.whistleHalf();
            break;
          case "whistleFull":
            sfx.whistleFull();
            break;
          case "goal":
            sfx.goal();
            break;
          case "post":
            sfx.post();
            break;
          case "save":
            sfx.save();
            break;
          case "tackle":
            sfx.tackle();
            break;
          case "win":
            sfx.kick(0.8);
            break;
          case "click":
            sfx.uiClick();
            break;
          case "bounce":
            sfx.bounce(e.power ?? 0.4);
            break;
          case "gasp":
            sfx.groan(0.7);
            break;
          case "card":
            sfx.card();
            break;
          case "skill":
            sfx.skill();
            break;
          case "net":
            sfx.net();
            break;
        }
      }
    }
    // Spoken commentary: original lines matched to the event (live matches only)
    const voice = voiceRef.current;
    if (voice && g && !g.attract) {
      const ctx = commentaryContext(g);
      for (const e of events) {
        const pick = eventToCommentary(e, ctx);
        if (pick) voice.speak(pickLine(phraseMemRef.current, pick.cat, pick.vars, Math.random), PRIORITY[pick.cat]);
      }
    }
    events.length = 0;
  }, []);

  // Announce kickoff once per new match (identified by its game object)
  const announceKickoff = useCallback((g: Game) => {
    if (g.attract || g.half !== 1 || g.phase !== "kickoff" || kickoffAnnouncedRef.current === g) return;
    kickoffAnnouncedRef.current = g;
    const vars = { home: g.teams[0].name, away: g.teams[1].name };
    voiceRef.current?.speak(pickLine(phraseMemRef.current, "kickoff", vars, Math.random), PRIORITY.kickoff);
  }, []);

  // Main RAF loop (drives either Match/Attract OR Penalty Shootout)
  useEffect(() => {
    if (renderFailed) return;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setRenderFailed(true);
      return;
    }

    if (!gameRef.current) gameRef.current = createAttractGame();

    let w = 0;
    let h = 0;
    let dpr = 1;
    let invalidated = true;
    let activeQuality = graphicsRef.current;
    const resize = () => {
      w = stage.clientWidth;
      h = stage.clientHeight;
      if (!w || !h) return;
      activeQuality = graphicsRef.current;
      const economy = activeQuality === "economy";
      dpr = Math.min(window.devicePixelRatio || 1, economy ? 1 : 1.5, Math.sqrt((economy ? 1_000_000 : 2_000_000) / (w * h)));
      const pixelWidth = Math.max(1, Math.floor(w * dpr));
      const pixelHeight = Math.max(1, Math.floor(h * dpr));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      invalidated = true;
    };
    resize();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    ro?.observe(stage);
    window.addEventListener("resize", resize);

    const STEP = 1 / 60;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let crowdAcc = 1;

    let lastDraw = -Infinity;
    let lastDrawnGame: Game | null = null;
    let lastDrawnMode = "";
    let lastDrawnCamera = "";
    let lastDrawnSnapshot = -1;
    const drawFrame = (now: number) => {
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.1) dt = 0.1;

      if (activeQuality !== graphicsRef.current) resize();
      if (!w || !h) return;

      if (screenRef.current === "penalties" && penRef.current) {
        const ps = penRef.current;
        stepPenalty(ps, input1Ref.current.mx, input1Ref.current.my, dt);
        drainEvents(ps.events);
        renderPenalty(ctx, ps, w, h, dpr);
        if (ps.uiVersion !== lastPenUiRef.current) {
          lastPenUiRef.current = ps.uiVersion;
          setPenHud(buildPenaltyHud(ps));
        }
        return;
      }

      const g = gameRef.current;
      if (!g) return;

      const np = netRef.current;
      const isNetMatch = np != null && screenRef.current === "match";
      announceKickoff(g);

      if (isNetMatch && np!.role === "host") {
        // ---- ONLINE HOST: authoritative sim, streams snapshots at 20 Hz ----
        if (!pausedRef.current) {
          acc += dt;
          let n = 0;
          while (acc >= STEP && n < 5) {
            stepGame(g, input1Ref.current, STEP, netPeerInputRef.current);
            acc -= STEP;
            n++;
          }
          if (n === 5) acc = 0;
          if (g.events.length) {
            const evs = g.events.splice(0);
            evOutboxRef.current = evOutboxRef.current.concat(evs).slice(-48);
            drainEvents(evs, g);
          }
          crowdAcc += dt;
          if (crowdAcc >= 0.22) {
            crowdAcc = 0;
            audioRef.current?.crowdIntensity(clamp(g.crowdExcite, 0, 1));
          }
        }
        snapAccRef.current += dt;
        if (snapAccRef.current >= 1 / 20) {
          snapAccRef.current %= 1 / 20;
          if (np!.send({ t: "snap", q: ++netOutSeqRef.current, s: buildSnapshot(g, evOutboxRef.current) })) {
            netSentCountRef.current++;
            evOutboxRef.current = [];
          }
        }
      } else if (isNetMatch && !pausedRef.current) {
        // ---- ONLINE GUEST: renders streamed snapshots, uploads inputs ----
        guestSendAccRef.current += dt;
        if (guestSendAccRef.current >= 0.04) {
          guestSendAccRef.current = 0;
          const sentHeld = np!.send({ t: "in", q: ++netOutSeqRef.current, d: packInput(input1Ref.current) });
          const i = input1Ref.current;
          const edgeMap: [boolean, EdgeKey, () => void][] = [
            [i.passQueued, "pass", () => (i.passQueued = false)],
            [i.throughQueued, "thru", () => (i.throughQueued = false)],
            [i.switchQueued, "sw", () => (i.switchQueued = false)],
            [i.tackleQueued, "tack", () => (i.tackleQueued = false)],
            [i.skillQueued, "skill", () => (i.skillQueued = false)],
            [i.shootReleaseQueued, "rel", () => (i.shootReleaseQueued = false)],
            [i.skipQueued, "skip", () => (i.skipQueued = false)],
          ];
          for (const [flag, key, clear] of edgeMap) {
            if (sentHeld && flag && np!.send({ t: "e", k: key })) clear();
          }
        }
        crowdAcc += dt;
        if (crowdAcc >= 0.22) {
          crowdAcc = 0;
          audioRef.current?.crowdIntensity(clamp(g.crowdExcite, 0, 1));
        }
      } else if (!pausedRef.current) {
        acc += dt;
        let n = 0;
        while (acc >= STEP && n < 5) {
          stepGame(g, input1Ref.current, STEP, input2Ref.current);
          acc -= STEP;
          n++;
        }
        if (n === 5) acc = 0;
        if (!g.attract) drainEvents(g.events, g);
        else g.events.length = 0;

        crowdAcc += dt;
        if (crowdAcc >= 0.22 && !g.attract) {
          crowdAcc = 0;
          audioRef.current?.crowdIntensity(clamp(g.crowdExcite, 0, 1));
        }

        if (g.attract && g.phase === "fulltime" && g.phaseTime > 4) {
          gameRef.current = createAttractGame();
          lastUiRef.current = -1;
        }
      }

      // Save local single-player results once per match. Peer matches are not
      // trusted for account stats; there is no authoritative online service.
      if (onProgress && screenRef.current === "match" && !g.attract && !g.twoPlayer && !np &&
          g.phase === "fulltime" && !cloudRecordedRef.current.has(g)) {
        cloudRecordedRef.current.add(g);
        onProgress({ id: crypto.randomUUID(), kind: "match", scored: g.stats.goals[0], conceded: g.stats.goals[1] });
      }

      // Clubhouse: record a friend-match result once at full-time
      if (
        screenRef.current === "match" &&
        clubMatchRef.current &&
        !clubRecordedRef.current &&
        g.phase === "fulltime" &&
        prevPhaseRef.current !== "fulltime"
      ) {
        clubRecordedRef.current = true;
        const { p1, p2 } = clubMatchRef.current;
        const res = recordResult(loadProfiles(storageScope), p1.id, p2.id, g.stats.goals[0], g.stats.goals[1], "local", storageScope);
        const youId = p1.id;
        setYou(res.profiles.find((p) => p.id === youId) ?? null);
        setFriends(res.profiles.filter((p) => p.id !== youId));
        setRecords(res.records);
        setClubSavedFlash(true);
      }
      prevPhaseRef.current = g.phase;

      const active = gameRef.current!;
      const menu = screenRef.current !== "match";
      const drawMode = menu ? "menu" : pausedRef.current ? "paused" : "match";
      if (invalidated || active !== lastDrawnGame || drawMode !== lastDrawnMode ||
          active.cameraMode !== lastDrawnCamera || lastDrawnSnapshot !== netSnapCountRef.current ||
          drawMode === "match" || (menu && now - lastDraw >= 1000 / 15)) {
        renderScene(ctx, active, w, h, dpr, {
          radar: !isTouchRef.current && !menu,
          economy: activeQuality === "economy",
          calm: prefsRef.current.reducedMotion || !prefsRef.current.screenShake,
        });
        invalidated = false;
        lastDraw = now;
        lastDrawnGame = active;
        lastDrawnMode = drawMode;
        lastDrawnCamera = active.cameraMode;
        lastDrawnSnapshot = netSnapCountRef.current;
      }

      if (active.uiVersion !== lastUiRef.current) {
        lastUiRef.current = active.uiVersion;
        setHud(buildHud(active));
      }
    };
    const onRenderFailure = () => {
      cancelAnimationFrame(raf);
      setRenderFailed(true);
    };
    const frame = (now: number) => {
      try {
        drawFrame(now);
        raf = requestAnimationFrame(frame);
      } catch (error) {
        console.error("Goal Rush 26 frame failed", error);
        onRenderFailure();
      }
    };
    canvas.addEventListener("contextlost", onRenderFailure);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      canvas.removeEventListener("contextlost", onRenderFailure);
      window.removeEventListener("resize", resize);
    };
  }, [drainEvents, onProgress, renderFailed, storageScope]);

  // ---------- screen transitions ----------

  const launchMatch = useCallback(
    (homeIdx: number, awayIdx: number, twoP: boolean, introLabel?: string) => {
      audioRef.current?.unlock();
      audioRef.current?.setEnabled(config.sound);
      audioRef.current?.setRain(WEATHER_PRESETS[config.weather].rain);
      audioRef.current?.uiClick();
      const g = createGame({
        home: homeIdx,
        away: awayIdx,
        difficulty: config.difficulty,
        minutes: config.minutes,
        weather: config.weather,
        formation: config.formation,
        cameraMode: config.camera,
        attract: false,
        twoPlayer: twoP,
        humanTeam: 0,
      });
      gameRef.current = g;
      input1Ref.current = createInput();
      input2Ref.current = createInput();
      joyRef.current = { active: false, x: 0, y: 0 };
      lastUiRef.current = -1;
      setPausedBoth(false);
      setHud(buildHud(g));
      setScreen("match");
      screenRef.current = "match";
      showMatchIntro(introLabel ?? (twoP ? "LOCAL DERBY" : "QUICK MATCH"));
    },
    [config, setPausedBoth, showMatchIntro],
  );

  const restartLocalMatch = (twoPlayer: boolean) => {
    clubRecordedRef.current = false;
    prevPhaseRef.current = "";
    setClubSavedFlash(false);
    launchMatch(config.home, config.away, twoPlayer);
  };

  const launchPenalties = useCallback(
    (homeIdx: number, awayIdx: number, isTiebreaker: boolean, twoP = false) => {
      audioRef.current?.unlock();
      audioRef.current?.setEnabled(config.sound);
      audioRef.current?.setRain(false);
      audioRef.current?.crowdIntensity(0.65);
      const ps = createPenalty({
        home: homeIdx,
        away: awayIdx,
        difficulty: config.difficulty,
        twoPlayer: twoP,
        isTiebreaker,
      });
      penRef.current = ps;
      lastPenUiRef.current = -1;
      setPenHud(buildPenaltyHud(ps));
      setPausedBoth(false);
      setScreen("penalties");
      screenRef.current = "penalties";
    },
    [config.difficulty, config.sound, setPausedBoth],
  );

  // ---------- online friend match wiring ----------

  const netMatchCfg = useCallback(
    (): NetMatchConfig => ({
      home: config.home,
      away: config.away,
      difficulty: config.difficulty,
      minutes: config.minutes,
      weather: config.weather,
      formation: config.formation,
    }),
    [config],
  );

  const attachNetHandlers = useCallback(
    (session: NetSession, isHost: boolean) => {
      session.onMsg = (m) => {
        if (netRef.current !== session || screenRef.current !== "match") return;
        if (isHost) {
          if (m.t === "in") {
            if (pausedRef.current) return;
            if (!acceptSequence(netInSeqRef.current, m.q)) return;
            if (applyHeldInput(netPeerInputRef.current, m.d)) netInSeqRef.current = m.q;
          } else if (m.t === "e") {
            if (!pausedRef.current && isEdgeKey(m.k)) applyEdge(netPeerInputRef.current, m.k);
          } else if (m.t === "ping" && typeof m.ts === "number") {
            session.send({ t: "pong", ts: m.ts });
          } else if (m.t === "bye") {
            setNetNotice(`${session.peerName} left the match.`);
            quitToMenuRef.current?.();
          }
        } else {
          if (m.t === "snap") {
            if (!acceptSequence(netSnapSeqRef.current, m.q)) return;
            const g = gameRef.current;
            if (!g) return;
            if (!applySnapshot(g, m.s, guestReplayHistoryRef.current)) return;
            netSnapSeqRef.current = m.q;
            netSnapCountRef.current++;
            applyGuestFx(g, m.s.ev);
            drainEvents(m.s.ev, g);
          } else if (m.t === "start") {
            const cfg = sanitizeNetConfig(m.cfg);
            if (cfg) launchNetGuestGameRef.current?.(cfg, session);
          } else if (m.t === "pause" && typeof m.v === "boolean") {
            setPausedBoth(m.v);
          } else if (m.t === "pong" && typeof m.ts === "number") {
            setNetPing(Math.max(1, Date.now() - m.ts));
          } else if (m.t === "bye") {
            setNetNotice(`${session.peerName} left the match.`);
            quitToMenuRef.current?.();
          }
        }
      };
      session.onClose = () => {
        if (netRef.current === session && screenRef.current === "match") {
          setNetNotice(session.errorReason || "Connection lost. Returning to the menu.");
          quitToMenuRef.current?.();
        }
      };
    },
    [drainEvents, setPausedBoth],
  );
  const attachNetHandlersRef = useRef(attachNetHandlers);
  attachNetHandlersRef.current = attachNetHandlers;

  const launchNetGuestGame = useCallback(
    (cfg: NetMatchConfig, session: NetSession) => {
      audioRef.current?.setEnabled(config.sound);
      audioRef.current?.setRain(WEATHER_PRESETS[cfg.weather].rain);
      const g = createGame({
        home: cfg.home,
        away: cfg.away,
        difficulty: cfg.difficulty,
        minutes: cfg.minutes,
        weather: cfg.weather,
        formation: cfg.formation,
        cameraMode: "broadcast",
        attract: false,
        twoPlayer: true,
        humanTeam: 0,
      });
      gameRef.current = g;
      netRef.current = session;
      netPeerInputRef.current = createInput();
      input1Ref.current = createInput();
      joyRef.current = { active: false, x: 0, y: 0 };
      lastUiRef.current = -1;
      netOutSeqRef.current = 0;
      netSnapSeqRef.current = 0;
      guestReplayHistoryRef.current = [];
      setPausedBoth(false);
      setNetInfo({ isHost: false, peerName: session.peerName });
      setHud(buildHud(g));
      setScreen("match");
      screenRef.current = "match";
      attachNetHandlersRef.current?.(session, false);
      showMatchIntro(`ONLINE VS ${session.peerName.toUpperCase()}`);
    },
    [config.sound, setPausedBoth, showMatchIntro],
  );
  const launchNetGuestGameRef = useRef(launchNetGuestGame);
  launchNetGuestGameRef.current = launchNetGuestGame;

  const handleNetConnected = useCallback(
    (session: NetSession, isHost: boolean, cfg: NetMatchConfig, peerName: string) => {
      audioRef.current?.unlock();
      audioRef.current?.setEnabled(config.sound);
      audioRef.current?.setRain(WEATHER_PRESETS[cfg.weather].rain);
      audioRef.current?.uiClick();
        setNetInfo({ isHost, peerName });
      setNetPing(null);
      attachNetHandlersRef.current?.(session, isHost);
      if (isHost) {
        // Host starts the match immediately with current quick-match settings.
        const g = createGame({
          home: cfg.home,
          away: cfg.away,
          difficulty: cfg.difficulty,
          minutes: cfg.minutes,
          weather: cfg.weather,
          formation: cfg.formation,
          cameraMode: "broadcast",
          attract: false,
          twoPlayer: true,
          humanTeam: 0,
        });
        gameRef.current = g;
        netRef.current = session;
        netPeerInputRef.current = createInput();
        input1Ref.current = createInput();
        input2Ref.current = createInput();
        joyRef.current = { active: false, x: 0, y: 0 };
        lastUiRef.current = -1;
        evOutboxRef.current = [];
        snapAccRef.current = 0;
        netOutSeqRef.current = 0;
        netInSeqRef.current = 0;
        guestReplayHistoryRef.current = [];
        setPausedBoth(false);
        setHud(buildHud(g));
        setScreen("match");
        screenRef.current = "match";
        showMatchIntro(`ONLINE VS ${peerName.toUpperCase()}`);
      } else {
        // Guest: this callback fires when the host's "start" message arrives.
        launchNetGuestGameRef.current?.(cfg, session);
      }
    },
    [config.sound, setPausedBoth, showMatchIntro],
  );

  const netCleanup = useCallback(() => {
    if (netRef.current) {
      netRef.current.onMsg = netRef.current.onClose = () => {};
      netRef.current.close();
      netRef.current = null;
    }
    netPeerInputRef.current = createInput();
    netOutSeqRef.current = 0;
    netInSeqRef.current = 0;
    netSnapSeqRef.current = 0;
    guestReplayHistoryRef.current = [];
    setNetInfo(null);
    setNetPing(null);
  }, []);

  useEffect(() => {
    const sound = audioRef.current;
    return () => {
      sound?.dispose();
      if (introTimerRef.current !== null) window.clearTimeout(introTimerRef.current);
      const net = netRef.current;
      if (net) {
        net.onMsg = net.onClose = () => {};
        net.close();
        netRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!renderFailed) return;
    resetInputs();
    audioRef.current?.dispose();
    voiceRef.current?.stop();
    if (introTimerRef.current !== null) window.clearTimeout(introTimerRef.current);
    netCleanup();
  }, [netCleanup, renderFailed, resetInputs]);

  const netRematch = useCallback(() => {
    const s = netRef.current;
    if (!s || s.role !== "host") return;
    const cfg = netMatchCfg();
    if (!s.send({ t: "start", cfg })) return;
    const g = createGame({
      home: cfg.home,
      away: cfg.away,
      difficulty: cfg.difficulty,
      minutes: cfg.minutes,
      weather: cfg.weather,
      formation: cfg.formation,
      cameraMode: "broadcast",
      attract: false,
      twoPlayer: true,
      humanTeam: 0,
    });
    gameRef.current = g;
    netPeerInputRef.current = createInput();
    input1Ref.current = createInput();
    input2Ref.current = createInput();
    lastUiRef.current = -1;
    evOutboxRef.current = [];
    snapAccRef.current = 0;
    netOutSeqRef.current = 0;
    netInSeqRef.current = 0;
    guestReplayHistoryRef.current = [];
    setPausedBoth(false);
    setHud(buildHud(g));
  }, [netMatchCfg, setPausedBoth]);

  // ---------- Clubhouse handlers ----------

  const persistProfiles = useCallback((youP: FriendProfile | null, friendsP: FriendProfile[]) => {
    const all = youP ? [youP, ...friendsP] : friendsP;
    saveProfiles(all, storageScope);
    try {
      if (youP) localStorage.setItem(localSaveKey(YOU_ID_KEY, storageScope), youP.id);
    } catch {
      /* ignore */
    }
  }, [storageScope]);

  const handleCreateYou = useCallback(
    (p: FriendProfile) => {
      setYou(p);
      persistProfiles(p, friends);
      audioRef.current?.uiClick();
    },
    [friends, persistProfiles],
  );

  const handleAddFriend = useCallback(
    (p: FriendProfile) => {
      const next = [...friends, p];
      setFriends(next);
      persistProfiles(you, next);
      audioRef.current?.uiClick();
    },
    [friends, you, persistProfiles],
  );

  const handleDeleteFriend = useCallback(
    (id: string) => {
      const next = friends.filter((f) => f.id !== id);
      setFriends(next);
      persistProfiles(you, next);
      audioRef.current?.uiClick();
    },
    [friends, you, persistProfiles],
  );

  const clubMatchRef = useRef<{ p1: FriendProfile; p2: FriendProfile } | null>(null);
  const clubRecordedRef = useRef(false);
  const [clubSavedFlash, setClubSavedFlash] = useState(false);

  const handlePlayLocalFriend = useCallback(
    (friendId: string) => {
      const f = friends.find((x) => x.id === friendId);
      if (!f) return;
      const p1 =
        you ?? createProfile("PLAYER 1", "#fde047", "star");
      if (!you) {
        setYou(p1);
        persistProfiles(p1, friends);
      }
      clubMatchRef.current = { p1, p2: f };
      clubRecordedRef.current = false;
      setClubSavedFlash(false);
      launchMatch(config.home, config.away, true, `${p1.name.toUpperCase()} VS ${f.name.toUpperCase()}`);
    },
    [friends, you, persistProfiles, launchMatch, config.home, config.away],
  );

  const handleMenuStart = useCallback(() => {
    audioRef.current?.unlock();
    clubMatchRef.current = null;
    clubRecordedRef.current = false;
    if (config.mode === "cup") {
      audioRef.current?.uiClick();
      const t = createTournament(config.home);
      cupAwardId.current = onProgress ? crypto.randomUUID() : null;
      setCup(t);
      setActiveCupMatch(null);
      setPendingTieScore(null);
      setScreen("cup");
      screenRef.current = "cup";
    } else if (config.mode === "penalties") {
      setActiveCupMatch(null);
      setPendingTieScore(null);
      launchPenalties(config.home, config.away, false, false);
    } else if (config.mode === "online") {
      audioRef.current?.uiClick();
      setScreen("netplay");
      screenRef.current = "netplay";
    } else {
      setActiveCupMatch(null);
      setPendingTieScore(null);
      launchMatch(config.home, config.away, config.mode === "2p");
    }
  }, [config, launchMatch, launchPenalties, onProgress]);

  const handlePlayCupMatch = useCallback(() => {
    if (!cup) return;
    const m = getNextPlayerMatch(cup);
    if (!m) return;
    setActiveCupMatch(m);
    setPendingTieScore(null);
    // Always place the player as team 0 (home side attacking right) for intuitive controls
    const opp = m.homeIdx === cup.playerTeamIdx ? m.awayIdx : m.homeIdx;
    const roundLabel = m.id.startsWith("qf") ? "CUP QUARTER-FINAL" : m.id.startsWith("sf") ? "CUP SEMI-FINAL" : "CUP GRAND FINAL";
    launchMatch(cup.playerTeamIdx, opp, false, roundLabel);
  }, [cup, launchMatch]);

  const finishCupMatch = useCallback(
    (playerGoals: number, oppGoals: number, playerWon: boolean, penPlayer?: number, penOpp?: number) => {
      if (!cup || !activeCupMatch) return;
      const isPlayerHome = activeCupMatch.homeIdx === cup.playerTeamIdx;
      const sh = isPlayerHome ? playerGoals : oppGoals;
      const sa = isPlayerHome ? oppGoals : playerGoals;
      const ph = penPlayer != null ? (isPlayerHome ? penPlayer : penOpp) : undefined;
      const pa = penPlayer != null ? (isPlayerHome ? penOpp : penPlayer) : undefined;
      const winnerIdx = playerWon
        ? cup.playerTeamIdx
        : isPlayerHome
          ? activeCupMatch.awayIdx
          : activeCupMatch.homeIdx;
      const updated = advanceTournament(cup, activeCupMatch.id, sh, sa, winnerIdx, ph, pa);
      if (updated.championIdx === cup.playerTeamIdx && onProgress && cupAwardId.current) {
        onProgress({ id: cupAwardId.current, kind: "trophy", scored: 0, conceded: 0 });
      } else if (updated.championIdx === cup.playerTeamIdx && !onProgress) {
        setCupsWon((prev) => {
          const next = prev + 1;
          try {
            localStorage.setItem(localSaveKey(CUP_STORAGE_KEY, storageScope), String(next));
          } catch {
            /* ignore */
          }
          return next;
        });
      }
      setCup(updated);
      setActiveCupMatch(null);
      setPendingTieScore(null);
      gameRef.current = createAttractGame();
      audioRef.current?.setRain(false);
      setScreen("cup");
      screenRef.current = "cup";
    },
    [cup, activeCupMatch, onProgress, storageScope],
  );

  const quitToMenu = useCallback(() => {
    audioRef.current?.uiClick();
    audioRef.current?.setRain(false);
    audioRef.current?.silenceCrowd();
    voiceRef.current?.stop();
    if (netRef.current) {
      try {
        netRef.current.send({ t: "bye" });
      } catch {
        /* ignore */
      }
    }
    netCleanup();
    setPausedBoth(false);
    setActiveCupMatch(null);
    setPendingTieScore(null);
    penRef.current = null;
    const g = createAttractGame();
    gameRef.current = g;
    lastUiRef.current = -1;
    setHud(buildHud(g));
    setScreen("menu");
    screenRef.current = "menu";
  }, [setPausedBoth, netCleanup]);
  const quitToMenuRef = useRef(quitToMenu);
  quitToMenuRef.current = quitToMenu;

  const toggleSound = useCallback(() => {
    audioRef.current?.unlock();
    setConfig((c) => {
      const next = { ...c, sound: !c.sound };
      audioRef.current?.setEnabled(next.sound);
      return next;
    });
  }, []);

  const handleJoystick = useCallback(
    (x: number, y: number, active: boolean) => {
      joyRef.current = { x, y, active };
      composeMove();
    },
    [composeMove],
  );

  // Guest ping probe while a netplay match is live
  useEffect(() => {
    if (!netInfo || netInfo.isHost) return;
    const iv = setInterval(() => {
      netRef.current?.send({ t: "ping", ts: Date.now() });
    }, 2000);
    return () => clearInterval(iv);
  }, [netInfo]);

  useEffect(() => {
    if (!netNotice) return;
    const t = window.setTimeout(() => setNetNotice(null), 8000);
    return () => window.clearTimeout(t);
  }, [netNotice]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (screen === "penalties" && penRef.current && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const { gx, gy } = screenToGoal(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      penaltyPointerSelect(penRef.current, gx, gy);
    }
  };

  const inMatch = screen === "match";
  const phase = hud?.phase ?? "kickoff";
  const showPauseOverlay = inMatch && paused && phase !== "halftime" && phase !== "fulltime";
  const showHalfTime = inMatch && phase === "halftime";
  const showFullTime = inMatch && phase === "fulltime";

  const possessionPct = (team: 0 | 1) => {
    const s = hud?.stats.possessionMs ?? [0, 0];
    const total = s[0] + s[1];
    if (total < 400) return 50;
    return Math.round((s[team] / total) * 100);
  };

  const passAcc = (team: 0 | 1) => {
    const att = hud?.stats.passes[team] ?? 0;
    const ok = hud?.stats.passesCompleted[team] ?? 0;
    if (att === 0) return 0;
    return Math.round((ok / att) * 100);
  };

  const resultMeta = () => {
    const hs = hud?.scoreHome ?? 0;
    const as = hud?.scoreAway ?? 0;
    if (hud?.twoPlayer) {
      if (hs > as) return { text: "P1 WINS!", color: "#fde047", sub: `${hud.home.name} take the win` };
      if (hs < as) return { text: "P2 WINS!", color: "#22d3ee", sub: `${hud.away.name} take the win` };
      return { text: "DRAW", color: "#e2e8f0", sub: "Settle it on penalties?" };
    }
    if (hs > as) return { text: "VICTORY!", color: "#fde047", sub: "Clinical performance on the pitch" };
    if (hs < as) return { text: "DEFEAT", color: "#93c5fd", sub: "Regroup and go again" };
    return { text: "DRAW", color: "#e2e8f0", sub: activeCupMatch ? "Knockout tie — penalties await!" : "Honours even" };
  };

  const localHasBall = netInfo && !netInfo.isHost ? hud?.p2HasBall : hud?.p1HasBall;
  const isDraw = hud != null && hud.scoreHome === hud.scoreAway;

  return (
    <div ref={stageRef} className="game-stage select-none">
      <canvas ref={canvasRef} onPointerDown={handleCanvasPointerDown} className="game-canvas" aria-label="Football pitch" />
      {netNotice && (
        <div
          role="status"
          className="absolute left-1/2 top-4 z-[85] flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-300/40 bg-slate-950/95 px-4 py-2.5 text-xs font-bold text-amber-100 shadow-2xl backdrop-blur-md"
        >
          <span>{netNotice}</span>
          <button
            type="button"
            onClick={() => setNetNotice(null)}
            className="rounded-lg border border-white/20 px-2 py-1 text-[10px] font-black tracking-wider text-white hover:bg-white/10"
          >
            CLOSE
          </button>
        </div>
      )}
      {renderFailed && (
        <div role="alert" className="absolute inset-0 z-[90] grid place-content-center gap-4 bg-[#04130b] p-4 text-center">
          <p>The browser could not draw the pitch. Reload to try again.</p>
          <button className="rounded-lg bg-emerald-400 p-3 font-bold text-black" onClick={() => window.location.reload()}>Reload game</button>
        </div>
      )}

      {/* ======================= MENU ======================= */}
      {screen === "menu" && (
        <MenuScreen
          accountActions={accountActions}
          graphics={graphics}
          onChangeGraphics={changeGraphics}
          audioLevels={audioLevels}
          onAudioLevelChange={(key, value) => setAudioLevels((cur) => setLevel(cur, key, value))}
          onToggleSound={toggleSound}
          prefs={prefs}
          onChangePrefs={setPrefs}
          config={config}
          setConfig={setConfig}
          onStart={handleMenuStart}
          cupsWon={cloudTrophies ?? cupsWon}
          onOpenClubhouse={() => {
            audioRef.current?.uiClick();
            setScreen("clubhouse");
            screenRef.current = "clubhouse";
          }}
        />
      )}

      {/* ======================= CLUBHOUSE ======================= */}
      {screen === "clubhouse" && (
        <ClubhouseScreen
          you={you}
          friends={friends}
          records={records}
          onCreateYou={handleCreateYou}
          onAddFriend={handleAddFriend}
          onDeleteFriend={handleDeleteFriend}
          onPlayLocal={handlePlayLocalFriend}
          onBack={() => {
            audioRef.current?.uiClick();
            setScreen("menu");
            screenRef.current = "menu";
          }}
        />
      )}

      {/* ======================= ONLINE FRIEND MATCH ======================= */}
      {screen === "netplay" && (
        <NetplayScreen
          myName={you?.name ?? "PLAYER 1"}
          myColor={you?.color ?? "#fde047"}
          cfg={netMatchCfg()}
          onBack={() => {
            netCleanup();
            audioRef.current?.uiClick();
            setScreen("menu");
            screenRef.current = "menu";
          }}
          onConnected={handleNetConnected}
        />
      )}

      {/* ======================= CUP BRACKET ======================= */}
      {screen === "cup" && cup && (
        <TournamentBracket
          cup={cup}
          onPlayNext={handlePlayCupMatch}
          onExit={quitToMenu}
          onNewCup={() => setCup(createTournament(config.home))}
        />
      )}

      {/* ======================= MATCH HUD ======================= */}
      {inMatch && hud && (
        <>
          {/* Broadcast top bar (hidden during instant replay so letterbox is spotless!) */}
          {!hud.inReplay && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-2 p-2 sm:gap-3 sm:p-3 short:gap-1.5 short:p-1.5">
              <div className="pointer-events-auto flex items-center gap-1.5">
                {!(netInfo && !netInfo.isHost) && (
                  <button
                    type="button"
                    onClick={togglePause}
                    aria-label="Pause"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/65 text-white shadow-lg backdrop-blur-md transition hover:bg-slate-800/75 active:scale-95 short:h-8 short:w-8"
                  >
                    <PauseIcon />
                  </button>
                )}
                {netInfo && (
                  <span
                    className="flex h-10 items-center gap-1.5 rounded-xl border border-sky-300/25 bg-sky-400/10 px-2.5 text-[10px] font-black tracking-wider text-sky-300 backdrop-blur-md short:h-8"
                    title="Online friend match"
                  >
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                    {netInfo.isHost ? "HOST" : "LIVE"}
                    {netPing != null && <span className="text-white/60">{netPing}ms</span>}
                  </span>
                )}
                {!(netInfo && !netInfo.isHost) && (
                  <button
                    type="button"
                    onClick={() => gameRef.current && toggleCameraMode(gameRef.current)}
                    aria-label="Toggle camera"
                    title={`Camera: ${CAMERA_LABEL[hud.cameraMode]} (V)`}
                    className="hidden h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/65 px-2.5 text-[10px] font-black tracking-wider text-white/80 shadow-lg backdrop-blur-md transition hover:bg-slate-800/75 sm:flex short:h-8"
                  >
                    <CameraIcon />
                    <span>{CAMERA_LABEL[hud.cameraMode]}</span>
                  </button>
                )}
              </div>

              {/* Center Broadcast Scorebug */}
              <div className="flex flex-1 flex-col items-center">
                <div className="flex items-center overflow-hidden rounded-2xl border border-white/18 bg-slate-950/78 shadow-2xl backdrop-blur-md short:rounded-xl">
                  {/* Home team */}
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-3.5 short:px-2 short:py-0.5">
                    <span className="h-6 w-1 rounded-full short:h-4" style={{ background: hud.kits[0].primary }} />
                    <ClubCrest team={hud.home} size={22} className="hidden sm:block short:hidden" />
                    <span className="text-xs font-black tracking-wider text-white sm:text-sm short:text-[11px]">
                      {hud.home.short}
                    </span>
                    {hud.reds[0] > 0 && (
                      <span className="flex gap-0.5">
                        {Array.from({ length: hud.reds[0] }).map((_, i) => (
                          <span key={i} className="h-2.5 w-1.5 rounded-[1px] bg-red-500" />
                        ))}
                      </span>
                    )}
                  </div>

                  {/* Score */}
                  <div className="font-display flex items-center gap-2 bg-white/10 px-3 py-1 text-3xl leading-none text-white tabular sm:px-4 sm:text-4xl short:px-2.5 short:text-2xl">
                    <span key={`h${hud.scoreHome}`} className="anim-slide-left">{hud.scoreHome}</span>
                    <span className="text-white/30">–</span>
                    <span key={`a${hud.scoreAway}`} className="anim-slide-left">{hud.scoreAway}</span>
                  </div>

                  {/* Away team */}
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-3.5 short:px-2 short:py-0.5">
                    {hud.reds[1] > 0 && (
                      <span className="flex gap-0.5">
                        {Array.from({ length: hud.reds[1] }).map((_, i) => (
                          <span key={i} className="h-2.5 w-1.5 rounded-[1px] bg-red-500" />
                        ))}
                      </span>
                    )}
                    <span className="text-xs font-black tracking-wider text-white sm:text-sm short:text-[11px]">
                      {hud.away.short}
                    </span>
                    <ClubCrest team={hud.away} size={22} className="hidden sm:block short:hidden" />
                    <span className="h-6 w-1 rounded-full short:h-4" style={{ background: hud.kits[1].primary }} />
                  </div>

                  {/* 90-minute broadcast clock */}
                  <div className="border-l border-white/12 bg-emerald-950/60 px-2.5 py-1 text-center sm:px-3 short:px-2 short:py-0">
                    <div aria-label="Match clock" className="font-display flex items-baseline justify-center gap-1 text-xl leading-none text-emerald-300 tabular sm:text-2xl short:text-base">
                      <span>
                        {String(hud.clockMin).padStart(2, "0")}:{String(hud.clockSec).padStart(2, "0")}
                      </span>
                      {hud.stoppageMin > 0 && (hud.clockMin >= 42 || hud.inStoppage) && (
                        <span className="text-xs font-black text-yellow-300">+{hud.stoppageMin}</span>
                      )}
                    </div>
                    <div className="text-[7px] font-black tracking-[0.22em] text-white/50 sm:text-[8px]">
                      {hud.half === 1 ? "1ST HALF" : "2ND HALF"}
                    </div>
                  </div>
                </div>

                {/* Live commentary ticker */}
                {hud.commentary && !hud.toast && (
                  <div className="anim-overlay mt-1.5 hidden rounded-full border border-white/10 bg-slate-950/60 px-3.5 py-0.5 text-[11px] font-semibold text-white/80 backdrop-blur-sm sm:block short:hidden">
                    {hud.commentary}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleSound}
                aria-label="Toggle sound"
                className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/65 text-white shadow-lg backdrop-blur-md transition hover:bg-slate-800/75 active:scale-95 short:h-8 short:w-8"
              >
                <SoundIcon on={config.sound} />
              </button>
            </div>
          )}

          {/* Skip Replay button (bottom-right inside letterbox) */}
          {hud.inReplay && (
            <div className="absolute bottom-3 right-4 z-30 flex items-center gap-2">
              {(!netInfo || netInfo.isHost) && (
              <button
                type="button"
                onClick={() => gameRef.current && toggleReplayPause(gameRef.current)}
                className="rounded-full border border-yellow-300/40 bg-slate-950/80 px-4 py-1.5 text-[11px] font-black tracking-[0.2em] text-yellow-300 backdrop-blur-sm transition hover:bg-yellow-400/20"
              >
                {hud.replayPaused ? "PLAY · R" : "PAUSE · R"}
              </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const session = netRef.current;
                  if (session && session.role === "guest") session.send({ t: "e", k: "skip" });
                  else if (gameRef.current) skipReplay(gameRef.current);
                }}
                className="rounded-full border border-yellow-300/40 bg-slate-950/80 px-4 py-1.5 text-[11px] font-black tracking-[0.2em] text-yellow-300 backdrop-blur-sm transition hover:bg-yellow-400/20"
              >
                EXIT REPLAY · SPACE
              </button>
            </div>
          )}

          {/* Event Toast / Goal Banner */}
          {hud.toast && !hud.inReplay && (
            <div key={hud.toast.id} className="pointer-events-none absolute inset-x-0 top-[20%] z-20 flex justify-center px-4">
              {hud.toast.kind === "goal" ? (
                <div className="anim-toast-pop text-center">
                  <div
                    className="font-display text-[86px] leading-[0.86] sm:text-[148px] short:text-[74px]"
                    style={{
                      color: "#fde047",
                      WebkitTextStroke: "2px rgba(120,53,15,0.65)",
                      textShadow: "0 6px 0 #b45309, 0 16px 46px rgba(250,204,21,0.55)",
                    }}
                  >
                    {hud.toast.title}
                  </div>
                  <div className="mt-1.5 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/20 bg-slate-950/75 px-5 py-1.5 text-sm font-black tracking-[0.16em] text-white backdrop-blur-md sm:text-xl">
                    <span>{hud.toast.sub}</span>
                    {hud.toast.badge && (
                      <span className="rounded-full bg-yellow-400 px-2.5 py-0.5 text-[11px] font-black tracking-wider text-slate-950">
                        {hud.toast.badge}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="anim-toast-pop flex items-center gap-3 rounded-2xl border border-white/15 bg-slate-950/78 px-6 py-2.5 text-center shadow-2xl backdrop-blur-md sm:px-8">
                  {(hud.toast.kind === "yellow" || hud.toast.kind === "red") && (
                    <span
                      className={`h-8 w-5 rounded-sm border border-white/60 shadow ${
                        hud.toast.kind === "red" ? "bg-red-500" : "bg-yellow-400"
                      }`}
                    />
                  )}
                  <div>
                    <div
                      className={`font-display text-4xl leading-none tracking-[0.12em] sm:text-5xl short:text-3xl ${
                        hud.toast.kind === "red"
                          ? "text-red-400"
                          : hud.toast.kind === "yellow" || hud.toast.kind === "warn"
                            ? "text-amber-300"
                            : hud.toast.kind === "good"
                              ? "text-emerald-300"
                              : "text-white"
                      }`}
                    >
                      {hud.toast.title}
                    </div>
                    {hud.toast.sub && (
                      <div className="mt-0.5 text-[11px] font-bold tracking-wider text-white/70">{hud.toast.sub}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom-left active player nameplate + live mentality switcher (desktop) */}
          {!isTouch && !hud.inReplay && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden flex-col gap-1.5 sm:flex">
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 backdrop-blur-md">
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-300" />
                <span className="font-display text-xl leading-none text-white">
                  #{hud.p1Num} {hud.p1Name.toUpperCase()}
                </span>
                <div className="ml-1 h-1.5 w-16 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.round(hud.p1Stamina * 100)}%`,
                      background: hud.p1Stamina > 0.35 ? "#4ade80" : "#f87171",
                    }}
                  />
                </div>
              </div>
              {hud.twoPlayer ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 backdrop-blur-md">
                  <span className="h-2.5 w-2.5 rounded-full bg-cyan-300" />
                  <span className="font-display text-xl leading-none text-white">
                    #{hud.p2Num} {hud.p2Name.toUpperCase()}
                  </span>
                </div>
              ) : (
                <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/12 bg-slate-950/65 p-1 backdrop-blur-md">
                  {(["defensive", "balanced", "attacking"] as Mentality[]).map((m, idx) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => gameRef.current && setTeamMentality(gameRef.current, 0, m)}
                      className={`rounded-lg px-2 py-0.5 text-[9px] font-black tracking-wider transition ${
                        hud.mentality === m
                          ? m === "attacking"
                            ? "bg-rose-500 text-white"
                            : m === "defensive"
                              ? "bg-sky-500 text-white"
                              : "bg-emerald-500 text-white"
                          : "text-white/50 hover:text-white"
                      }`}
                    >
                      {idx + 1}·{m.slice(0, 3).toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Desktop compact control hints */}
          {!isTouch && !hud.inReplay && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-slate-950/55 px-3.5 py-1 text-[10.5px] font-semibold text-white/70 backdrop-blur-sm xl:flex">
              {hud.twoPlayer && !netInfo ? (
                <>
                  <span className="text-yellow-300 font-black">P1</span>
                  <span>WASD · F Pass · G Shoot · H Thru · E Tackle</span>
                  <span className="text-white/25">|</span>
                  <span className="text-cyan-300 font-black">P2</span>
                  <span>Arrows · J Pass · K Shoot · L Thru · U Tackle</span>
                </>
              ) : (
                <>
                  <span className="flex items-center gap-1"><span className="kbd">WASD</span> Move</span>
                  <span className="flex items-center gap-1"><span className="kbd">Shift</span> Sprint</span>
                  <span className="flex items-center gap-1"><span className="kbd">Space</span> Pass</span>
                  <span className="flex items-center gap-1"><span className="kbd">K</span> Shoot</span>
                  <span className="flex items-center gap-1"><span className="kbd">L</span> Thru/Cross</span>
                  <span className="flex items-center gap-1"><span className="kbd">E</span> {localHasBall ? "Skill" : "Tackle"}</span>
                  <span className="flex items-center gap-1"><span className="kbd">Q</span> Switch</span>
                </>
              )}
            </div>
          )}

          {/* Touch controls */}
          {isTouch && !paused && !hud.inReplay && (
            <>
              <div className="absolute bottom-[max(0.9rem,env(safe-area-inset-bottom))] left-3 z-20">
                <Joystick onVector={handleJoystick} />
              </div>
              <div className="absolute bottom-[max(0.9rem,env(safe-area-inset-bottom))] right-3 z-20 h-44 w-56">
                <TouchButton
                  label="SWITCH"
                  small
                  className="absolute bottom-[86px] right-[6px] h-[50px] w-[50px] bg-gradient-to-b from-amber-300 to-amber-500"
                  onDown={() => {
                    input1Ref.current.switchQueued = true;
                  }}
                />
                <TouchButton
                  label={localHasBall ? "SKILL" : "TACKLE"}
                  small
                  className={`absolute bottom-[66px] right-[128px] h-[54px] w-[54px] ${
                    localHasBall
                      ? "bg-gradient-to-b from-cyan-400 to-teal-600"
                      : "bg-gradient-to-b from-orange-400 to-orange-600"
                  }`}
                  onDown={() => {
                    input1Ref.current.tackleQueued = true;
                  }}
                />
                <TouchButton
                  label="THRU"
                  small
                  className="absolute bottom-[74px] right-[58px] h-[58px] w-[58px] bg-gradient-to-b from-violet-400 to-violet-600"
                  onDown={() => {
                    input1Ref.current.throughQueued = true;
                  }}
                />
                <TouchButton
                  label="PASS"
                  className="absolute bottom-0 right-[86px] h-[62px] w-[62px] bg-gradient-to-b from-sky-400 to-sky-600"
                  onDown={() => {
                    input1Ref.current.passQueued = true;
                  }}
                />
                <TouchButton
                  label="SHOOT"
                  className="absolute bottom-0 right-0 h-[78px] w-[78px] bg-gradient-to-b from-rose-400 to-rose-600 text-[15px]"
                  onDown={() => {
                    input1Ref.current.shootHeld = true;
                  }}
                  onUp={() => {
                    const input = input1Ref.current;
                    if (input.shootHeld) input.shootReleaseQueued = true;
                    input.shootHeld = false;
                  }}
                  onCancel={() => { input1Ref.current.shootHeld = false; }}
                />
              </div>
            </>
          )}

          {/* ======================= PAUSE ======================= */}
          {showPauseOverlay && netInfo && !netInfo.isHost && (
            <div className="anim-overlay absolute inset-0 z-40 flex items-center justify-center bg-slate-950/72 p-4 backdrop-blur-sm">
              <div className="anim-card-up w-full max-w-sm rounded-[26px] border border-sky-300/25 bg-gradient-to-b from-slate-900 to-slate-950 p-6 text-center shadow-2xl">
                <h2 className="font-display text-5xl leading-none text-sky-300">HOST PAUSED</h2>
                <p className="mt-2 text-xs font-bold text-white/60">
                  Waiting for <span className="text-white">{netInfo.peerName}</span> to resume the match…
                </p>
                <button
                  type="button"
                  onClick={quitToMenu}
                  className="mt-5 w-full rounded-2xl border border-rose-400/25 bg-rose-500/15 py-2.5 text-xs font-black tracking-[0.2em] text-rose-200 hover:bg-rose-500/25"
                >
                  LEAVE MATCH
                </button>
              </div>
            </div>
          )}
          {showPauseOverlay && !(netInfo && !netInfo.isHost) && (
            <div className="anim-overlay absolute inset-0 z-40 flex items-center justify-center bg-slate-950/72 p-4 backdrop-blur-sm">
              <div className="anim-card-up nice-scroll max-h-full w-full max-w-sm overflow-y-auto rounded-[26px] border border-white/15 bg-gradient-to-b from-slate-900 to-slate-950 p-6 text-center shadow-2xl">
                <h2 className="font-display text-7xl leading-none text-white">PAUSED</h2>
                <p className="mt-1 text-xs font-bold tracking-wider text-white/55">
                  {hud.home.name} {hud.scoreHome}–{hud.scoreAway} {hud.away.name}
                </p>
                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setMatchPaused(false)}
                    className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3 text-3xl tracking-[0.2em] text-white"
                  >
                    RESUME
                  </button>
                  {!activeCupMatch && !netInfo && (
                    <button
                      type="button"
                      onClick={() => restartLocalMatch(hud.twoPlayer)}
                      className="w-full rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.2em] text-white hover:bg-white/15"
                    >
                      RESTART MATCH
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => gameRef.current && toggleCameraMode(gameRef.current)}
                    className="w-full rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.2em] text-white hover:bg-white/15"
                  >
                    CAMERA: {CAMERA_LABEL[hud.cameraMode]}
                  </button>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPauseSub("settings")}
                      className="min-h-[44px] rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.2em] text-white hover:bg-white/15"
                    >
                      SETTINGS
                    </button>
                    <button
                      type="button"
                      onClick={() => setPauseSub("controls")}
                      className="min-h-[44px] rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.2em] text-white hover:bg-white/15"
                    >
                      CONTROLS
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={toggleSound}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.2em] text-white hover:bg-white/15"
                  >
                    <span>SOUND: {config.sound ? "ON" : "OFF"}</span>
                    <SoundIcon on={config.sound} />
                  </button>
                  <button
                    type="button"
                    onClick={quitToMenu}
                    className="w-full rounded-2xl border border-rose-400/25 bg-rose-500/15 py-2.5 text-xs font-black tracking-[0.2em] text-rose-200 hover:bg-rose-500/25"
                  >
                    QUIT TO MENU
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ======================= PAUSE SUB-PANELS (live settings) ======================= */}
          {showPauseOverlay && pauseSub === "settings" && (
            <SettingsPanel
              audioLevels={audioLevels}
              onAudioLevelChange={(key, value) => setAudioLevels((cur) => setLevel(cur, key, value))}
              sound={config.sound}
              onToggleSound={toggleSound}
              graphics={graphics}
              onChangeGraphics={changeGraphics}
              camera={hud.cameraMode}
              onChangeCamera={(c) => {
                // Camera applies immediately to the running match and to the next one
                const g = gameRef.current;
                if (g) {
                  g.cameraMode = c;
                  g.uiVersion++;
                }
                setConfig((prev) => ({ ...prev, camera: c }));
              }}
              prefs={prefs}
              onChangePrefs={setPrefs}
              inMatch
              onOpenControls={() => setPauseSub("controls")}
              onClose={() => setPauseSub(null)}
            />
          )}
          {showPauseOverlay && pauseSub === "controls" && (
            <ControlsPanel localVs={hud.twoPlayer} onClose={() => setPauseSub(null)} />
          )}

          {/* ======================= HALF TIME ======================= */}
          {showHalfTime && (
            <div className="anim-overlay absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md">
              <div className="anim-card-up w-full max-w-md rounded-[26px] border border-emerald-300/20 bg-gradient-to-b from-slate-900 to-slate-950 p-6 text-center shadow-2xl">
                <p className="text-[10px] font-black tracking-[0.4em] text-emerald-300/85">THE BREAK · 45&apos;</p>
                <h2 className="font-display mt-1 text-6xl leading-none text-white sm:text-7xl">HALF TIME</h2>
                <div className="mt-4 flex items-center justify-center gap-5">
                  <ClubCrest team={hud.home} size={46} />
                  <div className="font-display flex items-center gap-3 text-7xl leading-none text-white tabular">
                    <span>{hud.scoreHome}</span>
                    <span className="text-4xl text-white/30">–</span>
                    <span>{hud.scoreAway}</span>
                  </div>
                  <ClubCrest team={hud.away} size={46} />
                </div>
                <div className="mt-5 space-y-2.5 text-left">
                  <DualStat label="POSSESSION" left={possessionPct(0)} right={possessionPct(1)} leftText={`${possessionPct(0)}%`} rightText={`${possessionPct(1)}%`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="SHOTS (ON)" left={hud.stats.shots[0]} right={hud.stats.shots[1]} leftText={`${hud.stats.shots[0]} (${hud.stats.onTarget[0]})`} rightText={`${hud.stats.shots[1]} (${hud.stats.onTarget[1]})`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="SAVES" left={hud.stats.saves[0]} right={hud.stats.saves[1]} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="TACKLES" left={hud.stats.tackles[0]} right={hud.stats.tackles[1]} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                </div>
                {netInfo && !netInfo.isHost ? (
                  <div className="anim-soft-pulse mt-6 rounded-2xl border border-sky-300/25 bg-sky-400/10 py-3.5 text-xs font-black tracking-[0.2em] text-sky-300">
                    WAITING FOR {netInfo.peerName.toUpperCase()} TO START THE 2ND HALF…
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => gameRef.current && startSecondHalf(gameRef.current)}
                    className="btn-kickoff font-display mt-6 w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.18em] text-white"
                  >
                    START 2ND HALF
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ======================= FULL TIME ======================= */}
          {showFullTime && (
            <div className="anim-overlay absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-950/76 p-4 backdrop-blur-md nice-scroll">
              <div className="anim-card-up my-auto w-full max-w-lg rounded-[28px] border border-white/15 bg-gradient-to-b from-slate-900 to-slate-950 p-5 text-center shadow-2xl sm:p-7">
                <p className="text-[10px] font-black tracking-[0.45em] text-white/50">FULL TIME · 90&apos;</p>
                <h2
                  className="font-display mt-0.5 text-7xl leading-none sm:text-8xl"
                  style={{ color: resultMeta().color, textShadow: "0 8px 36px rgba(0,0,0,0.6)" }}
                >
                  {resultMeta().text}
                </h2>
                <p className="mt-1 text-xs font-bold text-white/60">{resultMeta().sub}</p>

                <div className="mt-4 flex items-center justify-center gap-5">
                  <div className="flex flex-col items-center gap-1">
                    <ClubCrest team={hud.home} size={48} />
                    <span className="text-[10px] font-black tracking-widest text-white/60">{hud.home.short}</span>
                  </div>
                  <div className="font-display flex items-center gap-3 text-7xl leading-none text-white tabular sm:text-8xl">
                    <span>{hud.scoreHome}</span>
                    <span className="text-4xl text-white/30">–</span>
                    <span>{hud.scoreAway}</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <ClubCrest team={hud.away} size={48} />
                    <span className="text-[10px] font-black tracking-widest text-white/60">{hud.away.short}</span>
                  </div>
                </div>

                {/* Goalscorer timeline */}
                {hud.goalLog.length > 0 && (
                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    {hud.goalLog.map((gl, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-bold text-white/85"
                      >
                        <span className="h-2 w-2 rounded-full" style={{ background: hud.kits[gl.team].primary }} />
                        {gl.minute}&apos; {gl.scorer}
                        {gl.tag === "OWN GOAL" ? " (OG)" : ""}
                      </span>
                    ))}
                  </div>
                )}

                {/* Man of the Match */}
                {hud.motm && (
                  <div className="mt-4 flex items-center justify-between rounded-2xl border border-yellow-300/25 bg-yellow-400/[0.08] px-4 py-2 text-left">
                    <div>
                      <div className="text-[9px] font-black tracking-[0.28em] text-yellow-300">MAN OF THE MATCH</div>
                      <div className="text-sm font-black text-white">
                        #{hud.motm.num} {hud.motm.name}{" "}
                        <span className="text-xs font-semibold text-white/55">· {hud.motm.summary}</span>
                      </div>
                    </div>
                    <div className="font-display rounded-xl bg-yellow-400 px-2.5 py-1 text-2xl leading-none text-slate-950">
                      {hud.motm.rating.toFixed(1)}
                    </div>
                  </div>
                )}

                {/* Stat bars */}
                <div className="mt-4 space-y-2 text-left">
                  <DualStat label="POSSESSION" left={possessionPct(0)} right={possessionPct(1)} leftText={`${possessionPct(0)}%`} rightText={`${possessionPct(1)}%`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="SHOTS (ON)" left={hud.stats.shots[0]} right={hud.stats.shots[1]} leftText={`${hud.stats.shots[0]} (${hud.stats.onTarget[0]})`} rightText={`${hud.stats.shots[1]} (${hud.stats.onTarget[1]})`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="PASS ACC." left={passAcc(0)} right={passAcc(1)} leftText={`${passAcc(0)}%`} rightText={`${passAcc(1)}%`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="SAVES" left={hud.stats.saves[0]} right={hud.stats.saves[1]} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="TACKLES" left={hud.stats.tackles[0]} right={hud.stats.tackles[1]} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                  <DualStat label="FOULS / CARDS" left={hud.stats.fouls[0]} right={hud.stats.fouls[1]} leftText={`${hud.stats.fouls[0]} (${hud.stats.yellows[0]}Y ${hud.stats.reds[0]}R)`} rightText={`${hud.stats.fouls[1]} (${hud.stats.yellows[1]}Y ${hud.stats.reds[1]}R)`} cL={hud.kits[0].primary} cR={hud.kits[1].primary} />
                </div>

                {/* Clubhouse save confirmation */}
                {clubSavedFlash && (
                  <div className="anim-card-up mt-3 flex items-center justify-center gap-2 rounded-xl border border-emerald-300/30 bg-emerald-400/10 py-1.5 text-[11px] font-black tracking-widest text-emerald-300">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    RESULT SAVED TO THE CLUBHOUSE
                  </div>
                )}

                {/* Actions */}
                <div className="mt-5 space-y-2">
                  {netInfo ? (
                    <>
                      {netInfo.isHost ? (
                        <button
                          type="button"
                          onClick={netRematch}
                          className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.18em] text-white"
                        >
                          REMATCH VS {netInfo.peerName.toUpperCase()}
                        </button>
                      ) : (
                        <div className="anim-soft-pulse rounded-2xl border border-sky-300/25 bg-sky-400/10 py-3 text-xs font-black tracking-[0.2em] text-sky-300">
                          WAITING FOR {netInfo.peerName.toUpperCase()} TO OFFER A REMATCH…
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={quitToMenu}
                        className="w-full rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.22em] text-white hover:bg-white/15"
                      >
                        LEAVE MATCH
                      </button>
                    </>
                  ) : activeCupMatch ? (
                    isDraw ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingTieScore([hud.scoreHome, hud.scoreAway]);
                          const opp =
                            activeCupMatch.homeIdx === cup!.playerTeamIdx
                              ? activeCupMatch.awayIdx
                              : activeCupMatch.homeIdx;
                          launchPenalties(cup!.playerTeamIdx, opp, true, false);
                        }}
                        className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-amber-700 bg-gradient-to-b from-yellow-400 to-amber-500 py-3.5 text-3xl tracking-[0.16em] text-slate-950"
                      >
                        GO TO PENALTIES
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => finishCupMatch(hud.scoreHome, hud.scoreAway, hud.scoreHome > hud.scoreAway)}
                        className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.16em] text-white"
                      >
                        CONTINUE TO BRACKET
                      </button>
                    )
                  ) : (
                    <>
                      {isDraw && (
                        <button
                          type="button"
                          onClick={() => launchPenalties(config.home, config.away, true, hud.twoPlayer)}
                          className="font-display w-full rounded-2xl border-b-4 border-amber-700 bg-gradient-to-b from-yellow-400 to-amber-500 py-3 text-3xl tracking-[0.16em] text-slate-950"
                        >
                          PENALTY SHOOTOUT
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => restartLocalMatch(hud.twoPlayer)}
                        className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.18em] text-white"
                      >
                        REMATCH
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={quitToMenu}
                    className="w-full rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.22em] text-white hover:bg-white/15"
                  >
                    MAIN MENU
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ======================= MATCH DAY INTRO CARD ======================= */}
          {matchIntro && phase === "kickoff" && (
            <div className="pointer-events-none absolute inset-0 z-[35] flex items-center justify-center">
              <div className="anim-card-up flex items-center gap-4 rounded-[24px] border border-white/20 bg-slate-950/85 px-7 py-4 shadow-2xl backdrop-blur-md sm:gap-7 sm:px-10 sm:py-5">
                <div className="flex flex-col items-center gap-1">
                  <ClubCrest team={hud.home} size={52} />
                  <span className="font-display text-2xl leading-none text-white sm:text-3xl">{hud.home.short}</span>
                </div>
                <div className="text-center">
                  <div className="text-[9px] font-black tracking-[0.34em] text-yellow-300">{matchIntro.label}</div>
                  <div
                    className="font-display text-6xl leading-none text-white sm:text-7xl"
                    style={{ textShadow: "0 4px 26px rgba(250,204,21,0.35)" }}
                  >
                    VS
                  </div>
                  <div className="mt-1 flex items-center justify-center gap-1.5 text-[9px] font-black tracking-[0.2em] text-white/50">
                    {WEATHER_PRESETS[hud.weather].label.toUpperCase()}
                    <span className="text-white/25">·</span>
                    {hud.half === 1 ? "KICK OFF" : "2ND HALF"}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <ClubCrest team={hud.away} size={52} />
                  <span className="font-display text-2xl leading-none text-white sm:text-3xl">{hud.away.short}</span>
                </div>
              </div>
            </div>
          )}

          {/* Rotate prompt on portrait phones */}
          {portrait && !portraitDismissed && (
            <div className="anim-overlay absolute inset-0 z-[70] flex flex-col items-center justify-center gap-5 bg-[#04130b]/96 px-8 text-center backdrop-blur-md">
              <div className="anim-rotate-hint text-emerald-300">
                <svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="7" y="2.5" width="10" height="19" rx="2.4" />
                  <line x1="11" y1="18.5" x2="13" y2="18.5" />
                </svg>
              </div>
              <h2 className="font-display text-5xl leading-none text-white">ROTATE YOUR DEVICE</h2>
              <p className="max-w-xs text-sm font-semibold text-white/65">
                Turn your phone sideways for the full broadcast pitch and touch controls.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPortraitDismissed(true);
                }}
                className="rounded-2xl border border-white/15 bg-white/10 px-6 py-3 text-xs font-black tracking-[0.22em] text-white/80"
              >
                PLAY IN PORTRAIT ANYWAY
              </button>
            </div>
          )}
        </>
      )}

      {/* ======================= PENALTY SHOOTOUT HUD ======================= */}
      {screen === "penalties" && penHud && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between p-3">
            <button
              type="button"
              onClick={quitToMenu}
              className="pointer-events-auto rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-[10px] font-black tracking-[0.2em] text-white/85 backdrop-blur-md hover:bg-slate-800"
            >
              EXIT
            </button>

            {/* Shootout scoreboard with pips */}
            <div className="flex flex-col items-center rounded-2xl border border-white/18 bg-slate-950/80 px-4 py-2 shadow-2xl backdrop-blur-md">
              <div className="text-[9px] font-black tracking-[0.3em] text-yellow-300">
                {penHud.suddenDeath ? `SUDDEN DEATH · RD ${penHud.round}` : `PENALTY SHOOTOUT · RD ${penHud.round}/5`}
              </div>
              <div className="mt-1 flex items-center gap-4">
                {([0, 1] as const).map((tm) => {
                  const t = tm === 0 ? penHud.home : penHud.away;
                  const hist = penHud.history[tm];
                  const pipCount = Math.max(5, penHud.round);
                  const start = Math.max(0, pipCount - 5);
                  return (
                    <div key={tm} className={`flex items-center gap-2 ${tm === 1 ? "flex-row-reverse" : ""}`}>
                      <ClubCrest team={t} size={26} />
                      <span className="font-display text-3xl leading-none text-white tabular">{penHud.score[tm]}</span>
                      <div className="flex gap-1">
                        {Array.from({ length: 5 }).map((_, i) => {
                          const o = hist[start + i];
                          const bg =
                            o === "goal"
                              ? "bg-emerald-400 border-emerald-200"
                              : o
                                ? "bg-rose-500 border-rose-300"
                                : "bg-white/10 border-white/25";
                          return <span key={i} className={`h-3 w-3 rounded-full border ${bg}`} />;
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              aria-label="Toggle sound"
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/70 text-white backdrop-blur-md"
            >
              <SoundIcon on={config.sound} />
            </button>
          </div>

          {/* Result banner */}
          {penHud.stage === "result" && penHud.bannerText && (
            <div className="pointer-events-none absolute inset-x-0 top-[24%] z-20 flex justify-center">
              <div className="anim-toast-pop text-center">
                <div
                  className="font-display text-7xl leading-none sm:text-9xl"
                  style={{
                    color:
                      penHud.lastOutcome === "goal"
                        ? "#fde047"
                        : penHud.lastOutcome === "saved"
                          ? "#4ade80"
                          : "#fca5a5",
                    textShadow: "0 6px 28px rgba(0,0,0,0.7)",
                  }}
                >
                  {penHud.bannerText}
                </div>
                <div className="mt-1 inline-block rounded-full bg-slate-950/75 px-4 py-1 text-xs font-black tracking-widest text-white">
                  {penHud.bannerSub.toUpperCase()}
                </div>
              </div>
            </div>
          )}

          {/* Bottom interactive prompt / power bar */}
          {penHud.stage !== "finished" && penHud.stage !== "result" && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-4">
              {penHud.stage === "power" && (
                <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-slate-950/85 p-3 backdrop-blur-md">
                  <div className="mb-1 flex justify-between text-[10px] font-black tracking-widest">
                    <span className="text-white/60">POWER</span>
                    <span className="text-emerald-300">HIT THE GREEN ZONE!</span>
                  </div>
                  <div className="relative h-4 overflow-hidden rounded-full bg-white/12">
                    <div className="absolute inset-y-0 left-[68%] w-[18%] bg-emerald-400/45" />
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 via-yellow-300 to-rose-500"
                      style={{ width: `${Math.round(penHud.power * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {penHud.isHumanKeeping && (penHud.stage === "aim" || penHud.stage === "runup") && (
                <div className="pointer-events-auto flex gap-2">
                  {[
                    { label: "DIVE LEFT", x: -0.78, y: 0.45 },
                    { label: "STAY MID", x: 0, y: 0.5 },
                    { label: "DIVE RIGHT", x: 0.78, y: 0.45 },
                  ].map((z) => (
                    <button
                      key={z.label}
                      type="button"
                      onClick={() => penRef.current && penaltySetDive(penRef.current, z.x, z.y)}
                      className="rounded-xl border border-sky-300/40 bg-sky-500/25 px-4 py-2 text-xs font-black tracking-wider text-white backdrop-blur-md active:scale-95"
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="rounded-full border border-white/15 bg-slate-950/75 px-4 py-1.5 text-xs font-bold tracking-wider text-white/85 backdrop-blur-md">
                {penHud.isHumanShooting
                  ? penHud.stage === "aim"
                    ? `${penHud.shooterName.toUpperCase()} TO SHOOT · Click goal or WASD + SPACE`
                    : penHud.stage === "power"
                      ? "TAP / SPACE TO STRIKE!"
                      : `${penHud.shooterName.toUpperCase()} STEPS UP...`
                  : penHud.stage === "aim" || penHud.stage === "runup"
                    ? `YOU'RE IN GOAL · Click target or WASD to dive!`
                    : `${penHud.shooterName.toUpperCase()} SHOOTS...`}
              </div>
            </div>
          )}

          {/* Shootout finished overlay */}
          {penHud.stage === "finished" && penHud.winner != null && (
            <div className="anim-overlay absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-md">
              <div className="anim-card-up w-full max-w-md rounded-[28px] border border-yellow-300/25 bg-gradient-to-b from-slate-900 to-slate-950 p-7 text-center shadow-2xl">
                <p className="text-[10px] font-black tracking-[0.4em] text-yellow-300">SHOOTOUT DECIDED</p>
                <div className="mt-3 flex justify-center">
                  <ClubCrest team={penHud.winner === 0 ? penHud.home : penHud.away} size={72} />
                </div>
                <h2 className="font-display mt-2 text-6xl leading-none text-white sm:text-7xl">
                  {(penHud.winner === 0 ? penHud.home : penHud.away).name}
                </h2>
                <p className="mt-1 text-sm font-bold text-emerald-300">
                  WIN {penHud.score[0]}–{penHud.score[1]} ON PENALTIES
                </p>
                <div className="mt-6 space-y-2.5">
                  {activeCupMatch && pendingTieScore ? (
                    <button
                      type="button"
                      onClick={() =>
                        finishCupMatch(
                          pendingTieScore[0],
                          pendingTieScore[1],
                          penHud.winner === 0,
                          penHud.score[0],
                          penHud.score[1],
                        )
                      }
                      className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.16em] text-white"
                    >
                      CONTINUE TO BRACKET
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => launchPenalties(config.home, config.away, false, config.mode === "2p")}
                      className="btn-kickoff font-display w-full rounded-2xl border-b-4 border-green-800 bg-gradient-to-b from-green-400 to-green-600 py-3.5 text-3xl tracking-[0.16em] text-white"
                    >
                      PLAY AGAIN
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={quitToMenu}
                    className="w-full rounded-2xl border border-white/15 bg-white/10 py-2.5 text-xs font-black tracking-[0.22em] text-white hover:bg-white/15"
                  >
                    MAIN MENU
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

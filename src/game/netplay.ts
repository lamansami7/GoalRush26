// ============================================================
// Goal Rush 26 — Serverless Peer-to-Peer Online Friend Matches
// WebRTC DataChannel with copy/paste invite-code signaling:
//   HOST creates an invite code -> sends it to a friend
//   FRIEND pastes it, gets a reply code -> sends it back
//   HOST pastes the reply -> connected! Full match over P2P.
// Host is authoritative: simulates the engine & streams compact
// snapshots (20 Hz); guest streams inputs (25 Hz + edges).
// ============================================================

import LZString from "lz-string";
const { compressToEncodedURIComponent, decompressFromEncodedURIComponent } = LZString;
import type {
  CardRecord,
  Game,
  GameEvent,
  GoalRecord,
  InputState,
  MatchConfig,
  ReplayFrame,
  Toast,
} from "./config";
import { clamp, CY, DIFFICULTY, FORMATIONS, GOAL, TEAMS, WEATHER_PRESETS } from "./config";
import { goalFx, spawnDust, spawnSpark } from "./engine";

const CODE_PREFIX = "GR26B.";
const CHANNEL_LABEL = "gr26-reliable";
const STREAM_BACKLOG = 32 * 1024;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ],
};

// ----------------------------- messages -----------------------------

export type EdgeKey = "pass" | "thru" | "sw" | "tack" | "skill" | "rel" | "skip";
export const EDGE_KEYS: readonly EdgeKey[] = ["pass", "thru", "sw", "tack", "skill", "rel", "skip"];

export function isEdgeKey(k: unknown): k is EdgeKey {
  return typeof k === "string" && (EDGE_KEYS as readonly string[]).includes(k);
}

export type NetMsg =
  | { t: "hello"; name: string }
  | { t: "in"; q: number; d: [number, number, 0 | 1, 0 | 1] } // seq, mx, my, sprint, shootHeld
  | { t: "e"; k: EdgeKey }
  | { t: "snap"; q: number; s: Snapshot }
  | { t: "start"; cfg: NetMatchConfig }
  | { t: "pause"; v: boolean }
  | { t: "ping"; ts: number }
  | { t: "pong"; ts: number }
  | { t: "bye" };

export interface NetMatchConfig {
  home: number;
  away: number;
  difficulty: MatchConfig["difficulty"];
  minutes: number;
  weather: MatchConfig["weather"];
  formation: MatchConfig["formation"];
}

// ----------------------------- snapshot -----------------------------

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export interface Snapshot {
  t: number; // engine time
  ph: Game["phase"];
  pt: number; // phaseTime
  mt: number; // matchTime
  h: 1 | 2;
  ss: number; // stoppageSec
  sd: number; // stoppageDisplayMin
  kt: 0 | 1;
  fkt: 0 | 1;
  gt: 0 | 1 | null; // goalTeam
  gsid: number | null; // goalScorerId
  cg: number; // goalCelebrate
  cam: [number, number, number];
  ce: number; // crowdExcite
  sh: number; // shake
  fg: number; // flashGoal
  kg: number; // kickGrace
  stats: number[]; // 12 stat pairs flattened
  ball: [number, number, number, number, number, number, number, 0 | 1];
  pl: number[]; // 14 players x 20 fields flattened
  ctrl: [number, number];
  ownerId: number | null;
  charge: [number | null, number | null];
  nr: [0 | 1, number, number, number] | null; // net ripple
  toast: Toast | null;
  com: [string, number];
  gl: GoalRecord[];
  cl: CardRecord[];
  ev: GameEvent[];
  cm: Game["cameraMode"];
  rep: {
    i: number;
    len: number;
    team: 0 | 1;
    t0: number;
    t1: number;
    paused: boolean;
    speed: number;
  } | null;
}

export function buildSnapshot(g: Game, evs: GameEvent[]): Snapshot {
  const st = g.stats;
  const stats = [
    st.goals[0], st.goals[1],
    st.shots[0], st.shots[1],
    st.onTarget[0], st.onTarget[1],
    st.saves[0], st.saves[1],
    st.tackles[0], st.tackles[1],
    st.fouls[0], st.fouls[1],
    st.corners[0], st.corners[1],
    st.yellows[0], st.yellows[1],
    st.reds[0], st.reds[1],
    Math.round(st.possessionMs[0]), Math.round(st.possessionMs[1]),
    st.passes[0], st.passes[1],
    st.passesCompleted[0], st.passesCompleted[1],
  ];
  const b = g.ball;
  const pl: number[] = [];
  for (const p of g.players) {
    pl.push(
      r1(p.x), r1(p.y), r2(p.fx), r2(p.fy), r2(p.anim),
      r2(p.slideT), r2(p.slideDx), r2(p.slideDy),
      r2(p.diveT), r2(p.diveDx), r2(p.diveDy),
      r2(p.kickAnim), r1(p.jumpZ), r2(p.skillT), r2(p.stunT), r2(p.celebrateT),
      r2(p.moveBlend), p.yellowCards, p.sentOff ? 1 : 0, r2(p.stamina),
    );
  }
  const rep =
    g.replay != null && g.goalTeam != null
      ? {
          i: r2(g.replay.i),
          len: g.replay.frames.length,
          team: g.replay.goalTeam,
          t0: r2(g.replay.frames[0]?.time ?? g.time),
          t1: r2(g.replay.frames[g.replay.frames.length - 1]?.time ?? g.time),
          paused: g.replay.paused,
          speed: r2(g.replay.speed),
        }
      : null;
  return {
    t: r2(g.time),
    ph: g.phase,
    pt: r2(g.phaseTime),
    mt: r2(g.matchTime),
    h: g.half,
    ss: r1(g.stoppageSec),
    sd: g.stoppageDisplayMin,
    kt: g.kickoffTeam,
    fkt: g.firstHalfKickoff,
    gt: g.goalTeam,
    gsid: g.goalScorerId,
    cg: r2(g.goalCelebrate),
    cam: [r1(g.camera.x), r1(g.camera.y), r2(g.camera.zoom)],
    ce: r2(g.crowdExcite),
    sh: r2(g.shake),
    fg: r2(g.flashGoal),
    kg: r2(g.kickGrace),
    stats,
    ball: [r1(b.x), r1(b.y), r1(b.z), r1(b.vx), r1(b.vy), r1(b.vz), r2(b.rot), b.perfectShot ? 1 : 0],
    pl,
    ctrl: [g.ctrl[0].controlledId, g.ctrl[1].controlledId],
    ownerId: b.ownerId,
    charge: [g.ctrl[0].charging ? r2(g.ctrl[0].charge) : null, g.ctrl[1].charging ? r2(g.ctrl[1].charge) : null],
    nr: g.netRipple ? [g.netRipple.team, r2(g.netRipple.amp), r1(g.netRipple.impactY), r2(g.netRipple.t)] : null,
    toast: g.toast ? { ...g.toast } : null,
    com: [g.commentary, r1(g.commentaryT)],
    gl: g.goalLog.slice(-8),
    cl: g.cardLog.slice(-8),
    ev: evs,
    cm: g.cameraMode,
    rep,
  };
}

// ----------------------------- snapshot validation -----------------------------

const PHASES: readonly Game["phase"][] = ["kickoff", "playing", "goal", "restart", "halftime", "fulltime"];
const CAMERA_MODES: readonly Game["cameraMode"][] = ["broadcast", "wide", "close", "tactical"];
const EVENT_TYPES: readonly GameEvent["type"][] = [
  "kick", "pass", "shoot", "perfectShoot", "whistle", "whistleHalf", "whistleFull", "whistleFoul",
  "goal", "post", "save", "tackle", "win", "click", "offside", "bounce", "gasp", "card", "skill", "net",
];

const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isTeam = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const isNumArray = (v: unknown, minLen: number): v is number[] =>
  Array.isArray(v) && v.length >= minLen && v.every(isFiniteNum);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function isValidToast(v: unknown): v is Toast {
  if (!isRecord(v)) return false;
  return (
    isFiniteNum(v.id) &&
    typeof v.title === "string" &&
    typeof v.sub === "string" &&
    (v.badge === undefined || typeof v.badge === "string") &&
    (v.kind === "goal" || v.kind === "info" || v.kind === "warn" || v.kind === "good" || v.kind === "yellow" || v.kind === "red") &&
    isFiniteNum(v.t) &&
    isFiniteNum(v.dur)
  );
}

function isValidGoalRecord(v: unknown): v is GoalRecord {
  if (!isRecord(v)) return false;
  return (
    isTeam(v.team) &&
    isFiniteNum(v.minute) &&
    typeof v.scorer === "string" &&
    isFiniteNum(v.scorerNum) &&
    (v.assist === undefined || typeof v.assist === "string") &&
    isFiniteNum(v.speedKmh) &&
    (v.tag === undefined || typeof v.tag === "string")
  );
}

function isValidCardRecord(v: unknown): v is CardRecord {
  if (!isRecord(v)) return false;
  return (
    isTeam(v.team) &&
    isFiniteNum(v.minute) &&
    typeof v.player === "string" &&
    isFiniteNum(v.num) &&
    (v.color === "yellow" || v.color === "red")
  );
}

function isValidEvent(v: unknown): v is GameEvent {
  if (!isRecord(v)) return false;
  if (typeof v.type !== "string" || !(EVENT_TYPES as readonly string[]).includes(v.type)) return false;
  if (v.power !== undefined && !isFiniteNum(v.power)) return false;
  if (v.dur !== undefined && !isFiniteNum(v.dur)) return false;
  if (v.x !== undefined && !isFiniteNum(v.x)) return false;
  if (v.y !== undefined && !isFiniteNum(v.y)) return false;
  if (v.team !== undefined && !isTeam(v.team)) return false;
  return true;
}

/** Strictly verify a host snapshot before any of it touches the guest state. */
export function validateSnapshot(s: unknown, playerCount = 14): s is Snapshot {
  if (!isRecord(s)) return false;
  if (!isFiniteNum(s.t) || s.t < 0 || !isFiniteNum(s.pt) || !isFiniteNum(s.mt) || s.mt < 0) return false;
  if (typeof s.ph !== "string" || !(PHASES as readonly string[]).includes(s.ph)) return false;
  if (s.h !== 1 && s.h !== 2) return false;
  if (!isFiniteNum(s.ss) || !isFiniteNum(s.sd) || !isFiniteNum(s.cg) || !isFiniteNum(s.ce)) return false;
  if (!isFiniteNum(s.sh) || !isFiniteNum(s.fg) || !isFiniteNum(s.kg)) return false;
  if (!isTeam(s.kt) || !isTeam(s.fkt)) return false;
  if (s.gt !== null && !isTeam(s.gt)) return false;
  if (s.gsid !== null && !isFiniteNum(s.gsid)) return false;
  if (!isNumArray(s.cam, 3)) return false;
  if (!isNumArray(s.stats, 24)) return false;
  if (!isNumArray(s.ball, 8) || (s.ball[7] !== 0 && s.ball[7] !== 1)) return false;
  if (!Array.isArray(s.pl) || s.pl.length !== playerCount * 20 || !s.pl.every(isFiniteNum)) return false;
  for (let i = 0; i < playerCount; i++) {
    const o = i * 20;
    const flag = s.pl[o + 18];
    if (flag !== 0 && flag !== 1) return false;
    if (s.pl[o + 19] < 0 || s.pl[o + 19] > 1) return false;
  }
  if (!Array.isArray(s.ctrl) || s.ctrl.length !== 2) return false;
  if (!s.ctrl.every((v: unknown) => isFiniteNum(v) && Number.isInteger(v) && v >= -1 && v <= playerCount)) return false;
  if (s.ownerId !== null && !(isFiniteNum(s.ownerId) && Number.isInteger(s.ownerId) && s.ownerId >= 1 && s.ownerId <= playerCount)) return false;
  if (!Array.isArray(s.charge) || s.charge.length !== 2) return false;
  if (!s.charge.every((v: unknown) => v === null || (isFiniteNum(v) && v >= 0 && v <= 1))) return false;
  if (s.nr !== null) {
    if (!Array.isArray(s.nr) || s.nr.length !== 4 || !isTeam(s.nr[0])) return false;
    if (!isFiniteNum(s.nr[1]) || !isFiniteNum(s.nr[2]) || !isFiniteNum(s.nr[3])) return false;
  }
  if (s.toast !== null && !isValidToast(s.toast)) return false;
  if (!Array.isArray(s.com) || s.com.length !== 2 || typeof s.com[0] !== "string" || !isFiniteNum(s.com[1])) return false;
  if (!Array.isArray(s.gl) || s.gl.length > 16 || !s.gl.every(isValidGoalRecord)) return false;
  if (!Array.isArray(s.cl) || s.cl.length > 16 || !s.cl.every(isValidCardRecord)) return false;
  if (!Array.isArray(s.ev) || s.ev.length > 64 || !s.ev.every(isValidEvent)) return false;
  if (typeof s.cm !== "string" || !(CAMERA_MODES as readonly string[]).includes(s.cm)) return false;
  if (s.rep !== null) {
    const r = s.rep;
    if (!isRecord(r)) return false;
    if (!isFiniteNum(r.i) || r.i < 0 || !isFiniteNum(r.len) || r.len < 1 || r.len > 2000) return false;
    if (!isTeam(r.team) || !isFiniteNum(r.t0) || !isFiniteNum(r.t1) || !isFiniteNum(r.speed) || r.speed <= 0 || r.speed > 4) return false;
    if (typeof r.paused !== "boolean") return false;
  }
  return true;
}

/** Reject duplicate or out-of-order sequence numbers. */
export function acceptSequence(last: number, q: unknown): q is number {
  return typeof q === "number" && Number.isInteger(q) && q >= 0 && q > last;
}

/** Build a replay frame from the live render state. */
export function frameFromGame(g: Game): ReplayFrame {
  const b = g.ball;
  return {
    players: g.players.map((p) => ({
      x: p.x, y: p.y, fx: p.fx, fy: p.fy, anim: p.anim,
      slideT: p.slideT, slideDx: p.slideDx, slideDy: p.slideDy,
      diveT: p.diveT, diveDx: p.diveDx, diveDy: p.diveDy,
      kickAnim: p.kickAnim, jumpZ: p.jumpZ, skillT: p.skillT, stunT: p.stunT,
      celebrateT: p.celebrateT, moveBlend: p.moveBlend, sentOff: p.sentOff,
    })),
    ball: { x: b.x, y: b.y, z: b.z, rot: b.rot, vx: b.vx, vy: b.vy, vz: b.vz, perfectShot: b.perfectShot },
    netAmp: g.netRipple ? g.netRipple.amp : 0,
    netTeam: g.netRipple ? g.netRipple.team : null,
    netY: g.netRipple ? g.netRipple.impactY : CY,
    time: g.time,
  };
}

/** Rolling guest-side replay history recorded from validated host snapshots. */
export interface GuestReplaySample {
  t: number;
  frame: ReplayFrame;
}
export const GUEST_REPLAY_HISTORY = 160;

export function pushGuestReplaySample(history: GuestReplaySample[], g: Game): void {
  history.push({ t: g.time, frame: frameFromGame(g) });
  if (history.length > GUEST_REPLAY_HISTORY) history.shift();
}

/** Pick recorded snapshots inside the host's replay window. */
export function replayFromHistory(history: GuestReplaySample[], rep: NonNullable<Snapshot["rep"]>): ReplayFrame[] {
  const lo = Math.min(rep.t0, rep.t1) - 0.06;
  const hi = Math.max(rep.t0, rep.t1) + 0.06;
  const frames: ReplayFrame[] = [];
  for (const h of history) {
    if (h.t >= lo && h.t <= hi) frames.push(h.frame);
  }
  return frames;
}

/** Apply a validated host snapshot to the guest's local Game shell (render-only). Returns false and changes nothing if invalid. */
export function applySnapshot(g: Game, s: Snapshot, history?: GuestReplaySample[]): boolean {
  if (!validateSnapshot(s, g.players.length)) return false;
  g.time = s.t;
  g.phase = s.ph;
  g.phaseTime = s.pt;
  g.matchTime = s.mt;
  g.half = s.h;
  g.stoppageSec = s.ss;
  g.stoppageDisplayMin = s.sd;
  g.kickoffTeam = s.kt;
  g.firstHalfKickoff = s.fkt;
  g.goalTeam = s.gt;
  g.goalScorerId = s.gsid;
  g.goalCelebrate = s.cg;
  g.camera.x = s.cam[0];
  g.camera.y = s.cam[1];
  g.camera.zoom = s.cam[2];
  g.crowdExcite = s.ce;
  g.shake = s.sh;
  g.flashGoal = s.fg;
  g.kickGrace = s.kg;
  g.cameraMode = s.cm;
  g.lastSecond = -2; // keep clock derived from snapshot

  const st = g.stats;
  const S = s.stats;
  st.goals = [S[0], S[1]];
  st.shots = [S[2], S[3]];
  st.onTarget = [S[4], S[5]];
  st.saves = [S[6], S[7]];
  st.tackles = [S[8], S[9]];
  st.fouls = [S[10], S[11]];
  st.corners = [S[12], S[13]];
  st.yellows = [S[14], S[15]];
  st.reds = [S[16], S[17]];
  st.possessionMs = [S[18], S[19]];
  st.passes = [S[20], S[21]];
  st.passesCompleted = [S[22], S[23]];

  const b = g.ball;
  b.x = s.ball[0];
  b.y = s.ball[1];
  b.z = s.ball[2];
  b.vx = s.ball[3];
  b.vy = s.ball[4];
  b.vz = s.ball[5];
  b.rot = s.ball[6];
  b.perfectShot = s.ball[7] === 1;
  b.ownerId = s.ownerId;

  const F = 20;
  for (let i = 0; i < g.players.length; i++) {
    const p = g.players[i];
    const o = i * F;
    if (o + F > s.pl.length) break;
    p.x = s.pl[o];
    p.y = s.pl[o + 1];
    p.fx = s.pl[o + 2];
    p.fy = s.pl[o + 3];
    p.anim = s.pl[o + 4];
    p.slideT = s.pl[o + 5];
    p.slideDx = s.pl[o + 6];
    p.slideDy = s.pl[o + 7];
    p.diveT = s.pl[o + 8];
    p.diveDx = s.pl[o + 9];
    p.diveDy = s.pl[o + 10];
    p.kickAnim = s.pl[o + 11];
    p.jumpZ = s.pl[o + 12];
    p.skillT = s.pl[o + 13];
    p.stunT = s.pl[o + 14];
    p.celebrateT = s.pl[o + 15];
    p.moveBlend = s.pl[o + 16];
    p.yellowCards = s.pl[o + 17];
    p.sentOff = s.pl[o + 18] === 1;
    p.stamina = s.pl[o + 19];
    p.vx = 0;
    p.vy = 0;
  }

  g.ctrl[0].controlledId = s.ctrl[0];
  g.ctrl[1].controlledId = s.ctrl[1];
  g.ctrl[0].charging = s.charge[0] !== null;
  g.ctrl[1].charging = s.charge[1] !== null;
  g.ctrl[0].charge = s.charge[0] ?? 0;
  g.ctrl[1].charge = s.charge[1] ?? 0;
  g.ctrl[0].aimPreview = null;
  g.ctrl[1].aimPreview = null;

  g.netRipple = s.nr ? { team: s.nr[0], amp: s.nr[1], impactY: s.nr[2], vel: 0, t: s.nr[3] } : null;
  g.toast = s.toast ? { ...s.toast } : null;
  g.commentary = s.com[0];
  g.commentaryT = s.com[1];
  g.goalLog = s.gl;
  g.cardLog = s.cl;
  g.restart = null;

  // Replay: rebuild the guest replay from validated snapshots recorded over
  // the host's replay window, then follow the host cursor and pause state.
  if (history && !s.rep) pushGuestReplaySample(history, g);
  if (s.rep) {
    const rp = s.rep;
    let frames = g.replay ? g.replay.frames : [];
    if (frames.length < 2) {
      frames = history ? replayFromHistory(history, rp) : [];
      if (frames.length < 2) {
        const frame = frameFromGame(g);
        frames = [frame, frame];
      }
    }
    const prog = rp.len > 1 ? clamp(rp.i / (rp.len - 1), 0, 1) : 0;
    g.replay = {
      frames,
      i: prog * (frames.length - 1),
      speed: rp.speed,
      goalTeam: rp.team,
      paused: rp.paused,
    };
  } else {
    g.replay = null;
  }

  g.uiVersion++;
  return true;
}

/** Guest-side FX reactions to host events (particles only; audio is drained separately). */
export function applyGuestFx(g: Game, evs: GameEvent[]) {
  for (const e of evs) {
    if (e.type === "goal" && e.team != null) {
      goalFx(g, e.team, g.ball.y, clamp(Math.hypot(g.ball.vx, g.ball.vy) / 680, 0.6, 1.3));
    } else if (e.type === "post") {
      spawnSpark(g, g.ball.x, g.ball.y, "#fef08a", 16);
    } else if (e.type === "save") {
      spawnDust(g, g.ball.x, g.ball.y, 7);
    } else if (e.type === "win") {
      spawnDust(g, g.ball.x, g.ball.y, 6);
    }
  }
}

// ----------------------------- input packing -----------------------------

export function packInput(i: InputState): [number, number, 0 | 1, 0 | 1] {
  return [r2(i.mx), r2(i.my), i.sprint ? 1 : 0, i.shootHeld ? 1 : 0];
}

/** Validate and apply an untrusted held-input payload. Returns false if rejected. */
export function applyHeldInput(i: InputState, d: unknown): boolean {
  if (!Array.isArray(d) || d.length !== 4) return false;
  const [mx, my, sprint, shootHeld] = d as unknown[];
  if (!isFiniteNum(mx) || !isFiniteNum(my)) return false;
  if ((sprint !== 0 && sprint !== 1) || (shootHeld !== 0 && shootHeld !== 1)) return false;
  i.mx = clamp(mx, -1, 1);
  i.my = clamp(my, -1, 1);
  i.sprint = sprint === 1;
  i.shootHeld = shootHeld === 1;
  return true;
}

export function applyEdge(i: InputState, k: unknown): boolean {
  if (!isEdgeKey(k)) return false;
  switch (k) {
    case "pass":
      i.passQueued = true;
      i.skipQueued = true;
      break;
    case "thru":
      i.throughQueued = true;
      break;
    case "sw":
      i.switchQueued = true;
      break;
    case "tack":
      i.tackleQueued = true;
      break;
    case "skill":
      i.skillQueued = true;
      break;
    case "rel":
      i.shootHeld = false;
      i.shootReleaseQueued = true;
      break;
    case "skip":
      i.skipQueued = true;
      break;
  }
  return true;
}

/** Validate a match config received in a host "start" message. */
export function sanitizeNetConfig(raw: unknown): NetMatchConfig | null {
  if (!isRecord(raw)) return null;
  const { home, away, difficulty, minutes, weather, formation } = raw;
  if (!isFiniteNum(home) || !Number.isInteger(home) || home < 0 || home >= TEAMS.length) return null;
  if (!isFiniteNum(away) || !Number.isInteger(away) || away < 0 || away >= TEAMS.length) return null;
  if (typeof difficulty !== "string" || !(difficulty in DIFFICULTY)) return null;
  if (!isFiniteNum(minutes) || minutes < 1 || minutes > 20) return null;
  if (typeof weather !== "string" || !(weather in WEATHER_PRESETS)) return null;
  if (typeof formation !== "string" || !(formation in FORMATIONS)) return null;
  return {
    home,
    away,
    difficulty: difficulty as NetMatchConfig["difficulty"],
    minutes,
    weather: weather as NetMatchConfig["weather"],
    formation: formation as NetMatchConfig["formation"],
  };
}

// ----------------------------- WebRTC session -----------------------------

export type NetRole = "host" | "guest";
export type NetStatus = "idle" | "preparing" | "awaiting-reply" | "awaiting-connect" | "connected" | "closed" | "error";

function waitForIce(pc: RTCPeerConnection, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === "complete") return resolve();
    const done = () => {
      clearTimeout(to);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const to = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

function encode(obj: unknown): string {
  return CODE_PREFIX + compressToEncodedURIComponent(JSON.stringify(obj));
}

function decode(code: string): { s: RTCSessionDescriptionInit; n?: string } {
  const raw = code.trim();
  if (!raw.startsWith(CODE_PREFIX)) throw new Error("Invalid or older invite code. Both players need the same game version.");
  const body = raw.slice(CODE_PREFIX.length);
  const json = decompressFromEncodedURIComponent(body);
  if (!json) throw new Error("That code could not be read. Check it was copied completely.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("That code could not be read. Check it was copied completely.");
  }
  if (!isRecord(parsed) || !isRecord(parsed.s) || typeof parsed.s.type !== "string" || typeof parsed.s.sdp !== "string") {
    throw new Error("That invite code is not valid for this game.");
  }
  return parsed as { s: RTCSessionDescriptionInit; n?: string };
}

export class NetSession {
  role: NetRole;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null = null;
  status: NetStatus = "idle";
  peerName = "Friend";
  myName: string;
  onStatus: (s: NetStatus) => void = () => {};
  onOpen: () => void = () => {};
  onClose: () => void = () => {};
  onMsg: (m: NetMsg) => void = () => {};
  private sendQueue: string[] = [];
  private winStart = 0;
  private winCount = 0;

  constructor(role: NetRole, myName: string) {
    this.role = role;
    this.myName = myName;
    this.pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc.onconnectionstatechange = () => {
      const cs = this.pc.connectionState;
      if (cs === "failed" || cs === "disconnected" || cs === "closed") {
        if (this.status === "connected") this.fail("Connection lost");
      }
    };
    if (role === "host") {
      this.dc = this.pc.createDataChannel(CHANNEL_LABEL, { ordered: true });
      this.wireChannel(this.dc);
    } else {
      this.pc.ondatachannel = (ev) => {
        if (this.dc || ev.channel.label !== CHANNEL_LABEL) {
          ev.channel.close();
          return;
        }
        this.dc = ev.channel;
        this.wireChannel(ev.channel);
      };
    }
  }

  private setStatus(s: NetStatus) {
    this.status = s;
    this.onStatus(s);
  }

  private wireChannel(dc: RTCDataChannel) {
    dc.binaryType = "arraybuffer";
    dc.onopen = () => {
      this.setStatus("connected");
      this.send({ t: "hello", name: this.myName });
      for (const q of this.sendQueue) dc.send(q);
      this.sendQueue = [];
      this.onOpen();
    };
    dc.onclose = () => {
      if (this.status !== "error") this.fail("Connection closed");
    };
    dc.onmessage = (ev) => {
      if (this.status !== "connected" || this.dc !== dc) return;
      // Flood guard: normal play uses < 60 messages/s per side.
      const now = Date.now();
      if (now - this.winStart > 1000) {
        this.winStart = now;
        this.winCount = 0;
      }
      this.winCount++;
      if (this.winCount > 260) {
        this.fail("Peer sent too many network messages");
        return;
      }
      let raw: string;
      try {
        raw = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data);
      } catch {
        return;
      }
      if (raw.length > 250000) return; // oversized payload — ignore
      let m: NetMsg;
      try {
        m = JSON.parse(raw) as NetMsg;
      } catch {
        return; // malformed payload — ignore
      }
      try {
        if (!m || typeof m !== "object") return;
        if (m.t === "hello" && typeof m.name === "string") this.peerName = m.name.slice(0, 24);
        this.onMsg(m);
      } catch (err) {
        console.error("[netplay] handler error:", err);
      }
    };
  }

  /** HOST step 1: build the invite code. */
  async createInviteCode(): Promise<string> {
    this.setStatus("preparing");
    const offer = await this.pc.createOffer({ offerToReceiveVideo: false, offerToReceiveAudio: false });
    await this.pc.setLocalDescription(offer);
    await waitForIce(this.pc);
    this.setStatus("awaiting-reply");
    return encode({ s: this.pc.localDescription, n: this.myName });
  }

  /** HOST step 2: accept the friend's reply code -> connected. */
  async acceptReplyCode(code: string): Promise<void> {
    const { s, n } = decode(code);
    if (n) this.peerName = n;
    await this.pc.setRemoteDescription(s);
    if (this.status === "awaiting-reply") this.setStatus("awaiting-connect");
  }

  /** GUEST step 1: accept host invite, return the reply code. */
  async joinWithInviteCode(code: string): Promise<string> {
    this.setStatus("preparing");
    const { s, n } = decode(code);
    if (n) this.peerName = n;
    await this.pc.setRemoteDescription(s);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIce(this.pc);
    if (this.status === "preparing") this.setStatus("awaiting-connect");
    return encode({ s: this.pc.localDescription, n: this.myName });
  }

  send(m: NetMsg): boolean {
    if (this.status === "closed" || this.status === "error") return false;
    const replaceable = m.t === "snap" || m.t === "in";
    if (this.dc?.readyState === "open") {
      if (replaceable && this.dc.bufferedAmount > STREAM_BACKLOG) return false;
      try {
        this.dc.send(JSON.stringify(m));
        return true;
      } catch {
        return false;
      }
    }
    if (!replaceable && this.sendQueue.length < 30) {
      this.sendQueue.push(JSON.stringify(m));
      return true;
    }
    return false;
  }

  fail(reason: string) {
    if (this.status === "closed" || this.status === "error") return;
    this.errorReason = reason;
    this.setStatus("error");
    this.releaseTransport();
    this.onClose();
  }

  errorReason = "";

  private releaseTransport() {
    this.sendQueue = [];
    this.pc.onconnectionstatechange = null;
    this.pc.ondatachannel = null;
    const dc = this.dc;
    this.dc = null;
    if (dc) {
      dc.onmessage = dc.onopen = dc.onclose = null;
      dc.close();
    }
    this.pc.close();
  }

  close() {
    if (this.status === "closed" || this.status === "error") return;
    this.setStatus("closed");
    this.releaseTransport();
  }
}

export function goalCenterY(): number {
  return CY;
}

export const GOAL_HALF = GOAL.half;

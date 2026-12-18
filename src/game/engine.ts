// ============================================================
// Goal Rush 26 — fixed-step match engine
// Physics (Magnus curve, height, bounce, wet turf), smart AI,
// 1P & 2P local VS, full rules (offside, fouls, cards, pens,
// corners, throws, goal kicks), referee, replay & camera.
// ============================================================

import {
  ATTACK_DIR,
  ATTACK_GOAL_X,
  BALL_R,
  CameraMode,
  CENTER_CIRCLE_R,
  CX,
  CY,
  DIFFICULTY,
  FORMATIONS,
  FormationId,
  Game,
  GOAL,
  HudSnapshot,
  InputState,
  MatchConfig,
  Mentality,
  MotmInfo,
  OWN_GOAL_X,
  Particle,
  PENALTY_BOX,
  Phase,
  PITCH,
  PLAYER_R,
  Player,
  PlayerControlState,
  TEAMS,
  Toast,
  WEATHER_PRESETS,
  Weather,
  WORLD_H,
  WORLD_W,
  clamp,
  dist,
  getBroadcastClock,
  lerp,
  pointToSegDist,
  resolveKits,
} from "./config";
import { CAMERA_PRESETS, nextCameraMode, stepCamera } from "./camera";
import { advanceReplay } from "./replay";
import {
  OFFSIDE_WINDOW,
  isOffsideOffence,
  isOffsideExemptRestart,
  offsideLineDepth,
  offsidePositionIds,
} from "./laws";

/** Bounded rolling history of recent states used for instant replay. */
export const SNAP_CAP = 260;
/** Number of recent frames replayed after a goal. */
export const REPLAY_FRAMES = 135;

// ------------------------------------------------------------
// Construction
// ------------------------------------------------------------

export interface CreateGameOptions {
  home?: number;
  away?: number;
  difficulty?: MatchConfig["difficulty"];
  minutes?: number;
  weather?: Weather;
  formation?: FormationId;
  awayFormation?: FormationId;
  cameraMode?: CameraMode;
  attract?: boolean;
  twoPlayer?: boolean;
  humanTeam?: 0 | 1 | -1;
}

function makeCtrl(): PlayerControlState {
  return {
    controlledId: -1,
    charge: 0,
    charging: false,
    lockedAimY: 0.65,
    aimPreview: null,
    passTargetId: null,
    nextSwitchId: null,
    passLockId: null,
    passLockT: 0,
  };
}

export function createGame(opts: CreateGameOptions = {}): Game {
  const homeIdx = opts.home ?? 0;
  const awayIdx = opts.away ?? 1;
  const attract = opts.attract ?? false;
  const twoPlayer = opts.twoPlayer ?? false;
  const humanTeam: 0 | 1 | -1 = opts.humanTeam ?? (attract ? -1 : 0);
  const minutes = opts.minutes ?? 3;
  const homeTeam = TEAMS[homeIdx] ?? TEAMS[0];
  const awayTeam = TEAMS[awayIdx] ?? TEAMS[1];
  const homeForm: FormationId = opts.formation ?? "2-3-1";
  const awayForm: FormationId =
    opts.awayFormation ?? (["2-3-1", "3-2-1", "2-2-2", "1-3-2"][awayIdx % 4] as FormationId);

  const g: Game = {
    attract,
    twoPlayer,
    phase: "kickoff",
    phaseTime: 0,
    time: 0,
    matchTime: 0,
    half: 1,
    halfLength: (minutes * 60) / 2,
    stoppageSec: 0,
    stoppageDisplayMin: 0,
    firstHalfKickoff: 0,
    kickoffTeam: 0,
    humanTeam,
    difficulty: opts.difficulty ?? "pro",
    weather: opts.weather ?? "night",
    formation: [homeForm, awayForm],
    mentality: ["balanced", "balanced"],
    cameraMode: opts.cameraMode ?? "broadcast",
    teams: [homeTeam, awayTeam],
    kits: resolveKits(homeTeam, awayTeam),
    players: [],
    referee: {
      x: CX,
      y: CY - 130,
      vx: 0,
      vy: 0,
      fx: 0,
      fy: 1,
      anim: 0,
      moveBlend: 0,
      cardT: 0,
      cardColor: null,
    },
    ball: {
      x: CX,
      y: CY,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      ownerId: null,
      lastKickerId: null,
      prevKickerId: null,
      prevKickerTeam: null,
      prevKickTime: -10,
      lastTouchTeam: null,
      noCatchUntil: 0,
      noCatchPlayerId: null,
      rot: 0,
      rotY: 0,
      perfectShot: false,
      shotSpeedKmh: 0,
      trail: [],
    },
    particles: [],
    turfMarks: [],
    events: [],
    toast: null,
    toastSeq: 1,
    commentary: `${homeTeam.name} vs ${awayTeam.name} — ready for kick-off!`,
    commentaryT: 3.5,
    goalTeam: null,
    goalScorerId: null,
    goalStage: "none",
    goalPostFramesLeft: 0,
    goalLog: [],
    cardLog: [],
    restart: null,
    offsideExempt: false,
    ctrl: [makeCtrl(), makeCtrl()],
    aiChaser: [-1, -1],
    aiSecond: [-1, -1],
    kickGrace: 0,
    woodworkCd: 0,
    hitstop: 0,
    snapBuf: [],
    replay: null,
    goalCelebrate: 0,
    netRipple: null,
    shake: 0,
    camera: { x: CX, y: CY, zoom: 1 },
    stats: {
      goals: [0, 0],
      shots: [0, 0],
      onTarget: [0, 0],
      saves: [0, 0],
      tackles: [0, 0],
      fouls: [0, 0],
      corners: [0, 0],
      yellows: [0, 0],
      reds: [0, 0],
      possessionMs: [0, 0],
      passes: [0, 0],
      passesCompleted: [0, 0],
    },
    offside: null,
    uiVersion: 0,
    lastSecond: -1,
    flashGoal: 0,
    crowdExcite: 0.25,
    lastPassTeam: null,
    lastPassTime: -10,
    passTargetId: null,
  };

  for (const team of [0, 1] as const) {
    const tDef = g.teams[team];
    const slots = FORMATIONS[g.formation[team]].slots;
    const ratingScale = 0.88 + ((tDef.rating - 80) / 15) * 0.16; // ~0.90..1.04
    slots.forEach((slot, i) => {
      const member = tDef.roster[i] ?? tDef.roster[0];
      const homeX = team === 0 ? slot.x : WORLD_W - slot.x;
      const homeY = slot.y;
      const role = slot.role;
      const pace =
        ratingScale * (role === "fwd" ? 1.05 : role === "mid" ? 1.01 : role === "def" ? 0.97 : 0.95);
      const shooting =
        ratingScale * (role === "fwd" ? 1.08 : role === "mid" ? 0.96 : role === "def" ? 0.78 : 0.65);
      const passing =
        ratingScale * (role === "mid" ? 1.06 : role === "def" ? 0.96 : role === "fwd" ? 0.94 : 0.92);
      const defending =
        ratingScale * (role === "def" ? 1.08 : role === "mid" ? 0.94 : role === "gk" ? 1.05 : 0.78);

      const p: Player = {
        // Match-local roster IDs are identical in a host and its guest shell.
        id: g.players.length + 1,
        team,
        idx: i,
        role,
        num: member.num,
        name: member.name,
        x: homeX,
        y: homeY,
        vx: 0,
        vy: 0,
        fx: team === 0 ? 1 : -1,
        fy: 0,
        homeX,
        homeY,
        radius: PLAYER_R,
        stamina: 1,
        sprinting: false,
        kickCd: 0,
        tackleCd: 0,
        skillCd: 0,
        skillT: 0,
        stunT: 0,
        slideT: 0,
        slideDx: 1,
        slideDy: 0,
        slideHit: false,
        diveT: 0,
        diveDx: 1,
        diveDy: 0,
        kickAnim: 0,
        jumpZ: 0,
        jumpVz: 0,
        celebrateT: 0,
        anim: Math.random() * 6,
        think: Math.random() * 0.25,
        pace,
        shooting,
        passing,
        defending,
        skin: member.skin,
        hair: member.hair,
        hairStyle: member.hairStyle,
        moveBlend: 0,
        yellowCards: 0,
        sentOff: false,
        mGoals: 0,
        mAssists: 0,
        mSaves: 0,
        mTackles: 0,
        mPasses: 0,
        mShots: 0,
        spX: homeX,
        spY: homeY,
      };
      g.players.push(p);
    });
  }

  setupKickoff(g, 0);
  return g;
}

export function createAttractGame(): Game {
  const a = Math.floor(Math.random() * TEAMS.length);
  let b = Math.floor(Math.random() * TEAMS.length);
  if (b === a) b = (b + 1) % TEAMS.length;
  const weathers: Weather[] = ["day", "sunset", "night", "rain"];
  return createGame({
    home: a,
    away: b,
    difficulty: "pro",
    minutes: 3,
    weather: weathers[Math.floor(Math.random() * weathers.length)],
    cameraMode: "wide",
    attract: true,
    humanTeam: -1,
  });
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

function isHumanTeam(g: Game, team: 0 | 1): boolean {
  if (g.attract) return false;
  if (g.twoPlayer) return true;
  return g.humanTeam === team;
}

function setPhase(g: Game, phase: Phase) {
  g.phase = phase;
  g.phaseTime = 0;
  g.uiVersion++;
}

function showToast(
  g: Game,
  title: string,
  sub: string,
  kind: Toast["kind"],
  dur = 1.35,
  badge?: string,
) {
  g.toast = { id: g.toastSeq++, title, sub, badge, kind, t: dur, dur };
  g.uiVersion++;
}

function setCommentary(g: Game, text: string, dur = 3.2) {
  g.commentary = text;
  g.commentaryT = dur;
  g.uiVersion++;
}

function playerById(g: Game, id: number | null | undefined): Player | null {
  if (id == null) return null;
  const p = g.players.find((pl) => pl.id === id) ?? null;
  return p && !p.sentOff ? p : null;
}

function activePlayers(g: Game, team?: 0 | 1): Player[] {
  return g.players.filter((p) => !p.sentOff && (team === undefined || p.team === team));
}

function findGK(g: Game, team: 0 | 1): Player {
  const gk = g.players.find((p) => p.team === team && p.role === "gk" && !p.sentOff);
  return gk ?? activePlayers(g, team)[0];
}

function nearestOpponent(g: Game, p: Player): Player | null {
  let best: Player | null = null;
  let bd = Infinity;
  for (const o of g.players) {
    if (o.sentOff || o.team === p.team) continue;
    const d = dist(p.x, p.y, o.x, o.y);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

function nearestOppDist(g: Game, p: Player): number {
  const o = nearestOpponent(g, p);
  return o ? dist(p.x, p.y, o.x, o.y) : 999;
}

function addStoppage(g: Game, displayMins: number) {
  g.stoppageDisplayMin = clamp(g.stoppageDisplayMin + displayMins, 0, 5);
  g.stoppageSec = (g.stoppageDisplayMin / 45) * g.halfLength;
}

function canKickBall(g: Game, p: Player): boolean {
  const b = g.ball;
  if (p.sentOff || p.stunT > 0 || p.slideT > 0 || p.kickCd > 0) return false;
  if (b.ownerId === p.id) return true;
  if (b.ownerId != null) return false;
  const d = dist(p.x, p.y, b.x, b.y);
  return d < p.radius + BALL_R + 20 && b.z < 68;
}

function inPenaltyBox(x: number, y: number, defendingTeam: 0 | 1): boolean {
  if (Math.abs(y - CY) > PENALTY_BOX.h / 2) return false;
  if (defendingTeam === 0) return x >= PITCH.left && x <= PITCH.left + PENALTY_BOX.w;
  return x <= PITCH.right && x >= PITCH.right - PENALTY_BOX.w;
}

// ------------------------------------------------------------
// Particles & Turf Marks
// ------------------------------------------------------------

function addParticle(g: Game, p: Particle) {
  if (g.particles.length < 560) g.particles.push(p);
}

export function spawnDust(g: Game, x: number, y: number, n = 8) {
  const wet = WEATHER_PRESETS[g.weather].rain;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 35 + Math.random() * 120;
    addParticle(g, {
      kind: wet ? "splash" : "dust",
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s * 0.65,
      life: 0.35 + Math.random() * 0.3,
      maxLife: 0.65,
      size: 3.5 + Math.random() * 6,
      color: wet ? "195, 232, 255" : "212, 200, 174",
      rot: 0,
      vr: 0,
      grav: wet ? 140 : -24,
    });
  }
}

function spawnGrass(g: Game, x: number, y: number, dirX: number, dirY: number, n = 6) {
  for (let i = 0; i < n; i++) {
    const spread = (Math.random() - 0.5) * 1.4;
    const baseA = Math.atan2(dirY, dirX) + spread;
    const s = 55 + Math.random() * 150;
    addParticle(g, {
      kind: "grass",
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 6,
      vx: Math.cos(baseA) * s,
      vy: Math.sin(baseA) * s - 40,
      life: 0.3 + Math.random() * 0.35,
      maxLife: 0.65,
      size: 3 + Math.random() * 4,
      color: i % 2 === 0 ? "#4ade80" : "#15803d",
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 12,
      grav: 260,
    });
  }
}

export function spawnSpark(g: Game, x: number, y: number, color = "#fde68a", n = 12) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 120 + Math.random() * 280;
    addParticle(g, {
      kind: "spark",
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.22 + Math.random() * 0.24,
      maxLife: 0.46,
      size: 2 + Math.random() * 2.5,
      color,
      rot: 0,
      vr: 0,
      grav: 220,
    });
  }
}

function spawnCallout(g: Game, x: number, y: number, text: string, color = "#fde047") {
  addParticle(g, {
    kind: "callout",
    x,
    y: y - 24,
    vx: 0,
    vy: -42,
    life: 0.95,
    maxLife: 0.95,
    size: 16,
    color,
    rot: 0,
    vr: 0,
    grav: 18,
    text,
  });
}

function spawnGoalConfetti(g: Game, x: number, y: number, team: 0 | 1) {
  const kit = g.kits[team];
  const colors = [kit.primary, kit.secondary, "#facc15", "#ffffff", "#4ade80", "#38bdf8"];
  for (let i = 0; i < 160; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.0;
    const s = 180 + Math.random() * 480;
    addParticle(g, {
      kind: Math.random() < 0.22 ? "star" : "confetti",
      x: x + (Math.random() - 0.5) * 40,
      y: y + (Math.random() - 0.5) * 30,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 1.5 + Math.random() * 1.5,
      maxLife: 3,
      size: 4 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 14,
      grav: 400 + Math.random() * 150,
    });
  }
  for (let i = 0; i < 3; i++) {
    addParticle(g, {
      kind: "ring",
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.55 + i * 0.16,
      maxLife: 0.88,
      size: 14 + i * 18,
      color: i % 2 ? "#fde047" : "#ffffff",
      rot: 0,
      vr: 0,
      grav: 0,
    });
  }
}

function addTurfMark(g: Game, x1: number, y1: number, x2: number, y2: number, width = 7) {
  if (g.turfMarks.length > 90) g.turfMarks.shift();
  g.turfMarks.push({ x1, y1, x2, y2, life: 22, maxLife: 22, width });
}

function updateParticles(g: Game, dt: number) {
  const ps = g.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) {
      ps.splice(i, 1);
      continue;
    }
    p.vy += p.grav * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    if (p.kind === "confetti" || p.kind === "star") p.vx *= Math.exp(-0.65 * dt);
  }
  for (let i = g.turfMarks.length - 1; i >= 0; i--) {
    g.turfMarks[i].life -= dt;
    if (g.turfMarks[i].life <= 0) g.turfMarks.splice(i, 1);
  }
  // Ball trail decay
  const tr = g.ball.trail;
  for (let i = tr.length - 1; i >= 0; i--) {
    tr[i].life -= dt * 3.8;
    if (tr[i].life <= 0) tr.splice(i, 1);
  }
}

// ------------------------------------------------------------
// Match (re)starts & set-piece positioning
// ------------------------------------------------------------

function clearControls(g: Game) {
  for (const c of g.ctrl) {
    c.charging = false;
    c.charge = 0;
    c.aimPreview = null;
    c.passTargetId = null;
    c.passLockId = null;
    c.passLockT = 0;
  }
}

function resetPositions(g: Game) {
  for (const p of g.players) {
    if (p.sentOff) continue;
    p.x = p.homeX;
    p.y = p.homeY;
    p.spX = p.homeX;
    p.spY = p.homeY;
    p.vx = 0;
    p.vy = 0;
    p.slideT = 0;
    p.slideHit = false;
    p.diveT = 0;
    p.skillT = 0;
    p.stunT = 0;
    p.kickAnim = 0;
    p.jumpZ = 0;
    p.jumpVz = 0;
    p.celebrateT = 0;
    p.kickCd = 0;
    p.tackleCd = 0;
    p.stamina = Math.max(p.stamina, 0.85);
    p.sprinting = false;
    p.fx = p.team === 0 ? 1 : -1;
    p.fy = 0;
  }
}

export function setupKickoff(g: Game, kickingTeam: 0 | 1) {
  g.kickoffTeam = kickingTeam;
  resetPositions(g);
  const dir = ATTACK_DIR(kickingTeam);

  // Pick kicker (forward preferred, else closest outfielder)
  const kickTeamOuts = activePlayers(g, kickingTeam).filter((p) => p.role !== "gk");
  const kicker =
    kickTeamOuts.find((p) => p.role === "fwd") ?? kickTeamOuts[kickTeamOuts.length - 1] ?? findGK(g, kickingTeam);

  kicker.x = CX - dir * (PLAYER_R + BALL_R + 5);
  kicker.y = CY;
  kicker.spX = kicker.x;
  kicker.spY = kicker.y;
  kicker.fx = dir;
  kicker.fy = 0;

  // Enforce strict kickoff law: everyone in own half, opponents outside center circle.
  for (const p of g.players) {
    if (p.sentOff || p.id === kicker.id) continue;
    const pDir = ATTACK_DIR(p.team);
    // Keep strictly inside own half
    if ((p.x - CX) * pDir > -26) {
      p.x = CX - pDir * 34;
    }
    // Opponents must stay outside center circle
    if (p.team !== kickingTeam) {
      const d = dist(p.x, p.y, CX, CY);
      if (d < CENTER_CIRCLE_R + 22) {
        const ang = Math.atan2(p.y - CY, p.x - CX);
        const safeAng = Math.cos(ang) * pDir > 0 ? Math.PI - ang : ang;
        p.x = CX + Math.cos(safeAng) * (CENTER_CIRCLE_R + 26);
        p.y = CY + Math.sin(safeAng) * (CENTER_CIRCLE_R + 26);
      }
    }
    p.spX = p.x;
    p.spY = p.y;
  }

  g.kickGrace = 0.85;
  const b = g.ball;
  b.x = CX;
  b.y = CY;
  b.z = 0;
  b.vx = b.vy = b.vz = b.spin = 0;
  b.ownerId = kicker.id;
  b.lastKickerId = null;
  b.prevKickerId = null;
  b.prevKickerTeam = null;
  b.lastTouchTeam = null;
  b.noCatchUntil = 0;
  b.noCatchPlayerId = null;
  b.perfectShot = false;
  b.trail = [];

  g.offside = null;
  g.offsideExempt = false;
  g.lastPassTeam = null;
  g.passTargetId = null;
  g.goalTeam = null;
  g.goalScorerId = null;
  g.goalStage = "none";
  g.goalPostFramesLeft = 0;
  g.replay = null;
  g.snapBuf = [];
  g.netRipple = null;
  g.goalCelebrate = 0;
  clearControls(g);

  g.restart = { kind: "kickoff", team: kickingTeam, x: CX, y: CY, t: 0.9, takerId: kicker.id };
  g.ctrl[kickingTeam].controlledId = kicker.id;
  const otherTeam = (1 - kickingTeam) as 0 | 1;
  const otherFwd =
    activePlayers(g, otherTeam).find((p) => p.role === "fwd") ?? activePlayers(g, otherTeam)[1];
  if (otherFwd) g.ctrl[otherTeam].controlledId = otherFwd.id;

  setPhase(g, "kickoff");
  showToast(g, "KICK OFF", g.teams[kickingTeam].name, "info", 0.95);
  g.events.push({ type: "whistle", dur: 0.18 });
}

function startRestart(
  g: Game,
  kind: "throw" | "corner" | "goalkick" | "freekick" | "penalty",
  team: 0 | 1,
  x: number,
  y: number,
  customSub?: string,
) {
  const dir = ATTACK_DIR(team);
  const defTeam = (1 - team) as 0 | 1;

  let taker: Player;
  if (kind === "goalkick") {
    taker = findGK(g, team);
  } else if (kind === "penalty") {
    const outs = activePlayers(g, team).filter((p) => p.role !== "gk");
    outs.sort((a, b) => b.shooting - a.shooting);
    taker = outs[0] ?? findGK(g, team);
  } else {
    const outs = activePlayers(g, team).filter((p) => p.role !== "gk");
    outs.sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y));
    taker = outs[0] ?? findGK(g, team);
  }

  // Position taker neatly behind the spot
  if (kind === "penalty") {
    taker.x = x - dir * 28;
    taker.y = y;
    taker.fx = dir;
    taker.fy = 0;
  } else {
    const insideX = clamp(x, PITCH.left + 18, PITCH.right - 18);
    const insideY = clamp(y, PITCH.top + 18, PITCH.bottom - 18);
    taker.x = insideX - (kind === "goalkick" ? dir * 16 : 0);
    taker.y = insideY;
    const toCx = CX - taker.x;
    const toCy = CY - taker.y;
    const tl = Math.hypot(toCx, toCy) || 1;
    taker.fx = toCx / tl;
    taker.fy = toCy / tl;
  }
  taker.vx = taker.vy = 0;
  taker.slideT = 0;
  taker.diveT = 0;
  taker.stunT = 0;
  taker.spX = taker.x;
  taker.spY = taker.y;

  // Authentic tactical positioning for everyone else
  const attOuts = activePlayers(g, team).filter((p) => p.id !== taker.id && p.role !== "gk");
  const defOuts = activePlayers(g, defTeam).filter((p) => p.role !== "gk");
  const defGk = findGK(g, defTeam);
  const attGk = findGK(g, team);

  if (attGk.id !== taker.id) {
    attGk.spX = attGk.homeX;
    attGk.spY = CY;
  }
  defGk.spX = OWN_GOAL_X(defTeam) + ATTACK_DIR(defTeam) * 20;
  defGk.spY = CY;

  if (kind === "corner") {
    g.stats.corners[team]++;
    const gx = ATTACK_GOAL_X(team);
    const boxSpots = [
      [gx - dir * 78, CY - 46],
      [gx - dir * 92, CY + 42],
      [gx - dir * 124, CY - 8],
      [gx - dir * 168, CY + (y < CY ? -95 : 95)],
      [CX + dir * 40, CY],
    ];
    attOuts.forEach((p, i) => {
      const s = boxSpots[i % boxSpots.length];
      p.spX = s[0];
      p.spY = s[1];
    });
    defOuts.forEach((p, i) => {
      const s = boxSpots[i % boxSpots.length];
      p.spX = s[0] + dir * 24;
      p.spY = s[1] + (i % 2 === 0 ? -12 : 12);
    });
  } else if (kind === "penalty") {
    const gx = ATTACK_GOAL_X(team);
    const edgeX = gx - dir * (PENALTY_BOX.w + 38);
    attOuts.forEach((p, i) => {
      p.spX = edgeX - dir * (i % 2) * 22;
      p.spY = CY + (i - 2) * 62;
      p.x = p.spX;
      p.y = p.spY;
    });
    defOuts.forEach((p, i) => {
      p.spX = edgeX - dir * 12;
      p.spY = CY + (i - 2) * 68 + 18;
      p.x = p.spX;
      p.y = p.spY;
    });
    defGk.x = gx - dir * 14;
    defGk.y = CY;
    defGk.spX = defGk.x;
    defGk.spY = defGk.y;
  } else if (kind === "freekick") {
    const gx = ATTACK_GOAL_X(team);
    const toGx = gx - x;
    const toGy = CY - y;
    const gl = Math.hypot(toGx, toGy) || 1;
    const ux = toGx / gl;
    const uy = toGy / gl;
    // Form a 2-man wall if within shooting distance
    const makeWall = gl < 440;
    attOuts.forEach((p, i) => {
      p.spX = clamp(p.homeX + (x - CX) * 0.35 + dir * 40, PITCH.left + 80, PITCH.right - 80);
      p.spY = clamp(p.homeY + (i % 2 === 0 ? -25 : 25), PITCH.top + 45, PITCH.bottom - 45);
    });
    defOuts.forEach((p, i) => {
      if (makeWall && i < 2) {
        const px = -uy;
        const py = ux;
        const off = (i === 0 ? -13 : 13);
        p.spX = clamp(x + ux * 112 + px * off, PITCH.left + 50, PITCH.right - 50);
        p.spY = clamp(y + uy * 112 + py * off, PITCH.top + 40, PITCH.bottom - 40);
      } else {
        p.spX = clamp(p.homeX + (x - CX) * 0.3, PITCH.left + 70, PITCH.right - 70);
        p.spY = p.homeY;
        if (dist(p.spX, p.spY, x, y) < 120) p.spX += dir * 90;
      }
    });
  } else {
    // Throw-in or goal kick
    for (const p of [...attOuts, ...defOuts]) {
      p.spX = clamp(p.homeX + (x - CX) * 0.25, PITCH.left + 70, PITCH.right - 70);
      p.spY = clamp(p.homeY + (y - CY) * 0.18, PITCH.top + 40, PITCH.bottom - 40);
      if (p.team !== team && dist(p.spX, p.spY, x, y) < 110) {
        const a = Math.atan2(p.spY - y, p.spX - x);
        p.spX = clamp(x + Math.cos(a) * 125, PITCH.left + 60, PITCH.right - 60);
        p.spY = clamp(y + Math.sin(a) * 125, PITCH.top + 40, PITCH.bottom - 40);
      }
    }
    // Give throw-in taker a close teammate option
    if (kind === "throw" && attOuts[0]) {
      attOuts[0].spX = clamp(x + dir * 75, PITCH.left + 80, PITCH.right - 80);
      attOuts[0].spY = clamp(y + (y < CY ? 82 : -82), PITCH.top + 45, PITCH.bottom - 45);
    }
  }

  const b = g.ball;
  b.x = x;
  b.y = y;
  b.z = 0;
  b.vx = b.vy = b.vz = b.spin = 0;
  b.ownerId = taker.id;
  b.lastKickerId = null;
  b.noCatchUntil = 0;
  b.noCatchPlayerId = null;
  b.perfectShot = false;
  b.trail = [];

  g.offside = null;
  g.offsideExempt = isOffsideExemptRestart(kind);
  g.lastPassTeam = null;
  g.passTargetId = null;
  g.kickGrace = 0.65;
  clearControls(g);
  g.restart = {
    kind,
    team,
    x,
    y,
    t: kind === "penalty" ? 1.35 : 0.9,
    takerId: taker.id,
  };
  g.ctrl[team].controlledId = taker.id;
  setPhase(g, "restart");

  const titles: Record<typeof kind, string> = {
    throw: "THROW IN",
    corner: "CORNER KICK",
    goalkick: "GOAL KICK",
    freekick: "FREE KICK",
    penalty: "PENALTY!",
  };
  showToast(
    g,
    titles[kind],
    customSub ?? g.teams[team].name,
    kind === "penalty" || kind === "freekick" ? "warn" : "info",
    kind === "penalty" ? 1.4 : 0.95,
  );
  g.events.push({ type: kind === "penalty" ? "whistleFoul" : "whistle", dur: 0.14 });
}

// ------------------------------------------------------------
// Goals, Replay & Half-time
// ------------------------------------------------------------

function pushSnap(g: Game) {
  const b = g.ball;
  g.snapBuf.push({
    players: g.players.map((p) => ({
      x: p.x,
      y: p.y,
      fx: p.fx,
      fy: p.fy,
      anim: p.anim,
      slideT: p.slideT,
      slideDx: p.slideDx,
      slideDy: p.slideDy,
      diveT: p.diveT,
      diveDx: p.diveDx,
      diveDy: p.diveDy,
      kickAnim: p.kickAnim,
      jumpZ: p.jumpZ,
      skillT: p.skillT,
      stunT: p.stunT,
      celebrateT: p.celebrateT,
      moveBlend: p.moveBlend,
      sentOff: p.sentOff,
    })),
    ball: {
      x: b.x,
      y: b.y,
      z: b.z,
      rot: b.rot,
      vx: b.vx,
      vy: b.vy,
      vz: b.vz,
      perfectShot: b.perfectShot,
    },
    netAmp: g.netRipple ? g.netRipple.amp : 0,
    netTeam: g.netRipple ? g.netRipple.team : null,
    netY: g.netRipple ? g.netRipple.impactY : CY,
    time: g.time,
  });
  if (g.snapBuf.length > SNAP_CAP) g.snapBuf.splice(0, g.snapBuf.length - SNAP_CAP);
}

/** Visual-only goal impact FX (confetti + net ripple + flash + hitstop). Exported for netplay guests. */
export function goalFx(g: Game, team: 0 | 1, impactY: number = CY, amp = 1.15) {
  const gx = ATTACK_GOAL_X(team);
  g.netRipple = {
    team,
    impactY: clamp(impactY, CY - GOAL.half + 10, CY + GOAL.half - 10),
    amp,
    vel: 0,
    t: 0,
  };
  g.shake = 1.0;
  g.flashGoal = 0.75;
  g.hitstop = Math.max(g.hitstop, 0.045);
  g.crowdExcite = 1;
  spawnGoalConfetti(g, gx, clamp(impactY, CY - 50, CY + 50), team);
}

function scoreGoal(g: Game, team: 0 | 1) {
  const b = g.ball;
  g.stats.goals[team]++;
  g.goalTeam = team;
  g.goalStage = "celebrate";
  g.goalCelebrate = 0;
  g.goalPostFramesLeft = 34; // record ~0.55s of ball rippling the net for replay
  clearControls(g);

  // Determine scorer & assist
  const kicker = g.players.find((p) => p.id === b.lastKickerId) ?? null;
  let scorerName = g.teams[team].short;
  let scorerNum = 9;
  let tag: string | undefined;
  let assistName: string | undefined;

  if (kicker && kicker.team === team) {
    scorerName = kicker.name;
    scorerNum = kicker.num;
    kicker.mGoals++;
    kicker.celebrateT = 3.2;
    g.goalScorerId = kicker.id;
    if (b.perfectShot) tag = "PERFECT";
    else if (kicker.jumpZ > 6 || b.z > 28) tag = "HEADER";
    // Check assist
    if (
      b.prevKickerId != null &&
      b.prevKickerId !== kicker.id &&
      b.prevKickerTeam === team &&
      g.time - b.prevKickTime < 6.5
    ) {
      const assister = g.players.find((p) => p.id === b.prevKickerId);
      if (assister) {
        assister.mAssists++;
        assistName = assister.name;
      }
    }
  } else if (kicker && kicker.team !== team) {
    scorerName = kicker.name;
    scorerNum = kicker.num;
    tag = "OWN GOAL";
    g.goalScorerId = null;
  }

  const clk = getBroadcastClock(g);
  const speedKmh = Math.max(42, Math.round(b.shotSpeedKmh || Math.hypot(b.vx, b.vy) * 0.125));
  g.goalLog.push({
    team,
    minute: Math.max(1, clk.min),
    scorer: scorerName,
    scorerNum,
    assist: assistName,
    speedKmh,
    tag,
  });

  // Immediate visceral impact!
  goalFx(g, team, b.y, clamp(Math.hypot(b.vx, b.vy) / 680, 0.55, 1.35));
  addStoppage(g, 1);

  const subLine =
    tag === "OWN GOAL"
      ? `${scorerName.toUpperCase()} (OG) · ${Math.max(1, clk.min)}'`
      : `${scorerName.toUpperCase()} #${scorerNum} · ${Math.max(1, clk.min)}'${assistName ? ` · ast. ${assistName}` : ""}`;
  showToast(g, "GOAL!", subLine, "goal", 2.0, `${speedKmh} KM/H${tag && tag !== "OWN GOAL" ? ` · ${tag}` : ""}`);
  setCommentary(
    g,
    tag === "OWN GOAL"
      ? `Oh no! ${scorerName} turns it into his own net!`
      : `GOOOAL! ${scorerName} fires ${g.teams[team].name} ahead at ${speedKmh} km/h!`,
    4.5,
  );
  g.events.push({ type: "goal", team });
  setPhase(g, "goal");
}

export function skipReplay(g: Game) {
  if (g.phase !== "goal" || g.goalTeam == null) return;
  if (g.goalStage === "replay" || g.goalCelebrate > 0.6) {
    setupKickoff(g, (1 - g.goalTeam) as 0 | 1);
  }
}

function endHalf(g: Game) {
  clearControls(g);
  if (g.half === 1) {
    setPhase(g, "halftime");
    g.events.push({ type: "whistleHalf" });
    setCommentary(g, `Half-time! ${g.teams[0].short} ${g.stats.goals[0]}–${g.stats.goals[1]} ${g.teams[1].short}.`, 4);
  } else {
    setPhase(g, "fulltime");
    g.events.push({ type: "whistleFull" });
    setCommentary(g, `Full-time whistle! ${g.teams[0].name} ${g.stats.goals[0]}–${g.stats.goals[1]} ${g.teams[1].name}.`, 6);
  }
}

export function startSecondHalf(g: Game) {
  if (g.phase !== "halftime") return;
  g.half = 2;
  g.matchTime = 0;
  g.stoppageSec = 0;
  g.stoppageDisplayMin = 0;
  g.lastSecond = -1;
  // Slightly refresh stamina at the break
  for (const p of g.players) p.stamina = Math.min(1, p.stamina + 0.35);
  setupKickoff(g, (1 - g.firstHalfKickoff) as 0 | 1);
}

export function setTeamMentality(g: Game, team: 0 | 1, m: Mentality) {
  g.mentality[team] = m;
  g.uiVersion++;
}

export function toggleCameraMode(g: Game) {
  g.cameraMode = nextCameraMode(g.cameraMode);
  g.uiVersion++;
}

/** Pause or resume the instant replay. Visual playback state only; never touches live match state. */
export function toggleReplayPause(g: Game) {
  if (!g.replay) return;
  g.replay.paused = !g.replay.paused;
  g.uiVersion++;
}

// ------------------------------------------------------------
// Kicks, Passing, Shooting, Skill Moves & Tackles
// ------------------------------------------------------------

interface KickOpts {
  vz?: number;
  z?: number;
  spin?: number;
  perfect?: boolean;
  isPass?: boolean;
}

function launchKick(g: Game, p: Player, tx: number, ty: number, speed: number, opts: KickOpts = {}) {
  const b = g.ball;
  const dx = tx - b.x;
  const dy = ty - b.y;
  const d = Math.hypot(dx, dy) || 1;

  // Track assist chain
  if (b.lastKickerId != null && b.lastKickerId !== p.id) {
    const prev = g.players.find((pl) => pl.id === b.lastKickerId);
    if (prev && prev.team === p.team) {
      b.prevKickerId = prev.id;
      b.prevKickerTeam = prev.team;
      b.prevKickTime = g.time;
    }
  }

  b.ownerId = null;
  b.lastKickerId = p.id;
  b.lastTouchTeam = p.team;
  b.noCatchUntil = g.time + 0.14;
  b.noCatchPlayerId = p.id;
  b.vx = (dx / d) * speed;
  b.vy = (dy / d) * speed;
  b.z = opts.z ?? b.z;
  b.vz = opts.vz ?? 0;
  b.spin = opts.spin ?? 0;
  b.perfectShot = !!opts.perfect;
  b.shotSpeedKmh = Math.round(speed * 0.125);
  p.fx = dx / d;
  p.fy = dy / d;
  p.kickCd = Math.max(p.kickCd, 0.22);
  p.kickAnim = 1;

  if (opts.isPass) {
    g.lastPassTeam = p.team;
    g.lastPassTime = g.time;
  } else {
    g.lastPassTeam = null;
    g.passTargetId = null;
  }

  spawnGrass(g, b.x, b.y, -p.fx, -p.fy, opts.perfect ? 10 : 4);
}

function registerOffside(g: Game, p: Player) {
  // The first kick from a throw-in, corner or goal kick cannot be offside.
  if (g.offsideExempt) {
    g.offsideExempt = false;
    g.offside = null;
    return;
  }
  const ids = offsidePositionIds(g, p);
  if (ids.length === 0) {
    g.offside = null;
    return;
  }
  g.offside = {
    team: p.team,
    ids,
    linePos: offsideLineDepth(g, p.team),
    time: g.time,
  };
}

/** Lock the cursor onto the intended receiver while the pass is in flight. */
function lockPassReceiver(g: Game, p: Player, t: Player) {
  if (!isHumanTeam(g, p.team) || t.role === "gk") return;
  const c = g.ctrl[p.team];
  c.controlledId = t.id;
  c.passLockId = t.id;
  c.passLockT = 1.1;
}

/** Offset a kick target perpendicular to the kicking direction. */
function applyKickSpread(p: Player, tx: number, ty: number, magnitude: number): [number, number] {
  if (magnitude <= 0) return [tx, ty];
  const dx = tx - p.x;
  const dy = ty - p.y;
  const l = Math.hypot(dx, dy) || 1;
  const off = (Math.random() * 2 - 1) * magnitude;
  return [tx - (dy / l) * off, ty + (dx / l) * off];
}

/** Passing / composure error in pixels from skill, stamina and pressure. */
function passError(g: Game, p: Player, base: number): number {
  const skill = clamp(p.passing, 0.7, 1.15);
  const pressured = nearestOppDist(g, p) < 58 ? 9 : 0;
  const mul = isHumanTeam(g, p.team) ? 0.82 : 1;
  return ((1.12 - skill) * base + (1 - p.stamina) * 26 + pressured) * mul * (0.55 + Math.random() * 0.9);
}

function selectPassTarget(g: Game, p: Player, aimX: number, aimY: number, isAI = false): Player | null {
  const dir = ATTACK_DIR(p.team);
  let best: Player | null = null;
  let bestScore = -Infinity;
  const alignWeight = isAI ? 170 : 380;

  for (const q of g.players) {
    if (q.sentOff || q.team !== p.team || q.id === p.id || q.role === "gk") continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const align = (dx / d) * aimX + (dy / d) * aimY;
    const forward = dx * dir;

    let openness = 200;
    let laneBlock = 0;
    for (const o of g.players) {
      if (o.sentOff || o.team === p.team) continue;
      const od = Math.hypot(q.x - o.x, q.y - o.y);
      if (od < openness) openness = od;
      // Opponents close to the passer do not block the lane beyond it.
      if (Math.hypot(p.x - o.x, p.y - o.y) < d - 16) {
        const segD = pointToSegDist(o.x, o.y, p.x, p.y, q.x, q.y);
        if (segD < 34) laneBlock += (34 - segD) * 7;
      }
    }

    let score =
      align * alignWeight +
      forward * (isAI ? 0.3 : 0.42) +
      Math.min(openness, 160) * 1.25 -
      laneBlock -
      d * 0.16;
    if (isAI && openness < 52) score -= (52 - openness) * 3;
    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }
  if (!best) {
    const gk = findGK(g, p.team);
    if (gk.id !== p.id) return gk;
  }
  return best;
}

function executeGroundPass(g: Game, p: Player, t: Player) {
  const d0 = dist(p.x, p.y, t.x, t.y) || 1;
  const speed =
    clamp(270 + Math.min(d0, 900) * 0.95, 360, 860) *
    (0.9 + clamp(p.passing, 0.7, 1.15) * 0.1) *
    (0.9 + p.stamina * 0.1);
  const lead = clamp(d0 / speed, 0.06, 0.3);
  let tx = t.x + clamp(t.vx * lead, -50, 50);
  let ty = t.y + clamp(t.vy * lead, -50, 50);
  [tx, ty] = applyKickSpread(p, tx, ty, passError(g, p, 32));
  const isAerial = g.ball.z > 22;
  if (isAerial) {
    p.jumpVz = 220;
    spawnCallout(g, p.x, p.y, "HEADER!", "#e0f2fe");
  }
  launchKick(g, p, tx, ty, speed, { isPass: true, vz: isAerial ? 60 : 0 });
  p.kickCd = 0.22;
  p.mPasses++;
  g.stats.passes[p.team]++;
  g.passTargetId = t.id;
  g.events.push({ type: "pass", power: clamp(speed / 860, 0, 1) });
  lockPassReceiver(g, p, t);
  registerOffside(g, p);
}

function executeThrough(g: Game, p: Player, t: Player) {
  const dir = ATTACK_DIR(p.team);
  const goalX = ATTACK_GOAL_X(p.team);
  const dGoal = (goalX - p.x) * dir;
  const isWideCross = dGoal < 300 && Math.abs(p.y - CY) > 150;

  let tx: number;
  let ty: number;
  let vz: number;
  let spin = 0;

  if (isWideCross) {
    // Whip a curling cross into the penalty spot area!
    tx = goalX - dir * 108;
    ty = CY + (p.y < CY ? 26 : -26);
    vz = 320;
    spin = (p.y < CY ? 1 : -1) * dir * 1.4;
    setCommentary(g, `${p.name} whips a dangerous cross into the box!`, 2.4);
  } else {
    tx = clamp(t.x + clamp(t.vx * 0.24, -65, 65) + dir * 92, PITCH.left + 40, PITCH.right - 40);
    ty = clamp(t.y + clamp(t.vy * 0.22, -55, 55) + clamp((CY - t.y) * 0.14, -40, 40), PITCH.top + 36, PITCH.bottom - 36);
    vz = 260;
  }

  [tx, ty] = applyKickSpread(p, tx, ty, passError(g, p, 44));
  const d = dist(p.x, p.y, tx, ty) || 1;
  const speed =
    clamp(340 + Math.min(d, 800) * 0.62, 440, 840) *
    (0.92 + clamp(p.passing, 0.7, 1.15) * 0.08) *
    (0.88 + p.stamina * 0.12);
  launchKick(g, p, tx, ty, speed, { vz, spin, isPass: true });
  p.kickCd = 0.26;
  p.mPasses++;
  g.stats.passes[p.team]++;
  g.passTargetId = t.id;
  g.events.push({ type: "pass", power: 0.88 });
  lockPassReceiver(g, p, t);
  registerOffside(g, p);
}

function defaultSmartCorner(g: Game, team: 0 | 1, p: Player): number {
  const gk = findGK(g, (1 - team) as 0 | 1);
  if (gk.y < CY - 10) return 0.76;
  if (gk.y > CY + 10) return -0.76;
  return p.y < CY ? 0.72 : -0.72;
}

function computeAimPreview(p: Player, charge: number, aimY: number) {
  const dir = ATTACK_DIR(p.team);
  const targetX = ATTACK_GOAL_X(p.team) + dir * 12;
  const targetY = CY + aimY * GOAL.half * 0.84;
  const perfect = charge >= 0.72 && charge <= 0.88;
  const curve = aimY * 0.9 * (0.4 + charge * 0.6);
  return { x: targetX, y: targetY, power: charge, curve, perfect };
}

function executeShot(g: Game, p: Player, power01: number, aimY: number, isHuman: boolean) {
  const dir = ATTACK_DIR(p.team);
  const goalX = ATTACK_GOAL_X(p.team);
  const diff = DIFFICULTY[g.difficulty];
  const perfect = isHuman && power01 >= 0.72 && power01 <= 0.88;
  const overcooked = isHuman && power01 > 0.96;

  const errorMul = isHuman ? (perfect ? 0.22 : 0.58) : diff.error;
  const dGoal = Math.abs(goalX - p.x);
  const spread = (1 - Math.min(power01, 0.85)) * 18 * errorMul + 4 * errorMul + (dGoal / 340) * 14 * errorMul;
  const targetY = CY + aimY * GOAL.half * 0.84 + (Math.random() - 0.5) * spread;

  const isAerial = g.ball.z > 20;
  let speed = (620 + power01 * 420) * (0.92 + p.shooting * 0.1);
  if (perfect) speed *= 1.13;
  if (isAerial) speed *= 1.07;

  // Pick the height the ball should reach at the goal line, then solve the
  // launch velocity for that height under gravity. Normal shots stay under
  // the bar; overcooked shots climb over it; poor accuracy can hit the bar.
  let targetHeight: number;
  if (overcooked) {
    targetHeight = GOAL.height + 14 + Math.random() * 38;
  } else if (isAerial) {
    targetHeight = 14 + Math.random() * 22;
  } else {
    const heightError = (Math.random() - 0.5) * (8 * errorMul + (dGoal / 340) * 24 * errorMul);
    targetHeight = clamp(24 + power01 * 26 + heightError, 8, GOAL.height + 26);
  }
  const aimX = goalX + dir * 14;
  const flightDist = Math.max(24, Math.abs(aimX - g.ball.x));
  const tFlight = Math.max(0.055, flightDist / speed);
  const BALL_GRAVITY = 1420;
  const vz = clamp((targetHeight - g.ball.z + 0.5 * BALL_GRAVITY * tFlight * tFlight) / tFlight, -60, 640);

  if (perfect) {
    g.hitstop = 0.032;
    spawnCallout(g, p.x, p.y, "PERFECT!", "#fde047");
    spawnSpark(g, g.ball.x, g.ball.y, "#fde047", 14);
  }
  if (isAerial) {
    p.jumpVz = 260;
    spawnCallout(g, p.x, p.y, g.ball.z > 34 ? "HEADER!" : "VOLLEY!", "#38bdf8");
  }

  // Natural finesse curl that bends INTO the aimed corner
  const spin = aimY * dir * (0.35 + power01 * 0.45) * (perfect ? 1.25 : 1);
  const preCompY = targetY - aimY * clamp(dGoal * 0.08, 4, 28);
  launchKick(g, p, aimX, preCompY, speed, { vz, spin, perfect });
  p.kickCd = 0.32;
  p.mShots++;
  g.stats.shots[p.team]++;
  if (Math.abs(targetY - CY) < GOAL.half - 6 && targetHeight < GOAL.height - 2 && !overcooked) {
    g.stats.onTarget[p.team]++;
  }
  g.events.push({ type: perfect ? "perfectShoot" : "shoot", power: power01 });
  g.shake = Math.max(g.shake, perfect ? 0.32 : 0.1 + power01 * 0.14);
  // A shot is playing the ball: snapshot offside attackers in case a rebound
  // falls to one of them. registerOffside also consumes any restart exemption.
  registerOffside(g, p);
  if (dGoal < 360) {
    setCommentary(
      g,
      perfect ? `${p.name} unleashes a thunderbolt!` : `${p.name} strikes from range!`,
      2.2,
    );
  }
}

function doSkillMove(g: Game, p: Player, input: InputState) {
  if (p.skillCd > 0 || p.slideT > 0 || p.stunT > 0 || g.phase !== "playing") return;
  p.skillCd = 1.6;
  p.skillT = 0.28;
  const ml = Math.hypot(input.mx, input.my);
  if (ml > 0.2) {
    p.fx = input.mx / ml;
    p.fy = input.my / ml;
  }
  p.vx = p.fx * 430;
  p.vy = p.fy * 430;
  g.events.push({ type: "skill" });
  spawnDust(g, p.x, p.y, 6);
  spawnCallout(g, p.x, p.y, "FEINT!", "#a7f3d0");
}

function issueCard(g: Game, offender: Player, color: "yellow" | "red") {
  const clk = getBroadcastClock(g);
  const min = Math.max(1, clk.min);
  if (color === "yellow") {
    offender.yellowCards++;
    g.stats.yellows[offender.team]++;
    if (offender.yellowCards >= 2) {
      offender.sentOff = true;
      g.stats.reds[offender.team]++;
      g.cardLog.push({ team: offender.team, minute: min, player: offender.name, num: offender.num, color: "red" });
      g.referee.cardColor = "red";
      g.referee.cardT = 1.9;
      showToast(g, "RED CARD!", `${offender.name} #${offender.num} · Second yellow!`, "red", 1.75);
      setCommentary(g, `SENT OFF! ${offender.name} picks up a second yellow card!`, 3.5);
    } else {
      g.cardLog.push({ team: offender.team, minute: min, player: offender.name, num: offender.num, color: "yellow" });
      g.referee.cardColor = "yellow";
      g.referee.cardT = 1.6;
      showToast(g, "YELLOW CARD", `${offender.name} #${offender.num} · ${g.teams[offender.team].short}`, "yellow", 1.45);
      setCommentary(g, `The referee books ${offender.name} for a reckless challenge.`, 3.0);
    }
  } else {
    offender.sentOff = true;
    g.stats.reds[offender.team]++;
    g.cardLog.push({ team: offender.team, minute: min, player: offender.name, num: offender.num, color: "red" });
    g.referee.cardColor = "red";
    g.referee.cardT = 1.9;
    showToast(g, "RED CARD!", `${offender.name} #${offender.num} · Sent off!`, "red", 1.75);
    setCommentary(g, `Straight red! ${offender.name} is dismissed!`, 3.5);
  }
  g.events.push({ type: "card" });
  addStoppage(g, 1);
}

/** Award a free kick or penalty, book the offender when `cardChance` hits. */
function commitFoul(g: Game, offender: Player, victim: Player, cardChance: number, sub: string): boolean {
  if (g.phase !== "playing") return false;
  victim.stunT = Math.max(victim.stunT, 0.55);
  g.stats.fouls[offender.team]++;
  g.offside = null;
  if (inPenaltyBox(victim.x, victim.y, offender.team)) {
    const spotX = OWN_GOAL_X(offender.team) + ATTACK_DIR(offender.team) * PENALTY_BOX.spotDist;
    startRestart(g, "penalty", victim.team, spotX, CY, sub);
    if (Math.random() < Math.max(cardChance, 0.34)) issueCard(g, offender, "yellow");
  } else {
    startRestart(
      g,
      "freekick",
      victim.team,
      clamp(victim.x, PITCH.left + 40, PITCH.right - 40),
      clamp(victim.y, PITCH.top + 40, PITCH.bottom - 40),
      sub,
    );
    if (Math.random() < cardChance) issueCard(g, offender, "yellow");
  }
  return true;
}

function releasePassLock(g: Game, team: 0 | 1 | null | undefined) {
  if (team == null) return;
  const c = g.ctrl[team];
  c.passLockId = null;
  c.passLockT = 0;
}

function clearLooseBallOffside(g: Game, lostTeam: 0 | 1) {
  if (g.offside && g.offside.team === lostTeam) g.offside = null;
  g.passTargetId = null;
  g.lastPassTeam = null;
  releasePassLock(g, lostTeam);
}

function doStandingTackle(g: Game, p: Player) {
  if (p.tackleCd > 0 || g.phase !== "playing" || g.kickGrace > 0 || p.stunT > 0) return;
  const b = g.ball;
  const owner = playerById(g, b.ownerId);
  if (owner && owner.team !== p.team && dist(p.x, p.y, owner.x, owner.y) < 38) {
    p.tackleCd = 0.55;
    p.kickAnim = 0.7;
    if (owner.skillT > 0) return; // dodged by skill move!
    const chance = clamp(0.46 * p.defending, 0.25, 0.72);
    if (Math.random() < chance) {
      b.ownerId = p.id;
      b.lastTouchTeam = p.team;
      b.lastKickerId = p.id;
      owner.stunT = 0.35;
      p.mTackles++;
      g.stats.tackles[p.team]++;
      g.events.push({ type: "win" });
      spawnDust(g, b.x, b.y, 6);
      clearLooseBallOffside(g, owner.team);
    } else if (Math.random() < clamp((1 - p.defending) * 0.1 + 0.045, 0.045, 0.16)) {
      // Mistimed standing challenge: no contact with the ball, tripped the carrier.
      commitFoul(g, p, owner, 0.12, `Foul by ${p.name}`);
    }
  }
}

function doSlideTackle(g: Game, p: Player) {
  if (p.tackleCd > 0 || g.phase !== "playing" || g.kickGrace > 0 || p.stunT > 0) return;
  const wetBoost = WEATHER_PRESETS[g.weather].slideBoost;
  p.tackleCd = 0.92;
  p.slideT = 0.28 * wetBoost;
  p.slideDx = p.fx;
  p.slideDy = p.fy;
  p.slideHit = false;
  g.events.push({ type: "tackle" });
  spawnDust(g, p.x, p.y, 8);
  spawnGrass(g, p.x, p.y, -p.fx, -p.fy, 7);
}

function checkSlideImpact(g: Game, p: Player) {
  if (p.slideT <= 0 || p.slideHit || g.phase !== "playing") return;
  const b = g.ball;
  const owner = playerById(g, b.ownerId);
  if (owner && owner.team !== p.team && dist(p.x, p.y, owner.x, owner.y) < 36) {
    p.slideHit = true;
    if (owner.skillT > 0) {
      spawnCallout(g, owner.x, owner.y, "DODGED!", "#67e8f9");
      return;
    }
    // Check angle: sliding from behind the ball carrier is riskier (foul chance!)
    const toOwnerX = owner.x - p.x;
    const toOwnerY = owner.y - p.y;
    const d = Math.hypot(toOwnerX, toOwnerY) || 1;
    const nx = toOwnerX / d;
    const ny = toOwnerY / d;
    const fromBehind = nx * owner.fx + ny * owner.fy > 0.55;

    const diff = DIFFICULTY[g.difficulty];
    const mul = isHumanTeam(g, p.team) ? 1.0 : diff.tackle;
    const cleanChance = clamp((fromBehind ? 0.34 : 0.68) * mul * p.defending, 0.2, 0.88);

    if (Math.random() < cleanChance) {
      // Clean tackle!
      b.ownerId = null;
      b.vx = nx * 210 + p.slideDx * 180;
      b.vy = ny * 210 + p.slideDy * 180;
      b.vz = 130;
      b.z = Math.max(b.z, 5);
      b.lastKickerId = p.id;
      b.lastTouchTeam = p.team;
      b.noCatchUntil = g.time + 0.2;
      b.noCatchPlayerId = owner.id;
      owner.stunT = 0.42;
      p.mTackles++;
      g.stats.tackles[p.team]++;
      g.shake = Math.max(g.shake, 0.22);
      spawnDust(g, owner.x, owner.y, 12);
      spawnGrass(g, owner.x, owner.y, nx, ny, 8);
      g.events.push({ type: "win" });
      clearLooseBallOffside(g, owner.team);
    } else if (fromBehind && Math.random() < 0.34) {
      // Foul from behind, punished with a free kick or penalty.
      owner.stunT = 0.85;
      commitFoul(g, p, owner, inPenaltyBox(owner.x, owner.y, p.team) ? 0.5 : 0.26, `Foul by ${p.name}`);
    }
  } else if (!owner && dist(p.x, p.y, b.x, b.y) < 30 && b.z < 30) {
    p.slideHit = true;
    launchKick(g, p, p.x + p.slideDx * 140, p.y + p.slideDy * 140, 460, { vz: 75 });
  }
}

// ------------------------------------------------------------
// Movement & Collisions
// ------------------------------------------------------------

function movePlayer(
  g: Game,
  p: Player,
  dx: number,
  dy: number,
  sprintWanted: boolean,
  dt: number,
) {
  if (p.sentOff) return;
  p.kickCd = Math.max(0, p.kickCd - dt);
  p.tackleCd = Math.max(0, p.tackleCd - dt);
  p.skillCd = Math.max(0, p.skillCd - dt);
  p.skillT = Math.max(0, p.skillT - dt);
  p.stunT = Math.max(0, p.stunT - dt);
  p.kickAnim = Math.max(0, p.kickAnim - dt * 5.2);
  p.celebrateT = Math.max(0, p.celebrateT - dt);
  p.think -= dt;

  // Vertical jump physics (headers, celebrations)
  if (p.jumpZ > 0 || p.jumpVz > 0) {
    p.jumpVz -= 980 * dt;
    p.jumpZ += p.jumpVz * dt;
    if (p.jumpZ <= 0) {
      p.jumpZ = 0;
      p.jumpVz = 0;
    }
  }

  const diff = DIFFICULTY[g.difficulty];
  const base = p.role === "gk" ? 262 : 272;
  // Only scale AI opponent speed by difficulty — keep human team crisp & fair!
  const isHuman = isHumanTeam(g, p.team);
  const diffMul = isHuman ? 1.0 : p.role === "gk" ? diff.save * 0.96 : diff.aiSpeed;
  const hasBall = g.ball.ownerId === p.id;
  const dribbleMul = hasBall ? 0.94 : 1.0;

  const inputMag = Math.hypot(dx, dy);
  const canSprint = sprintWanted && p.stamina > 0.04 && inputMag > 0.05 && p.stunT <= 0;
  p.sprinting = canSprint;
  let maxSp = base * p.pace * diffMul * dribbleMul * (canSprint ? 1.3 : 1);
  // Progressive fatigue below 30% stamina, then a sharper drop late on.
  if (p.stamina < 0.3) maxSp *= lerp(0.84, 1, p.stamina / 0.3);
  if (p.skillT > 0) maxSp *= 1.34;
  if (p.stunT > 0) maxSp *= 0.2;
  const curSp = Math.hypot(p.vx, p.vy);
  // Turning sharply at speed costs momentum; slow turns stay crisp.
  if (inputMag > 0.05 && curSp > 140 && p.slideT <= 0) {
    const align = (p.vx * dx + p.vy * dy) / (curSp * inputMag || 1);
    if (align < 0.1) maxSp *= 0.78;
    else if (align < 0.45) maxSp *= 0.9;
  }

  let tvx = dx * maxSp;
  let tvy = dy * maxSp;
  const prevX = p.x;
  const prevY = p.y;

  if (p.slideT > 0) {
    p.slideT -= dt;
    const slideSp = 560 * WEATHER_PRESETS[g.weather].slideBoost * clamp(p.slideT / 0.22 + 0.35, 0.35, 1);
    tvx = p.slideDx * slideSp;
    tvy = p.slideDy * slideSp;
  }

  // Slower to accelerate, quicker to shed speed when the stick is released.
  const rate = p.slideT > 0 ? 22 : inputMag > 0.05 ? (curSp < maxSp * 0.75 ? 11.5 : 16) : 19;
  const k = Math.min(1, rate * dt);
  p.vx += (tvx - p.vx) * k;
  p.vy += (tvy - p.vy) * k;
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  if (p.slideT > 0 && Math.random() < 0.7) {
    addTurfMark(g, prevX, prevY + 6, p.x, p.y + 6, 8);
    if (Math.random() < 0.45) spawnDust(g, p.x, p.y + 6, 1);
  }
  if (canSprint && Math.random() < 0.12) {
    spawnGrass(g, p.x, p.y + 8, -p.fx, -p.fy, 1);
  }

  if (canSprint) p.stamina = clamp(p.stamina - 0.11 * dt, 0, 1);
  else p.stamina = clamp(p.stamina + 0.09 * dt, 0, 1);

  const sp = Math.hypot(p.vx, p.vy);
  if (sp > 24 && p.slideT <= 0 && p.stunT <= 0) {
    const tx = p.vx / sp;
    const ty = p.vy / sp;
    const fk = Math.min(1, 16 * dt);
    p.fx = lerp(p.fx, tx, fk);
    p.fy = lerp(p.fy, ty, fk);
    const fl = Math.hypot(p.fx, p.fy) || 1;
    p.fx /= fl;
    p.fy /= fl;
  }
  p.anim += sp * dt * 0.056;
  p.moveBlend = lerp(p.moveBlend, clamp(sp / 250, 0, 1), Math.min(1, 12 * dt));

  p.x = clamp(p.x, PITCH.left - 34, PITCH.right + 34);
  p.y = clamp(p.y, PITCH.top - 22, PITCH.bottom + 22);

  checkSlideImpact(g, p);
}

function resolvePlayerCollisions(g: Game) {
  const ps = g.players;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (a.sentOff) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (b.sentOff) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = a.radius + b.radius - 2;
      if (d < min && d > 0.0001) {
        const nx = dx / d;
        const ny = dy / d;
        const overlap = min - d;
        const aSlide = a.slideT > 0;
        const bSlide = b.slideT > 0;
        const ma = aSlide ? 2.2 : 1;
        const mb = bSlide ? 2.2 : 1;
        const sum = ma + mb;
        // Heavier sliding/existing player pushes the lighter one further.
        a.x -= nx * overlap * (mb / sum);
        a.y -= ny * overlap * (mb / sum);
        b.x += nx * overlap * (ma / sum);
        b.y += ny * overlap * (ma / sum);

        // Exchange momentum along the contact normal when closing down.
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing > 0 && !(aSlide && bSlide)) {
          const impulse = closing * 0.55;
          a.vx -= nx * impulse * (mb / sum);
          a.vy -= ny * impulse * (mb / sum);
          b.vx += nx * impulse * (ma / sum);
          b.vy += ny * impulse * (ma / sum);
        }

        // Shoulder-to-shoulder: a strong legal charge can knock the ball loose.
        if (
          !aSlide &&
          !bSlide &&
          g.phase === "playing" &&
          g.kickGrace <= 0 &&
          closing > 95 &&
          g.ball.ownerId != null &&
          g.ball.z < 26
        ) {
          const aOwns = g.ball.ownerId === a.id;
          const bOwns = g.ball.ownerId === b.id;
          if (aOwns !== bOwns) {
            const owner = aOwns ? a : b;
            const chal = aOwns ? b : a;
            if (owner.team !== chal.team && chal.tackleCd <= 0 && chal.stunT <= 0 && owner.skillT <= 0) {
              const chance = 0.0075 * clamp(chal.defending, 0.7, 1.15);
              if (Math.random() < chance) {
                const bll = g.ball;
                const towardDef = aOwns ? 1 : -1;
                bll.ownerId = null;
                bll.vx = chal.vx * 0.6 + nx * towardDef * 110 + chal.fx * 40;
                bll.vy = chal.vy * 0.6 + ny * towardDef * 110 + chal.fy * 40;
                bll.vz = 35;
                bll.z = Math.max(bll.z, 4);
                bll.spin = 0;
                bll.perfectShot = false;
                bll.noCatchUntil = g.time + 0.16;
                bll.noCatchPlayerId = owner.id;
                bll.lastTouchTeam = chal.team;
                bll.lastKickerId = chal.id;
                owner.stunT = Math.max(owner.stunT, 0.18);
                chal.tackleCd = 0.9;
                chal.mTackles++;
                g.stats.tackles[chal.team]++;
                g.events.push({ type: "win" });
                spawnDust(g, bll.x, bll.y, 6);
                clearLooseBallOffside(g, owner.team);
              }
            }
          }
        }
      }
    }
    // Goal posts
    const posts = [
      [PITCH.left, CY - GOAL.half],
      [PITCH.left, CY + GOAL.half],
      [PITCH.right, CY - GOAL.half],
      [PITCH.right, CY + GOAL.half],
    ];
    for (const [px, py] of posts) {
      const dx = a.x - px;
      const dy = a.y - py;
      const d = Math.hypot(dx, dy);
      const min = a.radius + GOAL.postR;
      if (d < min && d > 0.001) {
        a.x = px + (dx / d) * min;
        a.y = py + (dy / d) * min;
      }
    }
  }
}

function updateReferee(g: Game, dt: number) {
  const r = g.referee;
  const b = g.ball;
  r.cardT = Math.max(0, r.cardT - dt);
  if (r.cardT <= 0) r.cardColor = null;

  // Classic diagonal system of control, staying ~120px clear of the ball
  let tx = clamp(lerp(CX, b.x, 0.72), PITCH.left + 120, PITCH.right - 120);
  let ty = clamp(b.y + (b.y < CY ? 125 : -125), PITCH.top + 55, PITCH.bottom - 55);
  const db = dist(r.x, r.y, b.x, b.y);
  if (db < 85) {
    const a = Math.atan2(r.y - b.y, r.x - b.x);
    tx = clamp(b.x + Math.cos(a) * 115, PITCH.left + 80, PITCH.right - 80);
    ty = clamp(b.y + Math.sin(a) * 115, PITCH.top + 45, PITCH.bottom - 45);
  }
  const dx = tx - r.x;
  const dy = ty - r.y;
  const d = Math.hypot(dx, dy);
  const maxSp = 215;
  const tvx = d > 10 ? (dx / d) * maxSp : 0;
  const tvy = d > 10 ? (dy / d) * maxSp : 0;
  r.vx += (tvx - r.vx) * Math.min(1, 7 * dt);
  r.vy += (tvy - r.vy) * Math.min(1, 7 * dt);
  r.x += r.vx * dt;
  r.y += r.vy * dt;
  const sp = Math.hypot(r.vx, r.vy);
  if (sp > 20) {
    r.fx = lerp(r.fx, r.vx / sp, Math.min(1, 10 * dt));
    r.fy = lerp(r.fy, r.vy / sp, Math.min(1, 10 * dt));
  } else {
    const bx = b.x - r.x;
    const by = b.y - r.y;
    const bl = Math.hypot(bx, by) || 1;
    r.fx = bx / bl;
    r.fy = by / bl;
  }
  r.anim += sp * dt * 0.05;
  r.moveBlend = lerp(r.moveBlend, clamp(sp / 200, 0, 1), Math.min(1, 10 * dt));
}

// ------------------------------------------------------------
// AI
// ------------------------------------------------------------

/** Expire pass-receiver locks when the ball is captured, dead or the timer ends. */
function updatePassLocks(g: Game, dt: number) {
  for (const team of [0, 1] as const) {
    const c = g.ctrl[team];
    if (c.passLockId == null) continue;
    c.passLockT = Math.max(0, c.passLockT - dt);
    const holder = playerById(g, c.passLockId);
    if (!holder || holder.team !== team || holder.role === "gk" || c.passLockT <= 0) {
      c.passLockId = null;
      c.passLockT = 0;
    }
  }
}

/** Allocation-free nearest-two chasers per team, using a short ball prediction. */
function computeChasers(g: Game) {
  const b = g.ball;
  const bx = b.x + clamp(b.vx * 0.1, -40, 40);
  const by = b.y + clamp(b.vy * 0.1, -40, 40);
  for (const team of [0, 1] as const) {
    let first = -1;
    let second = -1;
    let d1 = Infinity;
    let d2 = Infinity;
    const human = isHumanTeam(g, team);
    const ctrlId = g.ctrl[team].controlledId;
    // While our pass is in flight, the passer should not chase his own ball
    // and the intended receiver has a dedicated run-onto-it job.
    const passing = b.ownerId == null && g.lastPassTeam === team && g.time - g.lastPassTime < 1.3;
    for (const p of g.players) {
      if (p.sentOff || p.team !== team || p.role === "gk") continue;
      if (human && p.id === ctrlId) continue;
      if (passing && (p.id === b.lastKickerId || p.id === g.passTargetId)) continue;
      const d = Math.hypot(p.x - bx, p.y - by);
      if (d < d1) {
        d2 = d1;
        second = first;
        d1 = d;
        first = p.id;
      } else if (d < d2) {
        d2 = d;
        second = p.id;
      }
    }
    g.aiChaser[team] = first;
    g.aiSecond[team] = second;
    g.ctrl[team].nextSwitchId = first >= 0 ? first : null;
  }
}

function maybeAutoSwitch(g: Game, team: 0 | 1) {
  if (!isHumanTeam(g, team)) return;
  const b = g.ball;
  const owner = playerById(g, b.ownerId);
  const ctrl = g.ctrl[team];
  if (owner && owner.team === team && owner.role !== "gk") {
    ctrl.controlledId = owner.id;
    return;
  }
  // Keep the cursor on the intended receiver while the pass travels.
  if (ctrl.passLockId != null && ctrl.passLockT > 0) {
    const locked = playerById(g, ctrl.passLockId);
    if (locked && locked.team === team && locked.role !== "gk" && !(owner && owner.team === team)) {
      ctrl.controlledId = locked.id;
      return;
    }
  }
  const cur = playerById(g, ctrl.controlledId);
  const next = playerById(g, ctrl.nextSwitchId);
  if (!cur || cur.role === "gk") {
    if (next) ctrl.controlledId = next.id;
    return;
  }
  if (!next) return;
  const dc = dist(cur.x, cur.y, b.x, b.y);
  const dn = dist(next.x, next.y, b.x, b.y);
  if (dn < dc - 78 || dc > 390) ctrl.controlledId = next.id;
}

function updateGK(g: Game, p: Player, dt: number) {
  const b = g.ball;
  const dir = ATTACK_DIR(p.team);
  const ownX = OWN_GOAL_X(p.team);
  const owner = playerById(g, b.ownerId);

  if (p.diveT > 0) {
    p.diveT -= dt;
    const sp = 490 * (p.diveT > 0.26 ? 1 : Math.max(0.14, p.diveT / 0.26));
    p.vx = p.diveDx * sp;
    p.vy = p.diveDy * sp;
    p.x = clamp(p.x + p.vx * dt, PITCH.left - 8, PITCH.right + 8);
    p.y = clamp(p.y + p.vy * dt, CY - GOAL.half - 34, CY + GOAL.half + 34);
    p.anim += 5 * dt;
    if (p.diveT <= 0) p.kickCd = Math.max(p.kickCd, 0.14);
    return;
  }

  // Launch dramatic dive at fast on-target shots
  if (b.ownerId == null && b.vx * dir < -300) {
    const tHit = (ownX - b.x) / b.vx;
    if (tHit > 0.02 && tHit < 0.52) {
      const py = b.y + b.vy * tHit;
      if (Math.abs(py - CY) < GOAL.half + 26 && dist(p.x, p.y, b.x, b.y) < 195) {
        const tx = ownX + dir * 18;
        const ty = clamp(py, CY - GOAL.half - 6, CY + GOAL.half + 6);
        const ddx = tx - p.x;
        const ddy = ty - p.y;
        const d = Math.hypot(ddx, ddy) || 1;
        if (d > 10) {
          p.diveT = 0.52;
          p.diveDx = ddx / d;
          p.diveDy = ddy / d;
          p.fx = p.diveDx;
          p.fy = p.diveDy;
          return;
        }
      }
    }
  }

  if (owner && owner.id === p.id) {
    if (p.kickCd <= 0) {
      // Safe distribution: prefer open wide/forward teammates
      const t = selectPassTarget(g, p, dir, (Math.random() - 0.5) * 0.8, true);
      if (t) {
        const d = dist(p.x, p.y, t.x, t.y);
        if (d > 340 || nearestOppDist(g, p) < 140) executeThrough(g, p, t);
        else executeGroundPass(g, p, t);
      }
      p.kickCd = 0.5;
    }
    movePlayer(g, p, 0, 0, false, dt);
    return;
  }

  // Narrow the angle on the ball
  const ballDistFromGoal = (b.x - ownX) * dir;
  let tx = ownX + dir * clamp(24 + (ballDistFromGoal < 260 ? 22 : 6), 18, 54);
  let ty = clamp(CY + (b.y - CY) * 0.28, CY - GOAL.half + 14, CY + GOAL.half - 14);

  const towardGoal = b.vx * dir < -25;
  if (towardGoal && ballDistFromGoal < 300 && Math.abs(b.vx) > 40) {
    const tHit = (ownX - b.x) / b.vx;
    const predY = b.y + b.vy * Math.max(0, tHit) * 0.85;
    ty = clamp(predY, CY - GOAL.half + 10, CY + GOAL.half - 10);
    tx = ownX + dir * 20;
  } else if (!owner && inPenaltyBox(b.x, b.y, p.team) && b.z < 78) {
    // Come and claim crosses / loose balls in the six-yard area, but never
    // stray further than ~112 units from the goal line.
    const ahead = (b.x - ownX) * dir;
    if (ahead > -8 && ahead < 118 && dist(p.x, p.y, b.x, b.y) < 190) {
      const reachX = ownX + dir * 112;
      tx = clamp(b.x + b.vx * 0.14, Math.min(ownX, reachX), Math.max(ownX, reachX));
      ty = clamp(b.y + b.vy * 0.14, CY - GOAL.half - 30, CY + GOAL.half + 30);
    }
  }

  const d = dist(p.x, p.y, tx, ty);
  const dx = d > 3 ? (tx - p.x) / d : 0;
  const dy = d > 3 ? (ty - p.y) / d : 0;
  movePlayer(g, p, dx, dy, d > 58, dt);
  if (d <= 6) {
    p.fx = dir;
    p.fy = clamp((b.y - p.y) / 140, -0.5, 0.5);
  }
}

function controlOwnerAI(g: Game, p: Player, dt: number) {
  const dir = ATTACK_DIR(p.team);
  const goalX = ATTACK_GOAL_X(p.team);
  const dGoal = (goalX - p.x) * dir;
  const pressure = nearestOppDist(g, p);
  const diff = DIFFICULTY[g.difficulty];

  // Default: carry ball smartly toward goal, steering away from nearest defender
  const avoid = nearestOpponent(g, p);
  let ax = 0;
  let ay = 0;
  if (avoid && dist(p.x, p.y, avoid.x, avoid.y) < 88) {
    const d = dist(p.x, p.y, avoid.x, avoid.y) || 1;
    const w = (88 - d) / 88;
    ax = ((p.x - avoid.x) / d) * w * 1.1;
    ay = ((p.y - avoid.y) / d) * w * 1.3;
  }
  let dx = dir * 0.95 + ax;
  let dy = clamp((CY - p.y) / 360, -0.65, 0.65) + ay;
  const dl = Math.hypot(dx, dy) || 1;
  dx /= dl;
  dy /= dl;
  let sprint = pressure > 65 && dGoal > 180;

  if (p.kickCd <= 0 && p.think <= 0) {
    p.think = (0.18 + Math.random() * 0.2) / diff.aiReact;

    const inShootZone = dGoal < 370 * p.shooting && Math.abs(p.y - CY) < 240;
    const isWideCross = dGoal < 290 && Math.abs(p.y - CY) > 165;

    if (inShootZone && (dGoal < 240 || pressure < 78 || Math.random() < 0.72)) {
      const otherGk = findGK(g, (1 - p.team) as 0 | 1);
      let aimY = otherGk.y < CY ? 0.78 : -0.78;
      aimY += (Math.random() - 0.5) * 0.38 * diff.error;
      const power = clamp(0.62 + Math.random() * 0.28, 0.55, 0.92);
      executeShot(g, p, power, clamp(aimY, -0.95, 0.95), false);
      p.think = 0.45;
    } else if (isWideCross && Math.random() < 0.55 * diff.passIQ) {
      const t = selectPassTarget(g, p, dir * 0.3, p.y < CY ? 1 : -1, true);
      if (t) executeThrough(g, p, t);
      p.think = 0.35;
    } else if (pressure < 68 || (dGoal > 360 && Math.random() < 0.36 * diff.passIQ)) {
      const t = selectPassTarget(g, p, dir, clamp((CY - p.y) / 300, -0.5, 0.5), true);
      if (t) {
        const forwardGain = (t.x - p.x) * dir;
        if (forwardGain > -30 || pressure < 46) {
          if (forwardGain > 110 && Math.random() < 0.34) executeThrough(g, p, t);
          else executeGroundPass(g, p, t);
          p.think = 0.32;
          dx = 0;
          dy = 0;
        }
      }
    } else if (pressure < 48 && p.skillCd <= 0 && Math.random() < 0.22 * diff.passIQ) {
      doSkillMove(g, p, { mx: dx, my: dy } as InputState);
    }
  }
  movePlayer(g, p, dx, dy, sprint, dt);
}

/** Keep an attacking run onside: never target beyond the second-last defender. */
function clampOnsideTargetX(g: Game, p: Player, tx: number): number {
  const dir = ATTACK_DIR(p.team);
  const limit = CX + dir * (offsideLineDepth(g, p.team) - 8);
  return dir === 1 ? Math.min(tx, limit) : Math.max(tx, limit);
}

/** Walk toward a world point; sprints only when the gap justifies it. */
function moveToPoint(g: Game, p: Player, tx: number, ty: number, dt: number, sprintDist = 140) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d > 6) movePlayer(g, p, dx / d, dy / d, d > sprintDist, dt);
  else movePlayer(g, p, 0, 0, false, dt);
}

function updateAIPlayer(g: Game, p: Player, dt: number) {
  if (p.sentOff) return;
  const b = g.ball;
  if (p.role === "gk") {
    updateGK(g, p, dt);
    return;
  }
  const owner = playerById(g, b.ownerId);
  const iOwn = owner?.id === p.id;
  const teamOwns = owner != null && owner.team === p.team;
  const dir = ATTACK_DIR(p.team);
  const goalX = ATTACK_GOAL_X(p.team);
  const ownX = OWN_GOAL_X(p.team);

  if (iOwn) {
    controlOwnerAI(g, p, dt);
    return;
  }

  // Opportunistic header/volley for AI teammate in the box!
  if (!owner && b.z > 18 && b.z < 64 && dist(p.x, p.y, b.x, b.y) < 34) {
    const dGoal = (goalX - p.x) * dir;
    if (dGoal < 230 && p.kickCd <= 0) {
      executeShot(g, p, 0.78, defaultSmartCorner(g, p.team, p), false);
      return;
    }
  }

  const isChaser = g.aiChaser[p.team] === p.id;
  const isSecond = g.aiSecond[p.team] === p.id;
  const ment = g.mentality[p.team];
  const mentShift = ment === "attacking" ? 95 : ment === "defensive" ? -85 : 0;

  // Primary presser. Applies to human-team AI teammates too, so the player's
  // team wins loose balls back instead of standing in shape.
  if (!teamOwns && isChaser && g.kickGrace <= 0.25) {
    const tx = b.x + b.vx * 0.14;
    const ty = b.y + b.vy * 0.14;
    const d = dist(p.x, p.y, tx, ty);
    const dx = d > 2 ? (tx - p.x) / d : 0;
    const dy = d > 2 ? (ty - p.y) / d : 0;
    if (owner && owner.team !== p.team && dist(p.x, p.y, owner.x, owner.y) < 34 && p.tackleCd <= 0 && p.think <= 0) {
      if (Math.random() < 0.18) doSlideTackle(g, p);
      else doStandingTackle(g, p);
      p.think = 0.42;
    }
    movePlayer(g, p, dx, dy, d > 40, dt);
    return;
  }

  // A pass in flight from our own team is an attacking phase for the
  // non-chasing runners, not a reason to drop into the defensive block.
  const attackingTransition = !teamOwns && g.lastPassTeam === p.team && g.time - g.lastPassTime < 1.3;

  // The intended receiver of a pass in flight runs onto the ball instead of
  // drifting into a generic shape, which makes AI passing connect far more often.
  if (!teamOwns && attackingTransition && g.passTargetId === p.id) {
    const bs = Math.hypot(b.vx, b.vy);
    const lead = clamp(dist(p.x, p.y, b.x, b.y) / Math.max(160, bs), 0, 0.5);
    moveToPoint(g, p, b.x + b.vx * lead * 0.55, b.y + b.vy * lead * 0.55, dt, 40);
    return;
  }

  // Secondary defender cuts the inside lane toward own goal.
  if (!teamOwns && isSecond && !attackingTransition) {
    const tx = lerp(b.x, ownX, 0.24);
    const ty = lerp(b.y, CY, 0.28);
    moveToPoint(g, p, tx, ty, dt, 120);
    return;
  }

  const adv = (b.x - CX) * dir;
  let tx: number;
  let ty: number;

  if (teamOwns || attackingTransition) {
    const inFinalThird = adv > 170;
    if (p.role === "fwd") {
      // Split the centre-backs: near-post and far-post runs into the box.
      if (adv > 80) {
        const nearPost = p.id % 2 === 0;
        const side = nearPost ? (b.y < CY ? -1 : 1) : (b.y < CY ? 1 : -1);
        tx = goalX - dir * (92 + (p.id % 3) * 14);
        ty = CY + side * (nearPost ? 34 : 58) + clamp((p.y - CY) * 0.1, -12, 12);
      } else {
        tx = p.homeX + (b.x - CX) * 0.42 + dir * (58 + mentShift * 0.5);
        ty = lerp(p.homeY, CY, 0.35) + (b.y - CY) * 0.2;
      }
      tx = clamp(clampOnsideTargetX(g, p, tx), PITCH.left + 70, PITCH.right - 70);
      ty = clamp(ty, PITCH.top + 48, PITCH.bottom - 48);
      moveToPoint(g, p, tx, ty, dt, 135);
      return;
    }

    if (p.role === "mid") {
      // One midfielder arrives late at the edge of the box; the others offer
      // a supporting angle behind or beside the ball.
      if (inFinalThird && p.id % 3 === 0) {
        tx = goalX - dir * (185 + (p.id % 2) * 20);
        ty = CY + (p.id % 2 === 0 ? -44 : 44) + (b.y < CY ? -18 : 18);
      } else {
        tx = b.x - dir * 72 + (p.homeX - b.x) * 0.18;
        ty = Math.abs(p.homeY - CY) < 30
          ? b.y + (b.y < CY ? 95 : -95)
          : lerp(p.homeY, b.y, 0.35);
      }
      tx = clamp(clampOnsideTargetX(g, p, tx), PITCH.left + 80, PITCH.right - 80);
      ty = clamp(ty, PITCH.top + 46, PITCH.bottom - 46);
      moveToPoint(g, p, tx, ty, dt, 130);
      return;
    }

    // Defenders stay behind the ball and cover on the ball side.
    const behindBall = CX + (adv - 130) * dir;
    tx = lerp(p.homeX + dir * mentShift * 0.6, behindBall, 0.35);
    ty = lerp(p.homeY, b.y, 0.22);
    tx = clamp(tx, PITCH.left + 80, PITCH.right - 80);
    ty = clamp(ty, PITCH.top + 46, PITCH.bottom - 46);
    moveToPoint(g, p, tx, ty, dt, 155);
    return;
  }

  // Defensive phase: compact block with marking and passing-lane cover.
  if (p.role === "def") {
    const mark = nearestOpponent(g, p);
    if (mark && mark.role !== "gk" && dist(p.x, p.y, mark.x, mark.y) < 300) {
      // Sit goal-side of the nearest attacker and track his movement.
      tx = clamp(lerp(mark.x, ownX, 0.16), PITCH.left + 55, PITCH.right - 55);
      ty = clamp(lerp(mark.y, CY, 0.08), PITCH.top + 44, PITCH.bottom - 44);
    } else {
      tx = clamp(lerp(p.homeX + dir * mentShift * 0.65, b.x - dir * 125, 0.46), PITCH.left + 80, PITCH.right - 80);
      ty = clamp(lerp(p.homeY, b.y, 0.36), PITCH.top + 46, PITCH.bottom - 46);
    }
  } else if (p.role === "mid") {
    // Screen the line from ball to goal; step onto a nearby receiver to block the lane.
    const mark = nearestOpponent(g, p);
    tx = lerp(b.x, ownX, 0.34);
    ty = lerp(b.y, CY, 0.52) + (p.homeY < CY ? -38 : 38);
    if (
      mark &&
      mark.role !== "gk" &&
      dist(p.x, p.y, mark.x, mark.y) < 105 &&
      (mark.x - p.x) * (ownX - p.x) > 0
    ) {
      tx = lerp(mark.x, ownX, 0.12);
      ty = mark.y + (CY - mark.y) * 0.12;
    }
    tx = clamp(tx, PITCH.left + 80, PITCH.right - 80);
    ty = clamp(ty, PITCH.top + 46, PITCH.bottom - 46);
  } else {
    // Forwards hold a high outlet and stay wide for the counter.
    tx = p.homeX + dir * mentShift * 0.4 + (b.x - CX) * 0.22;
    ty = p.homeY + (b.y - CY) * 0.2;
    const halfway = CX + dir * (ment === "defensive" ? 8 : 22);
    tx = dir === 1 ? Math.max(tx, halfway) : Math.min(tx, halfway);
    tx = clamp(tx, PITCH.left + 70, PITCH.right - 70);
    ty = clamp(ty, PITCH.top + 46, PITCH.bottom - 46);
  }
  moveToPoint(g, p, tx, ty, dt, 150);
}

// ------------------------------------------------------------
// Human actions (supports both P1 and P2!)
// ------------------------------------------------------------

function switchToBest(g: Game, team: 0 | 1) {
  const ctrl = g.ctrl[team];
  const b = g.ball;
  const cands = activePlayers(g, team)
    .filter((p) => p.role !== "gk" && p.id !== ctrl.controlledId)
    .sort((a, q) => dist(a.x, a.y, b.x, b.y) - dist(q.x, q.y, b.x, b.y));
  if (cands[0]) {
    ctrl.controlledId = cands[0].id;
    ctrl.charging = false;
    ctrl.charge = 0;
    ctrl.aimPreview = null;
    // A manual switch overrides any pass-receiver lock.
    ctrl.passLockId = null;
    ctrl.passLockT = 0;
    g.events.push({ type: "click" });
  }
}

function getAimDir(p: Player, input: InputState): [number, number] {
  const al = Math.hypot(input.mx, input.my);
  if (al > 0.22) return [input.mx / al, input.my / al];
  return [p.fx, p.fy];
}

function handleHumanTeam(g: Game, team: 0 | 1, input: InputState, dt: number) {
  const ctrl = g.ctrl[team];
  if (input.switchQueued) switchToBest(g, team);

  let p = playerById(g, ctrl.controlledId);
  if (!p || p.team !== team || p.role === "gk") {
    switchToBest(g, team);
    p = playerById(g, ctrl.controlledId);
    if (!p) return;
  }

  const b = g.ball;
  const hasBall = b.ownerId === p.id;
  const kickable = canKickBall(g, p);

  // Update live pass-target preview ring when on the ball
  if (hasBall) {
    const [ax, ay] = getAimDir(p, input);
    const t = selectPassTarget(g, p, ax, ay, false);
    ctrl.passTargetId = t ? t.id : null;
  } else {
    ctrl.passTargetId = null;
  }

  if (input.skillQueued && hasBall) {
    doSkillMove(g, p, input);
  }

  if (input.tackleQueued) {
    if (hasBall) doSkillMove(g, p, input);
    else doSlideTackle(g, p);
  }

  if (input.passQueued) {
    if (kickable) {
      const [ax, ay] = getAimDir(p, input);
      const t = selectPassTarget(g, p, ax, ay, false);
      if (t) {
        executeGroundPass(g, p, t);
        ctrl.controlledId = t.id;
      }
    } else {
      // Off-ball Space: standing poke if close, otherwise smart switch!
      const owner = playerById(g, b.ownerId);
      if (owner && owner.team !== team && dist(p.x, p.y, owner.x, owner.y) < 40) {
        doStandingTackle(g, p);
      } else {
        switchToBest(g, team);
      }
    }
  }

  if (input.throughQueued && kickable) {
    const [ax, ay] = getAimDir(p, input);
    const t = selectPassTarget(g, p, ax, ay, false);
    if (t) {
      executeThrough(g, p, t);
      ctrl.controlledId = t.id;
    }
  }

  // Charge & release shot (properly gated by possession/reach, non-inverted, no flicker!)
  if (input.shootReleaseQueued) {
    if (kickable) {
      const aimY =
        Math.abs(input.my) > 0.16 ? clamp(input.my, -1, 1) * 0.92 : ctrl.lockedAimY;
      const power = ctrl.charge > 0.06 ? clamp(ctrl.charge, 0.25, 1) : 0.56;
      executeShot(g, p, power, aimY, true);
    } else if (!hasBall) {
      doStandingTackle(g, p);
    }
    ctrl.charging = false;
    ctrl.charge = 0;
    ctrl.aimPreview = null;
  } else if (input.shootHeld && kickable) {
    if (!ctrl.charging) {
      ctrl.charging = true;
      ctrl.charge = 0.08;
      ctrl.lockedAimY = defaultSmartCorner(g, team, p);
    } else {
      ctrl.charge = clamp(ctrl.charge + dt / 0.78, 0, 1);
    }
    if (Math.abs(input.my) > 0.16) {
      ctrl.lockedAimY = lerp(ctrl.lockedAimY, clamp(input.my, -1, 1) * 0.92, Math.min(1, 12 * dt));
    }
    ctrl.aimPreview = computeAimPreview(p, ctrl.charge, ctrl.lockedAimY);
  } else {
    ctrl.charging = false;
    ctrl.charge = 0;
    ctrl.aimPreview = null;
  }

  // Move controlled player (re-fetch in case pass switched control)
  const activeP = playerById(g, ctrl.controlledId);
  if (activeP && activeP.team === team) {
    let mx = input.mx;
    let my = input.my;
    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    const slow = ctrl.charging ? 0.55 : 1;
    movePlayer(g, activeP, mx * slow, my * slow, input.sprint && !ctrl.charging, dt);
  }
}

// ------------------------------------------------------------
// Ball: possession, physics, Magnus curve, rules
// ------------------------------------------------------------

function captureBy(g: Game, p: Player) {
  const b = g.ball;
  const completedPass =
    g.lastPassTeam === p.team && g.time - g.lastPassTime < 3.5 && b.lastKickerId !== p.id;
  g.lastPassTeam = null;
  g.passTargetId = null;

  b.ownerId = p.id;
  b.x = p.x + p.fx * (p.radius + BALL_R + 5);
  b.y = p.y + p.fy * (p.radius + BALL_R + 5);
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.spin = 0;
  b.perfectShot = false;
  b.noCatchUntil = 0;
  b.noCatchPlayerId = null;
  b.lastTouchTeam = p.team;
  if (p.role === "gk") p.kickCd = 0.55;

  // Offside evaluation (Law 11: judged when the ball was played, against
  // every attacker who was in an offside position and then touches the ball).
  if (g.offside) {
    const o = g.offside;
    if (g.time - o.time > OFFSIDE_WINDOW || o.team !== p.team) {
      g.offside = null;
    } else {
      const offence = isOffsideOffence(o, p, g.time);
      g.offside = null;
      if (offence) {
        setCommentary(g, `Flag is up! ${p.name} was just offside.`, 2.6);
        startRestart(
          g,
          "freekick",
          (1 - p.team) as 0 | 1,
          clamp(p.x, PITCH.left + 40, PITCH.right - 40),
          clamp(p.y, PITCH.top + 40, PITCH.bottom - 40),
          `${p.name} caught offside`,
        );
        showToast(g, "OFFSIDE!", `${p.name} · ${g.teams[p.team].short}`, "warn", 1.2);
        return;
      }
    }
  }

  for (const c of g.ctrl) {
    c.passLockId = null;
    c.passLockT = 0;
  }
  if (completedPass) g.stats.passesCompleted[p.team]++;
  if (isHumanTeam(g, p.team) && p.role !== "gk") g.ctrl[p.team].controlledId = p.id;
}

function tryCapture(g: Game) {
  const b = g.ball;
  if (b.ownerId != null) return;
  let best: Player | null = null;
  let bd = Infinity;
  for (const p of g.players) {
    if (p.sentOff || p.stunT > 0.15) continue;
    if (g.time < b.noCatchUntil && (b.noCatchPlayerId === p.id || g.time < b.noCatchUntil - 0.06)) {
      continue;
    }
    const reach = p.role === "gk" ? (p.diveT > 0 ? 40 : 34) : p.radius + BALL_R + 7;
    const maxZ = p.role === "gk" ? 58 : 36;
    const d = dist(p.x, p.y, b.x, b.y);
    if (d < reach && b.z < maxZ && d < bd) {
      bd = d;
      best = p;
    }
  }
  if (!best) return;
  const speed = Math.hypot(b.vx, b.vy);

  // Goalkeeper save check
  if (best.role === "gk" && speed > 220 && b.lastTouchTeam !== best.team) {
    if (best.diveT <= 0 && bd > 12) {
      best.diveT = 0.42;
      best.diveDx = (b.x - best.x) / (bd || 1);
      best.diveDy = (b.y - best.y) / (bd || 1);
      best.fx = best.diveDx;
      best.fy = best.diveDy;
    }
    const diff = DIFFICULTY[g.difficulty];
    const gkMul = isHumanTeam(g, best.team) ? 1.0 : diff.save;
    const positioning = clamp(1 - bd / 42, 0, 1);
    let chance = (0.44 + positioning * 0.46) * gkMul * best.defending;
    if (speed > 860) chance -= 0.12;
    if (b.perfectShot) chance -= 0.18;

    if (Math.random() < clamp(chance, 0.08, 0.92)) {
      best.mSaves++;
      g.stats.saves[best.team]++;
      if (speed > 720 || b.perfectShot) {
        // Parry wide away from the goal mouth!
        const outDir = ATTACK_DIR(best.team);
        const wideY = b.y < CY ? -1 : 1;
        b.vx = outDir * 320;
        b.vy = wideY * (340 + Math.random() * 140);
        b.vz = 220;
        b.z = Math.max(b.z, 12);
        b.spin = 0;
        b.perfectShot = false;
        b.noCatchUntil = g.time + 0.34;
        b.noCatchPlayerId = best.id;
        b.lastTouchTeam = best.team;
        b.lastKickerId = best.id;
        const passingTeam = g.lastPassTeam;
        g.lastPassTeam = null;
        g.passTargetId = null;
        releasePassLock(g, passingTeam);
        g.events.push({ type: "save" });
        g.shake = Math.max(g.shake, 0.3);
        g.hitstop = 0.028;
        spawnSpark(g, b.x, b.y, "#e0f2fe", 8);
        showToast(g, "WHAT A SAVE!", best.name.toUpperCase(), "good", 0.95);
        setCommentary(g, `Brilliant fingertip save by ${best.name}!`, 2.6);
      } else {
        captureBy(g, best);
        g.events.push({ type: "save" });
        showToast(g, "SAVED!", best.name.toUpperCase(), "good", 0.75);
        setCommentary(g, `Clean catch by ${best.name}.`, 2.0);
      }
      return;
    }
    return; // beaten!
  }

  // Outfield block on rocket shot
  if (speed > 680 && best.role !== "gk" && b.lastTouchTeam !== best.team) {
    const nx = (b.x - best.x) / (bd || 1);
    const ny = (b.y - best.y) / (bd || 1);
    b.vx = nx * 290 + best.fx * 120;
    b.vy = ny * 290 + best.fy * 120;
    b.vz = 160;
    b.z = Math.max(b.z, 8);
    b.spin *= 0.2;
    b.perfectShot = false;
    b.noCatchUntil = g.time + 0.26;
    b.lastTouchTeam = best.team;
    b.lastKickerId = best.id;
    g.events.push({ type: "kick", power: 0.7 });
    spawnDust(g, b.x, b.y, 6);
    spawnCallout(g, best.x, best.y, "BLOCKED!", "#cbd5e1");
    if (g.offside && g.offside.team !== best.team) g.offside = null;
    const passingTeam = g.lastPassTeam;
    g.lastPassTeam = null;
    g.passTargetId = null;
    releasePassLock(g, passingTeam);
    return;
  }

  captureBy(g, best);
}

/** Vertical post cylinders and horizontal crossbar cylinders in 3D (x, y, z). */
function collideBallPosts(g: Game) {
  const b = g.ball;
  const min = GOAL.postR + BALL_R;
  const postTop = GOAL.height + GOAL.postR;
  const restitution = 1.62; // e = 0.62
  let hit = false;
  let hitX = 0;
  let hitY = 0;
  let label = "OFF THE POST!";

  // Posts are vertical cylinders that stop at crossbar height.
  for (const gx of [PITCH.left, PITCH.right] as const) {
    if (b.z > postTop) continue;
    for (const sy of [-1, 1] as const) {
      const py = CY + sy * GOAL.half;
      const dx = b.x - gx;
      const dy = b.y - py;
      const d = Math.hypot(dx, dy);
      if (d >= min || d <= 0.0001) continue;
      const nx = dx / d;
      const ny = dy / d;
      b.x = gx + nx * min;
      b.y = py + ny * min;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= restitution * vn * nx;
        b.vy -= restitution * vn * ny;
      }
      b.perfectShot = false;
      hit = true;
      hitX = gx + nx * 10;
      hitY = py + ny * 8;
    }
  }

  // Crossbar: horizontal cylinder along y at (goal line, GOAL.height).
  for (const gx of [PITCH.left, PITCH.right] as const) {
    if (Math.abs(b.y - CY) > GOAL.half + GOAL.postR) continue;
    const dx = b.x - gx;
    const dz = b.z - GOAL.height;
    const d = Math.hypot(dx, dz);
    if (d >= min) continue;
    let nx: number;
    let nz: number;
    if (d > 0.0001) {
      nx = dx / d;
      nz = dz / d;
    } else {
      nx = b.vx >= 0 ? 1 : -1;
      nz = 0;
    }
    b.x = gx + nx * min;
    b.z = Math.max(0, GOAL.height + nz * min);
    const vn = b.vx * nx + b.vz * nz;
    if (vn < 0) {
      b.vx -= restitution * vn * nx;
      b.vz -= restitution * vn * nz;
    }
    b.spin *= 0.5;
    b.perfectShot = false;
    hit = true;
    hitX = gx + nx * 10;
    hitY = b.y;
    label = "CROSSBAR!";
  }

  if (!hit) return;
  if (g.woodworkCd > 0) return;
  g.woodworkCd = 0.22;
  g.events.push({ type: "post" });
  g.shake = Math.max(g.shake, 0.36);
  g.hitstop = Math.max(g.hitstop, 0.03);
  spawnSpark(g, hitX, hitY, "#fef08a", 16);
  spawnCallout(g, hitX, hitY - 12, label, "#fde047");
  setCommentary(g, label === "CROSSBAR!" ? "Off the crossbar! So close!" : "Off the woodwork! So close!", 2.5);
}

/** True when a ball at (x,y,z) is inside the legal goal mouth (center test). */
export function inGoalMouth(x: number, y: number, z: number): boolean {
  return (
    Math.abs(y - CY) <= GOAL.half - 2 &&
    z >= 0 &&
    z < GOAL.height &&
    (x >= PITCH.right + BALL_R || x <= PITCH.left - BALL_R)
  );
}

function checkGoalOrOut(g: Game) {
  const b = g.ball;
  // Right goal (scored by team 0)
  if (b.x >= PITCH.right + BALL_R) {
    if (inGoalMouth(b.x, b.y, b.z)) {
      scoreGoal(g, 0);
      return;
    }
    if (b.x > PITCH.right + BALL_R + 4) {
      if (Math.abs(b.y - CY) < GOAL.half + 55 && b.lastTouchTeam === 0) {
        g.events.push({ type: "gasp" });
        setCommentary(g, "Just wide of the target!", 2.0);
      }
      if (b.lastTouchTeam === 0) startRestart(g, "goalkick", 1, PITCH.right - 56, CY);
      else startRestart(g, "corner", 0, PITCH.right - 10, b.y < CY ? PITCH.top + 10 : PITCH.bottom - 10);
      return;
    }
  }
  // Left goal (scored by team 1)
  if (b.x <= PITCH.left - BALL_R) {
    if (inGoalMouth(b.x, b.y, b.z)) {
      scoreGoal(g, 1);
      return;
    }
    if (b.x < PITCH.left - BALL_R - 4) {
      if (Math.abs(b.y - CY) < GOAL.half + 55 && b.lastTouchTeam === 1) {
        g.events.push({ type: "gasp" });
        setCommentary(g, "Agonizingly close! Goes just past the post.", 2.0);
      }
      if (b.lastTouchTeam === 1) startRestart(g, "goalkick", 0, PITCH.left + 56, CY);
      else startRestart(g, "corner", 1, PITCH.left + 10, b.y < CY ? PITCH.top + 10 : PITCH.bottom - 10);
      return;
    }
  }
  if (b.y < PITCH.top - BALL_R) {
    const team = b.lastTouchTeam == null ? 0 : ((1 - b.lastTouchTeam) as 0 | 1);
    startRestart(g, "throw", team, clamp(b.x, PITCH.left + 28, PITCH.right - 28), PITCH.top + 12);
    return;
  }
  if (b.y > PITCH.bottom + BALL_R) {
    const team = b.lastTouchTeam == null ? 0 : ((1 - b.lastTouchTeam) as 0 | 1);
    startRestart(g, "throw", team, clamp(b.x, PITCH.left + 28, PITCH.right - 28), PITCH.bottom - 12);
    return;
  }
}

function updateOwnedBall(g: Game, dt: number) {
  const b = g.ball;
  const p = playerById(g, b.ownerId);
  if (!p) {
    b.ownerId = null;
    return;
  }
  // Subtle dribble push pulse when running
  const sp = Math.hypot(p.vx, p.vy);
  const pulse = sp > 40 ? Math.abs(Math.sin(p.anim * 2)) * (p.sprinting ? 7 : 3.5) : 0;
  if (g.offsideExempt && sp > 80) g.offsideExempt = false; // restart ball is now in play
  const off = p.radius + BALL_R + 4 + pulse;
  const tx = p.x + p.fx * off;
  const ty = p.y + p.fy * off;
  const k = Math.min(1, 24 * dt);
  b.x = lerp(b.x, tx, k);
  b.y = lerp(b.y, ty, k);
  b.z = lerp(b.z, 0, Math.min(1, 18 * dt));
  b.vx = p.vx;
  b.vy = p.vy;
  b.vz = 0;
  b.spin = 0;
  b.lastTouchTeam = p.team;
  b.lastKickerId = p.id;
  b.rot += (sp / BALL_R) * dt * 0.85;

  // Allow dribbling cleanly across the goal line for a tap-in!
  const inMouth = Math.abs(b.y - CY) < GOAL.half - 4;
  if (inMouth && (b.x >= PITCH.right + BALL_R || b.x <= PITCH.left - BALL_R)) {
    checkGoalOrOut(g);
    return;
  }
  // Keep gentle touchline cushion when dribbling (so you don't accidentally run out)
  if (!inMouth) {
    b.x = clamp(b.x, PITCH.left + BALL_R * 0.5, PITCH.right - BALL_R * 0.5);
  }
  b.y = clamp(b.y, PITCH.top + BALL_R * 0.5, PITCH.bottom - BALL_R * 0.5);
}

function updateFreeBall(g: Game, dt: number) {
  const b = g.ball;
  const wp = WEATHER_PRESETS[g.weather];
  // Substep fast balls so they cannot tunnel through the bar, posts or goal line.
  const initialSpeed = Math.hypot(b.vx, b.vy, b.vz);
  const steps = clamp(Math.ceil((initialSpeed * dt) / 6), 1, 8);
  const h = dt / steps;

  for (let step = 0; step < steps; step++) {
    b.vz -= 1420 * h;
    b.z += b.vz * h;
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < 0) {
        const impact = -b.vz;
        b.vz = impact * 0.44;
        if (impact > 180) {
          g.events.push({ type: "bounce", power: clamp(impact / 600, 0.2, 1) });
          if (wp.rain) spawnDust(g, b.x, b.y, 3);
        }
        if (b.vz < 55) b.vz = 0;
      }
    }

    // Magnus lateral curve
    const sp = Math.hypot(b.vx, b.vy);
    if (Math.abs(b.spin) > 0.01 && sp > 80) {
      const px = -b.vy / sp;
      const py = b.vx / sp;
      const accel = b.spin * sp * 0.58;
      b.vx += px * accel * h;
      b.vy += py * accel * h;
      b.spin *= Math.exp(-1.1 * h);
    }

    b.x += b.vx * h;
    b.y += b.vy * h;
    const dragRate = b.z > 2 ? 0.26 : 0.96 * wp.ballDrag;
    const drag = Math.exp(-dragRate * h);
    b.vx *= drag;
    b.vy *= drag;
    if (sp < 6) {
      b.vx = 0;
      b.vy = 0;
      b.perfectShot = false;
    }
    b.rot += (sp / BALL_R) * h * 0.9;

    collideBallPosts(g);
    if (g.phase === "playing") checkGoalOrOut(g);
    if (g.phase !== "playing") return;
  }

  // Record ribbon trail on fast shots & lobs
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > 480 || b.perfectShot) {
    b.trail.push({ x: b.x, y: b.y, z: b.z, life: 1, perfect: b.perfectShot });
    if (b.trail.length > 18) b.trail.shift();
  }

  if (g.phase === "playing" && b.ownerId == null) tryCapture(g);
}

// ------------------------------------------------------------
// Net ripple & Camera
// ------------------------------------------------------------

function updateNetRipple(g: Game, dt: number) {
  const nr = g.netRipple;
  if (!nr) return;
  nr.t += dt;
  // Damped spring oscillation
  const stiffness = 95;
  const damping = 7.5;
  const acc = -stiffness * nr.amp - damping * nr.vel;
  nr.vel += acc * dt;
  nr.amp += nr.vel * dt;
  if (nr.t > 2.0 && Math.abs(nr.amp) < 0.01) g.netRipple = null;
}

function updateCamera(g: Game, dt: number) {
  if (g.replay) {
    const fr = g.replay.frames[clamp(Math.floor(g.replay.i), 0, g.replay.frames.length - 1)];
    const gx = ATTACK_GOAL_X(g.replay.goalTeam);
    const tx = lerp(fr.ball.x, gx, 0.32);
    const ty = lerp(fr.ball.y, CY, 0.45);
    const k = Math.min(1, 7 * dt);
    g.camera.x = lerp(g.camera.x, tx, k);
    g.camera.y = lerp(g.camera.y, ty, k);
    g.camera.zoom = lerp(g.camera.zoom, 1.38, k);
    return;
  }

  const preset = CAMERA_PRESETS[g.cameraMode];
  let tx = CX;
  let ty = CY;
  let tz = 1;
  let smooth = 4.2;
  let maxSpeed = 1100;

  if (g.phase === "goal" && g.goalTeam != null) {
    const scorer = playerById(g, g.goalScorerId);
    const gx = ATTACK_GOAL_X(g.goalTeam);
    tx = scorer ? lerp(scorer.x, gx, 0.35) : lerp(CX, gx, 0.55);
    ty = scorer ? lerp(scorer.y, CY, 0.45) : CY;
    tz = 1.2;
  } else if (!g.attract && preset.followX > 0) {
    // Follow the ball in every live mode (1P, Local VS and online) with a
    // look-ahead target; the speed cap keeps long passes from snapping the view.
    const b = g.ball;
    tx = lerp(CX, b.x + b.vx * preset.lead, preset.followX);
    ty = lerp(CY, b.y + b.vy * preset.lead, preset.followY);
    tz = preset.zoom;
    smooth = preset.smooth;
    maxSpeed = preset.maxSpeed;
  } else if (!g.attract) {
    // wide / tactical: fitted whole-stadium view, centred on the pitch
    tz = preset.zoom;
    smooth = preset.smooth;
    maxSpeed = preset.maxSpeed;
  }

  stepCamera(g.camera, tx, ty, dt, smooth, maxSpeed);
  const kz = Math.min(1, smooth * dt);
  g.camera.zoom = lerp(g.camera.zoom, tz, kz);
}

// ------------------------------------------------------------
// Phase updates
// ------------------------------------------------------------

function updateSetPiece(g: Game, dt: number) {
  const r = g.restart!;
  r.t -= dt;
  for (const p of g.players) {
    if (p.sentOff) continue;
    if (p.id === r.takerId) {
      movePlayer(g, p, 0, 0, false, dt);
    } else {
      const dx = p.spX - p.x;
      const dy = p.spY - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 5) movePlayer(g, p, dx / d, dy / d, d > 140, dt);
      else movePlayer(g, p, 0, 0, false, dt);
    }
  }
  const b = g.ball;
  b.x = r.x;
  b.y = r.y;
  b.z = 0;
  b.vx = b.vy = b.vz = b.spin = 0;
  if (r.t <= 0) {
    g.restart = null;
    setPhase(g, "playing");
  }
}

function updateGoalPhase(g: Game, input1: InputState, input2: InputState, dt: number) {
  if (input1.skipQueued || input2.skipQueued || input1.passQueued || input2.passQueued) {
    if (g.goalStage === "replay" || g.goalCelebrate > 0.7) {
      skipReplay(g);
      return;
    }
  }

  if (g.goalStage === "replay" && g.replay) {
    if (advanceReplay(g.replay, dt)) {
      g.replay = null;
      if (g.goalTeam != null) setupKickoff(g, (1 - g.goalTeam) as 0 | 1);
    }
    return;
  }

  // Live celebration stage!
  g.goalCelebrate += dt;
  updateNetRipple(g, dt);

  // Crowd camera flashes
  if (Math.random() < 0.55) {
    const side = Math.floor(Math.random() * 4);
    let fx = 0;
    let fy = 0;
    if (side === 0) {
      fx = Math.random() * WORLD_W;
      fy = Math.random() * (PITCH.top - 26);
    } else if (side === 1) {
      fx = Math.random() * WORLD_W;
      fy = PITCH.bottom + 26 + Math.random() * (WORLD_H - PITCH.bottom - 26);
    } else if (side === 2) {
      fx = Math.random() * (PITCH.left - 54);
      fy = Math.random() * WORLD_H;
    } else {
      fx = PITCH.right + 54 + Math.random() * (WORLD_W - PITCH.right - 54);
      fy = Math.random() * WORLD_H;
    }
    addParticle(g, {
      kind: "flash",
      x: fx,
      y: fy,
      vx: 0,
      vy: 0,
      life: 0.12 + Math.random() * 0.2,
      maxLife: 0.32,
      size: 2.5 + Math.random() * 3.5,
      color: "#ffffff",
      rot: 0,
      vr: 0,
      grav: 0,
    });
  }

  // Ball settles inside the net
  const b = g.ball;
  b.vz -= 1400 * dt;
  b.z += b.vz * dt;
  if (b.z < 0) {
    b.z = 0;
    b.vz = Math.abs(b.vz) * 0.3;
    if (b.vz < 50) b.vz = 0;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.vx *= Math.exp(-3.2 * dt);
  b.vy *= Math.exp(-3.2 * dt);
  b.rot += (Math.hypot(b.vx, b.vy) / BALL_R) * dt * 0.7;
  if (g.goalTeam != null) {
    const gx = ATTACK_GOAL_X(g.goalTeam);
    const dir = ATTACK_DIR(g.goalTeam);
    const back = gx + dir * (GOAL.depth - 8);
    if ((b.x - back) * dir > 0) {
      b.x = back;
      b.vx *= -0.25;
    }
    b.y = clamp(b.y, CY - GOAL.half + 8, CY + GOAL.half - 8);
  }

  // Scorer sprints toward the corner flag celebrating; teammates jog over!
  const scorer = playerById(g, g.goalScorerId);
  for (const p of g.players) {
    if (p.sentOff) continue;
    if (scorer && p.id === scorer.id && g.goalTeam != null) {
      const cornerX = ATTACK_GOAL_X(g.goalTeam) - ATTACK_DIR(g.goalTeam) * 90;
      const cornerY = scorer.y < CY ? PITCH.top + 60 : PITCH.bottom - 60;
      const dx = cornerX - p.x;
      const dy = cornerY - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 24) movePlayer(g, p, dx / d, dy / d, true, dt);
      else {
        movePlayer(g, p, 0, 0, false, dt);
        if (p.jumpZ === 0 && Math.random() < 0.08) p.jumpVz = 220;
      }
    } else if (scorer && p.team === g.goalTeam && p.role !== "gk") {
      p.celebrateT = 1;
      const dx = scorer.x - p.x;
      const dy = scorer.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 48) movePlayer(g, p, (dx / d) * 0.7, (dy / d) * 0.7, false, dt);
      else movePlayer(g, p, 0, 0, false, dt);
    } else {
      movePlayer(g, p, 0, 0, false, dt);
    }
  }

  // Keep recording post-goal net-ripple frames for the replay!
  if (g.goalPostFramesLeft > 0) {
    pushSnap(g);
    g.goalPostFramesLeft--;
  }

  // After celebration, launch instant replay (skip in attract mode for snappy background)
  if (g.goalCelebrate > 1.85 && g.goalTeam != null) {
    const frames = g.snapBuf.slice(-REPLAY_FRAMES);
    if (!g.attract && frames.length > 40) {
      g.goalStage = "replay";
      g.replay = { frames, i: 0, speed: 0.44, goalTeam: g.goalTeam, paused: false };
      g.toast = null;
      g.uiVersion++;
    } else {
      setupKickoff(g, (1 - g.goalTeam) as 0 | 1);
    }
  }
}

function stepPlaying(g: Game, input1: InputState, input2: InputState, dt: number) {
  g.kickGrace = Math.max(0, g.kickGrace - dt);
  updatePassLocks(g, dt);
  computeChasers(g);
  maybeAutoSwitch(g, 0);
  maybeAutoSwitch(g, 1);

  // A foul or other restart ends the live tick immediately; players must not
  // keep playing (or the new taker pass) after the whistle.
  if (isHumanTeam(g, 0)) {
    handleHumanTeam(g, 0, input1, dt);
    if (g.phase !== "playing") return;
  }
  if (isHumanTeam(g, 1)) {
    handleHumanTeam(g, 1, input2, dt);
    if (g.phase !== "playing") return;
  }

  // Alternate update order each tick so 50/50 tackles have zero team-0 bias
  const flip = (Math.floor(g.time * 60) & 1) === 1;
  const count = g.players.length;
  for (let i = 0; i < count; i++) {
    const p = g.players[flip ? count - 1 - i : i];
    if (p.sentOff) continue;
    if (isHumanTeam(g, p.team) && p.id === g.ctrl[p.team].controlledId) continue;
    updateAIPlayer(g, p, dt);
    if (g.phase !== "playing") return;
  }

  resolvePlayerCollisions(g);
  updateReferee(g, dt);

  const b = g.ball;
  if (b.ownerId != null) updateOwnedBall(g, dt);
  else updateFreeBall(g, dt);

  if (g.phase === "playing") {
    if (b.ownerId != null) {
      const o = playerById(g, b.ownerId);
      if (o) g.stats.possessionMs[o.team] += dt * 1000;
    }
    g.matchTime += dt;
    const clk = getBroadcastClock(g);
    const tick = clk.min * 60 + Math.floor(clk.sec / 5);
    if (tick !== g.lastSecond) {
      g.lastSecond = tick;
      g.uiVersion++;
    }

    const limit = g.halfLength + g.stoppageSec;
    if (g.matchTime >= limit) {
      // Wait briefly if a dangerous shot is in flight inside either penalty box
      const dangerous =
        (inPenaltyBox(b.x, b.y, 0) || inPenaltyBox(b.x, b.y, 1)) &&
        Math.hypot(b.vx, b.vy) > 260 &&
        g.matchTime < limit + 4;
      if (!dangerous) endHalf(g);
    }
  }
}

// ------------------------------------------------------------
// Main entry
// ------------------------------------------------------------

function clearEdges(inp: InputState) {
  inp.passQueued = false;
  inp.throughQueued = false;
  inp.switchQueued = false;
  inp.tackleQueued = false;
  inp.skillQueued = false;
  inp.shootReleaseQueued = false;
  inp.skipQueued = false;
}

export function stepGame(g: Game, input1: InputState, rawDt: number, input2?: InputState) {
  const p2 = input2 ?? input1; // unused unless twoPlayer
  const dt = Math.min(rawDt, 0.05);
  g.time += dt;
  g.woodworkCd = Math.max(0, g.woodworkCd - dt);

  // Hitstop micro-freeze for juicy impact feel
  if (g.hitstop > 0) {
    g.hitstop = Math.max(0, g.hitstop - dt);
    updateParticles(g, dt * 0.35);
    g.shake = Math.max(0, g.shake - dt * 1.2);
    return;
  }

  g.phaseTime += dt;
  updateParticles(g, dt);
  if (g.phase !== "goal") updateNetRipple(g, dt);

  if (g.toast) {
    g.toast.t -= dt;
    if (g.toast.t <= 0) {
      g.toast = null;
      g.uiVersion++;
    }
  }
  if (g.commentaryT > 0) {
    g.commentaryT -= dt;
    if (g.commentaryT <= 0) {
      g.commentary = "";
      g.uiVersion++;
    }
  }
  g.shake = Math.max(0, g.shake - dt * 1.9);
  g.flashGoal = Math.max(0, g.flashGoal - dt * 1.15);

  // Crowd excitement target
  let targetExcite = 0.15;
  if (g.phase === "goal") targetExcite = 1;
  else if (g.phase === "playing") {
    const b = g.ball;
    const dGoal = Math.min(dist(b.x, b.y, PITCH.left, CY), dist(b.x, b.y, PITCH.right, CY));
    targetExcite = clamp(0.14 + (1 - dGoal / 560) * 0.62 + (g.ctrl[0].charging || g.ctrl[1].charging ? 0.15 : 0), 0.12, 0.95);
  }
  g.crowdExcite = lerp(g.crowdExcite, targetExcite, Math.min(1, 2.5 * dt));

  if (g.phase === "halftime" || g.phase === "fulltime") {
    const b = g.ball;
    b.vz -= 1400 * dt;
    b.z += b.vz * dt;
    if (b.z < 0) b.z = 0;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= Math.exp(-1.5 * dt);
    b.vy *= Math.exp(-1.5 * dt);
    for (const p of g.players) movePlayer(g, p, 0, 0, false, dt);
    if (g.attract && g.phase === "halftime" && g.phaseTime > 1.5) {
      startSecondHalf(g);
    }
  } else if (g.phase === "goal") {
    updateGoalPhase(g, input1, input2 ?? ({} as InputState), dt);
  } else if (g.phase === "kickoff" || g.phase === "restart") {
    updateSetPiece(g, dt);
    updateReferee(g, dt);
  } else {
    stepPlaying(g, input1, p2, dt);
  }

  updateCamera(g, dt);

  if (!g.replay && (g.phase === "playing" || g.phase === "kickoff" || g.phase === "restart")) {
    pushSnap(g);
  }

  clearEdges(input1);
  if (input2) clearEdges(input2);
}

// ------------------------------------------------------------
// MOTM & HUD snapshot
// ------------------------------------------------------------

function computeMotm(g: Game): MotmInfo | null {
  let best: Player | null = null;
  let bestScore = -1;
  for (const p of g.players) {
    const raw =
      6.2 +
      p.mGoals * 1.35 +
      p.mAssists * 0.8 +
      p.mSaves * 0.4 +
      Math.min(p.mTackles, 10) * 0.1 +
      Math.min(p.mPasses, 25) * 0.03 +
      Math.min(p.mShots, 10) * 0.07 -
      p.yellowCards * 0.4 -
      (p.sentOff ? 1.5 : 0);
    if (raw > bestScore) {
      bestScore = raw;
      best = p;
    }
  }
  if (!best) return null;
  const parts: string[] = [];
  if (best.mGoals) parts.push(`${best.mGoals}G`);
  if (best.mAssists) parts.push(`${best.mAssists}A`);
  if (best.mSaves) parts.push(`${best.mSaves} SV`);
  if (best.mTackles >= 2) parts.push(`${best.mTackles} TKL`);
  return {
    name: best.name,
    num: best.num,
    team: best.team,
    rating: Math.round(clamp(bestScore, 5.5, 10.0) * 10) / 10,
    summary: parts.join(" · ") || "Commanding display",
  };
}

export function buildHud(g: Game): HudSnapshot {
  const clk = getBroadcastClock(g);
  const p1 = playerById(g, g.ctrl[0].controlledId);
  const p2 = playerById(g, g.ctrl[1].controlledId);
  return {
    phase: g.phase,
    home: g.teams[0],
    away: g.teams[1],
    kits: g.kits,
    scoreHome: g.stats.goals[0],
    scoreAway: g.stats.goals[1],
    clockMin: clk.min,
    clockSec: clk.sec,
    stoppageMin: g.stoppageDisplayMin,
    inStoppage: clk.inStoppage,
    half: g.half,
    toast: g.toast ? { ...g.toast } : null,
    commentary: g.commentary,
    stats: {
      goals: [...g.stats.goals] as [number, number],
      shots: [...g.stats.shots] as [number, number],
      onTarget: [...g.stats.onTarget] as [number, number],
      saves: [...g.stats.saves] as [number, number],
      tackles: [...g.stats.tackles] as [number, number],
      fouls: [...g.stats.fouls] as [number, number],
      corners: [...g.stats.corners] as [number, number],
      yellows: [...g.stats.yellows] as [number, number],
      reds: [...g.stats.reds] as [number, number],
      possessionMs: [...g.stats.possessionMs] as [number, number],
      passes: [...g.stats.passes] as [number, number],
      passesCompleted: [...g.stats.passesCompleted] as [number, number],
    },
    goalLog: [...g.goalLog],
    cardLog: [...g.cardLog],
    inReplay: g.replay != null,
    replayPaused: g.replay != null && g.replay.paused,
    twoPlayer: g.twoPlayer,
    mentality: g.mentality[0],
    cameraMode: g.cameraMode,
    weather: g.weather,
    p1Name: p1?.name ?? "",
    p1Num: p1?.num ?? 0,
    p1Stamina: p1?.stamina ?? 1,
    p1HasBall: p1 != null && g.ball.ownerId === p1.id,
    p2HasBall: p2 != null && g.ball.ownerId === p2.id,
    p2Name: p2?.name ?? "",
    p2Num: p2?.num ?? 0,
    p2Stamina: p2?.stamina ?? 1,
    motm: g.phase === "fulltime" ? computeMotm(g) : null,
    reds: [...g.stats.reds] as [number, number],
  };
}

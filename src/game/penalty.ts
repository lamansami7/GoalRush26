// ============================================================
// Goal Rush 26 — 2.5D Perspective Penalty Shootout Mode
// Standalone engine + renderer for 5-round + sudden death!
// ============================================================

import {
  ActiveKit,
  Difficulty,
  DIFFICULTY,
  GameEvent,
  TEAMS,
  TeamDef,
  clamp,
  hexToRgb,
  lerp,
  resolveKits,
} from "./config";

function penContrast(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#0f172a" : "#ffffff";
}

export type PenOutcome = "goal" | "saved" | "post" | "miss";
export type PenStage = "aim" | "power" | "runup" | "flight" | "result" | "finished";

export interface PenConfetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  rot: number;
  vr: number;
}

export interface PenaltyState {
  teams: [TeamDef, TeamDef];
  kits: [ActiveKit, ActiveKit];
  difficulty: Difficulty;
  twoPlayer: boolean;
  time: number;
  stage: PenStage;
  stageT: number;
  turnTeam: 0 | 1; // who is shooting
  round: number; // 1-based
  history: [PenOutcome[], PenOutcome[]];
  score: [number, number];
  winner: 0 | 1 | null;
  // Aim in normalized goal coords: x in [-1.25, 1.25], y in [0 (ground), 1.25 (above bar)]
  aimX: number;
  aimY: number;
  power: number; // 0..1
  powerDir: 1 | -1;
  // Locked shot & keeper dive
  shotX: number;
  shotY: number;
  shotCurve: number;
  shotPower: number;
  keeperDiveX: number; // -1..1
  keeperDiveY: number; // 0..1
  keeperChosen: boolean;
  // Animated state
  ballT: number; // 0..1 flight progress
  ballPos: { x: number; y: number; z: number; rot: number }; // z: 0 (spot) -> 1 (goal line)
  ballVelAfter: { x: number; y: number; z: number };
  keeperPos: { x: number; y: number; rot: number; stretch: number };
  netAmp: number;
  netVel: number;
  netImpactX: number;
  netImpactY: number;
  lastOutcome: PenOutcome | null;
  bannerText: string;
  bannerSub: string;
  shake: number;
  confetti: PenConfetti[];
  events: GameEvent[];
  heartbeatT: number;
  uiVersion: number;
  /** True when launched as a tiebreaker for a Cup or drawn match. */
  isTiebreaker: boolean;
}

export interface PenaltyHud {
  home: TeamDef;
  away: TeamDef;
  kits: [ActiveKit, ActiveKit];
  score: [number, number];
  history: [PenOutcome[], PenOutcome[]];
  round: number;
  suddenDeath: boolean;
  turnTeam: 0 | 1;
  stage: PenStage;
  isHumanShooting: boolean;
  isHumanKeeping: boolean;
  shooterName: string;
  keeperName: string;
  bannerText: string;
  bannerSub: string;
  lastOutcome: PenOutcome | null;
  winner: 0 | 1 | null;
  power: number;
  keeperChosen: boolean;
  isTiebreaker: boolean;
}

export function createPenalty(opts: {
  home: number;
  away: number;
  difficulty: Difficulty;
  twoPlayer?: boolean;
  isTiebreaker?: boolean;
}): PenaltyState {
  const home = TEAMS[opts.home] ?? TEAMS[0];
  const away = TEAMS[opts.away] ?? TEAMS[1];
  const s: PenaltyState = {
    teams: [home, away],
    kits: resolveKits(home, away),
    difficulty: opts.difficulty,
    twoPlayer: opts.twoPlayer ?? false,
    time: 0,
    stage: "aim",
    stageT: 0,
    turnTeam: 0,
    round: 1,
    history: [[], []],
    score: [0, 0],
    winner: null,
    aimX: 0.45,
    aimY: 0.52,
    power: 0,
    powerDir: 1,
    shotX: 0,
    shotY: 0,
    shotCurve: 0,
    shotPower: 0.7,
    keeperDiveX: 0,
    keeperDiveY: 0.45,
    keeperChosen: false,
    ballT: 0,
    ballPos: { x: 0, y: 0, z: 0, rot: 0 },
    ballVelAfter: { x: 0, y: 0, z: 0 },
    keeperPos: { x: 0, y: 0, rot: 0, stretch: 0 },
    netAmp: 0,
    netVel: 0,
    netImpactX: 0,
    netImpactY: 0.5,
    lastOutcome: null,
    bannerText: "",
    bannerSub: "",
    shake: 0,
    confetti: [],
    events: [{ type: "whistle", dur: 0.22 }],
    heartbeatT: 0.9,
    uiVersion: 1,
    isTiebreaker: opts.isTiebreaker ?? false,
  };
  return s;
}

function isHumanShooting(s: PenaltyState): boolean {
  return s.twoPlayer || s.turnTeam === 0;
}

function isHumanKeeping(s: PenaltyState): boolean {
  return !s.twoPlayer && s.turnTeam === 1;
}

function currentShooterName(s: PenaltyState): string {
  const roster = s.teams[s.turnTeam].roster;
  const order = [6, 3, 4, 5, 1, 2, 0];
  const idx = order[(s.round - 1) % order.length];
  return roster[idx]?.name ?? "Striker";
}

function currentKeeperName(s: PenaltyState): string {
  const defTeam = (1 - s.turnTeam) as 0 | 1;
  return s.teams[defTeam].roster[0]?.name ?? "Keeper";
}

function resetKick(s: PenaltyState) {
  s.stage = "aim";
  s.stageT = 0;
  s.aimX = (Math.random() - 0.5) * 0.5;
  s.aimY = 0.48;
  s.power = 0;
  s.powerDir = 1;
  s.keeperDiveX = 0;
  s.keeperDiveY = 0.45;
  s.keeperChosen = false;
  s.ballT = 0;
  s.ballPos = { x: 0, y: 0, z: 0, rot: 0 };
  s.ballVelAfter = { x: 0, y: 0, z: 0 };
  s.keeperPos = { x: 0, y: 0, rot: 0, stretch: 0 };
  s.lastOutcome = null;
  s.bannerText = "";
  s.bannerSub = "";
  s.events.push({ type: "whistle", dur: 0.16 });
  s.uiVersion++;
}

function checkShootoutWinner(s: PenaltyState): 0 | 1 | null {
  const n0 = s.history[0].length;
  const n1 = s.history[1].length;
  const s0 = s.score[0];
  const s1 = s.score[1];
  if (n0 <= 5 && n1 <= 5) {
    const rem0 = 5 - n0;
    const rem1 = 5 - n1;
    if (s0 > s1 + rem1) return 0;
    if (s1 > s0 + rem0) return 1;
    if (n0 === 5 && n1 === 5 && s0 !== s1) return s0 > s1 ? 0 : 1;
    return null;
  }
  // Sudden death: both teams have taken equal kicks
  if (n0 === n1 && s0 !== s1) return s0 > s1 ? 0 : 1;
  return null;
}

function spawnPenConfetti(s: PenaltyState, team: 0 | 1) {
  const kit = s.kits[team];
  const cols = [kit.primary, kit.secondary, "#facc15", "#ffffff", "#4ade80"];
  for (let i = 0; i < 95; i++) {
    s.confetti.push({
      x: 0.5 + (Math.random() - 0.5) * 0.45,
      y: 0.36 + (Math.random() - 0.5) * 0.15,
      vx: (Math.random() - 0.5) * 0.7,
      vy: -0.25 - Math.random() * 0.45,
      life: 1.4 + Math.random() * 1.1,
      maxLife: 2.5,
      color: cols[i % cols.length],
      size: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 12,
    });
  }
}

/** Called when human shooter confirms aim (enters oscillating power bar) or locks power (fires!). */
export function penaltyAction(s: PenaltyState) {
  if (s.stage === "aim" && isHumanShooting(s)) {
    s.stage = "power";
    s.stageT = 0;
    s.power = 0.08;
    s.powerDir = 1;
    s.events.push({ type: "click" });
    s.uiVersion++;
  } else if (s.stage === "power" && isHumanShooting(s)) {
    lockHumanShot(s);
  }
}

/** Direct click/tap inside the goal canvas (normalized goal coords). */
export function penaltyPointerSelect(s: PenaltyState, gx: number, gy: number) {
  if (s.stage === "aim" && isHumanShooting(s)) {
    s.aimX = clamp(gx, -1.18, 1.18);
    s.aimY = clamp(gy, 0.08, 1.18);
    s.stage = "power";
    s.stageT = 0;
    s.power = 0.08;
    s.powerDir = 1;
    s.events.push({ type: "click" });
    s.uiVersion++;
  } else if (s.stage === "power" && isHumanShooting(s)) {
    lockHumanShot(s);
  } else if ((s.stage === "aim" || s.stage === "runup") && isHumanKeeping(s)) {
    s.keeperDiveX = clamp(gx, -0.95, 0.95);
    s.keeperDiveY = clamp(gy, 0.14, 0.92);
    s.keeperChosen = true;
    s.events.push({ type: "click" });
    s.uiVersion++;
  }
}

export function penaltySetDive(s: PenaltyState, dx: number, dy: number) {
  if ((s.stage === "aim" || s.stage === "runup") && isHumanKeeping(s)) {
    s.keeperDiveX = clamp(dx, -0.95, 0.95);
    s.keeperDiveY = clamp(dy, 0.14, 0.92);
    s.keeperChosen = true;
    s.uiVersion++;
  }
}

function lockHumanShot(s: PenaltyState) {
  const perfect = s.power >= 0.68 && s.power <= 0.86;
  const over = s.power > 0.93;
  const jitter = perfect ? 0.03 : over ? 0.24 : 0.09;
  s.shotX = s.aimX + (Math.random() - 0.5) * jitter;
  s.shotY = s.aimY + (over ? 0.28 + Math.random() * 0.2 : (Math.random() - 0.5) * jitter);
  s.shotPower = s.power;
  s.shotCurve = -s.aimX * 0.16 * (0.5 + s.power * 0.5);

  // AI keeper picks a dive (reads slightly better on higher difficulty)
  const diff = DIFFICULTY[s.difficulty];
  const readChance = clamp(0.24 + (diff.save - 0.8) * 0.55 - (perfect ? 0.16 : 0), 0.12, 0.52);
  if (Math.random() < readChance) {
    s.keeperDiveX = clamp(s.shotX + (Math.random() - 0.5) * 0.28, -0.92, 0.92);
    s.keeperDiveY = clamp(s.shotY + (Math.random() - 0.5) * 0.26, 0.16, 0.9);
  } else {
    const zones = [-0.78, -0.45, 0, 0.45, 0.78];
    s.keeperDiveX = zones[Math.floor(Math.random() * zones.length)];
    s.keeperDiveY = 0.2 + Math.random() * 0.65;
  }

  s.stage = "runup";
  s.stageT = 0;
  s.uiVersion++;
}

function launchAIShot(s: PenaltyState) {
  const diff = DIFFICULTY[s.difficulty];
  const corners = [
    [-0.78, 0.24],
    [0.78, 0.24],
    [-0.74, 0.78],
    [0.74, 0.78],
    [-0.42, 0.48],
    [0.42, 0.48],
    [0, 0.68],
  ];
  const pick = corners[Math.floor(Math.random() * corners.length)];
  const err = 0.16 * diff.error;
  s.shotX = pick[0] + (Math.random() - 0.5) * err;
  s.shotY = pick[1] + (Math.random() - 0.5) * err;
  s.shotPower = 0.62 + Math.random() * 0.28;
  s.shotCurve = -pick[0] * 0.14;
  s.stage = "runup";
  s.stageT = 0;
  s.uiVersion++;
}

function resolveShot(s: PenaltyState) {
  const gx = s.shotX;
  const gy = s.shotY;
  const hitPost =
    (Math.abs(Math.abs(gx) - 1.0) < 0.065 && gy <= 1.04) ||
    (Math.abs(gy - 1.0) < 0.065 && Math.abs(gx) <= 1.04);
  const onTarget = Math.abs(gx) < 0.96 && gy < 0.96 && gy > 0;

  let outcome: PenOutcome;
  if (hitPost) {
    outcome = "post";
    s.ballVelAfter = { x: (gx >= 0 ? -1 : 1) * 1.1, y: 0.4, z: -0.9 };
    s.events.push({ type: "post" });
    s.shake = 0.75;
    s.bannerText = "OFF THE WOODWORK!";
    s.bannerSub = `${currentShooterName(s)} rattles the frame!`;
  } else if (!onTarget) {
    outcome = "miss";
    s.ballVelAfter = { x: gx * 0.4, y: 0.5, z: 0.6 };
    s.events.push({ type: "gasp" });
    s.bannerText = gy >= 1 ? "OVER THE BAR!" : "WIDE!";
    s.bannerSub = `${currentShooterName(s)} misses the target`;
  } else {
    // Check keeper reach!
    const kd = Math.hypot((gx - s.keeperDiveX) * 1.0, (gy - s.keeperDiveY) * 0.92);
    const reach = 0.36 - (s.shotPower >= 0.68 && s.shotPower <= 0.86 ? 0.06 : 0);
    if (kd < reach) {
      outcome = "saved";
      s.ballVelAfter = { x: (gx - s.keeperDiveX) * 2.2 + (gx >= 0 ? 0.5 : -0.5), y: 0.6, z: -0.85 };
      s.events.push({ type: "save" });
      s.shake = 0.55;
      s.bannerText = "SAVED!";
      s.bannerSub = `Huge stop by ${currentKeeperName(s)}!`;
    } else {
      outcome = "goal";
      s.score[s.turnTeam]++;
      s.ballVelAfter = { x: gx * 0.1, y: -0.15, z: 0.18 };
      s.netAmp = 1.2;
      s.netVel = 0;
      s.netImpactX = gx;
      s.netImpactY = gy;
      s.events.push({ type: "goal", team: s.turnTeam });
      s.shake = 0.85;
      spawnPenConfetti(s, s.turnTeam);
      s.bannerText = "GOAL!";
      s.bannerSub = `${currentShooterName(s)} buries it!`;
    }
  }

  s.lastOutcome = outcome;
  s.history[s.turnTeam].push(outcome);
  s.stage = "result";
  s.stageT = 0;
  s.uiVersion++;
}

export function stepPenalty(s: PenaltyState, aimDx: number, aimDy: number, rawDt: number) {
  const dt = Math.min(rawDt, 0.05);
  s.time += dt;
  s.stageT += dt;
  s.shake = Math.max(0, s.shake - dt * 2.2);

  // Net spring
  const acc = -90 * s.netAmp - 7 * s.netVel;
  s.netVel += acc * dt;
  s.netAmp += s.netVel * dt;

  // Confetti
  for (let i = s.confetti.length - 1; i >= 0; i--) {
    const c = s.confetti[i];
    c.life -= dt;
    if (c.life <= 0) {
      s.confetti.splice(i, 1);
      continue;
    }
    c.vy += 0.72 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
  }

  if (s.stage === "aim") {
    if (isHumanShooting(s)) {
      s.aimX = clamp(s.aimX + aimDx * 1.45 * dt, -1.18, 1.18);
      s.aimY = clamp(s.aimY - aimDy * 1.35 * dt, 0.08, 1.18);
    } else {
      // AI shooter prepares while human keeper picks dive zone
      if (Math.abs(aimDx) > 0.2 || Math.abs(aimDy) > 0.2) {
        s.keeperDiveX = clamp(s.keeperDiveX + aimDx * 2.2 * dt, -0.95, 0.95);
        s.keeperDiveY = clamp(s.keeperDiveY - aimDy * 2.0 * dt, 0.14, 0.92);
        s.keeperChosen = true;
      }
      if (s.stageT > 1.85) {
        launchAIShot(s);
      }
    }
    // Subtle keeper bounce on the line
    s.keeperPos.x = Math.sin(s.time * 4.2) * 0.08;
    s.keeperPos.y = Math.abs(Math.sin(s.time * 8.4)) * 0.03;
    s.keeperPos.rot = 0;
    s.keeperPos.stretch = 0;
  } else if (s.stage === "power") {
    s.power += s.powerDir * dt * 1.55;
    if (s.power >= 1) {
      s.power = 1;
      s.powerDir = -1;
    } else if (s.power <= 0.08) {
      s.power = 0.08;
      s.powerDir = 1;
    }
    s.keeperPos.x = Math.sin(s.time * 5) * 0.09;
    s.uiVersion++;
  } else if (s.stage === "runup") {
    if (isHumanKeeping(s) && (Math.abs(aimDx) > 0.2 || Math.abs(aimDy) > 0.2)) {
      s.keeperDiveX = clamp(s.keeperDiveX + aimDx * 2.4 * dt, -0.95, 0.95);
      s.keeperDiveY = clamp(s.keeperDiveY - aimDy * 2.1 * dt, 0.14, 0.92);
      s.keeperChosen = true;
    }
    if (s.stageT >= 0.58) {
      s.stage = "flight";
      s.stageT = 0;
      s.ballT = 0;
      const perf = s.shotPower >= 0.68 && s.shotPower <= 0.86;
      s.events.push({ type: perf ? "perfectShoot" : "shoot", power: s.shotPower });
      s.uiVersion++;
    }
  } else if (s.stage === "flight") {
    const dur = lerp(0.54, 0.34, s.shotPower);
    s.ballT = clamp(s.stageT / dur, 0, 1);
    const t = s.ballT;
    const curveArc = Math.sin(t * Math.PI) * s.shotCurve;
    s.ballPos.x = lerp(0, s.shotX, t) + curveArc;
    s.ballPos.y = lerp(0, s.shotY, t) + Math.sin(t * Math.PI) * 0.12;
    s.ballPos.z = t;
    s.ballPos.rot += dt * 18;

    // Keeper launches dive slightly after kick
    const kt = clamp((t - 0.12) / 0.82, 0, 1);
    const ease = 1 - (1 - kt) * (1 - kt);
    s.keeperPos.x = lerp(0, s.keeperDiveX, ease);
    s.keeperPos.y = lerp(0, Math.max(0, s.keeperDiveY - 0.35), ease);
    s.keeperPos.rot = s.keeperDiveX * 1.15 * ease;
    s.keeperPos.stretch = ease;

    if (s.ballT >= 1) resolveShot(s);
  } else if (s.stage === "result") {
    s.ballVelAfter.y -= 2.2 * dt;
    s.ballPos.x += s.ballVelAfter.x * dt;
    s.ballPos.y += s.ballVelAfter.y * dt;
    s.ballPos.z += s.ballVelAfter.z * dt;
    if (s.ballPos.y < 0) {
      s.ballPos.y = 0;
      s.ballVelAfter.y = Math.abs(s.ballVelAfter.y) * 0.38;
    }
    if (s.lastOutcome === "goal") {
      s.ballPos.z = clamp(s.ballPos.z, 0.98, 1.16);
      s.ballPos.x = clamp(s.ballPos.x, -0.92, 0.92);
      s.ballVelAfter.x *= Math.exp(-3 * dt);
      s.ballVelAfter.z *= Math.exp(-4 * dt);
    }

    if (s.stageT >= 1.65) {
      const w = checkShootoutWinner(s);
      if (w !== null) {
        s.winner = w;
        s.stage = "finished";
        s.stageT = 0;
        s.events.push({ type: "whistleFull" });
        s.uiVersion++;
      } else {
        if (s.turnTeam === 0) {
          s.turnTeam = 1;
        } else {
          s.turnTeam = 0;
          s.round++;
        }
        resetKick(s);
      }
    }
  }
}

export function buildPenaltyHud(s: PenaltyState): PenaltyHud {
  return {
    home: s.teams[0],
    away: s.teams[1],
    kits: s.kits,
    score: [...s.score] as [number, number],
    history: [[...s.history[0]], [...s.history[1]]],
    round: s.round,
    suddenDeath: s.round > 5,
    turnTeam: s.turnTeam,
    stage: s.stage,
    isHumanShooting: isHumanShooting(s),
    isHumanKeeping: isHumanKeeping(s),
    shooterName: currentShooterName(s),
    keeperName: currentKeeperName(s),
    bannerText: s.bannerText,
    bannerSub: s.bannerSub,
    lastOutcome: s.lastOutcome,
    winner: s.winner,
    power: s.power,
    keeperChosen: s.keeperChosen,
    isTiebreaker: s.isTiebreaker,
  };
}

// ------------------------------------------------------------
// 2.5D Behind-the-Ball Perspective Renderer
// ------------------------------------------------------------

export function getGoalRect(vw: number, vh: number) {
  const gw = Math.min(vw * 0.56, vh * 0.98);
  const gh = gw * 0.36;
  const gx = (vw - gw) / 2;
  const gy = vh * 0.48 - gh;
  return { gx, gy, gw, gh, groundY: gy + gh };
}

export function screenToGoal(sx: number, sy: number, vw: number, vh: number): { gx: number; gy: number } {
  const r = getGoalRect(vw, vh);
  const nx = ((sx - (r.gx + r.gw / 2)) / (r.gw / 2));
  const ny = (r.groundY - sy) / r.gh;
  return { gx: nx, gy: ny };
}

export function renderPenalty(
  ctx: CanvasRenderingContext2D,
  s: PenaltyState,
  vw: number,
  vh: number,
  dpr: number,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  if (s.shake > 0.01) {
    const a = s.shake * 10;
    ctx.translate((Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
  }

  const r = getGoalRect(vw, vh);
  const horizon = r.groundY - r.gh * 0.05;

  // ---- Night stadium sky ----
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#030712");
  sky.addColorStop(0.55, "#0b1730");
  sky.addColorStop(1, "#172554");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, vw, horizon + 10);

  // Stadium floodlight towers
  for (const tx of [vw * 0.12, vw * 0.88]) {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(tx - 6, horizon - r.gh * 1.45, 12, r.gh * 1.45);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(tx - 34, horizon - r.gh * 1.52, 68, 22);
    ctx.fillStyle = "#f8fafc";
    for (let lx = -26; lx <= 26; lx += 13) {
      ctx.fillRect(tx + lx - 3, horizon - r.gh * 1.49, 6, 6);
      ctx.fillRect(tx + lx - 3, horizon - r.gh * 1.41, 6, 6);
    }
  }

  // Towering tiered stadium stands with roof fascia
  const standTop = horizon - r.gh * 1.12;
  const standGrad = ctx.createLinearGradient(0, standTop, 0, horizon);
  standGrad.addColorStop(0, "#0b1324");
  standGrad.addColorStop(0.5, "#162036");
  standGrad.addColorStop(1, "#1e293b");
  ctx.fillStyle = standGrad;
  ctx.fillRect(0, Math.max(0, standTop), vw, horizon - Math.max(0, standTop));
  // Tier divider balcony
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(0, standTop + (horizon - standTop) * 0.48, vw, 5);
  // Roof overhang silhouette
  ctx.fillStyle = "#020617";
  ctx.fillRect(0, Math.max(0, standTop - 10), vw, 12);

  // Rich animated crowd (shoulders + heads, jittered spacing)
  const k0 = s.kits[0].primary;
  const k1 = s.kits[1].primary;
  const cols = [k0, k0, k1, k1, "#e2e8f0", "#facc15", "#64748b", "#475569"];
  const skins = ["#f2c79b", "#cf8f56", "#7a4a24", "#eeb98c"];
  const bounceAmp = s.lastOutcome === "goal" ? 6 : 1.6;
  const rowStep = Math.max(12, r.gh * 0.105);
  for (let row = 0; row < 10; row++) {
    const ry = horizon - 28 - row * rowStep;
    if (ry < standTop + 8) break;
    const xOff = (row % 2) * 6;
    for (let x = xOff + 4; x < vw; x += 12) {
      const hash = row * 37 + Math.floor(x / 12) * 19;
      if (hash % 7 === 0) continue;
      const b = Math.max(0, Math.sin(s.time * (s.lastOutcome === "goal" ? 11 : 3.6) + x * 0.035 + row)) * bounceAmp;
      ctx.globalAlpha = 0.55 + (hash % 3) * 0.14;
      ctx.fillStyle = cols[hash % cols.length];
      ctx.fillRect(x - 3.5, ry - b, 7, 6);
      ctx.fillStyle = skins[hash % skins.length];
      ctx.fillRect(x - 2, ry - b - 3.5, 4, 3.6);
    }
  }
  ctx.globalAlpha = 1;

  // Perimeter LED ad boards behind the goal line
  const boardH = Math.max(18, r.gh * 0.12);
  const boardY = r.groundY - boardH;
  const adSegs = [
    { bg: "#0f172a", fg: "#4ade80", t: "GOAL RUSH 26" },
    { bg: k0, fg: penContrast(k0), t: s.teams[0].name.toUpperCase() },
    { bg: "#0284c7", fg: "#ffffff", t: "SHOOTOUT LIVE" },
    { bg: k1, fg: penContrast(k1), t: s.teams[1].name.toUpperCase() },
    { bg: "#111827", fg: "#facc15", t: "ARENA SPORTS HD" },
  ];
  const segW = 210;
  const adOff = (s.time * 28) % (segW * adSegs.length);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, boardY, vw, boardH);
  ctx.clip();
  ctx.font = `900 ${Math.round(boardH * 0.52)}px Outfit, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let rep = -1; rep <= Math.ceil(vw / (segW * adSegs.length)) + 1; rep++) {
    adSegs.forEach((ad, i) => {
      const px = rep * segW * adSegs.length + i * segW - adOff;
      ctx.fillStyle = ad.bg;
      ctx.fillRect(px, boardY, segW - 2, boardH);
      ctx.fillStyle = ad.fg;
      ctx.fillText(ad.t, px + segW / 2, boardY + boardH / 2 + 0.5);
    });
  }
  ctx.restore();

  // Stadium floodlight flares
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const fx of [vw * 0.14, vw * 0.86]) {
    const fy = Math.max(30, standTop - 10);
    const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, vw * 0.36);
    fg.addColorStop(0, "rgba(255,255,255,0.65)");
    fg.addColorStop(0.2, "rgba(186,230,253,0.22)");
    fg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, vw, vh);
  }
  ctx.restore();

  // ---- Perspective grass pitch ----
  const grass = ctx.createLinearGradient(0, r.groundY, 0, vh);
  grass.addColorStop(0, "#1d6b34");
  grass.addColorStop(0.45, "#288b43");
  grass.addColorStop(1, "#1e6e35");
  ctx.fillStyle = grass;
  ctx.fillRect(0, r.groundY - 2, vw, vh - r.groundY + 4);

  // Horizontal perspective mowing bands
  for (let i = 0; i < 9; i++) {
    const t0 = Math.pow(i / 9, 1.45);
    const t1 = Math.pow((i + 1) / 9, 1.45);
    const y0 = lerp(r.groundY, vh, t0);
    const y1 = lerp(r.groundY, vh, t1);
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.05)" : "rgba(0,30,10,0.07)";
    ctx.fillRect(0, y0, vw, y1 - y0);
  }

  // Goal line & perspective penalty box lines
  ctx.strokeStyle = "rgba(248,250,252,0.88)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, r.groundY);
  ctx.lineTo(vw, r.groundY);
  ctx.stroke();

  // 6-yard box perspective
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(r.gx - r.gw * 0.22, r.groundY);
  ctx.lineTo(r.gx - r.gw * 0.42, lerp(r.groundY, vh, 0.28));
  ctx.lineTo(r.gx + r.gw * 1.42, lerp(r.groundY, vh, 0.28));
  ctx.lineTo(r.gx + r.gw * 1.22, r.groundY);
  ctx.stroke();

  // Penalty spot (positioned cleanly above the bottom power bar)
  const spotX = vw / 2;
  const spotY = lerp(r.groundY, vh, 0.62);
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.ellipse(spotX, spotY, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // ---- 3D Goal & rippling net ----
  const depthY = r.gh * 0.22;
  const depthInset = r.gw * 0.06;
  const bx1 = r.gx + depthInset;
  const bx2 = r.gx + r.gw - depthInset;
  const by1 = r.gy + depthY * 0.5;
  const by2 = r.groundY - depthY * 0.15;

  const ripple = (nx: number, ny: number) => {
    if (Math.abs(s.netAmp) < 0.01) return 0;
    const d = Math.hypot(nx - s.netImpactX, ny - s.netImpactY);
    return Math.max(0, 1 - d * 1.2) * s.netAmp * 26;
  };

  // Net backdrop
  ctx.fillStyle = "rgba(15,23,42,0.42)";
  ctx.fillRect(r.gx, r.gy, r.gw, r.gh);

  // Back net mesh
  ctx.strokeStyle = "rgba(241,245,249,0.36)";
  ctx.lineWidth = 1.1;
  const colsN = 18;
  const rowsN = 8;
  for (let i = 0; i <= colsN; i++) {
    const f = i / colsN;
    const nx = f * 2 - 1;
    ctx.beginPath();
    for (let j = 0; j <= rowsN; j++) {
      const fy = j / rowsN;
      const ny = 1 - fy;
      const rp = ripple(nx, ny);
      const px = lerp(bx1, bx2, f);
      const py = lerp(by1, by2, fy) - rp * 0.35;
      if (j === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  for (let j = 0; j <= rowsN; j++) {
    const fy = j / rowsN;
    const ny = 1 - fy;
    ctx.beginPath();
    for (let i = 0; i <= colsN; i++) {
      const f = i / colsN;
      const nx = f * 2 - 1;
      const rp = ripple(nx, ny);
      const px = lerp(bx1, bx2, f);
      const py = lerp(by1, by2, fy) - rp * 0.35;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  // Side & roof net connectors (full 3D box depth)
  ctx.strokeStyle = "rgba(241,245,249,0.28)";
  for (let i = 0; i <= 10; i++) {
    const f = i / 10;
    ctx.beginPath();
    ctx.moveTo(lerp(r.gx, r.gx + r.gw, f), r.gy);
    ctx.lineTo(lerp(bx1, bx2, f), by1);
    ctx.stroke();
  }
  for (let j = 0; j <= 6; j++) {
    const f = j / 6;
    ctx.beginPath();
    ctx.moveTo(r.gx, lerp(r.gy, r.groundY, f));
    ctx.lineTo(bx1, lerp(by1, by2, f));
    ctx.moveTo(r.gx + r.gw, lerp(r.gy, r.groundY, f));
    ctx.lineTo(bx2, lerp(by1, by2, f));
    ctx.stroke();
  }

  // ---- Articulated Goalkeeper ----
  const defTeam = (1 - s.turnTeam) as 0 | 1;
  const gkMember = s.teams[defTeam].roster[0];
  const gkColor = s.kits[defTeam].gkColor;
  const kx = r.gx + r.gw / 2 + s.keeperPos.x * (r.gw * 0.44);
  const ky = r.groundY - r.gh * 0.02 - s.keeperPos.y * (r.gh * 0.58);
  const ks = r.gh * 0.0046;

  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(kx, r.groundY + 3, 32 * ks, 8 * ks, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(kx, ky);
  ctx.rotate(s.keeperPos.rot);
  ctx.scale(ks, ks);
  ctx.lineCap = "round";
  // Socks & legs (athletic ready crouch)
  const stance = 20 - s.keeperPos.stretch * 6;
  ctx.strokeStyle = gkMember.skin;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(-11, -38);
  ctx.lineTo(-stance, -20);
  ctx.moveTo(11, -38);
  ctx.lineTo(stance, -20);
  ctx.stroke();
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(-stance, -20);
  ctx.lineTo(-stance - 2, -5);
  ctx.moveTo(stance, -20);
  ctx.lineTo(stance + 2, -5);
  ctx.stroke();
  // Boots
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.ellipse(-stance - 4, -3, 9, 5, 0, 0, Math.PI * 2);
  ctx.ellipse(stance + 4, -3, 9, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Shorts
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(-22, -48, 44, 20, 6);
  ctx.fill();
  // Jersey torso with subtle chevron trim
  ctx.fillStyle = gkColor;
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.roundRect(-26, -96, 52, 52, 13);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(15,23,42,0.25)";
  ctx.beginPath();
  ctx.moveTo(-24, -80);
  ctx.lineTo(0, -64);
  ctx.lineTo(24, -80);
  ctx.lineTo(24, -71);
  ctx.lineTo(0, -55);
  ctx.lineTo(-24, -71);
  ctx.closePath();
  ctx.fill();
  // Jersey number
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 18px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("1", 0, -68);
  // Bent/reaching arms
  const reach = 42 + s.keeperPos.stretch * 28;
  const elbowY = -74 - s.keeperPos.stretch * 8;
  const handY = -66 - s.keeperPos.stretch * 36;
  ctx.strokeStyle = gkColor;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(-22, -84);
  ctx.lineTo(-reach * 0.68, elbowY);
  ctx.lineTo(-reach, handY);
  ctx.moveTo(22, -84);
  ctx.lineTo(reach * 0.68, elbowY);
  ctx.lineTo(reach, handY);
  ctx.stroke();
  // Padded gloves with grip accent
  for (const gx of [-reach, reach]) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(gx, handY, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(gx - 5, handY + 4, 10, 3);
  }
  // Head + hair + eyes
  ctx.fillStyle = gkMember.skin;
  ctx.beginPath();
  ctx.arc(0, -112, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = gkMember.hair;
  ctx.beginPath();
  ctx.arc(0, -116, 15.2, Math.PI * 0.96, Math.PI * 2.04);
  ctx.fill();
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(-5, -110, 2, 0, Math.PI * 2);
  ctx.arc(5, -110, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ---- Goal posts & crossbar ----
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = Math.max(7, r.gw * 0.017);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(r.gx, r.groundY + 2);
  ctx.lineTo(r.gx, r.gy);
  ctx.lineTo(r.gx + r.gw, r.gy);
  ctx.lineTo(r.gx + r.gw, r.groundY + 2);
  ctx.stroke();

  // ---- Aim / Dive reticle ----
  if ((s.stage === "aim" || s.stage === "power") && isHumanShooting(s)) {
    const ax = r.gx + r.gw / 2 + s.aimX * (r.gw / 2);
    const ay = r.groundY - s.aimY * r.gh;
    const rad = 18 + Math.sin(s.time * 8) * 2.5;
    const col = s.stage === "power" ? (s.power >= 0.68 && s.power <= 0.86 ? "#4ade80" : "#facc15") : "#fde047";
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.shadowColor = col;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(ax, ay, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ax, ay, 4, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.restore();
  } else if ((s.stage === "aim" || s.stage === "runup") && isHumanKeeping(s)) {
    // Show subtle 6-zone dive grid + chosen glove target
    const dx = r.gx + r.gw / 2 + s.keeperDiveX * (r.gw / 2);
    const dy = r.groundY - s.keeperDiveY * r.gh;
    ctx.save();
    ctx.strokeStyle = "rgba(56,189,248,0.3)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(r.gx + 8, r.gy + 8, r.gw - 16, r.gh - 16);
    ctx.setLineDash([]);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(dx, dy, 22 + Math.sin(s.time * 8) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ---- Articulated Striker (behind & left of ball) ----
  const order = [6, 3, 4, 5, 1, 2, 0];
  const shooter = s.teams[s.turnTeam].roster[order[(s.round - 1) % order.length]] ?? s.teams[s.turnTeam].roster[6];
  const runProg = s.stage === "runup" ? clamp(s.stageT / 0.58, 0, 1) : s.stage === "flight" || s.stage === "result" ? 1 : 0;
  const stX = lerp(spotX - vw * 0.13, spotX - 30, runProg);
  const stY = lerp(vh * 0.86, spotY + 22, runProg);
  const stScale = lerp(1.06, 0.86, runProg) * (vh / 720);
  const stKit = s.kits[s.turnTeam];
  const celebrating = s.stage === "result" && s.lastOutcome === "goal";

  ctx.save();
  ctx.translate(stX, stY);
  ctx.scale(stScale, stScale);
  ctx.lineCap = "round";
  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 38, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs (thighs -> socks -> boots)
  const kickSwing = s.stage === "flight" ? 30 : Math.sin(runProg * Math.PI * 4) * 14;
  const drawStLeg = (side: -1 | 1, sw: number) => {
    const fx = side * 16 + sw;
    const fy = -6;
    ctx.strokeStyle = shooter.skin;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(side * 13, -48);
    ctx.lineTo(lerp(side * 13, fx, 0.5), -26);
    ctx.stroke();
    ctx.strokeStyle = stKit.secondary === "#111827" ? "#1f2937" : stKit.secondary;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(lerp(side * 13, fx, 0.5), -26);
    ctx.lineTo(fx, fy);
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.ellipse(fx + side * 2, fy + 2, 10, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawStLeg(-1, -kickSwing * 0.25);
  drawStLeg(1, kickSwing);

  // Shorts
  ctx.fillStyle = stKit.primaryDark;
  ctx.beginPath();
  ctx.roundRect(-27, -64, 54, 24, 7);
  ctx.fill();

  // Arms (raised in triumph on goal!)
  const armSw = Math.sin(runProg * Math.PI * 4) * 12;
  for (const side of [-1, 1] as const) {
    const sx = side * 30;
    const sy = -114;
    const ex = celebrating ? side * 52 : side * 42 + (side === 1 ? -armSw : armSw) * 0.5;
    const ey = celebrating ? -156 + Math.sin(s.time * 12) * 5 : -72;
    ctx.strokeStyle = stKit.primary;
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(lerp(sx, ex, 0.48), lerp(sy, ey, 0.48));
    ctx.stroke();
    ctx.strokeStyle = shooter.skin;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(lerp(sx, ex, 0.45), lerp(sy, ey, 0.45));
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  // Sculpted jersey back with subtle stripes
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-32, -126, 64, 68, 15);
  ctx.clip();
  ctx.fillStyle = stKit.primary;
  ctx.fillRect(-32, -126, 64, 68);
  if (stKit.pattern === "stripes") {
    ctx.fillStyle = stKit.secondary;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(-20, -126, 10, 68);
    ctx.fillRect(10, -126, 10, 68);
    ctx.globalAlpha = 1;
  } else if (stKit.pattern === "hoops") {
    ctx.fillStyle = stKit.secondary;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(-32, -104, 64, 10);
    ctx.fillRect(-32, -80, 64, 10);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-32, -126, 64, 68, 15);
  ctx.stroke();

  // Collar + Surname + Number
  ctx.strokeStyle = stKit.secondary;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, -124, 11, 0.15, Math.PI - 0.15);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.lineWidth = 3.5;
  ctx.font = "800 10px Outfit, sans-serif";
  ctx.strokeText(shooter.name.toUpperCase(), 0, -108);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(shooter.name.toUpperCase(), 0, -108);
  ctx.font = "900 30px Outfit, sans-serif";
  ctx.strokeText(String(shooter.num), 0, -83);
  ctx.fillStyle = stKit.pattern === "stripes" ? "#ffffff" : stKit.secondary;
  ctx.fillText(String(shooter.num), 0, -83);

  // Neck + back of head + ears
  ctx.fillStyle = shooter.skin;
  ctx.fillRect(-7, -134, 14, 10);
  ctx.beginPath();
  ctx.arc(0, -146, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shooter.hair;
  ctx.beginPath();
  ctx.arc(0, -148, 18.5, Math.PI * 0.72, Math.PI * 2.28);
  ctx.fill();
  ctx.restore();

  // ---- Ball (perspective projected from spot z=0 to goal z=1) ----
  const bz = s.ballPos.z;
  const persp = clamp(1 - bz * 0.62, 0.28, 1.05);
  const ballScreenX = lerp(spotX, r.gx + r.gw / 2 + s.ballPos.x * (r.gw / 2), clamp(bz, 0, 1.2));
  const ballGroundY = lerp(spotY, r.groundY, clamp(bz, 0, 1.15));
  const ballScreenY = ballGroundY - s.ballPos.y * r.gh * lerp(0.85, 1, clamp(bz, 0, 1));
  const ballR = 22 * (vh / 720) * persp;

  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.beginPath();
  ctx.ellipse(ballScreenX, ballGroundY + 3, ballR * 1.05, ballR * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  const bGrad = ctx.createRadialGradient(
    ballScreenX - ballR * 0.35,
    ballScreenY - ballR * 0.35,
    1,
    ballScreenX,
    ballScreenY,
    ballR,
  );
  bGrad.addColorStop(0, "#ffffff");
  bGrad.addColorStop(0.7, "#e2e8f0");
  bGrad.addColorStop(1, "#64748b");
  ctx.fillStyle = bGrad;
  ctx.beginPath();
  ctx.arc(ballScreenX, ballScreenY, ballR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(ballScreenX, ballScreenY, Math.max(1, ballR - 0.6), 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(ballScreenX, ballScreenY);
  ctx.rotate(s.ballPos.rot);
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const px = Math.cos(a) * ballR * 0.42;
    const py = Math.sin(a) * ballR * 0.42;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(15,23,42,0.45)";
  ctx.lineWidth = Math.max(1, ballR * 0.08);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * ballR * 0.4, Math.sin(a) * ballR * 0.4);
    ctx.lineTo(Math.cos(a) * ballR * 0.88, Math.sin(a) * ballR * 0.88);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(Math.cos(a) * ballR * 0.9, Math.sin(a) * ballR * 0.9, ballR * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // ---- Confetti ----
  for (const c of s.confetti) {
    ctx.save();
    ctx.translate(c.x * vw, c.y * vh);
    ctx.rotate(c.rot);
    ctx.globalAlpha = clamp((c.life / c.maxLife) * 1.5, 0, 1);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size * 0.55);
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================
// Goal Rush 26 — core types, clubs, formations, weather & helpers
// ============================================================

export const WORLD_W = 1440;
export const WORLD_H = 840;

/** Playable pitch rectangle inside the stadium surround. */
export const PITCH = {
  left: 132,
  right: 1308,
  top: 108,
  bottom: 732,
};
export const PITCH_W = PITCH.right - PITCH.left; // 1176
export const PITCH_H = PITCH.bottom - PITCH.top; // 624
export const CX = (PITCH.left + PITCH.right) / 2; // 720
export const CY = (PITCH.top + PITCH.bottom) / 2; // 420

export const GOAL = {
  half: 82, // half of mouth height (world units)
  depth: 44, // depth behind goal line
  height: 104, // crossbar height in "z" units
  postR: 7.5,
};

export const PENALTY_BOX = {
  w: 168,
  h: 344,
  spotDist: 122,
  sixW: 62,
  sixH: 196,
  arcR: 84,
};

export const CENTER_CIRCLE_R = 92;

export const PLAYER_R = 15;
export const BALL_R = 8.5;

export type Role = "gk" | "def" | "mid" | "fwd";
export type Difficulty = "amateur" | "pro" | "worldclass" | "legend";
export type Weather = "day" | "sunset" | "night" | "rain";
export type FormationId = "2-3-1" | "3-2-1" | "2-2-2" | "1-3-2";
export type GraphicsQuality = "economy" | "balanced";

export type GameMode = "quick" | "2p" | "cup" | "penalties" | "online";
export type Mentality = "defensive" | "balanced" | "attacking";
export type CameraMode = "broadcast" | "wide" | "close" | "tactical";
export type KitPattern = "solid" | "stripes" | "hoops" | "sash" | "chevron";
export type HairStyle = "crop" | "afro" | "fade" | "bun" | "swept" | "band";
export type CrestStyle = "lion" | "crown" | "star" | "eagle" | "bolt" | "diamond" | "flame" | "wave";

export type Phase =
  | "kickoff"
  | "playing"
  | "goal"
  | "restart"
  | "halftime"
  | "fulltime";

export interface SquadMember {
  name: string;
  num: number;
  role: Role;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
}

export interface TeamDef {
  id: string;
  name: string;
  short: string;
  city: string;
  primary: string;
  primaryDark: string;
  secondary: string;
  awayPrimary: string;
  awayPrimaryDark: string;
  awaySecondary: string;
  gkColor: string;
  accent: string;
  pattern: KitPattern;
  crest: CrestStyle;
  rating: number;
  att: number;
  mid: number;
  def: number;
  roster: SquadMember[];
}

/** Active kit colors (resolved after checking for kit clash). */
export interface ActiveKit {
  primary: string;
  primaryDark: string;
  secondary: string;
  gkColor: string;
  pattern: KitPattern;
  isAway: boolean;
}

export const TEAMS: TeamDef[] = [
  {
    id: "crimson",
    name: "Crimson FC",
    short: "CRI",
    city: "Redhaven",
    primary: "#e11d48",
    primaryDark: "#881337",
    secondary: "#ffffff",
    awayPrimary: "#f8fafc",
    awayPrimaryDark: "#cbd5e1",
    awaySecondary: "#be123c",
    gkColor: "#facc15",
    accent: "#fecdd3",
    pattern: "stripes",
    crest: "flame",
    rating: 86,
    att: 88,
    mid: 85,
    def: 84,
    roster: [
      { name: "Novak", num: 1, role: "gk", skin: "#f2c79b", hair: "#241608", hairStyle: "crop" },
      { name: "Bram", num: 4, role: "def", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "fade" },
      { name: "Keller", num: 5, role: "def", skin: "#f7d7b5", hair: "#6b4423", hairStyle: "swept" },
      { name: "Reyes", num: 8, role: "mid", skin: "#eeb98c", hair: "#1c1c1c", hairStyle: "crop" },
      { name: "Okafor", num: 7, role: "mid", skin: "#7a4a24", hair: "#121212", hairStyle: "afro" },
      { name: "Sato", num: 11, role: "mid", skin: "#f2c79b", hair: "#1c1c1c", hairStyle: "band" },
      { name: "Silva", num: 9, role: "fwd", skin: "#cf8f56", hair: "#241608", hairStyle: "fade" },
    ],
  },
  {
    id: "azure",
    name: "Azure United",
    short: "AZU",
    city: "Portside",
    primary: "#2563eb",
    primaryDark: "#1e3a8a",
    secondary: "#ffffff",
    awayPrimary: "#facc15",
    awayPrimaryDark: "#a16207",
    awaySecondary: "#1e3a8a",
    gkColor: "#22c55e",
    accent: "#bfdbfe",
    pattern: "solid",
    crest: "lion",
    rating: 88,
    att: 89,
    mid: 88,
    def: 87,
    roster: [
      { name: "Hart", num: 1, role: "gk", skin: "#f7d7b5", hair: "#5b3a1e", hairStyle: "crop" },
      { name: "Diallo", num: 2, role: "def", skin: "#6e401d", hair: "#111111", hairStyle: "fade" },
      { name: "Lind", num: 4, role: "def", skin: "#f7d7b5", hair: "#c29b48", hairStyle: "swept" },
      { name: "Moreau", num: 10, role: "mid", skin: "#eeb98c", hair: "#2b1b0e", hairStyle: "band" },
      { name: "Park", num: 7, role: "mid", skin: "#f2c79b", hair: "#181818", hairStyle: "crop" },
      { name: "Vega", num: 6, role: "mid", skin: "#cf8f56", hair: "#1f140a", hairStyle: "bun" },
      { name: "Kante", num: 9, role: "fwd", skin: "#7a4a24", hair: "#141414", hairStyle: "crop" },
    ],
  },
  {
    id: "blanco",
    name: "Blanco Real",
    short: "BLA",
    city: "Solaria",
    primary: "#f8fafc",
    primaryDark: "#cbd5e1",
    secondary: "#d97706",
    awayPrimary: "#0f172a",
    awayPrimaryDark: "#020617",
    awaySecondary: "#f59e0b",
    gkColor: "#06b6d4",
    accent: "#fde68a",
    pattern: "solid",
    crest: "crown",
    rating: 90,
    att: 92,
    mid: 90,
    def: 88,
    roster: [
      { name: "Cortes", num: 1, role: "gk", skin: "#eeb98c", hair: "#241608", hairStyle: "swept" },
      { name: "Mendez", num: 4, role: "def", skin: "#cf8f56", hair: "#1a1a1a", hairStyle: "fade" },
      { name: "Alba", num: 5, role: "def", skin: "#f2c79b", hair: "#3b2412", hairStyle: "crop" },
      { name: "Modric", num: 10, role: "mid", skin: "#f7d7b5", hair: "#8d6b32", hairStyle: "band" },
      { name: "Vini", num: 7, role: "mid", skin: "#6e401d", hair: "#111111", hairStyle: "fade" },
      { name: "Valdez", num: 8, role: "mid", skin: "#eeb98c", hair: "#241608", hairStyle: "crop" },
      { name: "Lorent", num: 9, role: "fwd", skin: "#9c6233", hair: "#161616", hairStyle: "crop" },
    ],
  },
  {
    id: "noir",
    name: "Noir Athletic",
    short: "NOI",
    city: "Ironvale",
    primary: "#1e293b",
    primaryDark: "#020617",
    secondary: "#fbbf24",
    awayPrimary: "#fbbf24",
    awayPrimaryDark: "#b45309",
    awaySecondary: "#0f172a",
    gkColor: "#f43f5e",
    accent: "#cbd5e1",
    pattern: "chevron",
    crest: "bolt",
    rating: 89,
    att: 88,
    mid: 89,
    def: 90,
    roster: [
      { name: "Kovacs", num: 1, role: "gk", skin: "#f2c79b", hair: "#1c1c1c", hairStyle: "crop" },
      { name: "Boateng", num: 3, role: "def", skin: "#6e401d", hair: "#111111", hairStyle: "afro" },
      { name: "Richter", num: 5, role: "def", skin: "#f7d7b5", hair: "#4a3018", hairStyle: "fade" },
      { name: "Zane", num: 8, role: "mid", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "bun" },
      { name: "Dante", num: 11, role: "mid", skin: "#9c6233", hair: "#141414", hairStyle: "afro" },
      { name: "Fuchs", num: 6, role: "mid", skin: "#f2c79b", hair: "#6b4423", hairStyle: "swept" },
      { name: "Voss", num: 9, role: "fwd", skin: "#f7d7b5", hair: "#d4b054", hairStyle: "bun" },
    ],
  },
  {
    id: "verde",
    name: "Verde City",
    short: "VER",
    city: "Emerald Bay",
    primary: "#16a34a",
    primaryDark: "#14532d",
    secondary: "#f8fafc",
    awayPrimary: "#fef08a",
    awayPrimaryDark: "#ca8a04",
    awaySecondary: "#14532d",
    gkColor: "#f97316",
    accent: "#bbf7d0",
    pattern: "hoops",
    crest: "eagle",
    rating: 84,
    att: 85,
    mid: 85,
    def: 82,
    roster: [
      { name: "Costa", num: 1, role: "gk", skin: "#eeb98c", hair: "#2b1b0e", hairStyle: "crop" },
      { name: "Rocha", num: 4, role: "def", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "crop" },
      { name: "Byrne", num: 5, role: "def", skin: "#f7d7b5", hair: "#7c3f1c", hairStyle: "swept" },
      { name: "Tavares", num: 8, role: "mid", skin: "#9c6233", hair: "#121212", hairStyle: "fade" },
      { name: "Lima", num: 7, role: "mid", skin: "#eeb98c", hair: "#1c1c1c", hairStyle: "band" },
      { name: "Nolan", num: 10, role: "mid", skin: "#f2c79b", hair: "#3b2412", hairStyle: "crop" },
      { name: "Ramos", num: 9, role: "fwd", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "swept" },
    ],
  },
  {
    id: "golden",
    name: "Golden Stars",
    short: "GLD",
    city: "Suncrest",
    primary: "#f59e0b",
    primaryDark: "#92400e",
    secondary: "#111827",
    awayPrimary: "#111827",
    awayPrimaryDark: "#000000",
    awaySecondary: "#facc15",
    gkColor: "#06b6d4",
    accent: "#fde68a",
    pattern: "sash",
    crest: "star",
    rating: 85,
    att: 87,
    mid: 84,
    def: 83,
    roster: [
      { name: "Alves", num: 1, role: "gk", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "fade" },
      { name: "Mensah", num: 3, role: "def", skin: "#6e401d", hair: "#111111", hairStyle: "crop" },
      { name: "Neri", num: 4, role: "def", skin: "#eeb98c", hair: "#241608", hairStyle: "swept" },
      { name: "Sora", num: 10, role: "mid", skin: "#f2c79b", hair: "#1c1c1c", hairStyle: "band" },
      { name: "Bello", num: 7, role: "mid", skin: "#7a4a24", hair: "#121212", hairStyle: "afro" },
      { name: "Cruz", num: 8, role: "mid", skin: "#cf8f56", hair: "#2b1b0e", hairStyle: "crop" },
      { name: "Solis", num: 9, role: "fwd", skin: "#eeb98c", hair: "#1c1c1c", hairStyle: "fade" },
    ],
  },
  {
    id: "viola",
    name: "Viola Royal",
    short: "VIO",
    city: "Florina",
    primary: "#7c3aed",
    primaryDark: "#4c1d95",
    secondary: "#faf5ff",
    awayPrimary: "#faf5ff",
    awayPrimaryDark: "#ddd6fe",
    awaySecondary: "#5b21b6",
    gkColor: "#84cc16",
    accent: "#ddd6fe",
    pattern: "chevron",
    crest: "diamond",
    rating: 83,
    att: 83,
    mid: 85,
    def: 82,
    roster: [
      { name: "Conti", num: 1, role: "gk", skin: "#f2c79b", hair: "#241608", hairStyle: "crop" },
      { name: "Greco", num: 4, role: "def", skin: "#eeb98c", hair: "#1c1c1c", hairStyle: "swept" },
      { name: "Sane", num: 5, role: "def", skin: "#7a4a24", hair: "#111111", hairStyle: "afro" },
      { name: "Bellini", num: 10, role: "mid", skin: "#f7d7b5", hair: "#3b2412", hairStyle: "band" },
      { name: "Marino", num: 7, role: "mid", skin: "#eeb98c", hair: "#1c1c1c", hairStyle: "fade" },
      { name: "Luka", num: 8, role: "mid", skin: "#f2c79b", hair: "#5b3a1e", hairStyle: "crop" },
      { name: "Fiore", num: 9, role: "fwd", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "bun" },
    ],
  },
  {
    id: "coral",
    name: "Coral Sporting",
    short: "COR",
    city: "Maris",
    primary: "#0d9488",
    primaryDark: "#115e59",
    secondary: "#fb7185",
    awayPrimary: "#fb7185",
    awayPrimaryDark: "#9f1239",
    awaySecondary: "#ffffff",
    gkColor: "#eab308",
    accent: "#99f6e4",
    pattern: "stripes",
    crest: "wave",
    rating: 82,
    att: 84,
    mid: 82,
    def: 80,
    roster: [
      { name: "Moura", num: 1, role: "gk", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "crop" },
      { name: "Toro", num: 2, role: "def", skin: "#eeb98c", hair: "#241608", hairStyle: "fade" },
      { name: "Kalu", num: 5, role: "def", skin: "#6e401d", hair: "#111111", hairStyle: "crop" },
      { name: "Navarro", num: 8, role: "mid", skin: "#f2c79b", hair: "#3b2412", hairStyle: "swept" },
      { name: "Yuki", num: 11, role: "mid", skin: "#f7d7b5", hair: "#1a1a1a", hairStyle: "band" },
      { name: "Diaz", num: 6, role: "mid", skin: "#cf8f56", hair: "#1c1c1c", hairStyle: "crop" },
      { name: "Paz", num: 9, role: "fwd", skin: "#eeb98c", hair: "#241608", hairStyle: "fade" },
    ],
  },
];

/** 7v7 formation slot (defined for left side attacking +x; all strictly in own half for clean kickoffs). */
export interface FormationSlot {
  x: number;
  y: number;
  role: Role;
}

export const FORMATIONS: Record<FormationId, { label: string; desc: string; slots: FormationSlot[] }> = {
  "2-3-1": {
    label: "2-3-1",
    desc: "Balanced",
    slots: [
      { x: 186, y: CY, role: "gk" },
      { x: 368, y: CY - 140, role: "def" },
      { x: 368, y: CY + 140, role: "def" },
      { x: 520, y: CY, role: "mid" },
      { x: 562, y: CY - 188, role: "mid" },
      { x: 562, y: CY + 188, role: "mid" },
      { x: 652, y: CY, role: "fwd" },
    ],
  },
  "3-2-1": {
    label: "3-2-1",
    desc: "Solid",
    slots: [
      { x: 186, y: CY, role: "gk" },
      { x: 342, y: CY, role: "def" },
      { x: 382, y: CY - 178, role: "def" },
      { x: 382, y: CY + 178, role: "def" },
      { x: 536, y: CY - 110, role: "mid" },
      { x: 536, y: CY + 110, role: "mid" },
      { x: 652, y: CY, role: "fwd" },
    ],
  },
  "2-2-2": {
    label: "2-2-2",
    desc: "Attacking",
    slots: [
      { x: 186, y: CY, role: "gk" },
      { x: 365, y: CY - 135, role: "def" },
      { x: 365, y: CY + 135, role: "def" },
      { x: 515, y: CY - 155, role: "mid" },
      { x: 515, y: CY + 155, role: "mid" },
      { x: 642, y: CY - 92, role: "fwd" },
      { x: 642, y: CY + 92, role: "fwd" },
    ],
  },
  "1-3-2": {
    label: "1-3-2",
    desc: "All-Out",
    slots: [
      { x: 186, y: CY, role: "gk" },
      { x: 332, y: CY, role: "def" },
      { x: 478, y: CY, role: "mid" },
      { x: 518, y: CY - 196, role: "mid" },
      { x: 518, y: CY + 196, role: "mid" },
      { x: 646, y: CY - 102, role: "fwd" },
      { x: 646, y: CY + 102, role: "fwd" },
    ],
  },
};

export const DIFFICULTY: Record<
  Difficulty,
  {
    label: string;
    desc: string;
    aiSpeed: number;
    aiReact: number;
    save: number;
    error: number;
    tackle: number;
    passIQ: number;
  }
> = {
  amateur: {
    label: "Amateur",
    desc: "Relaxed",
    aiSpeed: 0.86,
    aiReact: 0.72,
    save: 0.78,
    error: 1.55,
    tackle: 0.72,
    passIQ: 0.65,
  },
  pro: {
    label: "Pro",
    desc: "Balanced",
    aiSpeed: 0.96,
    aiReact: 0.95,
    save: 0.96,
    error: 1.05,
    tackle: 0.95,
    passIQ: 0.88,
  },
  worldclass: {
    label: "World Class",
    desc: "Sharp AI",
    aiSpeed: 1.04,
    aiReact: 1.18,
    save: 1.1,
    error: 0.7,
    tackle: 1.14,
    passIQ: 1.05,
  },
  legend: {
    label: "Legend",
    desc: "Elite",
    aiSpeed: 1.1,
    aiReact: 1.38,
    save: 1.22,
    error: 0.48,
    tackle: 1.26,
    passIQ: 1.2,
  },
};

export const WEATHER_PRESETS: Record<
  Weather,
  {
    label: string;
    grassTop: string;
    grassMid: string;
    grassBot: string;
    stripeLight: string;
    stripeDark: string;
    surroundTop: string;
    surroundBot: string;
    shadowColor: string;
    shadowDx: number;
    shadowDy: number;
    ballDrag: number;
    slideBoost: number;
    floodlights: boolean;
    rain: boolean;
    tint: string;
  }
> = {
  day: {
    label: "Sunny",
    grassTop: "#3ba84f",
    grassMid: "#329a45",
    grassBot: "#2b8b3d",
    stripeLight: "rgba(255,255,255,0.06)",
    stripeDark: "rgba(0,40,10,0.06)",
    surroundTop: "#1e293b",
    surroundBot: "#0f172a",
    shadowColor: "rgba(6,28,12,0.32)",
    shadowDx: 4,
    shadowDy: 7,
    ballDrag: 1.0,
    slideBoost: 1.0,
    floodlights: false,
    rain: false,
    tint: "rgba(255,250,220,0.03)",
  },
  sunset: {
    label: "Sunset",
    grassTop: "#499c44",
    grassMid: "#3b8c3b",
    grassBot: "#2f7833",
    stripeLight: "rgba(255,230,170,0.065)",
    stripeDark: "rgba(25,18,5,0.075)",
    surroundTop: "#2b1c2e",
    surroundBot: "#141022",
    shadowColor: "rgba(24,12,24,0.38)",
    shadowDx: 9,
    shadowDy: 6,
    ballDrag: 1.0,
    slideBoost: 1.0,
    floodlights: true,
    rain: false,
    tint: "rgba(255,150,70,0.085)",
  },
  night: {
    label: "Night",
    grassTop: "#288542",
    grassMid: "#23783b",
    grassBot: "#1d6833",
    stripeLight: "rgba(210,255,230,0.055)",
    stripeDark: "rgba(0,22,12,0.085)",
    surroundTop: "#090f1d",
    surroundBot: "#050912",
    shadowColor: "rgba(1,10,6,0.44)",
    shadowDx: 2,
    shadowDy: 6,
    ballDrag: 0.98,
    slideBoost: 1.02,
    floodlights: true,
    rain: false,
    tint: "rgba(120,170,255,0.04)",
  },
  rain: {
    label: "Rain",
    grassTop: "#21713b",
    grassMid: "#1c6434",
    grassBot: "#17562c",
    stripeLight: "rgba(190,235,255,0.06)",
    stripeDark: "rgba(0,18,14,0.095)",
    surroundTop: "#07101c",
    surroundBot: "#040810",
    shadowColor: "rgba(1,10,12,0.46)",
    shadowDx: 2,
    shadowDy: 6,
    ballDrag: 0.8, // skids faster on wet grass!
    slideBoost: 1.24, // longer wet slide tackles!
    floodlights: true,
    rain: true,
    tint: "rgba(90,145,205,0.08)",
  },
};

// ----------------------------- entities -----------------------------

export interface Player {
  id: number;
  team: 0 | 1;
  idx: number;
  role: Role;
  num: number;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  homeX: number;
  homeY: number;
  radius: number;
  stamina: number;
  sprinting: boolean;
  kickCd: number;
  tackleCd: number;
  skillCd: number;
  skillT: number; // active stepover/feint burst timer
  stunT: number; // brief stumble after being tackled/fouled
  slideT: number;
  slideDx: number;
  slideDy: number;
  slideHit: boolean;
  diveT: number;
  diveDx: number;
  diveDy: number;
  kickAnim: number; // 0..1 strike follow-through
  jumpZ: number; // vertical jump for headers/volleys/celebrations
  jumpVz: number;
  celebrateT: number;
  anim: number;
  think: number;
  pace: number;
  shooting: number;
  passing: number;
  defending: number;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  moveBlend: number;
  yellowCards: number;
  sentOff: boolean;
  // individual match stats for MOTM
  mGoals: number;
  mAssists: number;
  mSaves: number;
  mTackles: number;
  mPasses: number;
  mShots: number;
  /** Temporary set-piece target position */
  spX: number;
  spY: number;
}

export interface Referee {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  anim: number;
  moveBlend: number;
  cardT: number;
  cardColor: "yellow" | "red" | null;
}

export interface BallTrailPoint {
  x: number;
  y: number;
  z: number;
  life: number;
  perfect: boolean;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number; // Magnus lateral curve (rad/s-ish)
  ownerId: number | null;
  lastKickerId: number | null;
  prevKickerId: number | null; // for assist tracking
  prevKickerTeam: 0 | 1 | null;
  prevKickTime: number;
  lastTouchTeam: 0 | 1 | null;
  noCatchUntil: number;
  noCatchPlayerId: number | null;
  rot: number;
  rotY: number;
  perfectShot: boolean;
  shotSpeedKmh: number;
  trail: BallTrailPoint[];
}

export type ParticleKind =
  | "confetti"
  | "dust"
  | "grass"
  | "ring"
  | "spark"
  | "star"
  | "flash"
  | "splash"
  | "callout";

export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  rot: number;
  vr: number;
  grav: number;
  text?: string;
}

export interface TurfMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  width: number;
}

export interface NetRipple {
  team: 0 | 1; // scoring team (so goal is ATTACK_GOAL_X(team))
  impactY: number;
  amp: number;
  vel: number;
  t: number;
}

// ----------------------------- replay snapshots -----------------------------

export interface PlayerSnap {
  x: number;
  y: number;
  fx: number;
  fy: number;
  anim: number;
  slideT: number;
  slideDx: number;
  slideDy: number;
  diveT: number;
  diveDx: number;
  diveDy: number;
  kickAnim: number;
  jumpZ: number;
  skillT: number;
  stunT: number;
  celebrateT: number;
  moveBlend: number;
  sentOff: boolean;
}

export interface BallSnap {
  x: number;
  y: number;
  z: number;
  rot: number;
  vx: number;
  vy: number;
  vz: number;
  perfectShot: boolean;
}

export interface ReplayFrame {
  players: PlayerSnap[];
  ball: BallSnap;
  netAmp: number;
  netTeam: 0 | 1 | null;
  netY: number;
  /** Engine time (seconds) of this frame; used to align guest replays. */
  time?: number;
}

export type GameEventType =
  | "kick"
  | "pass"
  | "shoot"
  | "perfectShoot"
  | "whistle"
  | "whistleHalf"
  | "whistleFull"
  | "whistleFoul"
  | "goal"
  | "post"
  | "save"
  | "tackle"
  | "win"
  | "click"
  | "offside"
  | "bounce"
  | "gasp"
  | "card"
  | "skill"
  | "net";

export interface GameEvent {
  type: GameEventType;
  power?: number;
  dur?: number;
  team?: 0 | 1;
  x?: number;
  y?: number;
}

export interface Toast {
  id: number;
  title: string;
  sub: string;
  badge?: string;
  kind: "goal" | "info" | "warn" | "good" | "yellow" | "red";
  t: number;
  dur: number;
}

export interface GoalRecord {
  team: 0 | 1;
  minute: number;
  scorer: string;
  scorerNum: number;
  assist?: string;
  speedKmh: number;
  tag?: string; // "HEADER", "VOLLEY", "PENALTY", "PERFECT", "OWN GOAL"
}

export interface CardRecord {
  team: 0 | 1;
  minute: number;
  player: string;
  num: number;
  color: "yellow" | "red";
}

export interface MatchStats {
  goals: [number, number];
  shots: [number, number];
  onTarget: [number, number];
  saves: [number, number];
  tackles: [number, number];
  fouls: [number, number];
  corners: [number, number];
  yellows: [number, number];
  reds: [number, number];
  possessionMs: [number, number];
  passes: [number, number];
  passesCompleted: [number, number];
}

export interface PendingOffside {
  team: 0 | 1;
  /** Attacking player ids that were in an offside position when the ball was played. */
  ids: number[];
  /** Oriented offside-line depth at the moment of the pass. */
  linePos: number;
  /** Match time (seconds) when the pass was made. */
  time: number;
}

export interface RestartInfo {
  kind: "kickoff" | "throw" | "corner" | "goalkick" | "freekick" | "penalty";
  team: 0 | 1;
  x: number;
  y: number;
  t: number;
  takerId: number | null;
}

export interface AimPreview {
  x: number;
  y: number;
  power: number;
  curve: number;
  perfect: boolean;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface PlayerControlState {
  controlledId: number;
  charge: number;
  charging: boolean;
  lockedAimY: number;
  aimPreview: AimPreview | null;
  passTargetId: number | null;
  nextSwitchId: number | null;
  /** Receiver of a pass in flight; auto-switch must not move the cursor off them. */
  passLockId: number | null;
  passLockT: number;
}

export interface MotmInfo {
  name: string;
  num: number;
  team: 0 | 1;
  rating: number;
  summary: string;
}

export interface Game {
  attract: boolean;
  twoPlayer: boolean;
  phase: Phase;
  phaseTime: number;
  time: number;
  matchTime: number; // real seconds elapsed in current half
  half: 1 | 2;
  halfLength: number; // real seconds per half
  stoppageSec: number; // extra real seconds added to current half
  stoppageDisplayMin: number; // displayed +1, +2, +3
  firstHalfKickoff: 0 | 1;
  kickoffTeam: 0 | 1;
  humanTeam: 0 | 1 | -1; // -1 attract, 0 = P1 (and P2 controls 1 when twoPlayer)
  difficulty: Difficulty;
  weather: Weather;
  formation: [FormationId, FormationId];
  mentality: [Mentality, Mentality];
  cameraMode: CameraMode;
  teams: [TeamDef, TeamDef];
  kits: [ActiveKit, ActiveKit];
  players: Player[];
  referee: Referee;
  ball: Ball;
  particles: Particle[];
  turfMarks: TurfMark[];
  events: GameEvent[];
  toast: Toast | null;
  toastSeq: number;
  commentary: string;
  commentaryT: number;
  goalTeam: 0 | 1 | null;
  goalScorerId: number | null;
  goalStage: "celebrate" | "replay" | "none";
  goalPostFramesLeft: number;
  goalLog: GoalRecord[];
  cardLog: CardRecord[];
  restart: RestartInfo | null;
  /** True until the first kick after a throw-in, corner or goal kick (offside exempt). */
  offsideExempt: boolean;
  ctrl: [PlayerControlState, PlayerControlState];
  aiChaser: [number, number];
  aiSecond: [number, number];
  kickGrace: number;
  /** Debounce for woodwork sound/FX so one hit fires one event. */
  woodworkCd: number;
  hitstop: number;
  snapBuf: ReplayFrame[];
  replay: { frames: ReplayFrame[]; i: number; speed: number; goalTeam: 0 | 1; paused: boolean } | null;
  goalCelebrate: number;
  netRipple: NetRipple | null;
  shake: number;
  camera: Camera;
  stats: MatchStats;
  offside: PendingOffside | null;
  uiVersion: number;
  lastSecond: number;
  flashGoal: number;
  crowdExcite: number; // 0..1 for animated crowd bounce
  lastPassTeam: 0 | 1 | null;
  lastPassTime: number;
  /** Intended receiver of the pass in flight (AI runs onto it). */
  passTargetId: number | null;
}

export interface InputState {
  mx: number;
  my: number;
  sprint: boolean;
  passQueued: boolean;
  throughQueued: boolean;
  switchQueued: boolean;
  tackleQueued: boolean;
  skillQueued: boolean;
  shootHeld: boolean;
  shootReleaseQueued: boolean;
  skipQueued: boolean;
}

export function createInput(): InputState {
  return {
    mx: 0,
    my: 0,
    sprint: false,
    passQueued: false,
    throughQueued: false,
    switchQueued: false,
    tackleQueued: false,
    skillQueued: false,
    shootHeld: false,
    shootReleaseQueued: false,
    skipQueued: false,
  };
}

export interface MatchConfig {
  mode: GameMode;
  home: number;
  away: number;
  difficulty: Difficulty;
  minutes: number;
  weather: Weather;
  formation: FormationId;
  camera: CameraMode;
  sound: boolean;
}

export interface HudSnapshot {
  phase: Phase;
  home: TeamDef;
  away: TeamDef;
  kits: [ActiveKit, ActiveKit];
  scoreHome: number;
  scoreAway: number;
  clockMin: number; // 0..90 broadcast minute
  clockSec: number; // 0..59
  stoppageMin: number;
  inStoppage: boolean;
  half: 1 | 2;
  toast: Toast | null;
  commentary: string;
  stats: MatchStats;
  goalLog: GoalRecord[];
  cardLog: CardRecord[];
  inReplay: boolean;
  replayPaused: boolean;
  twoPlayer: boolean;
  mentality: Mentality;
  cameraMode: CameraMode;
  weather: Weather;
  p1Name: string;
  p1Num: number;
  p1Stamina: number;
  p1HasBall: boolean;
  p2HasBall: boolean;
  p2Name: string;
  p2Num: number;
  p2Stamina: number;
  motm: MotmInfo | null;
  reds: [number, number];
}

// ----------------------------- tournament -----------------------------

export interface CupMatch {
  id: string;
  homeIdx: number;
  awayIdx: number;
  scoreHome: number | null;
  scoreAway: number | null;
  penHome?: number;
  penAway?: number;
  winnerIdx: number | null;
}

export interface TournamentState {
  playerTeamIdx: number;
  round: 0 | 1 | 2; // 0 = QF, 1 = SF, 2 = Final
  qf: CupMatch[];
  sf: CupMatch[];
  final: CupMatch | null;
  championIdx: number | null;
  eliminated: boolean;
}

// ----------------------------- helpers -----------------------------

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const dist = (x1: number, y1: number, x2: number, y2: number) => Math.hypot(x2 - x1, y2 - y1);

export function hexToRgb(hex: string) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function colorDist(a: string, b: string): number {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
}

/** Resolve home & away kits, switching away team to its alternate strip on clash. */
export function resolveKits(home: TeamDef, away: TeamDef): [ActiveKit, ActiveKit] {
  const homeKit: ActiveKit = {
    primary: home.primary,
    primaryDark: home.primaryDark,
    secondary: home.secondary,
    gkColor: home.gkColor,
    pattern: home.pattern,
    isAway: false,
  };
  const clash = home.id === away.id || colorDist(home.primary, away.primary) < 120;
  const awayKit: ActiveKit = clash
    ? {
        primary: away.awayPrimary,
        primaryDark: away.awayPrimaryDark,
        secondary: away.awaySecondary,
        gkColor: colorDist(away.gkColor, home.primary) < 100 ? "#38bdf8" : away.gkColor,
        pattern: away.pattern === "solid" ? "chevron" : "solid",
        isAway: true,
      }
    : {
        primary: away.primary,
        primaryDark: away.primaryDark,
        secondary: away.secondary,
        gkColor: colorDist(away.gkColor, home.primary) < 100 ? "#38bdf8" : away.gkColor,
        pattern: away.pattern,
        isAway: false,
      };
  // Ensure home GK doesn't clash with away kit either
  if (colorDist(homeKit.gkColor, awayKit.primary) < 100) {
    homeKit.gkColor = "#ec4899";
  }
  return [homeKit, awayKit];
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
export function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export const ATTACK_GOAL_X = (team: 0 | 1) => (team === 0 ? PITCH.right : PITCH.left);
export const OWN_GOAL_X = (team: 0 | 1) => (team === 0 ? PITCH.left : PITCH.right);
export const ATTACK_DIR = (team: 0 | 1) => (team === 0 ? 1 : -1);

/** Convert elapsed half seconds into authentic 0..90 broadcast minute. */
export function getBroadcastClock(g: Game): { min: number; sec: number; inStoppage: boolean } {
  const baseMin = g.half === 1 ? 0 : 45;
  const ratio = g.matchTime / Math.max(1, g.halfLength);
  if (ratio <= 1) {
    const totalSec = Math.floor(ratio * 45 * 60);
    return { min: baseMin + Math.floor(totalSec / 60), sec: totalSec % 60, inStoppage: false };
  }
  const extraSec = Math.floor(((g.matchTime - g.halfLength) / Math.max(1, g.halfLength)) * 45 * 60);
  return { min: baseMin + 45 + Math.floor(extraSec / 60), sec: extraSec % 60, inStoppage: true };
}

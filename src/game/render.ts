// ============================================================
// Goal Rush 26 — 2.5D Broadcast Canvas Renderer
// Dynamic camera, 4 weather themes, animated crowd, scrolling
// LED boards, 3D spring-net goals, articulated patterned players,
// referee, rain/floodlights, interpolated replay & minimap.
// ============================================================

import {
  ActiveKit,
  BALL_R,
  CENTER_CIRCLE_R,
  CX,
  CY,
  Game,
  GOAL,
  PENALTY_BOX,
  PITCH,
  PITCH_H,
  PITCH_W,
  Player,
  PlayerSnap,
  WEATHER_PRESETS,
  WORLD_H,
  WORLD_W,
  clamp,
  hexToRgb,
  lerp,
  type Weather,
} from "./config";
import {
  BLEND_SEED,
  DAMP_PATCHES,
  DENSITY_PATCHES,
  GRAIN_SEED,
  MOTTLE_PATCHES,
  PITCH_WEATHER,
  SHEEN_PATCHES,
  WALKWAY_SEED,
  WEAR_PATCHES,
  cornerArcs,
  grainCounts,
  mulberry32,
  penaltyArcAngle,
  penaltyBoxRects,
  pitchSpots,
  stripeBands,
  type WearTone,
} from "./pitch";
import { CAMERA_PRESETS } from "./camera";
import { NET_LOOK, applyNetRipple, netRig, rippleActive, type NetRig } from "./goalnet";
import { POSE_LEN, solvePlayerPose, type PoseInput } from "./playerpose";
import { STAND, TOWERS, aisleXs, standSpectators, tunnelRect } from "./stadium";

// ----------------------------- color & shape helpers -----------------------------

const shadeMemo = new Map<string, string>();
function shade(hex: string, amt: number): string {
  const key = `${hex}|${amt}`;
  const hit = shadeMemo.get(key);
  if (hit) return hit;
  const { r, g, b } = hexToRgb(hex);
  const f = (c: number) => clamp(Math.round(c + amt), 0, 255);
  const out = `rgb(${f(r)},${f(g)},${f(b)})`;
  if (shadeMemo.size > 512) shadeMemo.clear(); // bounded: kit colours are few
  shadeMemo.set(key, out);
  return out;
}

function rgba(hex: string, a: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function contrastText(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 160 ? "#0f172a" : "#ffffff";
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, Math.max(0, w / 2), Math.max(0, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function pentagon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// ----------------------------- stadium stands & crowd -----------------------------
// Layout comes from stadium.ts. Static stands and the full crowd are baked into
// the cached background; per frame only a small, excitement-scaled subset of
// spectators raises an arm.

const FAN_SKINS = ["#f2c79b", "#cf8f56", "#7a4a24", "#eeb98c", "#f7d7b5"];
const SHIRT_PALETTE_NEUTRAL = ["#e2e8f0", "#475569", "#facc15", "#1e3a8a"];
const HAIR_COLORS = ["#1f2937", "#3f2a1a", "#7c4a1e", "#d6b25e", "#111111", "#8b5a2b"];
const SEAT_A = "#243247";
const SEAT_B = "#1a2638";

function bakeStadiumShell(ctx: CanvasRenderingContext2D, weather: Weather) {
  const sp = STAND.roofH;
  const rowTop = (r: number) => sp + 10 + r * STAND.rowH - 7;
  const seatRng = mulberry32(4411);

  // Terrace bands (top, bottom) with alternating row tones + seat speckle
  for (let r = 0; r < STAND.rows; r++) {
    const yT = rowTop(r);
    const yB = WORLD_H - (rowTop(r) + STAND.rowH);
    for (const y of [yT, yB]) {
      ctx.fillStyle = r % 2 === 0 ? SEAT_A : SEAT_B;
      ctx.fillRect(sp, y, WORLD_W - sp * 2, STAND.rowH);
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      for (let x = sp + 2; x < WORLD_W - sp; x += 5) {
        if (seatRng() < 0.5) ctx.fillRect(x, y + 2, 2.4, 2.2);
      }
      // Riser line under each row
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(sp, y + STAND.rowH - 1, WORLD_W - sp * 2, 1);
    }
  }
  // End terraces
  for (let c = 0; c < STAND.cols; c++) {
    const xL = sp + 10 + c * STAND.colW - 7;
    const xR = WORLD_W - (sp + 10 + c * STAND.colW) - 7;
    for (const x of [xL, xR]) {
      ctx.fillStyle = c % 2 === 0 ? SEAT_A : SEAT_B;
      ctx.fillRect(x, STAND.cornerBox - 8, STAND.colW, WORLD_H - (STAND.cornerBox - 8) * 2);
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(x + STAND.colW - 1, STAND.cornerBox - 8, 1, WORLD_H - (STAND.cornerBox - 8) * 2);
    }
  }

  // Concourse aisles: dark steps through the top and bottom stands
  ctx.fillStyle = "#0a111c";
  for (const ax of aisleXs()) {
    ctx.fillRect(ax - 2, rowTop(0), 4, rowTop(STAND.rows - 1) + STAND.rowH - rowTop(0));
    ctx.fillRect(ax - 2, WORLD_H - (rowTop(STAND.rows - 1) + STAND.rowH), 4, rowTop(STAND.rows - 1) + STAND.rowH - rowTop(0));
  }

  // Tunnel mouth (bottom stand, centred) with a warm inner glow
  const tun = tunnelRect();
  ctx.fillStyle = "#05080f";
  rr(ctx, tun.x, tun.y, tun.w, tun.h, 4);
  ctx.fill();
  const tg = ctx.createLinearGradient(0, tun.y, 0, tun.y + tun.h);
  tg.addColorStop(0, "rgba(253,230,138,0.1)");
  tg.addColorStop(1, "rgba(253,230,138,0.45)");
  ctx.fillStyle = tg;
  rr(ctx, tun.x + 6, tun.y + 4, tun.w - 12, tun.h - 6, 3);
  ctx.fill();
  ctx.fillStyle = "#334155";
  ctx.fillRect(tun.x - 3, tun.y, 3, tun.h);
  ctx.fillRect(tun.x + tun.w, tun.y, 3, tun.h);

  // Roof canopy on all four edges: slate band, steel struts, lit inner edge
  const roofGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const g2 = ctx.createLinearGradient(x0, y0, x1, y1);
    g2.addColorStop(0, "#0a1120");
    g2.addColorStop(1, "#1c2a40");
    return g2;
  };
  ctx.fillStyle = roofGrad(0, 0, 0, sp);
  ctx.fillRect(0, 0, WORLD_W, sp);
  ctx.fillStyle = roofGrad(0, WORLD_H, 0, WORLD_H - sp);
  ctx.fillRect(0, WORLD_H - sp, WORLD_W, sp);
  ctx.fillStyle = roofGrad(0, 0, sp, 0);
  ctx.fillRect(0, 0, sp, WORLD_H);
  ctx.fillStyle = roofGrad(WORLD_W, 0, WORLD_W - sp, 0);
  ctx.fillRect(WORLD_W - sp, 0, sp, WORLD_H);
  ctx.fillStyle = "rgba(148,163,184,0.18)";
  for (let x = 0; x < WORLD_W; x += 48) {
    ctx.fillRect(x, 0, 2, sp);
    ctx.fillRect(x, WORLD_H - sp, 2, sp);
  }
  for (let y = 0; y < WORLD_H; y += 48) {
    ctx.fillRect(0, y, sp, 2);
    ctx.fillRect(WORLD_W - sp, y, sp, 2);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1;
  ctx.strokeRect(sp + 0.5, sp + 0.5, WORLD_W - sp * 2 - 1, WORLD_H - sp * 2 - 1);

  // Floodlight towers in the corners
  const lit = WEATHER_PRESETS[weather].floodlights;
  for (const tw of TOWERS) {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(tw.x - 2, tw.y - 2, 4, 4);
    ctx.fillStyle = lit ? "#fef9c3" : "#64748b";
    for (let i = 0; i < 6; i++) {
      const lx = tw.x + tw.flipX * (4 + (i % 3) * 5);
      const ly = tw.y + tw.flipY * (3 + Math.floor(i / 3) * 4);
      ctx.fillRect(lx - 1.4, ly - 1.4, 2.8, 2.8);
    }
  }
}

function bakeCrowd(ctx: CanvasRenderingContext2D, g: Game) {
  const k0 = g.kits[0].primary;
  const k1 = g.kits[1].primary;
  const shirts = [k0, k1, ...SHIRT_PALETTE_NEUTRAL];
  for (const s of standSpectators()) {
    // End stands lean toward the home (left) and away (right) colours
    let shirt = shirts[s.shirt];
    if (s.side === 2 && s.shirt < 3) shirt = k0;
    else if (s.side === 3 && s.shirt < 3) shirt = k1;
    ctx.fillStyle = shirt;
    rr(ctx, s.x - 3.4, s.y - 3, 6.8, 6, 2);
    ctx.fill();
    ctx.fillStyle = FAN_SKINS[s.skin];
    ctx.beginPath();
    ctx.arc(s.x, s.y - 5.4, 2.4, 0, Math.PI * 2);
    ctx.fill();
    if (s.hair < HAIR_COLORS.length) {
      ctx.fillStyle = HAIR_COLORS[s.hair];
      ctx.beginPath();
      ctx.arc(s.x, s.y - 5.4, 2.4, Math.PI * 1.05, Math.PI * 1.95);
      ctx.fill();
    }
  }
}

/** Per-frame: a few spectators raise an arm; more when the crowd is excited. */
function drawCrowd(ctx: CanvasRenderingContext2D, g: Game, economy: boolean) {
  const sp = standSpectators();
  const ex = clamp(g.crowdExcite, 0, 1);
  const stride = economy ? 14 : Math.max(3, 6 - Math.round(ex * 3));
  const t = g.time;
  ctx.fillStyle = "#e8b48a";
  for (let i = 0; i < sp.length; i += stride) {
    const s = sp[i];
    const wave = Math.sin(t * (2.6 + ex * 3.2) + s.phase + s.x * 0.01);
    if (wave < 0.45 - ex * 0.3) continue;
    const side = i & 1 ? 1 : -1;
    ctx.fillRect(s.x + side * 3.4 - 0.9, s.y - 9.6, 1.8, 4.8);
  }
}

// Floodlight glow, baked once per (weather, quality) and blended per frame.
const glowCache = new Map<string, HTMLCanvasElement>();
function floodGlow(weather: Weather): HTMLCanvasElement {
  const key = weather;
  const hit = glowCache.get(key);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = WORLD_W;
  cv.height = WORLD_H;
  const ctx = cv.getContext("2d")!;
  const warm = weather === "sunset";
  const corners = [
    [0, 0],
    [WORLD_W, 0],
    [0, WORLD_H],
    [WORLD_W, WORLD_H],
  ];
  for (const [lx, ly] of corners) {
    const lg = ctx.createRadialGradient(lx, ly, 10, lx, ly, 520);
    lg.addColorStop(0, warm ? "rgba(255,210,150,0.22)" : "rgba(225,242,255,0.2)");
    lg.addColorStop(0.5, warm ? "rgba(255,180,120,0.06)" : "rgba(180,220,255,0.05)");
    lg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }
  glowCache.set(key, cv);
  return cv;
}

// ----------------------------- baked background -----------------------------

let bgCache: { key: string; cv: HTMLCanvasElement } | null = null;

// ----------------------------- premium pitch helpers (bake-time only) -----------------------------

/** Soft elliptical turf blob (radial gradient). rgb is "r,g,b". */
function softBlob(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rgb: string,
  alpha: number,
) {
  if (alpha <= 0.001 || rx <= 0.5 || ry <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Soft-edged mowing bands. Each band is a horizontal gradient
 * (edge -> center -> edge) so adjacent bands share an edge
 * color and the transitions stay smooth — no hard seams.
 */
function drawStripeBands(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y: number,
  h: number,
  wp: (typeof WEATHER_PRESETS)[Weather],
) {
  for (const band of stripeBands(x0, x1)) {
    const g = ctx.createLinearGradient(band.x, 0, band.x + band.w, 0);
    if (band.light) {
      g.addColorStop(0, wp.stripeDark);
      g.addColorStop(0.5, wp.stripeLight);
      g.addColorStop(1, wp.stripeDark);
    } else {
      g.addColorStop(0, wp.stripeLight);
      g.addColorStop(0.5, wp.stripeDark);
      g.addColorStop(1, wp.stripeLight);
    }
    ctx.fillStyle = g;
    ctx.fillRect(band.x, y, band.w + 0.5, h);
  }
}

/** Soft shadow strips seating the pitch into the run-off apron. */
function drawEdgeShadows(ctx: CanvasRenderingContext2D, inner: boolean) {
  const w = inner ? 16 : 22;
  const a = inner ? 0.1 : 0.14;
  const dark = (alpha: number) => `rgba(0,18,7,${alpha})`;
  const strips: { x: number; y: number; ww: number; hh: number; horiz: boolean; flip: boolean }[] = inner
    ? [
        { x: PITCH.left, y: PITCH.top, ww: PITCH_W, hh: w, horiz: false, flip: false },
        { x: PITCH.left, y: PITCH.bottom - w, ww: PITCH_W, hh: w, horiz: false, flip: true },
        { x: PITCH.left, y: PITCH.top, ww: w, hh: PITCH_H, horiz: true, flip: false },
        { x: PITCH.right - w, y: PITCH.top, ww: w, hh: PITCH_H, horiz: true, flip: true },
      ]
    : [
        { x: PITCH.left - 56, y: PITCH.top - 22, ww: PITCH_W + 112, hh: 22, horiz: false, flip: true },
        { x: PITCH.left - 56, y: PITCH.bottom, ww: PITCH_W + 112, hh: 22, horiz: false, flip: false },
        { x: PITCH.left - 56, y: PITCH.top - 22, ww: 56, hh: PITCH_H + 44, horiz: true, flip: true },
        { x: PITCH.right, y: PITCH.top - 22, ww: 56, hh: PITCH_H + 44, horiz: true, flip: false },
      ];
  for (const s of strips) {
    const g = s.horiz
      ? ctx.createLinearGradient(s.x, 0, s.x + s.ww, 0)
      : ctx.createLinearGradient(0, s.y, 0, s.y + s.hh);
    if (s.flip) {
      g.addColorStop(0, dark(0));
      g.addColorStop(1, dark(a));
    } else {
      g.addColorStop(0, dark(a));
      g.addColorStop(1, dark(0));
    }
    ctx.fillStyle = g;
    ctx.fillRect(s.x, s.y, s.ww, s.hh);
  }
}

/**
 * Fine organic turf grain: short grass-blade strokes batched
 * into one path per color (3 strokes total) plus micro
 * speckles. Deterministic — same blades on every bake.
 */
function drawGrain(ctx: CanvasRenderingContext2D, economy: boolean, grainMul: number) {
  const counts = grainCounts(economy);
  const rng = mulberry32(GRAIN_SEED);
  const bladeColors = [
    `rgba(0,52,16,${0.1 * grainMul})`,
    `rgba(190,255,180,${0.055 * grainMul})`,
    `rgba(20,90,35,${0.09 * grainMul})`,
  ];
  const paths = bladeColors.map(() => new Path2D());
  for (let i = 0; i < counts.blades; i++) {
    const x = PITCH.left + rng() * PITCH_W;
    const y = PITCH.top + rng() * PITCH_H;
    const len = 2 + rng() * 2.5;
    const ang = -Math.PI / 2 + (rng() - 0.5) * 0.9;
    const p = paths[(rng() * paths.length) | 0];
    p.moveTo(x, y);
    p.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
  }
  ctx.lineWidth = 1;
  for (let i = 0; i < paths.length; i++) {
    ctx.strokeStyle = bladeColors[i];
    ctx.stroke(paths[i]);
  }
  const speckColors = [
    `rgba(0,55,14,${0.11 * grainMul})`,
    `rgba(255,255,255,${0.05 * grainMul})`,
  ];
  for (const c of speckColors) {
    ctx.fillStyle = c;
    const n = Math.floor(counts.speckles / 2);
    for (let i = 0; i < n; i++) {
      ctx.fillRect(PITCH.left + rng() * PITCH_W, PITCH.top + rng() * PITCH_H, 1.5, 1.5);
    }
  }
}

/** Light speckle pass over the paint so markings sit in the turf. */
function drawBlendSpeckles(ctx: CanvasRenderingContext2D, economy: boolean) {
  const counts = grainCounts(economy);
  const rng = mulberry32(BLEND_SEED);
  const colors = ["rgba(20,70,30,0.05)", "rgba(255,255,255,0.03)"];
  for (const c of colors) {
    ctx.fillStyle = c;
    const n = Math.floor(counts.blend / 2);
    for (let i = 0; i < n; i++) {
      ctx.fillRect(PITCH.left + rng() * PITCH_W, PITCH.top + rng() * PITCH_H, 1.5, 1.5);
    }
  }
}

function buildBackground(g: Game, economy = false): HTMLCanvasElement {
  const key = `${g.teams[0].id}|${g.teams[1].id}|${g.weather}|${g.kits[1].isAway ? "a" : "h"}|${economy ? "e" : "b"}`;
  if (bgCache && bgCache.key === key) return bgCache.cv;

  const wp = WEATHER_PRESETS[g.weather];
  const style = PITCH_WEATHER[g.weather];
  const cv = document.createElement("canvas");
  cv.width = WORLD_W;
  cv.height = WORLD_H;
  const ctx = cv.getContext("2d")!;

  // ---- stadium bowl ----
  const surround = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  surround.addColorStop(0, wp.surroundTop);
  surround.addColorStop(0.5, wp.surroundBot);
  surround.addColorStop(1, wp.surroundTop);
  ctx.fillStyle = surround;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Stadium shell: roof, terraces, aisles, tunnel, towers; then the baked crowd
  bakeStadiumShell(ctx, g.weather);
  bakeCrowd(ctx, g);

  // Concrete walkway apron around pitch
  const walkX = PITCH.left - 74;
  const walkY = PITCH.top - 40;
  const walkW = PITCH_W + 148;
  const walkH = PITCH_H + 80;
  rr(ctx, walkX, walkY, walkW, walkH, 18);
  ctx.fillStyle = g.weather === "day" ? "#1e2a24" : "#0d161b";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Walkway concrete speckle (baked once; the apron covers the center)
  {
    const rng = mulberry32(WALKWAY_SEED);
    const dots = ["rgba(255,255,255,0.035)", "rgba(0,0,0,0.1)"];
    for (const c of dots) {
      ctx.fillStyle = c;
      for (let i = 0; i < 275; i++) {
        ctx.fillRect(walkX + rng() * walkW, walkY + rng() * walkH, 1.5, 1.5);
      }
    }
  }

  // ---- outer grass run-off apron (stripes continue the pitch phase) ----
  const apronX = PITCH.left - 56;
  const apronY = PITCH.top - 22;
  const apronW = PITCH_W + 112;
  const apronH = PITCH_H + 44;
  const apron = ctx.createLinearGradient(0, apronY, 0, apronY + apronH);
  apron.addColorStop(0, shade(wp.grassTop, -18));
  apron.addColorStop(1, shade(wp.grassBot, -22));
  rr(ctx, apronX, apronY, apronW, apronH, 10);
  ctx.fillStyle = apron;
  ctx.fill();
  ctx.save();
  rr(ctx, apronX, apronY, apronW, apronH, 10);
  ctx.clip();
  drawStripeBands(ctx, apronX, apronX + apronW, apronY, apronH, wp);
  for (const m of MOTTLE_PATCHES) {
    softBlob(ctx, m.x, m.y, m.rx, m.ry, m.dark ? "10,60,25" : "150,225,130", m.alpha * 0.7);
  }
  ctx.restore();
  rr(ctx, apronX, apronY, apronW, apronH, 10);
  ctx.strokeStyle = "rgba(0,0,0,0.2)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Soft shadow seating the pitch on the apron
  drawEdgeShadows(ctx, false);

  // ---- playable grass (clipped to the pitch rect) ----
  ctx.save();
  ctx.beginPath();
  ctx.rect(PITCH.left, PITCH.top, PITCH_W, PITCH_H);
  ctx.clip();

  const grass = ctx.createLinearGradient(0, PITCH.top, 0, PITCH.bottom);
  grass.addColorStop(0, wp.grassTop);
  grass.addColorStop(0.5, wp.grassMid);
  grass.addColorStop(1, wp.grassBot);
  ctx.fillStyle = grass;
  ctx.fillRect(PITCH.left, PITCH.top, PITCH_W, PITCH_H);

  // Professional mowing bands (soft-edged, smooth transitions)
  drawStripeBands(ctx, PITCH.left, PITCH.right, PITCH.top, PITCH_H, wp);

  // Large-scale natural mottling (no tiling, no repetition)
  for (const m of MOTTLE_PATCHES) {
    softBlob(ctx, m.x, m.y, m.rx, m.ry, m.dark ? "10,60,25" : "150,225,130", m.alpha);
  }

  // Density variation (thin vs dense grass)
  for (const d of DENSITY_PATCHES) {
    softBlob(ctx, d.x, d.y, d.r, d.r, d.kind === "thin" ? "150,175,95" : "8,45,20", d.alpha);
  }

  // Turf wear: goalmouths, boxes, center circle, corridor
  const toneRgb: Record<WearTone, string> = {
    bare: "122,102,56",
    thin: "150,175,95",
    dense: "8,45,20",
  };
  for (const w of WEAR_PATCHES) {
    const a = w.alpha * style.wear;
    if (w.kind === "ring") {
      ctx.strokeStyle = `rgba(${toneRgb[w.tone]},${a})`;
      ctx.lineWidth = w.w;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.rx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = w.w * 0.45;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.rx, 0, Math.PI * 2);
      ctx.stroke();
    } else if (w.kind === "rect") {
      ctx.fillStyle = `rgba(${toneRgb[w.tone]},${a})`;
      ctx.fillRect(w.x, w.y, w.w, w.h);
    } else {
      softBlob(ctx, w.x, w.y, w.rx, w.ry, toneRgb[w.tone], a);
    }
  }

  // ---- baked weather overlays (colors still come from WEATHER_PRESETS) ----
  if (style.warm > 0) {
    // Sunset: warm golden light, grass keeps its green
    softBlob(ctx, CX - 180, CY - 60, 520, 300, "255,190,110", style.warm * 0.9);
    softBlob(ctx, CX + 260, CY + 80, 380, 240, "255,190,110", style.warm * 0.6);
    const rng = mulberry32(31337);
    for (let i = 0; i < 6; i++) {
      softBlob(
        ctx,
        PITCH.left + rng() * PITCH_W,
        PITCH.top + rng() * PITCH_H,
        60 + rng() * 90,
        40 + rng() * 60,
        "255,215,140",
        0.05,
      );
    }
  }
  if (style.flood > 0) {
    // Floodlight pools (kept modest: per-frame floodlights add more)
    const f = style.flood;
    softBlob(ctx, PITCH.left + 60, PITCH.top + 40, 340, 240, "205,232,255", 0.1 * f);
    softBlob(ctx, PITCH.right - 60, PITCH.top + 40, 340, 240, "205,232,255", 0.1 * f);
    softBlob(ctx, PITCH.left + 60, PITCH.bottom - 40, 340, 240, "205,232,255", 0.1 * f);
    softBlob(ctx, PITCH.right - 60, PITCH.bottom - 40, 340, 240, "205,232,255", 0.1 * f);
    softBlob(ctx, CX, CY, 420, 280, "255,252,235", 0.07 * f);
  }
  if (style.damp > 0) {
    // Rain: damp patches + puddle sheen + slight overall darkening
    for (const d of DAMP_PATCHES) {
      softBlob(ctx, d.x, d.y, d.rx, d.ry, "6,26,18", d.alpha * style.damp);
    }
    ctx.fillStyle = `rgba(4,18,14,${0.05 * style.damp})`;
    ctx.fillRect(PITCH.left, PITCH.top, PITCH_W, PITCH_H);
  }
  if (style.sheen > 0) {
    for (const s of SHEEN_PATCHES) {
      softBlob(ctx, s.x, s.y, s.rx, s.ry, "190,225,255", s.alpha * style.sheen);
    }
  }

  // Subtle center broadcast light & edge shading
  const light = ctx.createRadialGradient(CX, CY, 110, CX, CY, 690);
  light.addColorStop(0, "rgba(255,255,255,0.07)");
  light.addColorStop(1, "rgba(0,0,0,0.12)");
  ctx.fillStyle = light;
  ctx.fillRect(PITCH.left, PITCH.top, PITCH_W, PITCH_H);

  // Fine organic turf grain (blades + speckles)
  drawGrain(ctx, economy, style.grain);

  // Inner edge shadow (pitch sits into the apron)
  drawEdgeShadows(ctx, true);

  ctx.restore();

  // ---- pitch markings (geometry from pitch.ts; double-pass paint) ----
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const pb = PENALTY_BOX;
  const boxes = penaltyBoxRects();
  const arcAng = penaltyArcAngle();
  const corners = cornerArcs();

  const strokeLines = (width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    // Outer touchlines
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH_W, PITCH_H);
    // Halfway line & center circle
    ctx.beginPath();
    ctx.moveTo(CX, PITCH.top);
    ctx.lineTo(CX, PITCH.bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(CX, CY, CENTER_CIRCLE_R, 0, Math.PI * 2);
    ctx.stroke();
    // Left penalty & 6-yard box
    ctx.strokeRect(boxes.leftPenalty.x, boxes.leftPenalty.y, boxes.leftPenalty.w, boxes.leftPenalty.h);
    ctx.strokeRect(boxes.leftSix.x, boxes.leftSix.y, boxes.leftSix.w, boxes.leftSix.h);
    // Right penalty & 6-yard box
    ctx.strokeRect(boxes.rightPenalty.x, boxes.rightPenalty.y, boxes.rightPenalty.w, boxes.rightPenalty.h);
    ctx.strokeRect(boxes.rightSix.x, boxes.rightSix.y, boxes.rightSix.w, boxes.rightSix.h);
    // Left penalty arc (OUTSIDE the penalty box, facing right!)
    ctx.beginPath();
    ctx.arc(PITCH.left + pb.spotDist, CY, pb.arcR, -arcAng, arcAng);
    ctx.stroke();
    // Right penalty arc (OUTSIDE the penalty box, facing left!)
    ctx.beginPath();
    ctx.arc(PITCH.right - pb.spotDist, CY, pb.arcR, Math.PI - arcAng, Math.PI + arcAng);
    ctx.stroke();
    // Corner arcs
    for (const c of corners) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, c.start, c.end);
      ctx.stroke();
    }
  };
  strokeLines(7.5, "rgba(2,28,10,0.3)");
  strokeLines(3.2, "rgba(248,250,252,0.95)");

  // Light speckle pass seats the paint into the turf
  drawBlendSpeckles(ctx, economy);

  // Spots
  ctx.fillStyle = "rgba(248,250,252,0.96)";
  for (const s of pitchSpots()) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Edge vignette for depth (baked; faint so the pitch corners stay bright)
  const vig = ctx.createRadialGradient(CX, CY, 560, CX, CY, 1060);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, `rgba(0,0,0,${g.weather === "day" ? 0.2 : 0.3})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // ---- subtle dugouts (top walkway, flanking halfway) ----
  const drawDugout = (x: number, color: string) => {
    rr(ctx, x, PITCH.top - 36, 118, 13, 4);
    ctx.fillStyle = "rgba(15,23,42,0.88)";
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.75);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i === 0 ? "#e2e8f0" : color;
      ctx.beginPath();
      ctx.arc(x + 15 + i * 17, PITCH.top - 29.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  drawDugout(CX - 170, g.kits[0].primary);
  drawDugout(CX + 52, g.kits[1].primary);

  bgCache = { key, cv };
  return cv;
}

// ----------------------------- animated crowd -----------------------------

// ----------------------------- scrolling LED ad boards -----------------------------

function drawLedBoards(ctx: CanvasRenderingContext2D, g: Game) {
  const isGoal = g.phase === "goal" && g.goalTeam != null;
  const goalKit = isGoal ? g.kits[g.goalTeam!] : null;
  const goalName = isGoal ? g.teams[g.goalTeam!].name.toUpperCase() : "";

  const segments = isGoal
    ? [
        { bg: goalKit!.primary, fg: contrastText(goalKit!.primary), text: `GOAL!  ${goalName}` },
        { bg: "#facc15", fg: "#0f172a", text: "GOAL! GOAL! GOAL!" },
        { bg: "#0f172a", fg: "#fde047", text: `${goalName} SCORES` },
      ]
    : [
        { bg: "#0f172a", fg: "#4ade80", text: "GOAL RUSH 26" },
        { bg: g.kits[0].primary, fg: contrastText(g.kits[0].primary), text: g.teams[0].name.toUpperCase() },
        { bg: "#0284c7", fg: "#ffffff", text: "CHAMPIONSHIP LIVE" },
        { bg: g.kits[1].primary, fg: contrastText(g.kits[1].primary), text: g.teams[1].name.toUpperCase() },
        { bg: "#111827", fg: "#facc15", text: "ARENA SPORTS HD" },
        { bg: "#15803d", fg: "#ffffff", text: "FAIR PLAY" },
      ];

  const drawRun = (x: number, y: number, len: number, thick: number, horiz: boolean, speed: number) => {
    ctx.save();
    rr(ctx, x, y, horiz ? len : thick, horiz ? thick : len, 3);
    ctx.fillStyle = "#020617";
    ctx.fill();
    ctx.clip();

    const segW = 196;
    const total = segW * segments.length;
    const offset = ((g.time * speed) % total + total) % total;

    ctx.font = '800 10.5px Outfit, system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let rep = -1; rep <= Math.ceil(len / total) + 1; rep++) {
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        const pos = rep * total + i * segW - offset;
        if (pos + segW < 0 || pos > len) continue;
        ctx.fillStyle = s.bg;
        if (horiz) {
          ctx.fillRect(x + pos + 1, y + 1, segW - 2, thick - 2);
          ctx.fillStyle = s.fg;
          ctx.fillText(s.text, x + pos + segW / 2, y + thick / 2 + 0.5);
        } else {
          ctx.fillRect(x + 1, y + pos + 1, thick - 2, segW - 2);
          ctx.save();
          ctx.translate(x + thick / 2, y + pos + segW / 2);
          ctx.rotate(-Math.PI / 2);
          ctx.fillStyle = s.fg;
          ctx.fillText(s.text, 0, 0.5);
          ctx.restore();
        }
      }
    }
    // Subtle LED scanline sheen
    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, (horiz ? len : thick) - 1, (horiz ? thick : len) - 1);
    ctx.restore();
  };

  const spd = isGoal ? 130 : 32;
  // Top & bottom full-length LED boards (clear of dugouts & pitch)
  drawRun(PITCH.left - 10, PITCH.top - 22, PITCH_W + 20, 14, true, spd);
  drawRun(PITCH.left - 10, PITCH.bottom + 8, PITCH_W + 20, 14, true, -spd);

  // Left & right end-line LED boards — cleanly SPLIT around the goal mouths!
  const topSegLen = CY - GOAL.half - 20 - PITCH.top;
  const botSegY = CY + GOAL.half + 20;
  const botSegLen = PITCH.bottom - botSegY;
  drawRun(PITCH.left - 24, PITCH.top, topSegLen, 14, false, spd * 0.8);
  drawRun(PITCH.left - 24, botSegY, botSegLen, 14, false, spd * 0.8);
  drawRun(PITCH.right + 10, PITCH.top, topSegLen, 14, false, -spd * 0.8);
  drawRun(PITCH.right + 10, botSegY, botSegLen, 14, false, -spd * 0.8);
}

// ----------------------------- corner flags -----------------------------

function drawCornerFlags(ctx: CanvasRenderingContext2D, g: Game) {
  const corners = [
    [PITCH.left, PITCH.top],
    [PITCH.right, PITCH.top],
    [PITCH.left, PITCH.bottom],
    [PITCH.right, PITCH.bottom],
  ];
  for (const [cx, cy] of corners) {
    const wave = Math.sin(g.time * 5.5 + cx * 0.02) * 3.5;
    // shadow
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + 8, cy + 5);
    ctx.stroke();
    // pole
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy - 22);
    ctx.stroke();
    // fluttering pennant
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.quadraticCurveTo(cx + 8, cy - 20 + wave * 0.5, cx + 14, cy - 17 + wave);
    ctx.lineTo(cx, cy - 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx + 7, cy - 19.5 + wave * 0.4);
    ctx.lineTo(cx, cy - 17);
    ctx.closePath();
    ctx.fill();
  }
}

// ----------------------------- goals: frame + spring net -----------------------------
// Geometry lives in goalnet.ts (shared rig, ripple field). Everything here is
// drawn from cached rest paths, or from preallocated buffers while the net moves.

interface GoalLook {
  weather: Weather;
  economy: boolean;
  /** 0..1 celebration emphasis for this goal (0 when not scoring) */
  flash: number;
}

/** Rest-state Path2D pairs, one per rig (geometry never changes at rest). */
const restNetPaths = new WeakMap<NetRig, { mesh: Path2D; fill: Path2D }>();

/** Build the diamond-mesh stroke path and panel fill path from node positions. */
function buildNetPaths(rig: NetRig, live: boolean): { mesh: Path2D; fill: Path2D } {
  const mesh = new Path2D();
  const fill = new Path2D();
  for (const p of rig.panels) {
    const P = live ? p.work : p.base;
    const stride = p.nu + 1;
    const at = (i: number, j: number) => (j * stride + i) * 3;
    // Two diagonals per cell form the diamond netting
    for (let j = 0; j < p.nv; j++) {
      for (let i = 0; i < p.nu; i++) {
        const a = at(i, j);
        const b = at(i + 1, j);
        const c = at(i + 1, j + 1);
        const d = at(i, j + 1);
        mesh.moveTo(P[a], P[a + 1] - P[a + 2]);
        mesh.lineTo(P[c], P[c + 1] - P[c + 2]);
        mesh.moveTo(P[b], P[b + 1] - P[b + 2]);
        mesh.lineTo(P[d], P[d + 1] - P[d + 2]);
      }
    }
    // Panel outline (corners in order), used for the translucent fill
    const c0 = at(0, 0);
    const c1 = at(p.nu, 0);
    const c2 = at(p.nu, p.nv);
    const c3 = at(0, p.nv);
    fill.moveTo(P[c0], P[c0 + 1] - P[c0 + 2]);
    fill.lineTo(P[c1], P[c1 + 1] - P[c1 + 2]);
    fill.lineTo(P[c2], P[c2 + 1] - P[c2 + 2]);
    fill.lineTo(P[c3], P[c3 + 1] - P[c3 + 2]);
    fill.closePath();
  }
  return { mesh, fill };
}

function drawGoalBack(
  ctx: CanvasRenderingContext2D,
  dir: 1 | -1,
  lineX: number,
  amp: number,
  impactY: number,
  look: GoalLook,
) {
  const rig = netRig(dir, look.economy);
  const L = NET_LOOK[look.weather];
  const { backX, y1, y2, height: H } = rig;

  // Ground shadow of the net, darkest at the goal line
  const sg = ctx.createLinearGradient(lineX, 0, backX, 0);
  sg.addColorStop(0, `rgba(${L.shadowRgb},${L.shadowA})`);
  sg.addColorStop(1, `rgba(${L.shadowRgb},0)`);
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(lineX, y1);
  ctx.lineTo(backX, y1 + 4);
  ctx.lineTo(backX, y2 + 4);
  ctx.lineTo(lineX, y2);
  ctx.closePath();
  ctx.fill();

  // Rear frame: sits behind the netting, so the mesh overlays it
  ctx.strokeStyle = "rgba(203,213,225,0.8)";
  ctx.lineWidth = look.economy ? 2 : 2.5;
  ctx.beginPath();
  ctx.moveTo(backX, y1);
  ctx.lineTo(backX, y1 - H);
  ctx.lineTo(backX, y2 - H);
  ctx.lineTo(backX, y2);
  ctx.moveTo(lineX, y1 - H);
  ctx.lineTo(backX, y1 - H);
  ctx.moveTo(lineX, y2 - H);
  ctx.lineTo(backX, y2 - H);
  ctx.moveTo(lineX, y1);
  ctx.lineTo(backX, y1);
  ctx.moveTo(lineX, y2);
  ctx.lineTo(backX, y2);
  ctx.stroke();

  // Netting: rest geometry is cached; while the net moves, rebuild into
  // the rig's preallocated buffers and draw the live paths.
  let paths = restNetPaths.get(rig);
  if (!paths) {
    paths = buildNetPaths(rig, false);
    restNetPaths.set(rig, paths);
  }
  if (rippleActive(amp)) {
    applyNetRipple(rig, amp, impactY);
    paths = buildNetPaths(rig, true);
  }

  ctx.fillStyle = `rgba(${L.netRgb},${L.panelA})`;
  ctx.fill(paths.fill);
  ctx.strokeStyle = `rgba(${L.netRgb},${L.netA})`;
  ctx.lineWidth = look.economy ? 0.8 : 0.9;
  ctx.lineCap = "round";
  ctx.stroke(paths.mesh);
}

function drawGoalFront(
  ctx: CanvasRenderingContext2D,
  dir: 1 | -1,
  lineX: number,
  look: GoalLook,
) {
  const L = NET_LOOK[look.weather];
  const y1 = CY - GOAL.half;
  const y2 = CY + GOAL.half;
  const H = GOAL.height;
  const fa = Math.min(1, L.frameA + look.flash * 0.25);

  // Posts: ground contact shadow, dark edge, then a shaded white shaft
  for (const py of [y1, y2]) {
    ctx.strokeStyle = "rgba(15,23,42,0.32)";
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(lineX + dir * 1.5, py - H);
    ctx.lineTo(lineX + dir * 1.5, py);
    ctx.stroke();

    const pg = ctx.createLinearGradient(lineX - 3, 0, lineX + 3, 0);
    pg.addColorStop(0, `rgba(${L.frameRgb},${fa})`);
    pg.addColorStop(0.45, "rgba(241,245,249,0.97)");
    pg.addColorStop(1, "rgba(148,163,184,0.97)");
    ctx.strokeStyle = pg;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(lineX, py - H);
    ctx.lineTo(lineX, py);
    ctx.stroke();

    // Ground contact (where the post meets the pitch)
    ctx.fillStyle = "rgba(15,23,42,0.45)";
    ctx.beginPath();
    ctx.ellipse(lineX, py + 1, 4, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crossbar: same thickness and shading as the posts
  ctx.strokeStyle = "rgba(15,23,42,0.32)";
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(lineX + dir * 1.5, y1 - H);
  ctx.lineTo(lineX + dir * 1.5, y2 - H);
  ctx.stroke();
  const bg = ctx.createLinearGradient(lineX - 3, 0, lineX + 3, 0);
  bg.addColorStop(0, `rgba(${L.frameRgb},${fa})`);
  bg.addColorStop(0.45, "rgba(241,245,249,0.97)");
  bg.addColorStop(1, "rgba(148,163,184,0.97)");
  ctx.strokeStyle = bg;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(lineX, y1 - H);
  ctx.lineTo(lineX, y2 - H);
  ctx.stroke();

  // Wet-surface sheen and celebration emphasis (both cheap line passes)
  const sheen = L.wet * 0.75 + look.flash * 0.35;
  if (sheen > 0.01) {
    ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.9, sheen)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lineX - dir * 1.2, y1 - H + 1);
    ctx.lineTo(lineX - dir * 1.2, y2 - H - 1);
    ctx.moveTo(lineX - dir * 1.2, y1 - 2);
    ctx.lineTo(lineX - dir * 1.2, y1 - H + 2);
    ctx.stroke();
  }
}

// ----------------------------- turf marks -----------------------------

function drawTurfMarks(ctx: CanvasRenderingContext2D, g: Game) {
  ctx.save();
  ctx.lineCap = "round";
  for (const m of g.turfMarks) {
    const a = clamp(m.life / m.maxLife, 0, 1);
    ctx.strokeStyle = `rgba(34, 48, 20, ${a * 0.34})`;
    ctx.lineWidth = m.width;
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
  }
  ctx.restore();
}

// ----------------------------- kit pattern helper -----------------------------

function fillJerseyPattern(
  ctx: CanvasRenderingContext2D,
  kit: ActiveKit,
  isGk: boolean,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const base = isGk ? kit.gkColor : kit.primary;
  const trim = isGk ? "#0f172a" : kit.secondary;
  const bg = ctx.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, shade(base, 28));
  bg.addColorStop(0.55, base);
  bg.addColorStop(1, shade(base, -26));
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  if (isGk || kit.pattern === "solid") return;

  ctx.fillStyle = rgba(trim, 0.72);
  if (kit.pattern === "stripes") {
    const sw = w / 5;
    ctx.fillRect(x + sw, y, sw * 0.85, h);
    ctx.fillRect(x + sw * 3.15, y, sw * 0.85, h);
  } else if (kit.pattern === "hoops") {
    ctx.fillRect(x, y + h * 0.32, w, h * 0.18);
    ctx.fillRect(x, y + h * 0.68, w, h * 0.18);
  } else if (kit.pattern === "sash") {
    ctx.beginPath();
    ctx.moveTo(x + w * 0.15, y);
    ctx.lineTo(x + w * 0.52, y);
    ctx.lineTo(x + w * 0.95, y + h);
    ctx.lineTo(x + w * 0.58, y + h);
    ctx.closePath();
    ctx.fill();
  } else if (kit.pattern === "chevron") {
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.25);
    ctx.lineTo(x + w / 2, y + h * 0.62);
    ctx.lineTo(x + w, y + h * 0.25);
    ctx.lineTo(x + w, y + h * 0.48);
    ctx.lineTo(x + w / 2, y + h * 0.85);
    ctx.lineTo(x, y + h * 0.48);
    ctx.closePath();
    ctx.fill();
  }
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  skin: string,
  hair: string,
  style: Player["hairStyle"],
  accent: string,
) {
  // Back hair for afro / bun
  if (style === "afro") {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(hx - fx * 1.2, hy - 2.2, 8.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === "bun") {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(hx - fx * 5.2, hy - 4.2, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Face
  const fg = ctx.createRadialGradient(hx - 2, hy - 2, 1, hx, hy, 7);
  fg.addColorStop(0, shade(skin, 18));
  fg.addColorStop(1, shade(skin, -10));
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.arc(hx, hy, 6.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Top hair cap
  ctx.fillStyle = hair;
  ctx.beginPath();
  if (style === "swept") {
    ctx.ellipse(hx - fx * 0.6, hy - 3.6, 6.8, 4.4, fx * 0.18, Math.PI * 0.9, Math.PI * 2.15);
  } else if (style === "fade") {
    ctx.ellipse(hx, hy - 4.1, 5.4, 3.4, 0, Math.PI, Math.PI * 2);
  } else if (style !== "afro") {
    ctx.arc(hx - fx * 0.7, hy - 1.4, 6.5, Math.PI * 0.98, Math.PI * 2.02);
  }
  ctx.fill();

  // Headband
  if (style === "band") {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(hx, hy - 0.6, 6.2, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }

  // Eyes (only when not facing straight away)
  if (fy > -0.75) {
    const ex = hx + fx * 2.8;
    const ey = hy + 0.6 + fy * 1.2;
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.arc(ex - 1.8, ey, 0.95, 0, Math.PI * 2);
    ctx.arc(ex + 1.8, ey, 0.95, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ----------------------------- player limbs -----------------------------

/** Pose solver scratch (reused every frame; never reallocated). */
const poseBuf = new Float32Array(POSE_LEN);
const poseInput: PoseInput = {
  anim: 0,
  moveBlend: 0,
  sprinting: false,
  fx: 0,
  fy: 0,
  kickAnim: 0,
  jumpZ: 0,
  celebrating: false,
  time: 0,
  isGk: false,
};

/** Filled tapered limb from (x1,y1) to (x2,y2), widths w1 -> w2. */
function taperedLimb(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w1: number,
  w2: number,
  color: string,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = (-dy / len) * 0.5;
  const ny = (dx / len) * 0.5;
  const h1 = w1 * 0.5;
  const h2 = w2 * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1 + nx * h1, y1 + ny * h1);
  ctx.lineTo(x2 + nx * h2, y2 + ny * h2);
  ctx.lineTo(x2 - nx * h2, y2 - ny * h2);
  ctx.lineTo(x1 - nx * h1, y1 - ny * h1);
  ctx.closePath();
  ctx.fill();
  // Round the joints so limbs read as soft muscle, not sticks
  ctx.beginPath();
  ctx.arc(x1, y1, h1, 0, Math.PI * 2);
  ctx.arc(x2, y2, h2, 0, Math.PI * 2);
  ctx.fill();
}

// ----------------------------- players -----------------------------

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  g: Game,
  p: Player,
  ctrlSlot: 0 | 1 | null,
  isPassTarget: boolean,
  isNextSwitch: boolean,
) {
  if (p.sentOff) return;
  const kit = g.kits[p.team];
  const wp = WEATHER_PRESETS[g.weather];
  const isGk = p.role === "gk";
  const shorts = isGk ? shade(kit.gkColor, -65) : kit.primaryDark;
  const t = g.time;

  // Ground shadow: soft penumbra in weather colour + dark contact core
  const jScale = clamp(1 - p.jumpZ / 160, 0.55, 1);
  ctx.fillStyle = wp.shadowColor;
  ctx.beginPath();
  ctx.ellipse(
    p.x + wp.shadowDx + p.jumpZ * 0.14,
    p.y + wp.shadowDy + 5,
    p.radius * 1.12 * jScale,
    p.radius * 0.52 * jScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.26)";
  ctx.beginPath();
  ctx.ellipse(p.x + p.jumpZ * 0.05, p.y + 7, p.radius * 0.62 * jScale, p.radius * 0.24 * jScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pass-target subtle dashed ring on the turf
  if (isPassTarget) {
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.9)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -t * 28;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 6, p.radius + 7, (p.radius + 7) * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Controlled player ground ring (P1 = gold, P2 = cyan)
  if (ctrlSlot !== null) {
    const ringCol = ctrlSlot === 0 ? "#fde047" : "#22d3ee";
    const pulse = 1 + Math.sin(t * 7) * 0.06;
    ctx.save();
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 3;
    ctx.shadowColor = ringCol;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 6, (p.radius + 6) * pulse, (p.radius + 6) * 0.52 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Facing chevron on the ring
    const ca = Math.atan2(p.fy * 0.52, p.fx);
    const rx = p.x + Math.cos(ca) * (p.radius + 10);
    const ry = p.y + 6 + Math.sin(ca) * (p.radius + 10) * 0.52;
    ctx.fillStyle = ringCol;
    ctx.beginPath();
    ctx.arc(rx, ry, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Skill move aura
  if (p.skillT > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(103, 232, 249, ${clamp(p.skillT / 0.28, 0, 1) * 0.85})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 4, p.radius + 11, (p.radius + 11) * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ---- Goalkeeper dive pose ----
  if (p.diveT > 0) {
    const ang = Math.atan2(p.diveDy, p.diveDx);
    ctx.save();
    ctx.translate(p.x, p.y - 4);
    ctx.rotate(ang);
    ctx.lineCap = "round";
    // Legs + boots
    ctx.strokeStyle = shorts;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-8, 4);
    ctx.lineTo(-22, 9);
    ctx.moveTo(-8, -3);
    ctx.lineTo(-22, 2);
    ctx.stroke();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-21, 9);
    ctx.lineTo(-27, 10);
    ctx.moveTo(-21, 2);
    ctx.lineTo(-27, 3);
    ctx.stroke();
    // Torso
    rr(ctx, -13, -10, 28, 20, 8);
    ctx.fillStyle = kit.gkColor;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Outstretched arms + gloves
    ctx.strokeStyle = p.skin;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(8, -7);
    ctx.lineTo(22, -10);
    ctx.moveTo(8, 7);
    ctx.lineTo(22, 10);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1.2;
    for (const gy of [-10, 10]) {
      ctx.beginPath();
      ctx.arc(23.5, gy, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    drawHead(ctx, 13, 0, 1, 0, p.skin, p.hair, p.hairStyle, kit.secondary);
    ctx.restore();
    return;
  }

  // ---- Slide tackle pose ----
  if (p.slideT > 0) {
    const ang = Math.atan2(p.slideDy, p.slideDx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.lineCap = "round";
    // Trailing tucked leg
    ctx.strokeStyle = shorts;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-5, 4);
    ctx.lineTo(-17, 10);
    ctx.stroke();
    // Torso leaning back
    ctx.save();
    rr(ctx, -16, -9, 24, 18, 7);
    ctx.clip();
    fillJerseyPattern(ctx, kit, isGk, -16, -9, 24, 18);
    ctx.restore();
    rr(ctx, -16, -9, 24, 18, 7);
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Extended tackling leg + sock + boot
    ctx.strokeStyle = shorts;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(5, 1);
    ctx.lineTo(15, 1);
    ctx.stroke();
    ctx.strokeStyle = kit.secondary;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(14, 1);
    ctx.lineTo(22, 1);
    ctx.stroke();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(21, 1);
    ctx.lineTo(27, -1);
    ctx.stroke();
    drawHead(ctx, -11, -3, 1, 0, p.skin, p.hair, p.hairStyle, kit.secondary);
    ctx.restore();
    return;
  }

  // ---- Articulated athlete (solved pose: IK legs/arms, see playerpose.ts) ----
  const poseIn = poseInput;
  poseIn.anim = p.anim;
  poseIn.moveBlend = p.moveBlend;
  poseIn.sprinting = p.sprinting;
  poseIn.fx = p.fx;
  poseIn.fy = p.fy;
  poseIn.kickAnim = p.kickAnim;
  poseIn.jumpZ = p.jumpZ;
  poseIn.celebrating = p.celebrateT > 0;
  poseIn.time = t;
  poseIn.isGk = isGk;
  const meta = solvePlayerPose(poseIn, poseBuf);
  const P = poseBuf;
  const lean = meta.lean;
  const bob = meta.bob;
  const bx = p.x;
  const by = p.y - bob - p.jumpZ;
  const wobble = p.stunT > 0 ? Math.sin(t * 28) * 3.5 : 0;
  const sock = isGk ? "#1e293b" : kit.secondary === "#111827" ? "#1f2937" : kit.secondary;
  const armCol = isGk ? kit.gkColor : kit.primary;

  ctx.save();
  ctx.translate(bx + wobble, by);
  if (p.skillT > 0) {
    ctx.rotate(Math.sin(p.skillT * 28) * 0.28);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Legs: shorts -> skin -> socks -> boots
  for (let s = 0; s < 2; s++) {
    const o = s * 6;
    const hx = P[o];
    const hy = P[o + 1];
    const kx = P[o + 2];
    const ky = P[o + 3];
    const ax = P[o + 4];
    const ay = P[o + 5];
    // Thigh: shorts over the top half, skin down to the knee
    const mx = lerp(hx, kx, 0.58);
    const my = lerp(hy, ky, 0.58);
    taperedLimb(ctx, hx, hy, mx, my, 5.6, 5.0, shorts);
    taperedLimb(ctx, mx, my, kx, ky, 5.0, 3.9, p.skin);
    // Sock: knee to ankle, with a trim band at the top
    taperedLimb(ctx, kx, ky, ax, ay, 4.2, 3.3, sock);
    taperedLimb(ctx, kx, ky, lerp(kx, ax, 0.22), lerp(ky, ay, 0.22), 4.4, 4.2, kit.secondary);
    // Boot: toe points in the facing direction
    const toeX = ax + p.fx * 4.4;
    const toeY = ay + 0.9 + p.fy * 0.6;
    taperedLimb(ctx, ax, ay - 1, toeX, toeY, 3.9, 3.2, "#0f172a");
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.ellipse(toeX, toeY + 0.9, 3.2, 1.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shorts (with a hem trim) sit on the hips
  rr(ctx, -9.5 + lean * 0.3, -3, 19, 9, 3.2);
  ctx.fillStyle = shorts;
  ctx.fill();
  ctx.strokeStyle = isGk ? "rgba(0,0,0,0.3)" : kit.secondary;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-9 + lean * 0.3, 5.2);
  ctx.lineTo(9.4 + lean * 0.3, 5.2);
  ctx.stroke();

  // Arms: short sleeve (kit colour), skin forearm, hand / glove
  for (let s = 0; s < 2; s++) {
    const o = 12 + s * 6;
    const shx = P[o];
    const shy = P[o + 1];
    const elx = P[o + 2];
    const ely = P[o + 3];
    const hx = P[o + 4];
    const hy = P[o + 5];
    const sleeveX = lerp(shx, elx, 0.5);
    const sleeveY = lerp(shy, ely, 0.5);
    taperedLimb(ctx, shx + lean * 0.7, shy, sleeveX + lean * 0.7, sleeveY, 6.0, 5.2, armCol);
    taperedLimb(ctx, sleeveX + lean * 0.7, sleeveY, elx, ely, 5.2, 4.6, armCol);
    taperedLimb(ctx, elx, ely, hx, hy, 4.4, 3.2, p.skin);
    if (isGk) {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = p.skin;
      ctx.beginPath();
      ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sculpted jersey torso (kit pattern, slight chest rise when idle)
  const breatheK = 1 + meta.breathe * 0.012;
  const tx = -10.5 + lean * 0.65;
  const ty = -18;
  const tw = 21;
  const th = 17 * breatheK;
  // Neck
  ctx.fillStyle = p.skin;
  rr(ctx, lean * 0.65 - 2.6, -20.5, 5.2, 4.6, 1.8);
  ctx.fill();
  ctx.save();
  rr(ctx, tx, ty, tw, th, 6);
  ctx.clip();
  fillJerseyPattern(ctx, kit, isGk, tx, ty, tw, th);
  // Chest highlight (upper left) and hem shade
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(tx + 2, ty + 1.5, 3.2, th * 0.7);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(tx, ty + th - 3.5, tw, 3.5);
  ctx.restore();
  rr(ctx, tx, ty, tw, th, 6);
  ctx.strokeStyle = "rgba(0,0,0,0.38)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Collar (crew neck)
  ctx.strokeStyle = isGk ? "#0f172a" : kit.secondary;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(lean * 0.65, ty + 1, 3.8, 0.15, Math.PI - 0.15);
  ctx.stroke();

  // Crisp visible jersey number on torso (never covered by head!)
  const numColor = isGk
    ? "#0f172a"
    : kit.pattern === "stripes" || kit.pattern === "sash"
      ? "#ffffff"
      : kit.secondary;
  ctx.font = "900 9.5px Outfit, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.lineWidth = 2.4;
  ctx.strokeText(String(p.num), lean * 0.65, ty + th * 0.58);
  ctx.fillStyle = numColor;
  ctx.fillText(String(p.num), lean * 0.65, ty + th * 0.58);

  // Head above shoulders
  drawHead(ctx, lean * 0.9 + p.fx * 1.2, -24.5, p.fx, p.fy, p.skin, p.hair, p.hairStyle, kit.secondary);

  ctx.restore();

  // ---- Overhead indicators ----
  if (isNextSwitch && ctrlSlot === null) {
    const ny = by - 36;
    ctx.fillStyle = "rgba(226,232,240,0.55)";
    ctx.beginPath();
    ctx.moveTo(bx, ny + 4);
    ctx.lineTo(bx - 4, ny - 2);
    ctx.lineTo(bx + 4, ny - 2);
    ctx.closePath();
    ctx.fill();
  }

  if (ctrlSlot !== null) {
    const col = ctrlSlot === 0 ? "#fde047" : "#22d3ee";
    const strokeCol = ctrlSlot === 0 ? "#854d0e" : "#155e75";
    const ay = by - 37 - Math.abs(Math.sin(t * 5.5)) * 3;
    // Downward-pointing broadcast triangle
    ctx.fillStyle = col;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, ay + 5);
    ctx.lineTo(bx - 6, ay - 4);
    ctx.lineTo(bx + 6, ay - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Compact stamina bar
    const bw = 34;
    const sbx = bx - bw / 2;
    const sby = by - 49;
    rr(ctx, sbx - 1, sby - 1, bw + 2, 5.5, 2.5);
    ctx.fillStyle = "rgba(2,6,23,0.72)";
    ctx.fill();
    rr(ctx, sbx, sby, bw * clamp(p.stamina, 0, 1), 3.5, 1.8);
    ctx.fillStyle = p.stamina > 0.35 ? "#4ade80" : p.stamina > 0.16 ? "#facc15" : "#f87171";
    ctx.fill();

    // Power meter with PERFECT sweet spot zone!
    const ctrl = g.ctrl[ctrlSlot];
    if (ctrl.charging) {
      const cw = 54;
      const cx = bx - cw / 2;
      const cy = sby - 12;
      rr(ctx, cx - 1.5, cy - 1.5, cw + 3, 9, 4.5);
      ctx.fillStyle = "rgba(2,6,23,0.85)";
      ctx.fill();
      // Sweet spot band (0.72..0.88)
      ctx.fillStyle = "rgba(74, 222, 128, 0.38)";
      ctx.fillRect(cx + cw * 0.72, cy, cw * 0.16, 6);
      // Fill bar
      const cg = ctx.createLinearGradient(cx, 0, cx + cw, 0);
      cg.addColorStop(0, "#38bdf8");
      cg.addColorStop(0.55, "#facc15");
      cg.addColorStop(0.76, "#4ade80");
      cg.addColorStop(0.92, "#fb923c");
      cg.addColorStop(1, "#ef4444");
      rr(ctx, cx, cy, cw * clamp(ctrl.charge, 0, 1), 6, 3);
      ctx.fillStyle = cg;
      ctx.fill();
      // Crisp ticks around sweet spot
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(cx + cw * 0.72, cy - 1, 1.2, 8);
      ctx.fillRect(cx + cw * 0.88, cy - 1, 1.2, 8);
    }
  }

  // Tiny yellow-card badge next to booked players
  if (p.yellowCards > 0 && !p.sentOff) {
    ctx.fillStyle = "#facc15";
    ctx.strokeStyle = "#713f12";
    ctx.lineWidth = 0.8;
    ctx.fillRect(bx + 10, by - 28, 4.5, 6);
    ctx.strokeRect(bx + 10, by - 28, 4.5, 6);
  }
}

function drawReferee(ctx: CanvasRenderingContext2D, g: Game) {
  const r = g.referee;
  const wp = WEATHER_PRESETS[g.weather];
  const stride = Math.sin(r.anim * 2) * r.moveBlend;
  const bob = Math.abs(stride) * 1.8;

  ctx.fillStyle = wp.shadowColor;
  ctx.beginPath();
  ctx.ellipse(r.x + wp.shadowDx, r.y + wp.shadowDy, 12, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const bx = r.x;
  const by = r.y - bob;
  // Legs
  ctx.lineCap = "round";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(bx - 3.5, by);
  ctx.lineTo(bx - 3.5 + stride * 4.5, by + 10);
  ctx.moveTo(bx + 3.5, by);
  ctx.lineTo(bx + 3.5 - stride * 4.5, by + 10);
  ctx.stroke();
  // Shorts
  rr(ctx, bx - 7.5, by - 3, 15, 7, 2.5);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  // Neon-lime ref jersey
  rr(ctx, bx - 8.5, by - 16, 17, 14, 5);
  ctx.fillStyle = "#a3e635";
  ctx.fill();
  ctx.strokeStyle = "#1a2e05";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Black stripes on shoulders
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(bx - 2, by - 15, 4, 4);
  drawHead(ctx, bx, by - 21.5, r.fx, r.fy, "#eeb98c", "#1c1c1c", "crop", "#0f172a");

  // Raised card!
  if (r.cardT > 0 && r.cardColor) {
    ctx.strokeStyle = "#eeb98c";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(bx + 7, by - 13);
    ctx.lineTo(bx + 12, by - 27);
    ctx.stroke();
    ctx.fillStyle = r.cardColor === "red" ? "#ef4444" : "#facc15";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.2;
    rr(ctx, bx + 9, by - 37, 8, 11, 1.5);
    ctx.fill();
    ctx.stroke();
  }
}

// ----------------------------- ball -----------------------------

function drawBall(
  ctx: CanvasRenderingContext2D,
  g: Game,
  override?: { x: number; y: number; z: number; rot: number; vx: number; vy: number; perfectShot: boolean },
) {
  const b = override ?? g.ball;
  const wp = WEATHER_PRESETS[g.weather];

  // Ribbon trail on fast shots (live mode)
  if (!override && g.ball.trail.length > 1) {
    const tr = g.ball.trail;
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1];
      const c = tr[i];
      const alpha = clamp(c.life, 0, 1) * 0.48;
      ctx.strokeStyle = c.perfect ? `rgba(250, 204, 21, ${alpha * 1.35})` : `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = (BALL_R * 1.5) * clamp(c.life, 0.15, 1);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - a.z);
      ctx.lineTo(c.x, c.y - c.z);
      ctx.stroke();
    }
  }

  // Ground shadow (offsets & softens as ball climbs)
  const shScale = clamp(1 - b.z / 320, 0.42, 1);
  ctx.fillStyle = `rgba(2,16,8,${0.38 * clamp(1 - b.z / 280, 0.22, 1)})`;
  ctx.beginPath();
  ctx.ellipse(
    b.x + wp.shadowDx * 0.6 + b.z * 0.18,
    b.y + 4 + b.z * 0.06,
    BALL_R * 1.05 * shScale,
    BALL_R * 0.5 * shScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Perspective height scale (ball looks slightly closer when airborne!)
  const r = BALL_R * (1 + clamp(b.z / 260, 0, 0.48));
  const x = b.x;
  const y = b.y - b.z;

  if (b.perfectShot) {
    ctx.save();
    ctx.shadowColor = "#facc15";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "rgba(253,224,71,0.35)";
    ctx.beginPath();
    ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const bg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.38, 1, x, y, r + 1);
  bg.addColorStop(0, "#ffffff");
  bg.addColorStop(0.68, "#eef2f7");
  bg.addColorStop(1, "#94a3b8");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "#475569";
  ctx.stroke();

  // Classic pentagon + seam pattern
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r - 0.5, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(b.rot);
  ctx.fillStyle = "#0f172a";
  pentagon(ctx, 0, 0, r * 0.42);
  ctx.fill();
  ctx.strokeStyle = "rgba(15,23,42,0.45)";
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4);
    ctx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ----------------------------- curved aim guide -----------------------------

function drawAimGuides(ctx: CanvasRenderingContext2D, g: Game) {
  for (const slot of [0, 1] as const) {
    const ctrl = g.ctrl[slot];
    if (!ctrl.charging || !ctrl.aimPreview) continue;
    const p = g.players.find((pl) => pl.id === ctrl.controlledId);
    if (!p) continue;
    const a = ctrl.aimPreview;
    const col = a.perfect ? "#4ade80" : ctrl.charge > 0.92 ? "#ef4444" : "#fde047";

    const sx = g.ball.x;
    const sy = g.ball.y;
    const mx = (sx + a.x) / 2;
    const my = (sy + a.y) / 2 - a.curve * 42;

    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -g.time * 52;
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 3 + ctrl.charge * 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, a.x, a.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Reticle at target corner
    const rad = (a.perfect ? 13 : 10) + Math.sin(g.time * 10) * 2;
    ctx.strokeStyle = col;
    ctx.lineWidth = a.perfect ? 3.5 : 2.6;
    ctx.shadowColor = col;
    ctx.shadowBlur = a.perfect ? 18 : 10;
    ctx.beginPath();
    ctx.arc(a.x, a.y, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(a.x - rad - 5, a.y);
    ctx.lineTo(a.x - rad + 2, a.y);
    ctx.moveTo(a.x + rad - 2, a.y);
    ctx.lineTo(a.x + rad + 5, a.y);
    ctx.moveTo(a.x, a.y - rad - 5);
    ctx.lineTo(a.x, a.y - rad + 2);
    ctx.moveTo(a.x, a.y + rad - 2);
    ctx.lineTo(a.x, a.y + rad + 5);
    ctx.stroke();
    ctx.restore();
  }
}

// ----------------------------- particles -----------------------------

function drawParticles(ctx: CanvasRenderingContext2D, g: Game, front: boolean) {
  for (const p of g.particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    const isFront =
      p.kind === "confetti" ||
      p.kind === "star" ||
      p.kind === "spark" ||
      p.kind === "flash" ||
      p.kind === "callout";
    if (isFront !== front) continue;

    if (p.kind === "dust" || p.kind === "splash") {
      ctx.fillStyle = `rgba(${p.color},${alpha * (p.kind === "splash" ? 0.65 : 0.45)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.5 - alpha * 0.5), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === "grass") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -1, p.size, 2);
      ctx.restore();
    } else if (p.kind === "ring") {
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 4 * alpha + 0.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size + (1 - alpha) * 90, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (p.kind === "spark") {
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = p.size;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (p.kind === "confetti") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, alpha * 1.6);
      ctx.fillStyle = p.color;
      rr(ctx, -p.size / 2, -p.size / 4, p.size, p.size * 0.55, 1.5);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === "star") {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      star(ctx, p.x, p.y, p.size + 2, p.rot);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === "flash") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgba(255,255,255,${0.9 * alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.65 * alpha})`;
      ctx.lineWidth = 1.2;
      const s = p.size * 2.5;
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y);
      ctx.lineTo(p.x + s, p.y);
      ctx.moveTo(p.x, p.y - s);
      ctx.lineTo(p.x, p.y + s);
      ctx.stroke();
      ctx.restore();
    } else if (p.kind === "callout" && p.text) {
      ctx.save();
      ctx.globalAlpha = clamp(alpha * 1.4, 0, 1);
      ctx.font = '900 16px "Bebas Neue", Impact, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(2,6,23,0.85)";
      ctx.lineWidth = 3.5;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }
}

// ----------------------------- floodlights & rain -----------------------------

function drawAtmosphere(ctx: CanvasRenderingContext2D, g: Game, economy: boolean) {
  const wp = WEATHER_PRESETS[g.weather];
  if (wp.floodlights && !economy) {
    // Pre-baked floodlight glow (no per-frame gradient construction)
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(floodGlow(g.weather), 0, 0);
    ctx.restore();
  }

  // Subtle atmospheric color wash
  ctx.fillStyle = wp.tint;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Diagonal animated rain streaks
  if (wp.rain) {
    ctx.save();
    ctx.strokeStyle = "rgba(200, 232, 255, 0.28)";
    ctx.lineWidth = 1.2;
    const t = g.time;
    ctx.beginPath();
    for (let i = 0; i < (economy ? 45 : 150); i++) {
      const rx = ((i * 97.3 + t * 240) % (WORLD_W + 120)) - 60;
      const ry = ((i * 61.7 + t * 920) % (WORLD_H + 80)) - 40;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 7, ry + 22);
    }
    ctx.stroke();
    ctx.restore();
  }
}

// ----------------------------- screen-space minimap -----------------------------

function drawRadar(ctx: CanvasRenderingContext2D, g: Game, vw: number, vh: number) {
  const W = Math.min(184, vw * 0.16);
  const H = W * 0.56;
  const x0 = vw - W - 16;
  const y0 = vh - H - 16;

  ctx.save();
  rr(ctx, x0, y0, W, H, 10);
  ctx.fillStyle = "rgba(3, 12, 10, 0.86)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const pad = 9;
  const mx = (wx: number) => x0 + pad + ((wx - PITCH.left) / PITCH_W) * (W - pad * 2);
  const my = (wy: number) => y0 + pad + ((wy - PITCH.top) / PITCH_H) * (H - pad * 2);

  // Pitch lines
  ctx.strokeStyle = "rgba(255,255,255,0.38)";
  ctx.lineWidth = 1;
  ctx.strokeRect(mx(PITCH.left), my(PITCH.top), W - pad * 2, H - pad * 2);
  ctx.beginPath();
  ctx.moveTo(mx(CX), my(PITCH.top));
  ctx.lineTo(mx(CX), my(PITCH.bottom));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mx(CX), my(CY), 8, 0, Math.PI * 2);
  ctx.stroke();
  // Mini penalty boxes
  const bw = (PENALTY_BOX.w / PITCH_W) * (W - pad * 2);
  const bh = (PENALTY_BOX.h / PITCH_H) * (H - pad * 2);
  ctx.strokeRect(mx(PITCH.left), my(CY) - bh / 2, bw, bh);
  ctx.strokeRect(mx(PITCH.right) - bw, my(CY) - bh / 2, bw, bh);

  for (const p of g.players) {
    if (p.sentOff) continue;
    const kit = g.kits[p.team];
    ctx.fillStyle = p.role === "gk" ? kit.gkColor : kit.primary;
    ctx.beginPath();
    ctx.arc(mx(p.x), my(p.y), 3, 0, Math.PI * 2);
    ctx.fill();
    if (!g.attract && p.id === g.ctrl[0].controlledId && g.humanTeam === 0) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx(p.x), my(p.y), 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (g.twoPlayer && p.id === g.ctrl[1].controlledId) {
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx(p.x), my(p.y), 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const b = g.ball;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(mx(b.x), my(b.y), 2.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// ----------------------------- replay interpolation -----------------------------

function lerpSnap(a: PlayerSnap, b: PlayerSnap, t: number): PlayerSnap {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    fx: lerp(a.fx, b.fx, t),
    fy: lerp(a.fy, b.fy, t),
    anim: lerp(a.anim, b.anim, t),
    slideT: a.slideT,
    slideDx: a.slideDx,
    slideDy: a.slideDy,
    diveT: a.diveT,
    diveDx: a.diveDx,
    diveDy: a.diveDy,
    kickAnim: lerp(a.kickAnim, b.kickAnim, t),
    jumpZ: lerp(a.jumpZ, b.jumpZ, t),
    skillT: a.skillT,
    stunT: a.stunT,
    celebrateT: a.celebrateT,
    moveBlend: lerp(a.moveBlend, b.moveBlend, t),
    sentOff: a.sentOff,
  };
}

// ----------------------------- main render -----------------------------

interface DepthItem {
  y: number;
  p: Player | null;
  slot: 0 | 1 | null;
  passTarget: boolean;
  nextSwitch: boolean;
}
// Reused scratch buffers keep the per-frame draw path allocation-free.
const depthPool: DepthItem[] = [];
const depthOrder: DepthItem[] = [];

export interface RenderOpts {
  radar: boolean;
  economy: boolean;
  /** Calm camera: no screen shake (reduced motion or shake turned off in settings) */
  calm?: boolean;
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  g: Game,
  vw: number,
  vh: number,
  dpr: number,
  opts: RenderOpts,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#030a07";
  ctx.fillRect(0, 0, vw, vh);

  const baseScale = Math.max(vw / WORLD_W, vh / WORLD_H) * (vw / vh < 1.2 ? 0.68 : 1);
  const fitScale = Math.min(vw / WORLD_W, vh / WORLD_H);
  const fitWorld = !g.replay && CAMERA_PRESETS[g.cameraMode].fitWorld;
  const useScale = (fitWorld ? fitScale : Math.max(fitScale, baseScale * 0.92)) * g.camera.zoom;

  // Clamp camera so we never expose void outside WORLD_W x WORLD_H when zoomed
  const halfVisW = vw / (2 * useScale);
  const halfVisH = vh / (2 * useScale);
  const camX = halfVisW * 2 >= WORLD_W ? WORLD_W / 2 : clamp(g.camera.x, halfVisW, WORLD_W - halfVisW);
  const camY = halfVisH * 2 >= WORLD_H ? WORLD_H / 2 : clamp(g.camera.y, halfVisH, WORLD_H - halfVisH);

  ctx.save();
  ctx.translate(vw / 2, vh / 2);
  ctx.scale(useScale, useScale);
  ctx.translate(-camX, -camY);

  if (g.shake > 0.01 && !g.replay && !opts.economy && !opts.calm) {
    // Capped so heavy hits never make the broadcast view judder
    const a = Math.min(g.shake, 1) * 6;
    ctx.translate((Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
  }

  // Baked stadium & pitch
  ctx.drawImage(buildBackground(g, opts.economy), 0, 0);
  drawCrowd(ctx, g, opts.economy);
  drawLedBoards(ctx, g);
  drawTurfMarks(ctx, g);

  // Determine net ripple for either live or replay frame
  let rAmpL = 0;
  let rYL = CY;
  let rAmpR = 0;
  let rYR = CY;
  if (g.replay) {
    const idx = clamp(Math.floor(g.replay.i), 0, g.replay.frames.length - 1);
    const fr = g.replay.frames[idx];
    if (fr.netTeam === 0) {
      rAmpR = fr.netAmp;
      rYR = fr.netY;
    } else if (fr.netTeam === 1) {
      rAmpL = fr.netAmp;
      rYL = fr.netY;
    }
  } else if (g.netRipple) {
    if (g.netRipple.team === 0) {
      rAmpR = g.netRipple.amp;
      rYR = g.netRipple.impactY;
    } else {
      rAmpL = g.netRipple.amp;
      rYL = g.netRipple.impactY;
    }
  }

  // Back of goals (nets)
  const flashOn = !g.replay && g.flashGoal > 0 ? g.flashGoal : 0;
  const lookL: GoalLook = { weather: g.weather, economy: !!opts.economy, flash: g.goalTeam === 1 ? flashOn : 0 };
  const lookR: GoalLook = { weather: g.weather, economy: !!opts.economy, flash: g.goalTeam === 0 ? flashOn : 0 };
  drawGoalBack(ctx, -1, PITCH.left, rAmpL, rYL, lookL);
  drawGoalBack(ctx, 1, PITCH.right, rAmpR, rYR, lookR);

  if (g.replay) {
    const i0 = clamp(Math.floor(g.replay.i), 0, g.replay.frames.length - 1);
    const i1 = clamp(i0 + 1, 0, g.replay.frames.length - 1);
    const frac = clamp(g.replay.i - i0, 0, 1);
    const f0 = g.replay.frames[i0];
    const f1 = g.replay.frames[i1];

    const poses = g.players
      .map((p, idx) => {
        const s0 = f0.players[idx];
        const s1 = f1.players[idx] ?? s0;
        const snap = s0 ? lerpSnap(s0, s1, frac) : null;
        return { pose: snap ? ({ ...p, ...snap } as Player) : p };
      })
      .sort((a, b) => a.pose.y - b.pose.y);

    for (const { pose } of poses) drawPlayer(ctx, g, pose, null, false, false);

    const b0 = f0.ball;
    const b1 = f1.ball;
    drawBall(ctx, g, {
      x: lerp(b0.x, b1.x, frac),
      y: lerp(b0.y, b1.y, frac),
      z: lerp(b0.z, b1.z, frac),
      rot: lerp(b0.rot, b1.rot, frac),
      vx: lerp(b0.vx, b1.vx, frac),
      vy: lerp(b0.vy, b1.vy, frac),
      perfectShot: b0.perfectShot,
    });
  } else {
    drawParticles(ctx, g, false);

    // Depth-sort players + referee together by y, reusing scratch objects.
    let count = 0;
    for (const p of g.players) {
      if (p.sentOff) continue;
      let item = depthPool[count];
      if (!item) {
        item = { y: 0, p: null, slot: null, passTarget: false, nextSwitch: false };
        depthPool[count] = item;
      }
      let slot: 0 | 1 | null = null;
      if (!g.attract && g.humanTeam === 0 && p.team === 0 && p.id === g.ctrl[0].controlledId) slot = 0;
      else if (g.twoPlayer && p.team === 1 && p.id === g.ctrl[1].controlledId) slot = 1;
      item.y = p.y;
      item.p = p;
      item.slot = slot;
      item.passTarget =
        (!g.attract && p.id === g.ctrl[0].passTargetId) ||
        (g.twoPlayer && p.id === g.ctrl[1].passTargetId);
      item.nextSwitch =
        (!g.attract && p.id === g.ctrl[0].nextSwitchId && g.ball.ownerId !== g.ctrl[0].controlledId) ||
        (g.twoPlayer && p.id === g.ctrl[1].nextSwitchId && g.ball.ownerId !== g.ctrl[1].controlledId);
      depthOrder[count++] = item;
    }
    let refItem = depthPool[count];
    if (!refItem) {
      refItem = { y: 0, p: null, slot: null, passTarget: false, nextSwitch: false };
      depthPool[count] = refItem;
    }
    refItem.y = g.referee.y;
    refItem.p = null;
    depthOrder[count++] = refItem;
    depthOrder.length = count;
    depthOrder.sort((a, b) => a.y - b.y);
    for (let i = 0; i < count; i++) {
      const it = depthOrder[i];
      if (it.p) drawPlayer(ctx, g, it.p, it.slot, it.passTarget, it.nextSwitch);
      else drawReferee(ctx, g);
    }

    drawBall(ctx, g);
    drawAimGuides(ctx, g);
    drawParticles(ctx, g, true);
  }

  // Front goal posts & crossbars + corner flags
  drawGoalFront(ctx, -1, PITCH.left, lookL);
  drawGoalFront(ctx, 1, PITCH.right, lookR);
  drawCornerFlags(ctx, g);
  drawAtmosphere(ctx, g, opts.economy);

  // Goal flash burst
  if (g.flashGoal > 0.01 && g.goalTeam != null && !g.replay) {
    const kit = g.kits[g.goalTeam];
    const goalX = g.goalTeam === 0 ? PITCH.right : PITCH.left;
    const fg = ctx.createRadialGradient(goalX, CY, 12, goalX, CY, 480);
    fg.addColorStop(0, rgba(kit.primary, 0.45 * g.flashGoal));
    fg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }

  ctx.restore(); // end world transform

  // Subtle cinematic vignette
  const vg = ctx.createRadialGradient(
    vw / 2,
    vh / 2,
    Math.min(vw, vh) * 0.44,
    vw / 2,
    vh / 2,
    Math.max(vw, vh) * 0.76,
  );
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, g.replay ? "rgba(0,0,0,0.52)" : "rgba(0,0,0,0.34)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, vw, vh);

  // Screen-space minimap
  if (opts.radar && !g.replay && vw >= 700) {
    drawRadar(ctx, g, vw, vh);
  }

  // Broadcast letterbox overlay during instant replays
  if (g.replay) {
    const barH = Math.round(clamp(vh * 0.088, 36, 74));
    ctx.fillStyle = "rgba(2, 6, 14, 0.94)";
    ctx.fillRect(0, 0, vw, barH);
    ctx.fillRect(0, vh - barH, vw, barH);

    // Subtle warm-gold accent trim
    ctx.fillStyle = "rgba(250, 204, 21, 0.55)";
    ctx.fillRect(0, barH - 2, vw, 2);
    ctx.fillRect(0, vh - barH, vw, 2);

    const midY = barH / 2;
    const fs = Math.round(clamp(barH * 0.48, 16, 32));
    const pulse = 0.45 + 0.55 * Math.sin(g.time * 7);

    ctx.fillStyle = g.replay.paused
      ? "rgba(250, 204, 21, 0.95)"
      : `rgba(239, 68, 68, ${pulse})`;
    ctx.beginPath();
    ctx.arc(28, midY, Math.max(5, fs * 0.22), 0, Math.PI * 2);
    ctx.fill();

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `${fs}px "Bebas Neue", Impact, sans-serif`;
    ctx.fillStyle = "#f8fafc";
    ctx.fillText("INSTANT REPLAY", 44, midY + 1);

    // Progress bar in bottom letterbox
    const prog = clamp(g.replay.i / Math.max(1, g.replay.frames.length - 1), 0, 1);
    const pw = Math.min(280, vw * 0.35);
    const px = (vw - pw) / 2;
    const py = vh - barH / 2 - 2;
    rr(ctx, px, py, pw, 4, 2);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fill();
    rr(ctx, px, py, pw * prog, 4, 2);
    ctx.fillStyle = "#facc15";
    ctx.fill();

    ctx.textAlign = "right";
    ctx.font = `${Math.round(fs * 0.72)}px "Bebas Neue", Impact, sans-serif`;
    ctx.fillStyle = g.replay.paused ? "#f8fafc" : "#fde047";
    ctx.fillText(g.replay.paused ? "PAUSED" : `SLOW-MO  ${g.replay.speed.toFixed(1)}×`, vw - 24, midY + 1);
  }
}

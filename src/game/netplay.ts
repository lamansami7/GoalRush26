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
import { clamp, CY, GOAL } from "./config";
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

export type NetMsg =
  | { t: "hello"; name: string }
  | { t: "in"; d: [number, number, 0 | 1, 0 | 1] } // mx, my, sprint, shootHeld
  | { t: "e"; k: EdgeKey }
  | { t: "snap"; s: Snapshot }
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
  rep: { i: number; len: number; team: 0 | 1 } | null;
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
      ? { i: r1(g.replay.i), len: g.replay.frames.length, team: g.replay.goalTeam }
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
    rep,
  };
}

/** Apply a host snapshot to the guest's local Game shell (render-only). */
export function applySnapshot(g: Game, s: Snapshot) {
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

  // Replay: guest shows the frozen live frame inside letterbox
  if (s.rep) {
    const frame: ReplayFrame = {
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
    };
    g.replay = { frames: [frame, frame], i: clamp(s.rep.i, 0, 0.9), speed: 0.4, goalTeam: s.rep.team, paused: false };
  } else {
    g.replay = null;
  }

  g.uiVersion++;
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

/**
 * Apply a held-input message from the guest. The guest is untrusted, so
 * malformed payloads are ignored and axes are clamped to [-1, 1]. Without
 * this, a NaN or huge axis would corrupt the host's authoritative simulation.
 */
export function applyHeldInput(i: InputState, d: unknown) {
  if (!Array.isArray(d) || d.length < 4) return;
  i.mx = sanitizeAxis(d[0]);
  i.my = sanitizeAxis(d[1]);
  i.sprint = d[2] === 1;
  i.shootHeld = d[3] === 1;
}

export function sanitizeAxis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? clamp(v, -1, 1) : 0;
}

export function applyEdge(i: InputState, k: EdgeKey) {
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
  return JSON.parse(json);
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
      let m: NetMsg;
      try {
        m = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data)) as NetMsg;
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

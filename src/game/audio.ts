// ============================================================
// Goal Rush 26 — procedural Web Audio synthesizer.
// Stadium ambience, crowd reactions, football SFX and whistles.
// No audio files: everything is synthesized, so nothing is downloaded
// and there are no licensing concerns.
//
// Bus layout:  sfx ─┐
//              ambience (crowd bed, rain, cheers, groans) ─┤→ master → compressor → out
// ============================================================

import { DEFAULT_AUDIO_LEVELS, type AudioLevels } from "./audioSettings";

type OscType = OscillatorType;

function rms(data: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return data.length ? Math.sqrt(sum / data.length) : 0;
}

const MASTER_NOMINAL = 0.85;
const SMOOTH = 0.06; // seconds: volume changes glide, never jump

export class SoundFX {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;
  private crowdBufs: AudioBuffer[] = [];
  private levels: AudioLevels = { ...DEFAULT_AUDIO_LEVELS };
  private lastPlayed = new Map<string, number>();
  private nextSwellAt = 0;
  private crowdOn = false;
  enabled = true;
  private unlocked = false;

  unlock() {
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? this.levels.master * MASTER_NOMINAL : 0;
        // Soft compressor so layered cheers + shots never clip
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        this.sfxBus = this.ctx.createGain();
        this.sfxBus.gain.value = this.levels.sfx;
        this.sfxBus.connect(this.master);
        this.ambienceBus = this.ctx.createGain();
        this.ambienceBus.gain.value = this.levels.crowd;
        this.ambienceBus.connect(this.master);

        this.noiseBuffer = this.makeNoise(2.5, true);
        this.whiteBuffer = this.makeNoise(1.5, false);
        // Scale both beds to the loudness of the reference noise; two layers at
        // 1/sqrt(2) gain each keep the combined level the same as before.
        const ref = this.noiseBuffer ? rms(this.noiseBuffer.getChannelData(0)) : 0.5;
        this.crowdBufs = [this.makeCrowdBed(6.3, 3, ref), this.makeCrowdBed(4.7, 5, ref)].filter(
          (b): b is AudioBuffer => b != null,
        );
        this.startCrowd();
        this.startRain();
      }
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      this.unlocked = true;
    } catch {
      /* audio unavailable: the game continues silently */
    }
  }

  dispose() {
    if (this.ctx?.state !== "closed") void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.ambienceBus = null;
    this.crowdGain = null;
    this.crowdFilter = null;
    this.rainGain = null;
    this.noiseBuffer = null;
    this.whiteBuffer = null;
    this.crowdBufs = [];
    this.lastPlayed.clear();
    this.unlocked = false;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? this.levels.master * MASTER_NOMINAL : 0, this.ctx.currentTime, 0.03);
    }
  }

  /** Apply volume levels (0..1 each). Changes glide smoothly. */
  setLevels(l: AudioLevels) {
    this.levels = { ...l };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.enabled ? l.master * MASTER_NOMINAL : 0, t, SMOOTH);
    }
    this.sfxBus?.gain.setTargetAtTime(l.sfx, t, SMOOTH);
    this.ambienceBus?.gain.setTargetAtTime(l.crowd, t, SMOOTH);
  }

  /** Returns true if this sound may play now; records the time. Prevents stacking copies. */
  private gate(key: string, minGap: number): boolean {
    if (!this.ctx) return false;
    const t = this.ctx.currentTime;
    const last = this.lastPlayed.get(key);
    if (last !== undefined && t - last < minGap) return false;
    this.lastPlayed.set(key, t);
    return true;
  }

  private makeNoise(seconds: number, warm: boolean): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (warm) {
        last = (last + 0.024 * w) / 1.024;
        data[i] = last * 3.1 + w * 0.22;
      } else {
        data[i] = w;
      }
    }
    return buf;
  }

  /**
   * Crowd bed with a long, non-repeating feel: a warm noise texture whose
   * murmur swells are placed at random but wrap seamlessly at the loop point.
   * Two beds of different lengths are played together so the combined
   * pattern does not repeat audibly.
   */
  private makeCrowdBed(seconds: number, seed: number, targetRms: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    // Deterministic per-seed PRNG so the two beds differ but are reproducible
    let s = seed * 9301 + 49297;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    // Murmur humps: wrapped Gaussians placed around the loop
    const humps: { c: number; w: number; a: number }[] = [];
    for (let k = 0; k < 7; k++) {
      humps.push({ c: rnd() * len, w: sr * (0.5 + rnd() * 0.9), a: 0.35 + rnd() * 0.45 });
    }
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd() * 2 - 1;
      last = (last + 0.024 * w) / 1.024;
      const noise = last * 3.1 + w * 0.22;
      const phase = i / len;
      let mod = 0.8 + 0.12 * Math.sin(2 * Math.PI * 2 * phase + seed) + 0.08 * Math.sin(2 * Math.PI * 3 * phase + seed * 0.7);
      for (const h of humps) {
        let d = Math.abs(i - h.c);
        if (d > len / 2) d = len - d; // wrap for a seamless loop
        const x = d / h.w;
        mod += h.a * Math.exp(-x * x);
      }
      data[i] = noise * mod;
    }
    // Taper both ends to silence so the loop point is click-free
    const xf = Math.floor(sr * 0.12);
    for (let i = 0; i < xf; i++) {
      const w = Math.sin((Math.PI / 2) * (i / xf)) ** 2;
      data[i] *= w;
      data[len - 1 - i] *= w;
    }
    // Normalise to the reference level
    const cur = rms(data);
    if (cur > 0) {
      const k = targetRms / cur;
      for (let i = 0; i < len; i++) data[i] *= k;
    }
    return buf;
  }

  private startCrowd() {
    if (!this.ctx || !this.ambienceBus || this.crowdBufs.length === 0) return;
    try {
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 650;
      bp.Q.value = 0.55;
      this.crowdFilter = bp;
      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.value = 0;
      bp.connect(this.crowdGain);
      this.crowdGain.connect(this.ambienceBus);
      for (const buf of this.crowdBufs) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = Math.SQRT1_2;
        src.connect(g);
        g.connect(bp);
        src.start();
      }
      // Subtle stadium wave swell
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.22;
      lfoGain.gain.value = 0.015;
      lfo.connect(lfoGain);
      lfoGain.connect(this.crowdGain.gain);
      lfo.start();
    } catch {
      /* ignore */
    }
  }

  private startRain() {
    if (!this.ctx || !this.ambienceBus || !this.whiteBuffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      src.loop = true;
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1800;
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 6200;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(this.rainGain);
      this.rainGain.connect(this.ambienceBus);
      src.start();
    } catch {
      /* ignore */
    }
  }

  setRain(active: boolean) {
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(active ? 0.055 : 0, this.ctx.currentTime, 0.4);
    }
  }

  silenceCrowd() {
    this.crowdOn = false;
    if (this.crowdGain && this.ctx) {
      this.crowdGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    }
  }

  /** Raise/lower ambient crowd energy (0..1); occasionally swell the crowd when excited. */
  crowdIntensity(v: number) {
    if (this.crowdGain && this.crowdFilter && this.ctx) {
      const t = this.ctx.currentTime;
      this.crowdOn = true;
      this.crowdGain.gain.setTargetAtTime(0.032 + v * 0.11, t, 0.35);
      this.crowdFilter.frequency.setTargetAtTime(520 + v * 860, t, 0.35);
      if (v > 0.25 && t >= this.nextSwellAt) {
        this.swell(v);
        // Busier moments swell more often (roughly every 4–12 s)
        this.nextSwellAt = t + 4 + Math.random() * 8 - v * 3;
      }
    }
  }

  /** A short, randomised murmur/swell so the crowd never sounds like a fixed loop. */
  private swell(strength: number) {
    if (!this.ctx || !this.ambienceBus || !this.noiseBuffer || !this.crowdOn) return;
    try {
      const t0 = this.ctx.currentTime + 0.02;
      const dur = 1.6 + Math.random() * 1.4;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const f = this.ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.setValueAtTime(480 + Math.random() * 200, t0);
      f.frequency.linearRampToValueAtTime(900 + Math.random() * 500, t0 + dur * 0.5);
      f.frequency.linearRampToValueAtTime(520, t0 + dur);
      f.Q.value = 0.7;
      const g = this.ctx.createGain();
      const peak = 0.05 + strength * 0.08;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + dur * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.ambienceBus);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch {
      /* ignore */
    }
  }

  private tone(freq: number, dur: number, type: OscType = "sine", gain = 0.2, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.sfxBus || !this.enabled || !this.unlocked) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    } catch {
      /* ignore */
    }
  }

  private noise(
    dur: number,
    gain: number,
    filterFreq: number,
    type: BiquadFilterType = "lowpass",
    delay = 0,
    useWhite = false,
    q = 0.8,
  ) {
    const buf = useWhite ? this.whiteBuffer : this.noiseBuffer;
    if (!this.ctx || !this.sfxBus || !buf || !this.enabled || !this.unlocked) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.92 + Math.random() * 0.22;
      const f = this.ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = filterFreq;
      f.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch {
      /* ignore */
    }
  }

  uiClick() {
    if (!this.gate("ui", 0.04)) return;
    this.tone(720, 0.055, "triangle", 0.14, 960);
  }

  bounce(power = 0.4) {
    if (!this.gate("bounce", 0.06)) return;
    this.tone(110 + power * 40, 0.06, "sine", 0.08 + power * 0.08, 48);
    this.noise(0.045, 0.05 + power * 0.05, 700, "lowpass");
  }

  pass(power = 0.5) {
    if (!this.gate("pass", 0.07)) return;
    this.noise(0.085, 0.15 + power * 0.1, 1350, "bandpass", 0, false, 1.1);
    this.tone(195, 0.08, "sine", 0.2, 78);
  }

  kick(power = 0.7) {
    if (!this.gate("kick", 0.05)) return;
    this.noise(0.12, 0.22 + power * 0.16, 950 + power * 850);
    this.tone(155, 0.12, "sine", 0.34, 46);
  }

  shoot(power = 0.8) {
    if (!this.gate("shoot", 0.15)) return;
    this.noise(0.16, 0.3 + power * 0.2, 1150 + power * 1300);
    this.tone(175, 0.17, "sine", 0.42, 40);
    this.noise(0.2, 0.09, 2900, "highpass", 0.01, true);
  }

  perfectShoot() {
    if (!this.gate("shoot", 0.15)) return;
    this.noise(0.22, 0.48, 1800);
    this.tone(210, 0.22, "sine", 0.52, 34);
    this.tone(420, 0.14, "triangle", 0.16, 120);
    this.noise(0.28, 0.14, 3400, "highpass", 0.008, true);
    this.tone(880, 0.18, "sine", 0.08, 1320, 0.02);
  }

  skill() {
    if (!this.gate("skill", 0.2)) return;
    this.noise(0.14, 0.14, 2100, "bandpass", 0, true, 1.6);
    this.tone(360, 0.11, "triangle", 0.09, 640);
  }

  tackle() {
    if (!this.gate("tackle", 0.2)) return;
    this.noise(0.2, 0.28, 950, "bandpass", 0, true, 0.7);
    this.tone(115, 0.11, "triangle", 0.16, 52);
  }

  save() {
    if (!this.gate("save", 0.4)) return;
    this.noise(0.18, 0.34, 1500, "bandpass");
    this.tone(280, 0.13, "triangle", 0.24, 120);
    this.gasp(0.55);
  }

  net() {
    if (!this.gate("net", 0.5)) return;
    this.noise(0.32, 0.24, 2600, "bandpass", 0, true, 0.9);
    this.noise(0.2, 0.14, 4800, "highpass", 0.03, true);
  }

  post() {
    if (!this.gate("post", 0.4)) return;
    this.tone(1040, 0.55, "triangle", 0.28, 980);
    this.tone(1680, 0.42, "square", 0.1, 1520);
    this.tone(2590, 0.32, "sine", 0.09, 2340, 0.008);
    this.noise(0.07, 0.14, 4200, "highpass", 0, true);
    this.gasp(0.75);
  }

  gasp(intensity = 0.65) {
    if (!this.ctx || !this.ambienceBus || !this.noiseBuffer || !this.enabled || !this.unlocked) return;
    try {
      const t0 = this.ctx.currentTime + 0.05;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(520, t0);
      bp.frequency.exponentialRampToValueAtTime(980, t0 + 0.18);
      bp.frequency.exponentialRampToValueAtTime(420, t0 + 0.9);
      bp.Q.value = 1.1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.28 * intensity, t0 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ambienceBus);
      src.start(t0);
      src.stop(t0 + 1.0);
    } catch {
      /* ignore */
    }
  }

  /** Disappointed crowd reaction after a missed chance: falling "aww" murmur. */
  groan(intensity = 0.7) {
    if (!this.ctx || !this.ambienceBus || !this.noiseBuffer || !this.enabled || !this.unlocked) return;
    if (!this.gate("groan", 0.8)) return;
    try {
      const t0 = this.ctx.currentTime + 0.04;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(620, t0);
      bp.frequency.exponentialRampToValueAtTime(240, t0 + 1.1);
      bp.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.2 * intensity, t0 + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ambienceBus);
      src.start(t0);
      src.stop(t0 + 1.25);
    } catch {
      /* ignore */
    }
  }

  card() {
    if (!this.gate("card", 0.4)) return;
    this.tone(520, 0.12, "sawtooth", 0.08, 420);
    this.tone(390, 0.22, "triangle", 0.12, 310, 0.09);
  }

  whistle(dur = 0.26, delay = 0) {
    // Gate only the first blast of a sequence so stacked events cannot double up
    if (delay === 0 && !this.gate("whistle", 0.35)) return;
    if (!this.ctx || !this.sfxBus || !this.enabled || !this.unlocked) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc2.type = "triangle";
      osc.frequency.value = 2680;
      osc2.frequency.value = 2725;
      const vib = this.ctx.createOscillator();
      const vibG = this.ctx.createGain();
      vib.frequency.value = 34;
      vibG.gain.value = 55;
      vib.connect(vibG);
      vibG.connect(osc.frequency);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.025);
      g.gain.setValueAtTime(0.18, t0 + Math.max(0.04, dur - 0.04));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const g2 = this.ctx.createGain();
      g2.gain.value = 0.4;
      osc.connect(g);
      osc2.connect(g2);
      g2.connect(g);
      g.connect(this.sfxBus);
      osc.start(t0);
      osc2.start(t0);
      vib.start(t0);
      osc.stop(t0 + dur + 0.04);
      osc2.stop(t0 + dur + 0.04);
      vib.stop(t0 + dur + 0.04);
    } catch {
      /* ignore */
    }
  }

  whistleFoul() {
    this.whistle(0.18, 0);
    this.whistle(0.28, 0.24);
  }

  whistleHalf() {
    this.whistle(0.24, 0);
    this.whistle(0.45, 0.34);
  }

  whistleFull() {
    this.whistle(0.22, 0);
    this.whistle(0.22, 0.3);
    this.whistle(0.72, 0.62);
    this.cheer(2.4, 0.9);
  }

  goal() {
    if (!this.gate("goal", 1.5)) return;
    this.net();
    this.cheer(3.0, 1);
    this.whistle(0.35, 0.05);
    // Triumphant chord arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, 0.38, "triangle", 0.17, undefined, 0.08 + i * 0.1);
      this.tone(f * 0.5, 0.38, "sawtooth", 0.045, undefined, 0.08 + i * 0.1);
    });
    this.tone(1318.5, 0.75, "triangle", 0.16, undefined, 0.5);
  }

  cheer(dur = 1.8, intensity = 0.8) {
    if (!this.ctx || !this.ambienceBus || !this.noiseBuffer || !this.enabled || !this.unlocked) return;
    if (!this.gate("cheer", 1.0)) return;
    try {
      const t0 = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(650, t0);
      bp.frequency.linearRampToValueAtTime(1550, t0 + 0.28);
      bp.frequency.linearRampToValueAtTime(920, t0 + dur);
      bp.Q.value = 0.45;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.48 * intensity, t0 + 0.18);
      g.gain.exponentialRampToValueAtTime(0.28 * intensity, t0 + dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ambienceBus);
      src.start(t0);
      src.stop(t0 + dur + 0.1);
    } catch {
      /* ignore */
    }
  }

  heartbeat() {
    this.tone(62, 0.14, "sine", 0.22, 38, 0);
    this.tone(56, 0.16, "sine", 0.16, 34, 0.19);
  }
}

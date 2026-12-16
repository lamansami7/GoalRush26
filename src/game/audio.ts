// ============================================================
// Goal Rush 26 — procedural Web Audio synthesizer
// Rich stadium ambience, rain, crowd gasp/roar, whistles & SFX.
// ============================================================

type OscType = OscillatorType;

export class SoundFX {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;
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
        this.master.gain.value = this.enabled ? 0.85 : 0;
        // Soft compressor so layered cheers + shots never clip
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        this.noiseBuffer = this.makeNoise(2.5, true);
        this.whiteBuffer = this.makeNoise(1.5, false);
        this.startCrowd();
        this.startRain();
      }
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      this.unlocked = true;
    } catch {
      /* audio unavailable */
    }
  }

  dispose() {
    if (this.ctx?.state !== "closed") void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.crowdGain = null;
    this.crowdFilter = null;
    this.rainGain = null;
    this.noiseBuffer = null;
    this.whiteBuffer = null;
    this.unlocked = false;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.03);
    }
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

  private startCrowd() {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 650;
      bp.Q.value = 0.55;
      this.crowdFilter = bp;
      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.value = 0.045;
      src.connect(bp);
      bp.connect(this.crowdGain);
      this.crowdGain.connect(this.master);
      src.start();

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
    if (!this.ctx || !this.master || !this.whiteBuffer) return;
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
      this.rainGain.connect(this.master);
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
    if (this.crowdGain && this.ctx) {
      this.crowdGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    }
  }

  /** Raise/lower ambient crowd energy (0..1) and open its bandpass filter. */
  crowdIntensity(v: number) {
    if (this.crowdGain && this.crowdFilter && this.ctx) {
      const t = this.ctx.currentTime;
      this.crowdGain.gain.setTargetAtTime(0.032 + v * 0.11, t, 0.35);
      this.crowdFilter.frequency.setTargetAtTime(520 + v * 860, t, 0.35);
    }
  }

  private tone(freq: number, dur: number, type: OscType = "sine", gain = 0.2, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master || !this.enabled || !this.unlocked) return;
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
      g.connect(this.master);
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
    if (!this.ctx || !this.master || !buf || !this.enabled || !this.unlocked) return;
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
      g.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch {
      /* ignore */
    }
  }

  uiClick() {
    this.tone(720, 0.055, "triangle", 0.14, 960);
  }

  bounce(power = 0.4) {
    this.tone(110 + power * 40, 0.06, "sine", 0.08 + power * 0.08, 48);
    this.noise(0.045, 0.05 + power * 0.05, 700, "lowpass");
  }

  pass(power = 0.5) {
    this.noise(0.085, 0.15 + power * 0.1, 1350, "bandpass", 0, false, 1.1);
    this.tone(195, 0.08, "sine", 0.2, 78);
  }

  kick(power = 0.7) {
    this.noise(0.12, 0.22 + power * 0.16, 950 + power * 850);
    this.tone(155, 0.12, "sine", 0.34, 46);
  }

  shoot(power = 0.8) {
    this.noise(0.16, 0.3 + power * 0.2, 1150 + power * 1300);
    this.tone(175, 0.17, "sine", 0.42, 40);
    this.noise(0.2, 0.09, 2900, "highpass", 0.01, true);
  }

  perfectShoot() {
    this.noise(0.22, 0.48, 1800);
    this.tone(210, 0.22, "sine", 0.52, 34);
    this.tone(420, 0.14, "triangle", 0.16, 120);
    this.noise(0.28, 0.14, 3400, "highpass", 0.008, true);
    this.tone(880, 0.18, "sine", 0.08, 1320, 0.02);
  }

  skill() {
    this.noise(0.14, 0.14, 2100, "bandpass", 0, true, 1.6);
    this.tone(360, 0.11, "triangle", 0.09, 640);
  }

  tackle() {
    this.noise(0.2, 0.28, 950, "bandpass", 0, true, 0.7);
    this.tone(115, 0.11, "triangle", 0.16, 52);
  }

  save() {
    this.noise(0.18, 0.34, 1500, "bandpass");
    this.tone(280, 0.13, "triangle", 0.24, 120);
    this.gasp(0.55);
  }

  net() {
    this.noise(0.32, 0.24, 2600, "bandpass", 0, true, 0.9);
    this.noise(0.2, 0.14, 4800, "highpass", 0.03, true);
  }

  post() {
    this.tone(1040, 0.55, "triangle", 0.28, 980);
    this.tone(1680, 0.42, "square", 0.1, 1520);
    this.tone(2590, 0.32, "sine", 0.09, 2340, 0.008);
    this.noise(0.07, 0.14, 4200, "highpass", 0, true);
    this.gasp(0.75);
  }

  gasp(intensity = 0.65) {
    if (!this.ctx || !this.master || !this.noiseBuffer || !this.enabled || !this.unlocked) return;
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
      g.connect(this.master);
      src.start(t0);
      src.stop(t0 + 1.0);
    } catch {
      /* ignore */
    }
  }

  card() {
    this.tone(520, 0.12, "sawtooth", 0.08, 420);
    this.tone(390, 0.22, "triangle", 0.12, 310, 0.09);
  }

  whistle(dur = 0.26, delay = 0) {
    if (!this.ctx || !this.master || !this.enabled || !this.unlocked) return;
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
      g.connect(this.master);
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
    this.net();
    this.cheer(3.0, 1);
    this.whistle(0.35, 0.05);
    // Stadium brass-style triumphant chord arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, 0.38, "triangle", 0.17, undefined, 0.08 + i * 0.1);
      this.tone(f * 0.5, 0.38, "sawtooth", 0.045, undefined, 0.08 + i * 0.1);
    });
    this.tone(1318.5, 0.75, "triangle", 0.16, undefined, 0.5);
  }

  cheer(dur = 1.8, intensity = 0.8) {
    if (!this.ctx || !this.master || !this.noiseBuffer || !this.enabled || !this.unlocked) return;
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
      g.connect(this.master);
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

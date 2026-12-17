// ============================================================
// Spoken commentary via the browser's built-in speech synthesis.
// No audio files, no recorded or cloned voices. If speech is unavailable,
// blocked by the browser, or muted, every call is a silent no-op.
// ============================================================

import { createSpeechState, decideSpeech, type SpeechState } from "./commentary";

export class CommentaryVoice {
  private state: SpeechState = createSpeechState();
  private volume = 0.9;
  private voice: SpeechSynthesisVoice | null = null;
  private enabled = true;

  private get synth(): SpeechSynthesis | null {
    try {
      return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
    } catch {
      return null;
    }
  }

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.stop();
  }

  stop() {
    try {
      this.synth?.cancel();
    } catch {
      /* ignore */
    }
    this.state.speakingUntil = -Infinity;
    this.state.speakingPriority = -1;
  }

  private pickVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
    if (this.voice) return this.voice;
    const list = synth.getVoices();
    if (!list.length) return null;
    this.voice =
      list.find((v) => v.lang.toLowerCase().startsWith("en") && v.localService) ??
      list.find((v) => v.lang.toLowerCase().startsWith("en")) ??
      null;
    return this.voice;
  }

  /** Speak one line unless the priority/gap rules say to skip it. */
  speak(text: string, priority: number) {
    const synth = this.synth;
    if (!synth || !this.enabled || this.volume <= 0.001) return;
    try {
      const now = performance.now() / 1000;
      if (decideSpeech(this.state, priority, now) === "skip") return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.volume = this.volume;
      u.rate = 1.04;
      u.pitch = 1;
      const v = this.pickVoice(synth);
      if (v) u.voice = v;
      // Rough duration estimate so lower-priority lines wait for this one
      this.state.speakingUntil = now + 0.6 + text.length * 0.075;
      this.state.speakingPriority = priority;
      this.state.lastSpokenAt = now;
      synth.speak(u);
    } catch {
      /* speech unavailable: fail silently */
    }
  }
}

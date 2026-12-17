// ============================================================
// Settings. Every control here changes real behaviour:
//  - Audio: master / crowd / effects / commentary levels and sound on/off
//  - Camera: broadcast, wide, close or tactical (next match, or live in a match)
//  - Graphics: economy or balanced rendering
//  - Controls: touch overlay auto / on / off
//  - Accessibility: reduced motion and screen shake
// ============================================================

import type { AudioLevels } from "../game/audioSettings";
import type { CameraMode, GraphicsQuality } from "../game/config";
import type { UiPrefs, TouchPref } from "../game/uiPrefs";
import Panel from "./Panel";

interface Props {
  audioLevels: AudioLevels;
  onAudioLevelChange: (key: keyof AudioLevels, value: number) => void;
  sound: boolean;
  onToggleSound: () => void;
  graphics: GraphicsQuality;
  onChangeGraphics: (value: GraphicsQuality) => void;
  camera: CameraMode;
  onChangeCamera: (value: CameraMode) => void;
  prefs: UiPrefs;
  onChangePrefs: (next: UiPrefs) => void;
  /** Shown when the panel is opened from a match, where camera changes apply live */
  inMatch: boolean;
  onOpenControls?: () => void;
  onClose: () => void;
}

const SLIDERS: { key: keyof AudioLevels; label: string }[] = [
  { key: "master", label: "Master" },
  { key: "crowd", label: "Crowd" },
  { key: "sfx", label: "Effects" },
  { key: "commentary", label: "Commentary" },
];

const CAMERAS: { value: CameraMode; label: string; hint: string }[] = [
  { value: "broadcast", label: "Broadcast", hint: "Follows the ball" },
  { value: "wide", label: "Wide", hint: "Whole stadium" },
  { value: "close", label: "Close", hint: "Tight on the action" },
  { value: "tactical", label: "Tactical", hint: "Overview of the shape" },
];

const TOUCH: { value: TouchPref; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

const SEG = "seg-btn min-h-[44px] rounded-lg px-2 py-2 text-[12px] font-extrabold text-white/85";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
      <h3 className="mb-3 text-[10px] font-black tracking-[0.24em] text-emerald-300/85">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  autoFocus,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-bold text-white">{label}</div>
        {hint && <div className="text-[11px] font-semibold text-white/50">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-autofocus={autoFocus ? "" : undefined}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition ${
          checked ? "border-emerald-300/60 bg-emerald-400/70" : "border-white/20 bg-white/10"
        }`}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`}
        />
      </button>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  note,
}: {
  label: string;
  options: { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
  note?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-bold text-white">{label}</legend>
      <div className="grid gap-1 rounded-xl border border-white/10 bg-black/30 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            data-active={value === o.value}
            onClick={() => onChange(o.value)}
            className={SEG}
          >
            <span className="block">{o.label}</span>
            {o.hint && <span className="mt-0.5 block text-[9px] font-bold text-white/50">{o.hint}</span>}
          </button>
        ))}
      </div>
      {note && <p className="mt-1.5 text-[11px] font-semibold text-white/50">{note}</p>}
    </fieldset>
  );
}

export default function SettingsPanel(props: Props) {
  const { audioLevels, onAudioLevelChange, sound, onToggleSound, graphics, onChangeGraphics, camera, onChangeCamera, prefs, onChangePrefs, inMatch, onOpenControls, onClose } = props;
  const canFullscreen = typeof document !== "undefined" && document.fullscreenEnabled;

  return (
    <Panel title="Settings" kicker={inMatch ? "IN MATCH" : "PREFERENCES"} labelledById="settings-title" onClose={onClose}>
      <div className="grid gap-3 md:grid-cols-2">
        <Section title="AUDIO">
          <ToggleRow label="Sound" hint={sound ? "On" : "Muted"} checked={sound} onChange={onToggleSound} />
          {SLIDERS.map(({ key, label }) => {
            const pct = Math.round(audioLevels[key] * 100);
            return (
              <label key={key} className="flex min-h-[44px] items-center gap-3">
                <span className="w-24 shrink-0 text-[13px] font-bold text-white/85">{label}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={pct}
                  onChange={(e) => onAudioLevelChange(key, Number(e.target.value) / 100)}
                  aria-valuetext={`${pct} percent`}
                  className="min-w-0 flex-1 accent-yellow-300"
                />
                <span className="w-10 text-right text-xs tabular-nums text-white/60">{pct}%</span>
              </label>
            );
          })}
        </Section>

        <Section title="CAMERA">
          <Segmented
            label="Camera mode"
            options={CAMERAS}
            value={camera}
            onChange={onChangeCamera}
            note={inMatch ? "Applies immediately to the current match." : "Used for the next match. V cycles it during play."}
          />
        </Section>

        <Section title="GRAPHICS">
          <Segmented
            label="Rendering quality"
            options={[
              { value: "economy", label: "Economy", hint: "Faster" },
              { value: "balanced", label: "Balanced", hint: "Richer" },
            ]}
            value={graphics}
            onChange={onChangeGraphics}
            note="Economy lowers crowd and effects detail for slower devices."
          />
        </Section>

        <Section title="CONTROLS">
          <Segmented
            label="On-screen touch controls"
            options={TOUCH}
            value={prefs.touchControls}
            onChange={(v) => onChangePrefs({ ...prefs, touchControls: v })}
            note="Auto shows touch controls on touch devices only."
          />
          {onOpenControls && (
            <button
              type="button"
              onClick={onOpenControls}
              className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 text-[12px] font-black tracking-[0.18em] text-white/85 transition hover:bg-white/12"
            >
              VIEW KEYBOARD CONTROLS
            </button>
          )}
        </Section>

        <Section title="ACCESSIBILITY">
          <ToggleRow
            label="Reduce motion"
            hint="Calmer interface animations, no camera shake"
            checked={prefs.reducedMotion}
            onChange={(v) => onChangePrefs({ ...prefs, reducedMotion: v })}
          />
          <ToggleRow
            label="Screen shake"
            hint="Camera shake on heavy hits"
            checked={prefs.screenShake}
            onChange={(v) => onChangePrefs({ ...prefs, screenShake: v })}
          />
          {canFullscreen && (
            <button
              type="button"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
                else void document.documentElement.requestFullscreen().catch(() => {});
              }}
              className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 text-[12px] font-black tracking-[0.18em] text-white/85 transition hover:bg-white/12"
            >
              TOGGLE FULLSCREEN
            </button>
          )}
        </Section>
      </div>
    </Panel>
  );
}

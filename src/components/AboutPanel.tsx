import Panel from "./Panel";

export default function AboutPanel({ onClose }: { onClose: () => void }) {
  return (
    <Panel title="About" kicker="GOAL RUSH 26 · CHAMPIONSHIP EDITION" labelledById="about-title" onClose={onClose}>
      <div className="space-y-3 text-[13px] font-semibold leading-relaxed text-white/80">
        <p>
          Goal Rush 26 is a fast, browser-based football game with full matches, a cup, penalty shootouts,
          local two-player and online friend matches.
        </p>
        <p>
          Stadium, crowd, sound and commentary are generated in your browser. Commentary uses your device's built-in
          speech voices. No recorded commentary or cloned voices are used, and all club names and kits are original.
        </p>
        <p className="text-[11px] tracking-wider text-white/50">VERSION 1.0.0</p>
      </div>
    </Panel>
  );
}

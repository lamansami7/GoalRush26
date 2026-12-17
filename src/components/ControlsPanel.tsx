// Controls reference, moved out of the menu so the pause menu can show it too.

import Panel from "./Panel";

interface Props {
  /** Local two-player layout (P1 and P2 keys) instead of the single-player layout */
  localVs: boolean;
  onClose: () => void;
}

export default function ControlsPanel({ localVs, onClose }: Props) {
  return (
    <Panel title="Controls" kicker="HOW TO PLAY" labelledById="controls-title" onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
          <h3 className="mb-2 text-[10px] font-black tracking-[0.24em] text-yellow-300">
            {localVs ? "PLAYER 1 (GOLD)" : "KEYBOARD CONTROLS"}
          </h3>
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[13px] font-semibold text-white/80">
            <span className="flex flex-wrap gap-1">
              <span className="kbd">WASD</span>
              {!localVs && <span className="kbd">Arrows</span>}
            </span>
            <span>Move · aim shot corner</span>
            <span className="kbd w-fit">Shift</span>
            <span>Sprint</span>
            <span className="kbd w-fit">{localVs ? "F" : "Space / J"}</span>
            <span>Pass (or switch / poke off-ball)</span>
            <span className="kbd w-fit">{localVs ? "G" : "K / X"}</span>
            <span>Shoot · release in the green zone for PERFECT</span>
            <span className="kbd w-fit">{localVs ? "H" : "L / C"}</span>
            <span>Through ball · cross from wide</span>
            <span className="kbd w-fit">E</span>
            <span>Slide tackle (or skill feint on the ball)</span>
            <span className="kbd w-fit">Q</span>
            <span>Switch player</span>
            <span className="kbd w-fit">1 · 2 · 3</span>
            <span>Tactics: defensive · balanced · attacking</span>
            <span className="kbd w-fit">V</span>
            <span>Cycle camera</span>
            <span className="kbd w-fit">P / Esc</span>
            <span>Pause · resume</span>
            <span className="kbd w-fit">Space</span>
            <span>Skip goal replay after a goal</span>
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
          {localVs ? (
            <>
              <h3 className="mb-2 text-[10px] font-black tracking-[0.24em] text-cyan-300">PLAYER 2 (CYAN)</h3>
              <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[13px] font-semibold text-white/80">
                <span className="kbd w-fit">Arrows</span>
                <span>Move · aim shot corner</span>
                <span className="kbd w-fit">RShift</span>
                <span>Sprint</span>
                <span className="kbd w-fit">J</span>
                <span>Pass (or switch / poke off-ball)</span>
                <span className="kbd w-fit">K</span>
                <span>Shoot · hold and release in the green zone</span>
                <span className="kbd w-fit">L</span>
                <span>Through ball · cross</span>
                <span className="kbd w-fit">U</span>
                <span>Slide tackle / skill feint</span>
                <span className="kbd w-fit">O</span>
                <span>Switch player</span>
              </div>
            </>
          ) : (
            <>
              <h3 className="mb-2 text-[10px] font-black tracking-[0.24em] text-sky-300">PRO TIPS &amp; TOUCH</h3>
              <div className="space-y-2 text-[13px] font-semibold leading-relaxed text-white/80">
                <p>
                  Hold <strong className="text-white">Shoot</strong> and release inside the{" "}
                  <strong className="text-emerald-300">green sweet spot</strong> for a perfect strike.
                </p>
                <p>
                  Press <strong className="text-white">E</strong> on the ball for a{" "}
                  <strong className="text-cyan-300">skill feint</strong> that dodges a sliding tackle.
                </p>
                <p>
                  In <strong className="text-white">Penalties</strong>, click or tap, or use WASD and Space, to aim, lock power and dive.
                </p>
                <p>
                  On touch screens the on-screen stick and buttons appear automatically. Change this under{" "}
                  <strong className="text-white">Settings → Controls</strong>.
                </p>
              </div>
            </>
          )}
        </section>
      </div>
    </Panel>
  );
}

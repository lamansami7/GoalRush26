// Shared dialog shell for Settings, Controls and About. Used from both the
// main menu and the in-match pause menu so every panel looks and behaves alike.

import { useEffect, useRef, type ReactNode } from "react";

interface PanelProps {
  title: string;
  kicker?: string;
  onClose: () => void;
  children: ReactNode;
  /** Initial focus target: first control is focused on open for keyboard users */
  labelledById: string;
}

export default function Panel({ title, kicker, onClose, children, labelledById }: PanelProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>("[data-autofocus]");
    first?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledById}
        onKeyDown={(e) => {
          // Escape closes this panel only; it must not also toggle the match pause
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        className="anim-card-up flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-white/15 bg-slate-950/95 shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            {kicker && <p className="text-[10px] font-black tracking-[0.3em] text-emerald-300/85">{kicker}</p>}
            <h2 id={labelledById} className="font-display text-3xl leading-none text-white sm:text-4xl">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-xl font-bold text-white/85 transition hover:bg-white/15 active:scale-95"
          >
            <span aria-hidden>×</span>
          </button>
        </header>
        <div className="nice-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
      </div>
    </div>
  );
}

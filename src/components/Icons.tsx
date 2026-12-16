// ============================================================
// Goal Rush 26 — crisp vector icons, club crests & jerseys
// ============================================================

import type { CrestStyle, KitPattern, TeamDef, Weather } from "../game/config";

export function BallIcon({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <circle cx="32" cy="32" r="28" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
      <path d="M32 19l12 9-4.5 14h-15L20 28z" fill="#0f172a" />
      <path
        d="M32 19v-9M44 28l9-3M39.5 42l6 8M24.5 42l-6 8M20 28l-9-3"
        stroke="#0f172a"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CrestEmblem({ style, color }: { style: CrestStyle; color: string }) {
  switch (style) {
    case "crown":
      return <path d="M16 32l2-11 6 5 6-5 2 11H16zm1 2h14v2.5H17V34z" fill={color} />;
    case "star":
      return <path d="M24 16l2.8 6.2 6.7.7-5 4.5 1.4 6.6L24 30.6 18.1 34l1.4-6.6-5-4.5 6.7-.7z" fill={color} />;
    case "bolt":
      return <path d="M26 15l-8 12h5.5L21 37l9-13h-5.5z" fill={color} />;
    case "diamond":
      return <path d="M24 15l9 10-9 12-9-12z" fill={color} />;
    case "flame":
      return (
        <path
          d="M24 15c3 4 7 7 7 12a7 7 0 1 1-14 0c0-3 2-5.5 3.5-7.5-.2 2.2 1.2 3.2 2.2 2.5C22 19.5 23 17 24 15z"
          fill={color}
        />
      );
    case "wave":
      return (
        <path
          d="M14 25c3-4 6-4 10 0s7 4 10 0v4c-3 4-6 4-10 0s-7-4-10 0v-4zm0 6c3-3 6-3 10 0s7 3 10 0v3c-3 3-6 3-10 0s-7-3-10 0v-3z"
          fill={color}
        />
      );
    case "eagle":
      return <path d="M13 22l7 2 4-7 4 7 7-2-5 7-6-2-6 2-5-7zm9 9h4l-2 5z" fill={color} />;
    case "lion":
    default:
      return (
        <path
          d="M24 17a7 7 0 0 1 6 10.6L27.5 35h-7L18 27.6A7 7 0 0 1 24 17zm-2.5 7a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm5 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"
          fill={color}
        />
      );
  }
}

export function ClubCrest({ team, size = 48, className = "" }: { team: TeamDef; size?: number; className?: string }) {
  const id = `crest-${team.id}-${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={team.primary} />
          <stop offset="100%" stopColor={team.primaryDark} />
        </linearGradient>
      </defs>
      <path
        d="M24 3 L41 9 L39 27 C37.8 35.5 31.5 41.8 24 45 C16.5 41.8 10.2 35.5 9 27 L7 9 Z"
        fill={`url(#${id})`}
        stroke={team.secondary}
        strokeWidth="2.4"
      />
      <path
        d="M24 6.5 L37.5 11.2 L35.8 26.2 C34.8 33 29.8 38.2 24 41 C18.2 38.2 13.2 33 12.2 26.2 L10.5 11.2 Z"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1"
      />
      <CrestEmblem style={team.crest} color={team.secondary} />
    </svg>
  );
}

export function ShirtIcon({
  primary,
  secondary,
  pattern = "solid",
  num,
  size = 44,
}: {
  primary: string;
  secondary: string;
  pattern?: KitPattern;
  num: number;
  size?: number;
}) {
  const clipId = `sh-${primary.replace("#", "")}-${pattern}-${num}`;
  const path = "M18 5 L24 10 L30 5 L43 11 L37.5 22 L33 19.5 L33 43 L15 43 L15 19.5 L10.5 22 L5 11 Z";
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <clipPath id={clipId}>
          <path d={path} />
        </clipPath>
      </defs>
      <path d={path} fill={primary} />
      <g clipPath={`url(#${clipId})`} opacity="0.65">
        {pattern === "stripes" && (
          <>
            <rect x="17" y="4" width="4" height="40" fill={secondary} />
            <rect x="27" y="4" width="4" height="40" fill={secondary} />
          </>
        )}
        {pattern === "hoops" && (
          <>
            <rect x="4" y="18" width="40" height="5" fill={secondary} />
            <rect x="4" y="29" width="40" height="5" fill={secondary} />
          </>
        )}
        {pattern === "sash" && <polygon points="16,4 25,4 37,44 28,44" fill={secondary} />}
        {pattern === "chevron" && <polygon points="12,17 24,26 36,17 36,23 24,32 12,23" fill={secondary} />}
      </g>
      <path d={path} fill="none" stroke="rgba(2,6,23,0.55)" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M18 5 Q24 13 30 5" fill="none" stroke={secondary} strokeWidth="2.4" strokeLinecap="round" />
      <text
        x="24"
        y="33"
        textAnchor="middle"
        fontSize="13"
        fontWeight="900"
        fill={pattern === "stripes" || pattern === "sash" ? "#ffffff" : secondary}
        stroke="rgba(0,0,0,0.55)"
        strokeWidth="2.4"
        paintOrder="stroke"
        fontFamily="Outfit, system-ui, sans-serif"
      >
        {num}
      </text>
    </svg>
  );
}

export function TrophyIcon({ size = 56, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="gold-cup" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="45%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>
      <path d="M18 10h28v13c0 9-6 16-14 17-8-1-14-8-14-17V10z" fill="url(#gold-cup)" stroke="#78350f" strokeWidth="2" />
      <path d="M18 14h-6c0 9 3 14 8 15M46 14h6c0 9-3 14-8 15" fill="none" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
      <rect x="28" y="40" width="8" height="10" fill="#ca8a04" />
      <rect x="20" y="50" width="24" height="6" rx="2" fill="#78350f" stroke="#facc15" strokeWidth="1.5" />
      <path d="M24 16v9" stroke="#fef9c3" strokeWidth="2.5" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

export function WeatherIcon({ weather, size = 16 }: { weather: Weather; size?: number }) {
  if (weather === "day") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="4.5" fill="currentColor" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
      </svg>
    );
  }
  if (weather === "sunset") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
        <path d="M17 17a5 5 0 0 0-10 0" fill="currentColor" />
        <path d="M3 17h18M12 6v3M5.6 10.6l2.1 2.1M18.4 10.6l-2.1 2.1" />
      </svg>
    );
  }
  if (weather === "rain") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
        <path d="M6 14h11a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7 7.5 3.5 3.5 0 0 0 6 14z" fill="currentColor" stroke="none" />
        <path d="M8 17l-1.5 4M13 17l-1.5 4M18 17l-1.5 4" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="5" width="4" height="14" rx="1.4" />
      <rect x="14" y="5" width="4" height="14" rx="1.4" />
    </svg>
  );
}

export function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" stroke="none" />
      {on ? (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
        </>
      ) : (
        <>
          <line x1="16" y1="9" x2="22" y2="15" />
          <line x1="22" y1="9" x2="16" y2="15" />
        </>
      )}
    </svg>
  );
}

export function CameraIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M23 7l-7 5 7 5V7z" />
      <rect x="1" y="5" width="15" height="14" rx="2.5" />
    </svg>
  );
}

export function ChevronIcon({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {dir === "left" ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 18l6-6-6-6" />}
    </svg>
  );
}

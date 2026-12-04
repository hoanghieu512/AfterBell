"use client";

import { phaseLabel } from "@/lib/ui/format";

export function CommandBar({
  clock,
  phase,
  nextPhase,
  countdown,
  dataMode,
  bellAgo,
  staleClock,
}: {
  clock: string;
  phase: string;
  nextPhase: string | null;
  countdown: string | null;
  dataMode: "LIVE" | "RECORDED_SNAPSHOT";
  bellAgo: string | null;
  staleClock: string | null;
}) {
  const nextText = nextPhase === null || countdown === null ? "next: n/a" : `next: ${phaseLabel(nextPhase)} in ${countdown}`;
  return (
    <header className="command">
      <div className="brand">AFTERBELL // OFF-HOURS RWA MONITOR</div>
      <div className="command-center">
        <span className="clock">{clock}</span>
        <span className="phase">{phaseLabel(phase)}</span>
        {bellAgo !== null ? <span className="bell-ago">{`bell rang ${bellAgo} ago`}</span> : null}
        <span>{nextText}</span>
      </div>
      <div className="command-right">
        {staleClock !== null ? (
          <span className="mode mode-stale">{`STALE \u00B7 last ok ${staleClock}`}</span>
        ) : dataMode === "LIVE" ? (
          <span className="mode mode-live">
            <span className="dot dot-ok" aria-hidden="true" />
            LIVE DATA
          </span>
        ) : (
          <span className="mode mode-snapshot">RECORDED SNAPSHOT</span>
        )}
      </div>
    </header>
  );
}

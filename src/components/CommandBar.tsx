"use client";

import { phaseLabel } from "@/lib/ui/format";

export function CommandBar({
  clock,
  phase,
  nextPhase,
  countdown,
  dataMode,
  replayBadge,
  bellAgo,
  staleClock,
}: {
  clock: string;
  phase: string;
  nextPhase: string | null;
  countdown: string | null;
  dataMode: "LIVE" | "RECORDED_SNAPSHOT";
  replayBadge: string | null;
  bellAgo: string | null;
  staleClock: string | null;
}) {
  const nextText = nextPhase === null || countdown === null ? "next: n/a" : `next: ${phaseLabel(nextPhase)} in ${countdown}`;
  return (
    <header className="command">
      <div className="brand" aria-label="AfterBell, off-hours RWA monitor">
        <span className="sr-only">AfterBell, off-hours RWA monitor</span>
        <span className="brand-mark" aria-hidden="true">
          AFTERBELL
        </span>
        <span className="brand-desc" aria-hidden="true">
          OFF-HOURS RWA MONITOR
        </span>
      </div>
      <div className="command-center">
        <span className="clock">{clock}</span>
        <span className="phase">{phaseLabel(phase)}</span>
        {bellAgo !== null ? <span className="bell-ago">{`bell rang ${bellAgo} ago`}</span> : null}
        <span>{nextText}</span>
      </div>
      <div className="command-right">
        {staleClock !== null ? (
          <span className="mode mode-stale">{`STALE \u00B7 last ok ${staleClock}`}</span>
        ) : replayBadge !== null ? (
          <span className="mode mode-snapshot">{replayBadge}</span>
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

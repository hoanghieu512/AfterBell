"use client";

function phaseClass(phase: string): string {
  if (phase === "REGULAR") return "phase phase-regular";
  if (phase === "PRE_MARKET" || phase === "AFTER_HOURS") return "phase phase-extended";
  return "phase";
}

export function CommandBar({
  clock,
  phase,
  nextPhase,
  countdown,
  dataMode,
}: {
  clock: string;
  phase: string;
  nextPhase: string | null;
  countdown: string | null;
  dataMode: "LIVE" | "RECORDED_SNAPSHOT";
}) {
  const live = dataMode === "LIVE";
  const nextText = nextPhase === null || countdown === null ? "next: n/a" : `next: ${nextPhase} in ${countdown}`;
  return (
    <header className="command">
      <div className="brand">AFTERBELL // OFF-HOURS RWA MONITOR</div>
      <div className="command-center">
        <span className="clock">{clock}</span>
        <span className={phaseClass(phase)}>{phase}</span>
        <span>{nextText}</span>
      </div>
      <div className="command-right">
        <span className={live ? "mode mode-live" : "mode mode-snapshot"}>{live ? "LIVE DATA" : "RECORDED SNAPSHOT"}</span>
      </div>
    </header>
  );
}

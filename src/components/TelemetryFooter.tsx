"use client";

import { formatAge, formatEtHms, telemetryStatusLabel } from "@/lib/ui/format";
import type { TelemetryJson } from "@/lib/ui/types";

const SOURCE_LINE = "Data: CoinMarketCap API (RWA quotes, DEX pools) \u00B7 Reference prices: Finnhub";

function modeText(mode: string | null | undefined): string {
  if (mode === "RECORDED_SNAPSHOT") return "SNAPSHOT";
  if (mode === "LIVE") return "LIVE";
  return "n/a";
}

function secondsAgo(iso: string, now: Date): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then) || Number.isNaN(now.getTime())) return "N/A";
  return `${Math.max(0, Math.floor((now.getTime() - then) / 1000))}s`;
}

export function TelemetryFooter({
  telemetry,
  generatedAt,
  now,
  assetsError,
  sessionError,
}: {
  telemetry: readonly TelemetryJson[];
  generatedAt: string;
  now: Date;
  assetsError: string | null;
  sessionError: string | null;
}) {
  return (
    <footer className="footer" aria-live="polite">
      {telemetry.map((entry, index) => {
        if (typeof entry?.provider !== "string" || typeof entry.endpoint !== "string") return null;
        return (
          <span key={`${entry.provider}:${entry.endpoint}:${index}`} className="tele-item" title={entry.reason ?? undefined}>
            <span className={entry.ok === true ? "dot dot-ok" : "dot dot-bad"} />
            <span>{entry.provider}</span>
            <span>{entry.endpoint}</span>
            <span>{telemetryStatusLabel(entry)}</span>
            <span>{modeText(entry.dataMode)}</span>
            <span>{formatAge(entry.fetchedAt, now)}</span>
          </span>
        );
      })}
      <span>
        last refresh {formatEtHms(generatedAt)} ({secondsAgo(generatedAt, now)} ago)
      </span>
      {assetsError !== null ? <span className="tele-fail">{assetsError}</span> : null}
      {sessionError !== null ? <span className="tele-fail">{sessionError}</span> : null}
      <span className="source-line">{SOURCE_LINE}</span>
    </footer>
  );
}

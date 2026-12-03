"use client";

import { useEffect, useMemo, useState } from "react";
import { advanceNyClock, countOverview, dataModeOf, formatCountdown, sortRows } from "@/lib/ui/format";
import { parseAssets, parseSession } from "@/lib/ui/parse";
import type { AssetsResponseJson, MarketSessionJson } from "@/lib/ui/types";
import { CommandBar } from "./CommandBar";
import { DetailPanel } from "./DetailPanel";
import { RadarTable } from "./RadarTable";
import { TelemetryFooter } from "./TelemetryFooter";

const POLL_MS = 60_000;
const TICK_MS = 1_000;

type Polled<T> = {
  data: T | null;
  error: string | null;
  receivedAt: number | null;
};

function isAbort(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function errorText(err: unknown, label: string): string {
  const detail = err instanceof Error ? err.message : "request failed";
  return `${label}: ${detail}`;
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}

function usePolled<T>(url: string, parse: (value: unknown) => T | null, label: string): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receivedAt, setReceivedAt] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const controller = new AbortController();

    const load = (): void => {
      const generationAtStart = ++generation;
      fetchJson(url, controller.signal)
        .then((value) => {
          if (!active || generationAtStart !== generation) return;
          const parsed = parse(value);
          if (parsed === null) {
            setError(`${label}: unexpected response`);
            return;
          }
          setData(parsed);
          setError(null);
          setReceivedAt(Date.now());
        })
        .catch((err: unknown) => {
          if (!active || generationAtStart !== generation || isAbort(err)) return;
          setError(errorText(err, label));
        });
    };

    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [url, parse, label]);

  return { data, error, receivedAt };
}

export function Dashboard() {
  const assetsPoll = usePolled<AssetsResponseJson>("/api/assets", parseAssets, "assets");
  const sessionPoll = usePolled<MarketSessionJson>("/api/market-session", parseSession, "market-session");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const assets = assetsPoll.data;
  const sorted = useMemo(() => (assets === null ? [] : sortRows(assets.rows)), [assets]);
  const selected = sorted.find((row) => row.listing.id === selectedId) ?? sorted[0] ?? null;
  const resolvedId = selected === null ? null : selected.listing.id;

  if (assets === null && assetsPoll.error === null) {
    return (
      <main className="status-screen">
        <p className="status-line">Loading market data...</p>
      </main>
    );
  }

  if (assets === null) {
    return (
      <main className="status-screen">
        <p className="status-line">
          Market data unavailable
          <span className="status-error">{assetsPoll.error ?? "request failed"}</span>
        </p>
      </main>
    );
  }

  const session = sessionPoll.data ?? assets.session;
  const anchor = sessionPoll.data !== null ? sessionPoll.receivedAt : assetsPoll.receivedAt;
  const elapsed = anchor === null || nowMs === null ? 0 : nowMs - anchor;
  const now = new Date(nowMs ?? anchor ?? Date.now());
  const next = session.nextTransition;
  const countdown = next === null || Number.isNaN(Date.parse(next.at)) ? null : formatCountdown(Date.parse(next.at) - now.getTime());
  const overview = countOverview(assets.rows);

  return (
    <main className="screen">
      <CommandBar
        clock={advanceNyClock(session.nyTime, elapsed)}
        phase={session.phase}
        nextPhase={next === null ? null : next.phase}
        countdown={countdown}
        dataMode={dataModeOf(assets.telemetry)}
      />
      {assets.snapshotNotice !== null ? <div className="banner">{assets.snapshotNotice}</div> : null}
      <section className="overview" aria-label="Overview">
        <div className="overview-cell">
          <div className="kicker">ASSETS MONITORED</div>
          <div className="overview-value">{overview.monitored}</div>
        </div>
        <div className="overview-cell">
          <div className="kicker">WITH WARNINGS</div>
          <div className={overview.withWarnings > 0 ? "overview-value warn-num" : "overview-value"}>{overview.withWarnings}</div>
        </div>
        <div className="overview-cell">
          <div className="kicker">STALE / INSUFFICIENT</div>
          <div className={overview.staleOrInsufficient > 0 ? "overview-value stale-num" : "overview-value"}>
            {overview.staleOrInsufficient}
          </div>
        </div>
      </section>
      <div className="workspace">
        <RadarTable rows={sorted} selectedId={resolvedId} now={now} onSelect={setSelectedId} />
        <DetailPanel row={selected} />
      </div>
      <TelemetryFooter
        telemetry={assets.telemetry}
        generatedAt={assets.generatedAt}
        now={now}
        assetsError={assetsPoll.error}
        sessionError={sessionPoll.error}
      />
    </main>
  );
}

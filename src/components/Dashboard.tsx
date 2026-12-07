"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  advanceNyClock,
  countOverview,
  dataModeOf,
  displayHeadline,
  formatEtHms,
  formatSince,
  formatUtcShort,
  sortRows,
  staleState,
  transitionRefreshDelayMs,
} from "@/lib/ui/format";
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

/**
 * Polls `url` every POLL_MS. When `refreshAt` (an ISO instant) is near, one extra load runs shortly
 * after it. The extra load has its own effect so a changing `refreshAt` never restarts the interval.
 */
function usePolled<T>(
  url: string,
  parse: (value: unknown) => T | null,
  label: string,
  refreshAt: string | null = null,
): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receivedAt, setReceivedAt] = useState<number | null>(null);
  const loadRef = useRef<(() => void) | null>(null);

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

    loadRef.current = load;
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      active = false;
      loadRef.current = null;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [url, parse, label]);

  useEffect(() => {
    const delay = transitionRefreshDelayMs(refreshAt, Date.now());
    if (delay === null) return undefined;
    const timer = window.setTimeout(() => {
      loadRef.current?.();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [refreshAt]);

  return { data, error, receivedAt };
}

export function Dashboard() {
  // The instant of the next phase change in the session in use. Both polls refetch just after it.
  // It lives in state because the session in use depends on the data these polls return.
  const [transitionAt, setTransitionAt] = useState<string | null>(null);
  const assetsPoll = usePolled<AssetsResponseJson>("/api/assets", parseAssets, "assets", transitionAt);
  const sessionPoll = usePolled<MarketSessionJson>("/api/market-session", parseSession, "market-session", transitionAt);
  const nextAtIso = (sessionPoll.data ?? assetsPoll.data?.session ?? null)?.nextTransition?.at ?? null;
  useEffect(() => {
    setTransitionAt(nextAtIso);
  }, [nextAtIso]);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [liveText, setLiveText] = useState("");
  const [liveNonce, setLiveNonce] = useState(0);
  const seen = useRef<{ error: string | null; states: Map<string, string> } | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const error = assetsPoll.error;
    const previous = seen.current;
    const messages: string[] = [];
    if (previous === null) {
      if (error !== null) messages.push(error);
    } else if (previous.error === null && error !== null) {
      messages.push(error);
    } else if (previous.error !== null && error === null) {
      messages.push("Refresh recovered.");
    } else if (previous.error !== null && error !== null && previous.error !== error) {
      messages.push(error);
    }

    const states = new Map<string, string>();
    for (const row of assetsPoll.data?.rows ?? []) {
      const symbol = row.listing.tokenSymbol;
      const state = row.report.riskState;
      states.set(symbol, state);
      if (previous !== null) {
        const before = previous.states.get(symbol);
        if (before !== undefined && before !== state) messages.push(`${symbol} state changed to ${state}`);
      }
    }
    seen.current = { error, states };
    if (messages.length > 0) {
      setLiveText(messages.join(". "));
      setLiveNonce((value) => value + 1);
    }
  }, [assetsPoll.data, assetsPoll.error]);

  const assets = assetsPoll.data;
  const sorted = useMemo(() => (assets === null ? [] : sortRows(assets.rows)), [assets]);
  const selected = sorted.find((row) => row.listing.id === selectedId) ?? sorted[0] ?? null;
  const resolvedId = selected === null ? null : selected.listing.id;
  const liveRegion = (
    <div className="sr-only" aria-live="polite">
      <span key={liveNonce}>{liveText}</span>
    </div>
  );

  if (assets === null && assetsPoll.error === null) {
    return (
      <main className="status-screen">
        {liveRegion}
        <p className="status-line">Loading market data...</p>
      </main>
    );
  }

  if (assets === null) {
    return (
      <main className="status-screen">
        {liveRegion}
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
  const evalNow = assets.replay === null ? now : new Date(assets.evaluatedAt);
  const next = session.nextTransition;
  const overview = countOverview(assets.rows);
  const freshness = staleState(assets.generatedAt, assetsPoll.error, now, POLL_MS);
  const lastOkClock = formatEtHms(assets.generatedAt);
  const staleBanner =
    freshness.reason === "error"
      ? `Refresh failed: ${assetsPoll.error ?? "request failed"}. Showing data from ${lastOkClock}, retrying every 60s.`
      : `No fresh data since ${lastOkClock}, retrying every 60s.`;
  const bellAgo =
    session.phase !== "REGULAR" && session.lastRegularClose !== null
      ? formatSince(now.getTime() - Date.parse(session.lastRegularClose))
      : null;

  return (
    <main className="screen">
      {liveRegion}
      <CommandBar
        clock={advanceNyClock(session.nyTime, elapsed)}
        phase={session.phase}
        nextPhase={next === null ? null : next.phase}
        nextAt={next === null ? null : next.at}
        nowMs={now.getTime()}
        dataMode={dataModeOf(assets.telemetry)}
        replayBadge={
          assets.replay === null ? null : `REPLAY \u00B7 captured ${formatUtcShort(assets.replay.capturedAt)}`
        }
        bellAgo={bellAgo}
        staleClock={freshness.stale ? lastOkClock : null}
      />
      {assets.snapshotNotice !== null ? <div className="banner">{assets.snapshotNotice}</div> : null}
      {freshness.stale ? <div className="banner">{staleBanner}</div> : null}
      <p className="headline">
        {displayHeadline(assets.rows, assets.evaluatedSession, evalNow, assets.replay, assets.evaluatedAt)}
      </p>
      <section className="overview" aria-label="Overview">
        <div className="overview-cell">
          <div className="kicker">ASSETS MONITORED</div>
          <div className="overview-value">{overview.monitored}</div>
        </div>
        <div className="overview-cell">
          <div className="kicker">ALERT</div>
          <div className={overview.alert > 0 ? "overview-value alert-num" : "overview-value muted-num"}>{overview.alert}</div>
        </div>
        <div className="overview-cell">
          <div className="kicker">WATCH</div>
          <div className={overview.watch > 0 ? "overview-value warn-num" : "overview-value muted-num"}>{overview.watch}</div>
        </div>
        <div className="overview-cell">
          <div className="kicker">STALE / INSUFFICIENT</div>
          <div className={overview.staleOrInsufficient > 0 ? "overview-value stale-num" : "overview-value"}>
            {overview.staleOrInsufficient}
          </div>
        </div>
      </section>
      <div className="workspace">
        <RadarTable rows={sorted} selectedId={resolvedId} now={evalNow} onSelect={setSelectedId} />
        <DetailPanel row={selected} now={evalNow} />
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

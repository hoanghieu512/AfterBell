"use client";

import { useState } from "react";
import {
  firstReportedPool,
  formatCompactUsd,
  formatEt,
  formatUsdPrice,
  indicativeLiquidityLabel,
  indicativeLiquidityShare,
  priceTypeLabel,
  referenceClock,
  shortMint,
} from "@/lib/ui/format";
import type { AssetRowJson } from "@/lib/ui/types";

const QUICK_AMOUNTS = [
  { label: "$1K", amount: 1_000 },
  { label: "$5K", amount: 5_000 },
  { label: "$10K", amount: 10_000 },
] as const;

const DISCLAIMER =
  "Indicative only. Not an executable quote; actual execution depends on route, pool type and timing.";

function signalClass(severity: string): string {
  if (severity === "critical") return "signal-line signal-critical";
  if (severity === "warning") return "signal-line signal-warning";
  return "signal-line signal-info";
}

function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return "<0.01%";
  return `${share.toFixed(2)}%`;
}

function chainLabel(chain: string): string {
  if (chain.length === 0) return chain;
  return chain.charAt(0).toUpperCase() + chain.slice(1).toLowerCase();
}

export function DetailPanel({ row, now }: { row: AssetRowJson | null; now: Date }) {
  const [amount, setAmount] = useState(5_000);
  if (row === null) {
    return (
      <aside className="detail">
        <p>No asset selected.</p>
      </aside>
    );
  }

  const pools = row.report.pools ?? [];
  const signals = row.report.signals ?? [];
  const pool = firstReportedPool(pools);
  const share = indicativeLiquidityShare(amount, pool?.liquidityUsd ?? null);
  const label = indicativeLiquidityLabel(share);
  const fill = share === null ? 0 : (Math.min(Math.max(share, 0), 10) / 10) * 100;
  const shareText = share === null ? "N/A" : formatShare(share);
  const dex = pool?.dexName ?? null;
  const orderText =
    dex === null
      ? `Order is ${shareText} of the largest pool's liquidity`
      : `Order is ${shareText} of the largest pool's liquidity (${dex})`;
  const reference = row.report.referencePrice;
  const onchain = row.report.onchainPrice;
  const aggregate = row.aggregatePrice;

  return (
    <aside className="detail" aria-label="Asset detail">
      <h1 className="token-name">{row.listing.tokenName}</h1>
      <p>{row.listing.issuer}</p>
      <p className="sub">{chainLabel(row.listing.chain)}</p>
      <p className="sub mint" title={row.listing.contractAddress}>
        {shortMint(row.listing.contractAddress)}
      </p>

      <section className="block">
        <h2>Prices</h2>
        <div className="price-grid">
          <div>
            <div className="kicker">Reference</div>
            <div className="price-value">{formatUsdPrice(reference.priceUsd)}</div>
            <div className="sub">{priceTypeLabel(reference.priceType)}</div>
            <div className="sub">{reference.source}</div>
            <time className="sub" dateTime={reference.sourceTimestamp ?? undefined}>
              {referenceClock(reference.priceType, reference.sourceTimestamp, now)}
            </time>
          </div>
          <div>
            <div className="kicker">On-chain</div>
            <div className="price-value">{formatUsdPrice(onchain.priceUsd)}</div>
            <div className="sub">{onchain.source}</div>
            <time className="sub" dateTime={onchain.sourceTimestamp ?? undefined}>
              {formatEt(onchain.sourceTimestamp)}
            </time>
          </div>
          <div>
            <div className="kicker">Tokenized aggregate (context only, not a reference)</div>
            <div className="price-value">{formatUsdPrice(aggregate.priceUsd)}</div>
            <div className="sub">{aggregate.source}</div>
            <time className="sub" dateTime={aggregate.sourceTimestamp ?? undefined}>
              {formatEt(aggregate.sourceTimestamp)}
            </time>
          </div>
        </div>
      </section>

      <section className="block">
        <h2>Signals</h2>
        {signals.length === 0 ? (
          <p className="sub">No configured warning signals.</p>
        ) : (
          signals.map((signal, index) => (
            <p key={`${signal.code}-${index}`} className={signalClass(signal.severity)}>
              {signal.message}
            </p>
          ))
        )}
      </section>

      <section className="block">
        <h2>Pools (sorted by liquidity)</h2>
        {pools.length === 0 ? (
          <p className="sub">No pools reported.</p>
        ) : (
          <>
            <div className="pool-row pool-head">
              <span>DEX</span>
              <span>LIQUIDITY</span>
              <span>24H VOLUME</span>
            </div>
            {pools.slice(0, 5).map((item, index) => (
              <div className="pool-row" key={`${item.poolAddress}-${index}`} title={item.poolAddress}>
                <span>{item.dexName ?? "n/a"}</span>
                <span>{formatCompactUsd(item.liquidityUsd)}</span>
                <span>{formatCompactUsd(item.volume24hUsd)}</span>
              </div>
            ))}
          </>
        )}
      </section>

      <section className="block">
        <h2>Indicative liquidity check</h2>
        <div className="order-row">
          <label htmlFor="order-size">Order size USD</label>
          <input
            id="order-size"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={amount === 0 ? "" : String(amount)}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "") {
                setAmount(0);
                return;
              }
              if (!/^\d{1,12}$/.test(next)) return;
              setAmount(Number.parseInt(next, 10));
            }}
          />
          {QUICK_AMOUNTS.map((option) => (
            <button
              key={option.amount}
              type="button"
              aria-pressed={amount === option.amount}
              onClick={() => setAmount(option.amount)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="order-text">{orderText}</p>
        <div className="meter" aria-hidden="true">
          <div className="meter-track">
            <div className={shareTone(share)} style={{ width: `${fill}%` }} />
            <span className="meter-mark" style={{ left: "10%" }} />
            <span className="meter-mark" style={{ left: "50%" }} />
          </div>
          <div className="meter-scale">
            <span style={{ left: "10%" }}>1%</span>
            <span style={{ left: "50%" }}>5%</span>
          </div>
        </div>
        <p>{label}</p>
        <p className="disclaimer">{DISCLAIMER}</p>
      </section>
    </aside>
  );
}

function shareTone(share: number | null): string {
  if (share === null) return "meter-fill";
  if (share < 1) return "meter-fill fill-small";
  if (share < 5) return "meter-fill fill-material";
  return "meter-fill fill-large";
}

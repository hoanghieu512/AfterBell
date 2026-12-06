"use client";

import { Fragment } from "react";
import {
  firstReportedPool,
  formatAge,
  formatCompactUsd,
  formatSignedPct,
  formatUsdPrice,
  referenceLabel,
  totalVolume24h,
} from "@/lib/ui/format";
import type { AssetRowJson } from "@/lib/ui/types";

function riskClass(state: string): string {
  if (state === "NORMAL") return "chip chip-normal";
  if (state === "WATCH") return "chip chip-watch";
  if (state === "ALERT") return "chip chip-alert";
  return "chip chip-insufficient";
}

function premiumClass(state: string): string {
  if (state === "NORMAL") return "premium premium-normal";
  if (state === "WATCH") return "premium premium-watch";
  if (state === "ALERT") return "premium premium-alert";
  return "premium premium-insufficient";
}

function severityClass(severity: string): string {
  if (severity === "critical") return "tag tag-critical";
  if (severity === "warning") return "tag tag-warning";
  return "tag tag-info";
}

function basisText(basis: string | null | undefined): string | null {
  if (basis === "LIVE_TRADFI") return "vs Live TradFi";
  if (basis === "LAST_OFFICIAL_CLOSE") return "vs Last Close";
  return null;
}

function ageLine(iso: string | null, now: Date): string {
  if (iso === null) return "no timestamp";
  const age = formatAge(iso, now);
  return age === "N/A" ? "no timestamp" : `age ${age}`;
}

export function RadarTable({
  rows,
  selectedId,
  now,
  onSelect,
}: {
  rows: readonly AssetRowJson[];
  selectedId: string | null;
  now: Date;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="radar">
      <table>
        <thead>
          <tr>
            <th>STATE</th>
            <th>ASSET</th>
            <th className="numcol">REFERENCE</th>
            <th className="numcol">ON-CHAIN</th>
            <th className="numcol">PREMIUM / DISCOUNT</th>
            <th className="numcol">TOP POOL LIQ.</th>
            <th className="numcol">24H VOL (ALL POOLS)</th>
            <th>SIGNALS</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = row.listing.id;
            const pool = firstReportedPool(row.report.pools ?? []);
            const basis = basisText(row.report.premiumBasis);
            const signals = row.report.signals ?? [];
            return (
              <tr
                key={id}
                tabIndex={0}
                aria-selected={id === selectedId}
                aria-label={`${row.listing.tokenSymbol} ${row.underlying.symbol}`}
                onClick={() => onSelect(id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onSelect(id);
                  }
                }}
              >
                <td>
                  <span className={riskClass(row.report.riskState)}>{row.report.riskState}</span>
                </td>
                <td>
                  <div className="symbol">{row.listing.tokenSymbol}</div>
                  <div className="sub">{`${row.underlying.symbol} \u00B7 ${row.listing.issuer}`}</div>
                </td>
                <td className="numcol">
                  <div>{formatUsdPrice(row.report.referencePrice.priceUsd)}</div>
                  <div className="sub">
                    {referenceLabel(row.report.referencePrice.priceType, row.report.referencePrice.sourceTimestamp, now)}
                  </div>
                </td>
                <td className="numcol">
                  <div>{formatUsdPrice(row.report.onchainPrice.priceUsd)}</div>
                  <div className="sub">{ageLine(row.report.onchainPrice.sourceTimestamp, now)}</div>
                </td>
                <td className="numcol">
                  <div className={premiumClass(row.report.riskState)}>{formatSignedPct(row.report.premiumPct)}</div>
                  {row.report.premiumPct !== null && basis !== null ? <div className="sub">{basis}</div> : null}
                </td>
                <td className="numcol">
                  <div>{pool === null ? "N/A" : formatCompactUsd(pool.liquidityUsd)}</div>
                  {pool !== null ? <div className="sub">{pool.dexName ?? "n/a"}</div> : null}
                </td>
                <td className="numcol">{formatCompactUsd(totalVolume24h(row.report.pools ?? []))}</td>
                <td className="signals-cell">
                  <div className="signals">
                    {signals.map((signal, index) => (
                      <span key={`${signal.code}-${index}`} className={severityClass(signal.severity)} title={signal.message}>
                        {signal.code.split("_").map((part, partIndex, parts) => (
                          <Fragment key={`${signal.code}-${index}-${partIndex}`}>
                            {part}
                            {partIndex < parts.length - 1 ? "_" : null}
                            {partIndex < parts.length - 1 ? <wbr /> : null}
                          </Fragment>
                        ))}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 ? <p className="empty-note">No assets returned.</p> : null}
    </div>
  );
}

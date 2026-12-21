"use client";

import { useState } from "react";
import type { DashboardState } from "@/lib/state";

const ETH_BLOCK_S = 12;

/**
 * "If this ran on Ethereum": the measured Monad numbers next to an ESTIMATE for Ethereum.
 * Gas price and ETH price are assumptions the presenter can edit; nothing here is fetched from Ethereum.
 */
export function EthPanel({ s }: { s: DashboardState }) {
  const [gwei, setGwei] = useState(2);
  const [ethUsd, setEthUsd] = useState(3000);

  const withGas = s.batches.filter((b) => b.gasUsed);
  const avgGas = withGas.length ? withGas.reduce((t, b) => t + Number(b.gasUsed), 0) / withGas.length : 0;
  const avgPriceWei = withGas.length ? withGas.reduce((t, b) => t + Number(b.gasPrice ?? 0), 0) / withGas.length : 0;
  const n = s.batchCount;

  const monadSeconds = s.blockTime !== undefined ? n * s.blockTime : undefined;
  const ethSeconds = n * ETH_BLOCK_S;
  const monadCostMon = (n * avgGas * avgPriceWei) / 1e18;
  const ethCostUsd = (n * avgGas * gwei * 1e-9) * ethUsd;
  const perQueryUsd = n ? ethCostUsd / n : 0;

  return (
    <section className="card eth">
      <h2>If this ran on Ethereum (estimate)</h2>
      <div className="eth-grid">
        <div />
        <div className="eth-h">Monad (measured)</div>
        <div className="eth-h">Ethereum (estimate)</div>

        <div className="muted">{n} verified batches, one after another</div>
        <div className="eth-v">{monadSeconds !== undefined ? fmtTime(monadSeconds) : "…"}</div>
        <div className="eth-v tone-warn">{fmtTime(ethSeconds)}</div>

        <div className="muted">block time</div>
        <div className="eth-v">{s.blockTime !== undefined ? `${s.blockTime.toFixed(2)} s` : "…"}</div>
        <div className="eth-v">~{ETH_BLOCK_S} s</div>

        <div className="muted">gas per batch (avg of last {withGas.length})</div>
        <div className="eth-v">{avgGas ? Math.round(avgGas).toLocaleString("en-US") : "…"}</div>
        <div className="eth-v">same contract, same gas</div>

        <div className="muted">total fees</div>
        <div className="eth-v">{avgGas ? `${monadCostMon.toPrecision(3)} MON` : "…"}</div>
        <div className="eth-v tone-warn">{avgGas ? `$${ethCostUsd.toFixed(2)}` : "…"}</div>

        <div className="muted">fee per verified price</div>
        <div className="eth-v muted">testnet MON</div>
        <div className="eth-v tone-warn">{avgGas ? `$${perQueryUsd.toFixed(3)}` : "…"}</div>
      </div>
      <div className="eth-assume muted">
        Assumptions for the estimate:{" "}
        <label>
          gas price <input type="number" min={0} step={0.5} value={gwei} onChange={(e) => setGwei(Number(e.target.value))} /> gwei
        </label>{" "}
        <label>
          · ETH price $<input type="number" min={0} step={100} value={ethUsd} onChange={(e) => setEthUsd(Number(e.target.value))} />
        </label>
        . Ethereum time counts one ~{ETH_BLOCK_S} s block per batch and ignores finality (~13 min). Monad gas is
        what the receipts charged (the full gas limit); Ethereum would charge only gas used, so its fee here is an
        upper bound. Illustrative, not a quote.
      </div>
    </section>
  );
}

function fmtTime(s: number): string {
  if (s < 90) return `${s.toFixed(1)} s`;
  if (s < 3600) return `${(s / 60).toFixed(1)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

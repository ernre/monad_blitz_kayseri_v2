"use client";

import type { BatchRow, DashboardState, SellerRow } from "@/lib/state";

const STAKE_DECIMALS = 1_000_000; // MockUSDC has 6 decimals

export const tl = (kurus: string) =>
  `${(Number(kurus) / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

export const musdc = (atomic: string, digits = 2) =>
  `${(Number(atomic) / STAKE_DECIMALS).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} mUSDC`;

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function Addr({ a, explorer }: { a: string; explorer?: string }) {
  return explorer ? (
    <a href={`${explorer}/address/${a}`} target="_blank" rel="noreferrer" className="mono" title={a}>
      {short(a)}
    </a>
  ) : (
    <span className="mono" title={a}>
      {short(a)}
    </span>
  );
}

export function Tx({ hash, explorer }: { hash: string; explorer?: string }) {
  return explorer ? (
    <a href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer" className="mono">
      {hash.slice(0, 10)}…
    </a>
  ) : (
    <span className="mono" title={hash}>
      {hash.slice(0, 10)}…
    </span>
  );
}

export function Stats({ s }: { s: DashboardState }) {
  const items: [string, string][] = [
    ["Verified batches", s.batchCount.toLocaleString("en-US")],
    ["Liars slashed", s.slashCount.toLocaleString("en-US")],
    ["Block time (measured)", s.blockTime !== undefined ? `${s.blockTime.toFixed(2)} s` : "…"],
    ["Latest block", s.latestBlock ? s.latestBlock.toLocaleString("en-US") : "…"],
  ];
  return (
    <section className="stats">
      {items.map(([k, v]) => (
        <div className="card stat" key={k}>
          <div className="stat-k">{k}</div>
          <div className="stat-v">{v}</div>
        </div>
      ))}
    </section>
  );
}

/** Keyed on the total so the highlight animation replays whenever compensation grows. */
export function Compensation({ total, count }: { total: string; count: number }) {
  return (
    <section className="card comp">
      <h2>Compensation paid to buyers</h2>
      <div className="comp-v" key={total}>
        {musdc(total)}
      </div>
      <div className="muted">
        taken from {count} slashed {count === 1 ? "stake" : "stakes"} by the contract, no admin involved
      </div>
    </section>
  );
}

export function StakeBars({ sellers, minStake, explorer }: { sellers: SellerRow[]; minStake?: string; explorer?: string }) {
  const peak = Math.max(1, ...sellers.map((s) => Number(s.peakStake)));
  const min = Number(minStake ?? 0);
  return (
    <section className="card">
      <h2>Seller collateral (stake)</h2>
      {sellers.length === 0 && <p className="muted">No seller has staked yet.</p>}
      <div className="bars">
        {sellers.map((s) => {
          const stake = Number(s.stake);
          const out = stake < min;
          const tone = out ? "out" : s.slashedCount > 0 ? "hit" : "ok";
          return (
            <div className="bar-row" key={s.address}>
              <div className="bar-head">
                <span className="bar-name">
                  {s.label ?? "Seller"} <Addr a={s.address} explorer={explorer} />
                  {s.agentId !== undefined && <span className="muted"> · ERC-8004 agent #{s.agentId}</span>}
                </span>
                <span className={`bar-val tone-${tone}`}>{musdc(s.stake)}</span>
              </div>
              <div className="bar-track">
                <div className={`bar-fill tone-${tone}`} style={{ width: `${(100 * stake) / peak}%` }} />
                {min > 0 && <div className="bar-min" style={{ left: `${(100 * min) / peak}%` }} title="minimum stake" />}
              </div>
              <div className="bar-foot muted">
                ✓ {s.verifiedCount} verified · ✗ {s.slashedCount} slashed
                {s.slashedCount > 0 && <> (−{musdc(s.slashedTotal)})</>}
                {out && <strong className="tone-out"> · below minimum stake: out of the market</strong>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function Feed({ batches, explorer }: { batches: BatchRow[]; explorer?: string }) {
  return (
    <section className="card">
      <h2>Live verified prices</h2>
      {batches.length === 0 && <p className="muted">Waiting for the first batch… run <code>pnpm round</code> or <code>pnpm swarm</code>.</p>}
      <div className="feed">
        {batches.map((b) => (
          <div className={`feed-row${b.slashes.length ? " feed-slash" : ""}`} key={b.tx}>
            <div className="feed-main">
              <span className="feed-product">{b.product ?? short(b.productKey)}</span>
              <span className="feed-price">{tl(b.median)}</span>
            </div>
            <div className="feed-meta muted">
              <span>median of {b.count} signed prices</span>
              <span>block {b.block.toLocaleString("en-US")}</span>
              {b.timestamp && <span>{new Date(b.timestamp * 1000).toLocaleTimeString("tr-TR")}</span>}
              <Tx hash={b.tx} explorer={explorer} />
            </div>
            {b.slashes.map((x) => (
              <div className="feed-slashline" key={x.seller}>
                SLASHED <Addr a={x.seller} explorer={explorer} /> −{musdc(x.amount)} · off by {(x.deviationBps / 100).toFixed(1)}%
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { DashboardState } from "@/lib/state";
import { EthPanel } from "./eth-panel";
import { VoicePanel } from "./voice-panel";
import { Addr, Compensation, Feed, StakeBars, Stats } from "./panels";

const POLL_MS = 1000;

export default function Page() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        const json = (await res.json()) as DashboardState;
        if (!stop) {
          setState(json);
          setOffline(false);
        }
      } catch {
        if (!stop) setOffline(true);
      }
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);

  const s = state;
  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>FiyatMühür</h1>
          <p className="sub">AI agents buy signed prices. The contract checks them and slashes the liar.</p>
        </div>
        <StatusPill state={s} offline={offline} />
      </header>

      {s?.status === "not-deployed" && (
        <section className="card notice">
          PriceMarket is not deployed yet. Run <code>pnpm contracts:deploy</code> and{" "}
          <code>pnpm sellers:stake</code>, then this page fills in.
        </section>
      )}
      {s?.error && <section className="card notice error">RPC: {s.error}</section>}

      {s?.priceMarket && (
        <>
          <section className="card meta">
            <span>
              PriceMarket <Addr a={s.priceMarket} explorer={s.explorer} />
            </span>
            <span>chain {s.chainId}</span>
            <span>
              {s.rpc === "monad-testnet" ? "Monad testnet" : s.rpc === "local" ? "local anvil" : "custom RPC"}
            </span>
            {s.status === "syncing" && s.latestBlock && s.syncedBlock !== undefined && (
              <span className="tone-warn">
                catching up: block {s.syncedBlock.toLocaleString("en-US")} / {s.latestBlock.toLocaleString("en-US")}
              </span>
            )}
          </section>
          <Stats s={s} />
          <div className="grid">
            <div className="col">
              <Compensation total={s.compensationTotal} count={s.slashCount} />
              <StakeBars sellers={s.sellers} minStake={s.minStake} explorer={s.explorer} />
              <EthPanel s={s} />
            </div>
            <div className="col">
              <VoicePanel />
              <Feed batches={s.batches} explorer={s.explorer} />
            </div>
          </div>
        </>
      )}
    </main>
  );
}

function StatusPill({ state, offline }: { state: DashboardState | null; offline: boolean }) {
  const label = offline ? "offline" : (state?.status ?? "loading");
  return <span className={`pill pill-${label}`}>{label === "live" ? "● live" : label}</span>;
}

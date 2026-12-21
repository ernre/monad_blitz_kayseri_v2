"use client";

import { useEffect, useState } from "react";
import type { DashboardState } from "@/lib/state";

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

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>FiyatMühür</h1>
          <p className="sub">AI agents buy signed prices. The contract checks them and slashes the liar.</p>
        </div>
        <StatusPill state={state} offline={offline} />
      </header>

      {state?.status === "not-deployed" && (
        <section className="card notice">
          PriceMarket is not deployed yet. Run <code>pnpm contracts:deploy</code> and{" "}
          <code>pnpm sellers:stake</code>, then this page fills in.
        </section>
      )}
      {state?.status === "error" && <section className="card notice error">{state.error}</section>}

      {state?.priceMarket && (
        <section className="card meta">
          <span>
            PriceMarket <Addr a={state.priceMarket} explorer={state.explorer} />
          </span>
          <span>chain {state.chainId}</span>
          <span>{state.rpc === "monad-testnet" ? "Monad testnet" : state.rpc === "local" ? "local anvil" : "custom RPC"}</span>
        </section>
      )}
    </main>
  );
}

function StatusPill({ state, offline }: { state: DashboardState | null; offline: boolean }) {
  const label = offline ? "offline" : (state?.status ?? "loading");
  return <span className={`pill pill-${label}`}>{label === "live" ? "● live" : label}</span>;
}

export function Addr({ a, explorer }: { a: string; explorer?: string }) {
  const short = `${a.slice(0, 6)}…${a.slice(-4)}`;
  return explorer ? (
    <a href={`${explorer}/address/${a}`} target="_blank" rel="noreferrer" className="mono">
      {short}
    </a>
  ) : (
    <span className="mono" title={a}>
      {short}
    </span>
  );
}

import { NextResponse } from "next/server";
import { CHAIN_ID, EXPLORER_URL } from "@fiyatmuhur/shared";
import { loadDeployments, rpcUrl } from "@/lib/config";
import { getIndexer } from "@/lib/indexer";
import type { DashboardState } from "@/lib/state";

export const dynamic = "force-dynamic";

function rpcKind(url: string): DashboardState["rpc"] {
  if (url.includes("monad")) return "monad-testnet";
  if (url.includes("127.0.0.1") || url.includes("localhost")) return "local";
  return "custom";
}

export async function GET() {
  const base: DashboardState = {
    status: "not-deployed",
    chainId: CHAIN_ID,
    rpc: rpcKind(rpcUrl()),
    batches: [],
    batchCount: 0,
    sellers: [],
    compensationTotal: "0",
    slashCount: 0,
    updatedAt: Date.now(),
  };
  try {
    const d = loadDeployments();
    if (!d) return NextResponse.json(base);
    return NextResponse.json({
      ...base,
      priceMarket: d.priceMarket,
      stakeToken: d.stakeToken,
      deployBlock: d.deployBlock,
      explorer: base.rpc === "monad-testnet" ? EXPLORER_URL : undefined,
      ...getIndexer(d).snapshot(),
    } satisfies DashboardState);
  } catch (err) {
    return NextResponse.json({ ...base, status: "error", error: err instanceof Error ? err.message : String(err) });
  }
}

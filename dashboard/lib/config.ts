// Server-only configuration. Reads the repo-root .env for RPC_URL / DEPLOYMENTS_FILE / SELLER_URLS only;
// nothing from it is sent to the browser except the public values in DashboardConfig.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { getAddress } from "viem";
import { CHAIN_ID, DEFAULT_RPC_URL, SELLER_PORTS, productKey, type Deployments } from "@fiyatmuhur/shared";

// `pnpm --filter @fiyatmuhur/dashboard dev` runs in dashboard/, so the repo root is one level up.
export const REPO_ROOT = resolve(/*turbopackIgnore: true*/ process.cwd(), "..");
loadEnv({ path: resolve(/*turbopackIgnore: true*/ REPO_ROOT, ".env"), quiet: true });

export function rpcUrl(): string {
  return process.env.RPC_URL || DEFAULT_RPC_URL;
}

export function deploymentsFile(): string {
  const f = process.env.DEPLOYMENTS_FILE || "shared/deployments.json";
  return isAbsolute(f) ? f : resolve(/*turbopackIgnore: true*/ REPO_ROOT, f);
}

/** null until the contracts are deployed (PR-3 testnet step). */
export function loadDeployments(): Deployments | null {
  const file = deploymentsFile();
  if (!existsSync(file)) return null;
  const d = JSON.parse(readFileSync(file, "utf8")) as Deployments;
  if (d.chainId !== CHAIN_ID) throw new Error(`${file} is for chain ${d.chainId}, expected ${CHAIN_ID}`);
  return { ...d, priceMarket: getAddress(d.priceMarket), stakeToken: getAddress(d.stakeToken) };
}

export function sellerUrls(): string[] {
  return (process.env.SELLER_URLS || SELLER_PORTS.map((p) => `http://127.0.0.1:${p}`).join(","))
    .split(",")
    .map((u) => u.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/** productKey -> product name, from the sellers' mock dataset. */
export function loadCatalogNames(): Record<string, string> {
  const file = resolve(/*turbopackIgnore: true*/ REPO_ROOT, "agents/seller/data/prices.json");
  if (!existsSync(file)) return {};
  const raw = JSON.parse(readFileSync(file, "utf8")) as {
    products: { site: string; productCode: string; variant: string; name: string }[];
  };
  return Object.fromEntries(
    raw.products.map((p) => [productKey(p.site, p.productCode, p.variant).toLowerCase(), `${p.name} (${p.site})`]),
  );
}

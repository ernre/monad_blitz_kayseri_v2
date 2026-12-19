import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CHAIN_ID, SELLER_PORTS, type Deployments } from "@fiyatmuhur/shared";

const ROOT = resolve(import.meta.dirname, "../../..");
loadEnv({ path: resolve(ROOT, ".env"), quiet: true });

export type SellerConfig = {
  /** 1, 2 or 3: picks SELLER_PK_<index> and the port. */
  index: number;
  port: number;
  account: PrivateKeyAccount;
  /** Inflate prices (demo liar). */
  lie: boolean;
  /** PriceMarket address used as EIP-712 verifyingContract; null until deployed. */
  market: Address | null;
  chainId: number;
};

/**
 * PriceMarket address: PRICE_MARKET_ADDRESS from the environment, else shared/deployments.json
 * (written by the deploy step), else null.
 */
export function resolveMarket(): Address | null {
  const fromEnv = process.env.PRICE_MARKET_ADDRESS;
  if (fromEnv) {
    if (!isAddress(fromEnv)) throw new Error("PRICE_MARKET_ADDRESS is not an address");
    return getAddress(fromEnv);
  }
  const file = resolve(ROOT, "shared/deployments.json");
  if (!existsSync(file)) return null;
  const d = JSON.parse(readFileSync(file, "utf8")) as Deployments;
  return getAddress(d.priceMarket);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): SellerConfig {
  const index = Number(env.SELLER_INDEX ?? "1");
  if (![1, 2, 3].includes(index)) throw new Error("SELLER_INDEX must be 1, 2 or 3");
  const pk = env[`SELLER_PK_${index}`];
  if (!pk) throw new Error(`SELLER_PK_${index} is missing in .env (run \`pnpm wallets\`)`);
  return {
    index,
    port: Number(env.PORT ?? SELLER_PORTS[index - 1]),
    account: privateKeyToAccount(pk as Hex),
    lie: env.LIE === "true",
    market: resolveMarket(),
    chainId: CHAIN_ID,
  };
}

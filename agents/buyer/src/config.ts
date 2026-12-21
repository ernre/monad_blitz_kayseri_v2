import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createPublicClient, createWalletClient, http, nonceManager, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { SELLER_PORTS, monadTestnet, rpcUrl, type Deployments } from "@fiyatmuhur/shared";
import { REPO_ROOT, loadDeployments } from "@fiyatmuhur/shared/node";

loadEnv({ path: resolve(REPO_ROOT, ".env"), quiet: true });

export function loadBuyer(env: NodeJS.ProcessEnv = process.env) {
  const pk = env.BUYER_PK;
  if (!pk) throw new Error("BUYER_PK is missing in .env (run `pnpm wallets`)");
  // nonceManager: safe if several submitBatch calls are in flight from this wallet.
  const account = privateKeyToAccount(pk as Hex, { nonceManager });
  const transport = http(rpcUrl(), { batch: false });
  const publicClient = createPublicClient({ chain: monadTestnet, transport, pollingInterval: 100 });
  const wallet = createWalletClient({ account, chain: monadTestnet, transport });
  const deployments: Deployments = loadDeployments(env);
  const sellerUrls = (env.SELLER_URLS || SELLER_PORTS.map((p) => `http://127.0.0.1:${p}`).join(","))
    .split(",")
    .map((u) => u.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return { account, publicClient, wallet, deployments, sellerUrls, paid: env.NO_PAYMENT !== "true" };
}

export type Buyer = ReturnType<typeof loadBuyer>;

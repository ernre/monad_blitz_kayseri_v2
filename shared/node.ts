// Node-only helpers (file system). Not exported from index.ts so the dashboard bundle stays browser-safe.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { getAddress } from "viem";
import { CHAIN_ID } from "./constants";
import type { Deployments } from "./types";

export const REPO_ROOT = resolve(import.meta.dirname, "..");

/** DEPLOYMENTS_FILE (relative to the repo root) or shared/deployments.json. */
export function deploymentsPath(env: NodeJS.ProcessEnv = process.env): string {
  const file = env.DEPLOYMENTS_FILE || "shared/deployments.json";
  return isAbsolute(file) ? file : resolve(REPO_ROOT, file);
}

export function loadDeployments(env: NodeJS.ProcessEnv = process.env): Deployments {
  const file = deploymentsPath(env);
  if (!existsSync(file)) throw new Error(`${file} not found: deploy first (pnpm contracts:deploy)`);
  const d = JSON.parse(readFileSync(file, "utf8")) as Deployments;
  if (d.chainId !== CHAIN_ID) throw new Error(`${file} is for chain ${d.chainId}, expected ${CHAIN_ID}`);
  return { ...d, priceMarket: getAddress(d.priceMarket), stakeToken: getAddress(d.stakeToken) };
}

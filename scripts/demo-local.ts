// Backup demo: the whole stack on a local anvil that behaves like Monad testnet (chain id 10143, charges the
// full gas limit). No faucets, no x402 facilitator (sellers answer without payment). Ctrl+C stops everything.
//   pnpm demo:local
// then in another terminal: pnpm local:round "iphone 16"   or   pnpm local:swarm --rounds 3
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createConnection } from "node:net";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createPublicClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "@fiyatmuhur/shared";
import { REPO_ROOT } from "@fiyatmuhur/shared/node";
import { LOCAL_ENV, LOCAL_RPC } from "./local-env";

loadEnv({ path: resolve(REPO_ROOT, ".env"), quiet: true });
const env = { ...process.env, ...LOCAL_ENV, NEXT_TELEMETRY_DISABLED: "1" };
const children: ChildProcess[] = [];

function portInUse(port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = createConnection({ port, host: "127.0.0.1" });
    s.once("connect", () => (s.destroy(), done(true)));
    s.once("error", () => done(false));
  });
}

/** Long-running process in its own process group, output prefixed. */
function start(tag: string, cmd: string, args: string[], extraEnv: Record<string, string> = {}, cwd = REPO_ROOT) {
  const child = spawn(cmd, args, { cwd, env: { ...env, ...extraEnv }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const relay = (out: NodeJS.WriteStream) => (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n")) if (line.trim()) out.write(`[${tag}] ${line}\n`);
  };
  child.stdout?.on("data", relay(process.stdout));
  child.stderr?.on("data", relay(process.stderr));
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`[${tag}] exited (${code}); stopping the stack`);
      stop(1);
    }
  });
  children.push(child);
  return child;
}

function run(label: string, args: string[]) {
  console.log(`\n== ${label}`);
  const r = spawnSync("pnpm", ["-s", ...args], { cwd: REPO_ROOT, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${label} failed`);
}

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    try {
      if (c.pid) process.kill(-c.pid, "SIGTERM"); // whole group (next dev has children)
    } catch {
      // already gone
    }
  }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

async function waitFor(check: () => Promise<boolean>, what: string, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timed out waiting for ${what}`);
}

try {
  const busy = [];
  for (const p of [8545, 3000, 4000, 4001, 4002, 4003]) if (await portInUse(p)) busy.push(p);
  if (busy.length) throw new Error(`ports already in use: ${busy.join(", ")} (stop the other stack first)`);

  const keys = ["DEPLOYER_PK", "BUYER_PK", "SELLER_PK_1", "SELLER_PK_2", "SELLER_PK_3"];
  const missing = keys.filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`${missing.join(", ")} missing in .env: run pnpm wallets`);

  console.log("== anvil on :8545 as chain 10143 (charges the full gas limit, like Monad)");
  start("anvil", "anvil", ["--chain-id", "10143", "--port", "8545", "--block-time", "1", "--silent"]);
  const client = createPublicClient({ chain: monadTestnet, transport: http(LOCAL_RPC, { retryCount: 0 }) });
  await waitFor(async () => (await client.getChainId()) === 10143, "anvil");

  // Fund the .env wallets with local test MON (anvil cheat RPC; nothing leaves this machine).
  for (const k of keys) {
    const { address } = privateKeyToAccount(process.env[k] as Hex);
    await client.request({ method: "anvil_setBalance" as never, params: [address, "0x56BC75E2D63100000"] as never });
  }

  run("deploy PriceMarket + MockUSDC", ["contracts:deploy"]);
  run("stake 100 mUSDC per seller", ["sellers:stake"]);

  const market = (JSON.parse(readFileSync(resolve(REPO_ROOT, LOCAL_ENV.DEPLOYMENTS_FILE), "utf8")) as { priceMarket: string })
    .priceMarket;
  start("sellers", process.execPath, ["--import", "tsx", "agents/seller/src/start-all.ts"], { PRICE_MARKET_ADDRESS: market });
  start("buyer-api", process.execPath, ["--import", "tsx", "src/api.ts"], {}, resolve(REPO_ROOT, "agents/buyer"));
  start("dashboard", "pnpm", ["exec", "next", "dev", "--port", "3000"], {}, resolve(REPO_ROOT, "dashboard"));

  await waitFor(async () => (await fetch("http://127.0.0.1:4003/health")).ok, "sellers");
  await waitFor(async () => (await fetch("http://127.0.0.1:3000/api/state")).ok, "dashboard", 120_000);

  console.log(`
== local demo stack ready (PriceMarket ${market})
   dashboard   http://localhost:3000
   in another terminal:
     pnpm local:round "iphone 16"
     pnpm local:swarm --products 5 --rounds 3
   Ctrl+C here stops everything.`);
} catch (err) {
  console.error(`\n${err instanceof Error ? err.message : String(err)}`);
  stop(1);
}

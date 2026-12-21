// Deploys MockUSDC + PriceMarket with the deployer key from .env and writes the deployments file.
//   pnpm contracts:deploy                      # Monad testnet (RPC_URL from .env)
//   RPC_URL=http://127.0.0.1:8545 DEPLOYMENTS_FILE=shared/deployments.local.json pnpm contracts:deploy
// The private key goes to forge through the environment, never on the command line or in logs.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { rpcUrl } from "@fiyatmuhur/shared";
import { REPO_ROOT, deploymentsPath, loadDeployments } from "@fiyatmuhur/shared/node";

loadEnv({ path: resolve(REPO_ROOT, ".env"), quiet: true });
if (!process.env.DEPLOYER_PK) throw new Error("DEPLOYER_PK is missing in .env (run `pnpm wallets`)");

const rpc = rpcUrl();
const out = deploymentsPath();
console.log(`deploying to ${rpc} -> ${out}`);

const forge = spawnSync(
  "forge",
  [
    "script",
    "script/Deploy.s.sol:Deploy",
    "--rpc-url",
    rpc,
    "--broadcast",
    // Monad charges the gas limit: keep forge's padding close to estimateGas + 7.5%.
    "--gas-estimate-multiplier",
    "108",
    "--slow",
  ],
  {
    cwd: resolve(REPO_ROOT, "contracts"),
    env: { ...process.env, DEPLOYMENTS_FILE: out },
    stdio: "inherit",
  },
);
if (forge.status !== 0) process.exit(forge.status ?? 1);

const d = loadDeployments();
console.log(`\nPriceMarket ${d.priceMarket}\nMockUSDC    ${d.stakeToken}\nblock       ${d.deployBlock}`);
if (rpc.includes("monad")) console.log(`explorer    https://testnet.monadvision.com/address/${d.priceMarket}`);

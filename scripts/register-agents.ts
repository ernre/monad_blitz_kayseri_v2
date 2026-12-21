// Registers each seller as an ERC-8004 agent and links it in PriceMarket (each seller pays its own gas,
// ~224k for register plus the link). Idempotent: sellers already linked are skipped.
//   pnpm sellers:agents
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEventLogs,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { SELLER_PORTS, monadTestnet, rpcUrl, sendTx } from "@fiyatmuhur/shared";
import { priceMarketAbi } from "@fiyatmuhur/shared/abi";
import { REPO_ROOT, loadDeployments } from "@fiyatmuhur/shared/node";

loadEnv({ path: resolve(REPO_ROOT, ".env"), quiet: true });

// From the ERC-8004 spec (Identity Registry); the deployed contract has these selectors.
const identityAbi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

const d = loadDeployments();
const transport = http(rpcUrl());
const publicClient = createPublicClient({ chain: monadTestnet, transport });
const market = { address: d.priceMarket, abi: priceMarketAbi } as const;

const identity = await publicClient.readContract({ ...market, functionName: "identityRegistry" });
if (identity === "0x0000000000000000000000000000000000000000") {
  console.error("This PriceMarket was deployed without ERC-8004 (no registries on this chain). Nothing to do.");
  process.exit(1);
}

for (const i of [1, 2, 3]) {
  const pk = process.env[`SELLER_PK_${i}`];
  if (!pk) throw new Error(`SELLER_PK_${i} is missing in .env`);
  const account = privateKeyToAccount(pk as Hex);
  const wallet = createWalletClient({ account, chain: monadTestnet, transport });

  const info = await publicClient.readContract({ ...market, functionName: "sellers", args: [account.address] });
  const [, , , , , hasAgent, , linkedId] = info;
  if (hasAgent) {
    console.log(`seller ${i} ${account.address} already linked to ERC-8004 agent #${linkedId}`);
    continue;
  }

  // Minimal registration file, inline as a data: URI (the spec allows any URI).
  const registration = {
    name: `FiyatMühür seller ${i}`,
    description: "Sells EIP-712 signed Turkish e-commerce prices over x402; staked in PriceMarket on Monad.",
    endpoint: `http://127.0.0.1:${SELLER_PORTS[i - 1]}/price`,
  };
  const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(registration)).toString("base64")}`;
  const reg = await sendTx(publicClient, wallet, {
    address: identity,
    abi: identityAbi,
    functionName: "register",
    args: [uri],
  });
  const [registered] = parseEventLogs({ abi: identityAbi, logs: reg.receipt.logs, eventName: "Registered" });
  if (!registered) throw new Error(`no Registered event in ${reg.hash}`);
  const agentId = registered.args.agentId;

  const link = await sendTx(publicClient, wallet, { ...market, functionName: "linkAgent", args: [agentId] });
  console.log(`seller ${i} ${account.address} -> ERC-8004 agent #${agentId} (register ${reg.hash}, link ${link.hash})`);
}

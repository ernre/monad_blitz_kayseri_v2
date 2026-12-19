// Creates .env from .env.example if needed, fills in any empty test keys,
// and prints each role's address (never the keys) so they can be funded.
//
//   pnpm wallets            # generate missing keys, print addresses
//   pnpm wallets --balances # also show MON and USDC balances on Monad testnet

import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, erc20Abi, formatUnits, http, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { USDC_DECIMALS, USDC_TESTNET, monadTestnet } from "@fiyatmuhur/shared";

const ROOT = resolve(import.meta.dirname, "..");
const ENV = resolve(ROOT, ".env");
const EXAMPLE = resolve(ROOT, ".env.example");

const ROLES = [
  ["DEPLOYER_PK", "deployer"],
  ["BUYER_PK", "buyer"],
  ["SELLER_PK_1", "seller 1"],
  ["SELLER_PK_2", "seller 2"],
  ["SELLER_PK_3", "seller 3"],
] as const;

function readVar(text: string, name: string): string | undefined {
  const m = text.match(new RegExp(`^${name}=(.*)$`, "m"));
  return m?.[1]?.trim();
}

function setVar(text: string, name: string, value: string): string {
  const line = `${name}=${value}`;
  const re = new RegExp(`^${name}=.*$`, "m");
  return re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
}

if (!existsSync(ENV)) {
  copyFileSync(EXAMPLE, ENV);
  console.log("created .env from .env.example");
}

let env = readFileSync(ENV, "utf8");
let generated = 0;
const addresses: { role: string; address: `0x${string}` }[] = [];

for (const [name, role] of ROLES) {
  let pk = readVar(env, name);
  if (!pk) {
    pk = generatePrivateKey();
    env = setVar(env, name, pk);
    generated++;
  }
  addresses.push({ role, address: privateKeyToAccount(pk as Hex).address });
}

if (generated > 0) {
  writeFileSync(ENV, env);
  console.log(`generated ${generated} new key(s) in .env`);
} else {
  console.log("all keys already set in .env");
}
// Keys file readable by the owner only.
chmodSync(ENV, 0o600);

if (process.argv.includes("--balances")) {
  const client = createPublicClient({
    chain: monadTestnet,
    transport: http(readVar(env, "RPC_URL") || undefined),
  });
  const usdc = (readVar(env, "USDC_ADDRESS") || USDC_TESTNET) as `0x${string}`;
  const rows = await Promise.all(
    addresses.map(async ({ role, address }) => {
      const [mon, usd] = await Promise.all([
        client.getBalance({ address }),
        client.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      ]);
      return { role, address, MON: formatUnits(mon, 18), USDC: formatUnits(usd, USDC_DECIMALS) };
    }),
  );
  console.table(rows);
} else {
  console.table(addresses);
}

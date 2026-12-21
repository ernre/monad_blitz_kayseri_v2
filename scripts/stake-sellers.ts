// Gives each seller MockUSDC and stakes it in PriceMarket (each seller pays its own gas in MON).
// Idempotent: a seller already at the target stake is skipped.
//   pnpm sellers:stake [amountPerSeller=100]
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createPublicClient, createWalletClient, formatUnits, http, parseUnits, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { STAKE_DECIMALS, monadTestnet, rpcUrl, sendTx } from "@fiyatmuhur/shared";
import { mockUsdcAbi, priceMarketAbi } from "@fiyatmuhur/shared/abi";
import { REPO_ROOT, loadDeployments } from "@fiyatmuhur/shared/node";

loadEnv({ path: resolve(REPO_ROOT, ".env"), quiet: true });
const d = loadDeployments();
const target = parseUnits(process.argv[2] ?? "100", STAKE_DECIMALS);
const transport = http(rpcUrl());
const publicClient = createPublicClient({ chain: monadTestnet, transport });

for (const i of [1, 2, 3]) {
  const pk = process.env[`SELLER_PK_${i}`];
  if (!pk) throw new Error(`SELLER_PK_${i} is missing in .env`);
  const account = privateKeyToAccount(pk as Hex);
  const wallet = createWalletClient({ account, chain: monadTestnet, transport });

  const staked = await publicClient.readContract({
    address: d.priceMarket,
    abi: priceMarketAbi,
    functionName: "stakeOf",
    args: [account.address],
  });
  if (staked >= target) {
    console.log(`seller ${i} ${account.address} already staked ${formatUnits(staked, STAKE_DECIMALS)}`);
    continue;
  }
  const need = target - staked;
  const token = { address: d.stakeToken, abi: mockUsdcAbi } as const;
  const market = { address: d.priceMarket, abi: priceMarketAbi } as const;
  await sendTx(publicClient, wallet, { ...token, functionName: "mint", args: [account.address, need] });
  await sendTx(publicClient, wallet, { ...token, functionName: "approve", args: [d.priceMarket, need] });
  const tx = await sendTx(publicClient, wallet, { ...market, functionName: "stake", args: [need] });
  console.log(
    `seller ${i} ${account.address} staked ${formatUnits(target, STAKE_DECIMALS)} mUSDC ` +
      `(tx ${tx.hash}, confirmed in ${tx.confirmedMs.toFixed(0)} ms)`,
  );
}

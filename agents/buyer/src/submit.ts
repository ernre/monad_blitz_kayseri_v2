import { parseEventLogs, type Address, type Hash } from "viem";
import { sendTx, type SignedAttestation } from "@fiyatmuhur/shared";
import { priceMarketAbi } from "@fiyatmuhur/shared/abi";
import type { Buyer } from "./config";

export type Slash = { seller: Address; amount: bigint; deviationBps: bigint };

export type Submitted = {
  hash: Hash;
  blockNumber: bigint;
  median: bigint;
  count: bigint;
  compensation: bigint;
  slashes: Slash[];
  gasEstimate: bigint;
  gasLimit: bigint;
  gasUsed: bigint;
  sentMs: number;
  confirmedMs: number;
};

/**
 * submitBatch with estimateGas + 7.5% (Monad charges the limit). Results come from the receipt's events,
 * i.e. from what the contract computed, not from the off-chain preview.
 */
export async function submitBatch(buyer: Buyer, signed: readonly SignedAttestation[]): Promise<Submitted> {
  const tx = await sendTx(buyer.publicClient, buyer.wallet, {
    address: buyer.deployments.priceMarket,
    abi: priceMarketAbi,
    // ERC8004_FEEDBACK=true also records each seller's accuracy in the ERC-8004 Reputation Registry
    // (~279k gas per linked seller on Monad testnet), so it is opt-in.
    functionName: process.env.ERC8004_FEEDBACK === "true" ? "submitBatchWithFeedback" : "submitBatch",
    args: [signed.map((s) => s.attestation), signed.map((s) => s.signature)],
  });
  const logs = parseEventLogs({ abi: priceMarketAbi, logs: tx.receipt.logs });
  const verified = logs.find((l) => l.eventName === "BatchVerified");
  if (!verified) throw new Error(`no BatchVerified event in ${tx.hash}`);
  const slashes = logs
    .filter((l) => l.eventName === "Slashed")
    .map((l) => ({ seller: l.args.seller, amount: l.args.amount, deviationBps: l.args.deviationBps }));
  return {
    hash: tx.hash,
    blockNumber: tx.receipt.blockNumber,
    median: verified.args.median,
    count: verified.args.count,
    compensation: slashes.reduce((sum, s) => sum + s.amount, 0n),
    slashes,
    gasEstimate: tx.estimate,
    gasLimit: tx.gasLimit,
    gasUsed: tx.receipt.gasUsed,
    sentMs: tx.sentMs,
    confirmedMs: tx.confirmedMs,
  };
}

import type {
  Abi,
  Account,
  Address,
  Chain,
  EstimateContractGasParameters,
  Hash,
  PublicClient,
  TransactionReceipt,
  Transport,
  WalletClient,
  WriteContractParameters,
} from "viem";
import { GAS_BUFFER_BPS } from "./constants";

/** Monad charges the gas LIMIT, so never pad more than this (AGENTS.md 3.3). */
export function withGasBuffer(estimate: bigint): bigint {
  return (estimate * BigInt(10_000 + GAS_BUFFER_BPS)) / 10_000n;
}

export type ContractCall = {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
};

export type SentTx = {
  hash: Hash;
  receipt: TransactionReceipt;
  /** estimateGas result and the limit sent (estimate + 7.5%). On Monad the whole limit is charged. */
  estimate: bigint;
  gasLimit: bigint;
  /** ms from send to the RPC accepting it, and from send to the receipt. */
  sentMs: number;
  confirmedMs: number;
};

/**
 * estimateGas + 7.5%, send, then wait for the receipt. Monad can accept a transaction that later fails,
 * so "sent" and "confirmed" are reported separately and a reverted receipt throws.
 */
export async function sendTx(
  publicClient: PublicClient,
  wallet: WalletClient<Transport, Chain, Account>,
  call: ContractCall,
): Promise<SentTx> {
  const estimate = await publicClient.estimateContractGas({
    ...call,
    account: wallet.account,
  } as EstimateContractGasParameters);
  const gasLimit = withGasBuffer(estimate);
  const t0 = performance.now();
  const hash = await wallet.writeContract({
    ...call,
    gas: gasLimit,
    chain: wallet.chain,
    account: wallet.account,
  } as WriteContractParameters);
  const sentMs = performance.now() - t0;
  const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 100 });
  const confirmedMs = performance.now() - t0;
  if (receipt.status !== "success") throw new Error(`${call.functionName} reverted in ${hash}`);
  return { hash, receipt, estimate, gasLimit, sentMs, confirmedMs };
}

import { formatUnits } from "viem";
import { EXPLORER_URL, STAKE_DECIMALS } from "@fiyatmuhur/shared";

/** 6499900 kuruş -> "64.999,00 TL" */
export function tl(kurus: bigint): string {
  const lira = Number(kurus) / 100;
  return `${lira.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
}

/** Stake and compensation are MockUSDC (the stake token), not the real USDC used for x402 payments. */
export function musdc(atomic: bigint): string {
  return `${formatUnits(atomic, STAKE_DECIMALS)} mUSDC`;
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function txLink(hash: string, rpc: string): string {
  return rpc.includes("monad") ? `${EXPLORER_URL}/tx/${hash}` : hash;
}

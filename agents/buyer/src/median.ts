import { THRESHOLD_BPS } from "@fiyatmuhur/shared";

/** Same rule as PriceMarket._median: sort, take the middle (lower middle for an even count). */
export function median(prices: readonly bigint[]): bigint {
  if (prices.length === 0) throw new Error("median of nothing");
  const sorted = [...prices].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

/** Same rule as PriceMarket: |price - median| * 10000 / median, integer division. */
export function deviationBps(price: bigint, med: bigint): bigint {
  const diff = price > med ? price - med : med - price;
  return (diff * 10_000n) / med;
}

export function wouldBeSlashed(price: bigint, med: bigint): boolean {
  return deviationBps(price, med) > BigInt(THRESHOLD_BPS);
}

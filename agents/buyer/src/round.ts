import { MAX_SOURCES, MIN_SOURCES } from "@fiyatmuhur/shared";
import type { Buyer } from "./config";
import { discoverSellers, type Product, type SellerInfo } from "./market";
import { median, wouldBeSlashed } from "./median";
import type { PayingFetch } from "./pay";
import { queryAll, type Quote } from "./query";

export type RoundResult = {
  product: Product;
  sellers: SellerInfo[];
  skipped: { url: string; reason: string }[];
  quotes: Quote[];
  /** Off-chain preview: same median rule as the contract. */
  offchainMedian?: bigint;
  expectedLiars: string[];
  queryMs: number;
  paidQueries: number;
};

/**
 * One round, off-chain part: pick staked sellers, pay and query them in parallel, verify every
 * signature locally and preview the median. Throws if fewer than MIN_SOURCES valid answers remain.
 */
export async function queryRound(buyer: Buyer, pay: PayingFetch, product: Product): Promise<RoundResult> {
  const { sellers, unreachable } = await discoverSellers(
    buyer.sellerUrls,
    buyer.publicClient,
    buyer.deployments.priceMarket,
  );
  const skipped = [
    ...unreachable.map((u) => ({ url: u.url, reason: `unreachable: ${u.error}` })),
    // Do not pay a seller the contract would reject (would revert the whole batch).
    ...sellers.filter((s) => !s.staked).map((s) => ({ url: s.url, reason: "below MIN_STAKE" })),
  ];
  const usable = sellers.filter((s) => s.staked).slice(0, MAX_SOURCES);
  const base = { product, sellers, skipped, expectedLiars: [] as string[], paidQueries: 0 };
  if (usable.length < MIN_SOURCES) {
    return { ...base, quotes: [], queryMs: 0 };
  }

  const t0 = performance.now();
  const quotes = await queryAll({
    urls: usable.map((s) => s.url),
    productKey: product.productKey,
    buyer: buyer.account.address,
    market: buyer.deployments.priceMarket,
    pay,
  });
  const queryMs = Math.round(performance.now() - t0);
  const valid = quotes.filter((q) => q.ok);
  const paidQueries = quotes.filter((q) => q.paymentTx).length;
  if (valid.length < MIN_SOURCES) return { ...base, quotes, queryMs, paidQueries };

  const prices = valid.map((q) => q.signed.attestation.price);
  const offchainMedian = median(prices);
  const expectedLiars = valid
    .filter((q) => wouldBeSlashed(q.signed.attestation.price, offchainMedian))
    .map((q) => q.signed.attestation.seller);
  return { ...base, quotes, offchainMedian, expectedLiars, queryMs, paidQueries };
}

export function validQuotes(r: RoundResult) {
  return r.quotes.filter((q): q is Extract<Quote, { ok: true }> => q.ok);
}

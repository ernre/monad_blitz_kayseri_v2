import { LIE_MAX_PCT, LIE_MIN_PCT, THRESHOLD_BPS } from "@fiyatmuhur/shared";
import type { CatalogEntry } from "./catalog";

/**
 * Honest sellers do not quote identical prices (different caches, scrape times). Each honest quote is the
 * reference price ± up to this many basis points. Two honest quotes then differ by at most 2x this, which
 * must stay below the contract's slash threshold.
 */
export const HONEST_JITTER_BPS = 50;
if (2 * HONEST_JITTER_BPS >= THRESHOLD_BPS) throw new Error("honest jitter would trigger slashing");

type Rng = () => number; // uniform in [0, 1)

function uniformInt(min: number, max: number, rng: Rng): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function honestPrice(reference: bigint, rng: Rng = Math.random): bigint {
  const bps = uniformInt(-HONEST_JITTER_BPS, HONEST_JITTER_BPS, rng);
  return (reference * BigInt(10_000 + bps)) / 10_000n;
}

/** The demo liar: inflates by LIE_MIN_PCT..LIE_MAX_PCT percent (well above the 2% threshold). */
export function liePrice(reference: bigint, rng: Rng = Math.random): bigint {
  const pct = uniformInt(LIE_MIN_PCT, LIE_MAX_PCT, rng);
  return (reference * BigInt(100 + pct)) / 100n;
}

export function makeQuote(lie: boolean, rng: Rng = Math.random): (entry: CatalogEntry) => bigint {
  return (entry) => (lie ? liePrice(entry.priceKurus, rng) : honestPrice(entry.priceKurus, rng));
}

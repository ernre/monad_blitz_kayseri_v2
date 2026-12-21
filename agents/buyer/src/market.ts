import { getAddress, type Address, type Hex, type PublicClient } from "viem";
import { MIN_STAKE } from "@fiyatmuhur/shared";
import { priceMarketAbi } from "@fiyatmuhur/shared/abi";

export type SellerInfo = { url: string; address: Address; stake: bigint; staked: boolean };
export type Product = { productKey: Hex; site: string; name: string; aliases: string[] };

/** /health is free: who each seller is. Then the stake, read on-chain, before paying anyone. */
export async function discoverSellers(
  urls: readonly string[],
  publicClient: PublicClient,
  market: Address,
): Promise<{ sellers: SellerInfo[]; unreachable: { url: string; error: string }[] }> {
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const address = getAddress(((await res.json()) as { seller: string }).seller);
        const stake = await publicClient.readContract({
          address: market,
          abi: priceMarketAbi,
          functionName: "stakeOf",
          args: [address],
        });
        return { url, address, stake, staked: stake >= MIN_STAKE } satisfies SellerInfo;
      } catch (err) {
        return { url, error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
  return {
    sellers: results.filter((r): r is SellerInfo => "address" in r),
    unreachable: results.filter((r): r is { url: string; error: string } => "error" in r),
  };
}

export async function fetchProducts(url: string): Promise<Product[]> {
  const res = await fetch(`${url}/products`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`${url}/products: HTTP ${res.status}`);
  return (await res.json()) as Product[];
}

const norm = (s: string) => s.toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu, "").trim();

/** A productKey, or the best name/alias match for free text such as "iphone 16" or "PS5". */
export function findProduct(products: readonly Product[], query: string): Product | undefined {
  const q = norm(query);
  if (/^0x[0-9a-f]{64}$/.test(q)) return products.find((p) => p.productKey.toLowerCase() === q);
  const exact = products.find((p) => p.aliases.some((a) => norm(a) === q) || norm(p.name) === q);
  if (exact) return exact;
  // Longest alias contained in the query wins ("iphone 16 fiyatı" -> "iphone 16"), then name contains query.
  let best: { p: Product; len: number } | undefined;
  for (const p of products) {
    for (const a of p.aliases) {
      const na = norm(a);
      if (q.includes(na) && na.length > (best?.len ?? 0)) best = { p, len: na.length };
    }
  }
  return best?.p ?? products.find((p) => norm(p.name).includes(q));
}

// Runs many rounds and prints the numbers for the pitch.
//   pnpm swarm [--products 5] [--rounds 3]
// Rounds run one after another from one buyer wallet; each is a full x402 query + on-chain verification.
import { formatUnits, parseUnits } from "viem";
import { PRICE_PER_QUERY_USD, USDC_DECIMALS, rpcUrl } from "@fiyatmuhur/shared";
import { priceMarketAbi } from "@fiyatmuhur/shared/abi";
import { loadBuyer } from "./config";
import { musdc, short } from "./format";
import { fetchProducts, discoverSellers } from "./market";
import { createPayingFetch } from "./pay";
import { queryRound, validQuotes } from "./round";
import { submitBatch } from "./submit";

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  if (!Number.isInteger(v) || v < 1) throw new Error(`--${name} must be a positive integer`);
  return v;
}

const buyer = loadBuyer();
const products = (await fetchProducts(buyer.sellerUrls[0]!)).slice(0, arg("products", 5));
const rounds = arg("rounds", 3);
const pay = createPayingFetch(buyer.account, buyer.paid);
const market = buyer.deployments.priceMarket;

const before = await discoverSellers(buyer.sellerUrls, buyer.publicClient, market);
console.log(
  `swarm: ${products.length} products x ${rounds} rounds | ${before.sellers.length} sellers | ` +
    `${buyer.paid ? "x402" : "NO PAYMENT"} | ${rpcUrl()}\n`,
);

const m = { ok: 0, skipped: 0, failed: 0, queries: 0, paid: 0, slashes: 0, compensation: 0n };
const queryMs: number[] = [];
const confirmMs: number[] = [];
const t0 = performance.now();

for (let round = 1; round <= rounds; round++) {
  for (const product of products) {
    const label = `r${round} ${product.aliases[0]!.padEnd(16)}`;
    try {
      const r = await queryRound(buyer, pay, product);
      m.queries += r.quotes.length;
      m.paid += r.paidQueries;
      const valid = validQuotes(r);
      if (r.offchainMedian === undefined) {
        m.skipped++;
        const why = [
          ...r.skipped.map((s) => `${s.url} ${s.reason}`),
          ...r.quotes.flatMap((q) => (q.ok ? [] : [`${q.url} ${q.error}`])),
        ];
        const what = r.quotes.length ? `${valid.length} valid answers` : "fewer than 3 staked sellers, nobody paid";
        console.log(`${label} skipped: ${what} (${why.join("; ")})`);
        continue;
      }
      queryMs.push(r.queryMs);
      const s = await submitBatch(
        buyer,
        valid.map((q) => q.signed),
      );
      confirmMs.push(s.confirmedMs);
      m.ok++;
      m.slashes += s.slashes.length;
      m.compensation += s.compensation;
      const slashed = s.slashes.map((x) => `${short(x.seller)} -${musdc(x.amount)}`).join(", ");
      console.log(
        `${label} median ${(Number(s.median) / 100).toFixed(2).padStart(10)} TL | query ${String(r.queryMs).padStart(4)} ms | ` +
          `confirmed ${s.confirmedMs.toFixed(0).padStart(5)} ms${slashed ? ` | SLASHED ${slashed}` : ""}`,
      );
    } catch (err) {
      m.failed++;
      console.log(`${label} FAILED: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
    }
  }
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const wallS = (performance.now() - t0) / 1000;
const spent = parseUnits(PRICE_PER_QUERY_USD, USDC_DECIMALS) * BigInt(m.paid);
const after = await Promise.all(
  before.sellers.map(async (s) => ({
    ...s,
    now: await buyer.publicClient.readContract({ address: market, abi: priceMarketAbi, functionName: "stakeOf", args: [s.address] }),
  })),
);

console.log(`\n=== swarm results (${wallS.toFixed(1)} s) ===`);
console.log(`rounds          ${m.ok} verified on-chain, ${m.skipped} skipped, ${m.failed} failed`);
console.log(`seller queries  ${m.queries} (${m.paid} paid over x402)`);
console.log(`spent           ${formatUnits(spent, USDC_DECIMALS)} USDC (${PRICE_PER_QUERY_USD} per query)`);
console.log(`avg query       ${avg(queryMs).toFixed(0)} ms (3 sellers in parallel, incl. payment)`);
console.log(`avg finality    ${avg(confirmMs).toFixed(0)} ms (submitBatch sent -> receipt)`);
console.log(`slashes         ${m.slashes}, compensation to buyer ${musdc(m.compensation)}`);
for (const s of after) console.log(`stake ${short(s.address)}  ${musdc(s.stake)} -> ${musdc(s.now)}`);
console.log(
  `estimate only: at ~12 s per Ethereum block, ${m.ok} sequential confirmations would take ~${m.ok * 12} s ` +
    `vs ${(avg(confirmMs) * m.ok / 1000).toFixed(1)} s here`,
);

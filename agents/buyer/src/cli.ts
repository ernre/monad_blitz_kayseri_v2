// One verified-price round from the terminal: pay and query the sellers, verify, submit, report.
//   pnpm round "iphone 16"
import { rpcUrl } from "@fiyatmuhur/shared";
import { loadBuyer } from "./config";
import { musdc, short, tl, txLink } from "./format";
import { fetchProducts, findProduct } from "./market";
import { createPayingFetch } from "./pay";
import { queryRound, validQuotes } from "./round";
import { submitBatch } from "./submit";

const query = process.argv.slice(2).join(" ") || "iphone 16";
const buyer = loadBuyer();
const products = await fetchProducts(buyer.sellerUrls[0]!);
const product = findProduct(products, query);
if (!product) {
  console.error(`no product matches "${query}". Known: ${products.map((p) => p.aliases[0]).join(", ")}`);
  process.exit(1);
}

console.log(`\n${product.name}  (${product.site})`);
console.log(`buyer ${buyer.account.address} | ${buyer.paid ? "x402 payments" : "NO PAYMENT"} | ${rpcUrl()}\n`);

const pay = createPayingFetch(buyer.account, buyer.paid);
const r = await queryRound(buyer, pay, product);
for (const s of r.skipped) console.log(`  skip ${s.url}: ${s.reason}`);
for (const q of r.quotes) {
  if (q.ok) {
    const a = q.signed.attestation;
    const liar = r.expectedLiars.includes(a.seller) ? "  <- deviates" : "";
    console.log(`  ✔ ${short(a.seller)} ${tl(a.price).padStart(14)}  signature ok  ${q.ms} ms${liar}`);
  } else {
    console.log(`  ✖ ${q.url}: ${q.error}`);
  }
}
if (r.offchainMedian === undefined) {
  console.error(`\nonly ${validQuotes(r).length} valid answers; need at least 3. Nothing submitted.`);
  process.exit(1);
}
console.log(`\noff-chain median ${tl(r.offchainMedian)} from ${validQuotes(r).length} sellers in ${r.queryMs} ms`);
console.log("submitting to PriceMarket…");

const s = await submitBatch(
  buyer,
  validQuotes(r).map((q) => q.signed),
);
console.log(`  sent in ${s.sentMs.toFixed(0)} ms, confirmed in ${s.confirmedMs.toFixed(0)} ms (block ${s.blockNumber})`);
console.log(`  gas: estimate ${s.gasEstimate}, limit ${s.gasLimit} (+7.5%), charged ${s.gasUsed}`);
console.log(`  tx ${txLink(s.hash, rpcUrl())}`);
console.log(`\nverified on-chain: ${tl(s.median)} (median of ${s.count})`);
for (const x of s.slashes) {
  console.log(`  SLASHED ${short(x.seller)}: -${musdc(x.amount)} (off by ${(Number(x.deviationBps) / 100).toFixed(1)}%)`);
}
console.log(s.slashes.length ? `compensation to buyer: ${musdc(s.compensation)}` : "all sellers agreed: nobody slashed");

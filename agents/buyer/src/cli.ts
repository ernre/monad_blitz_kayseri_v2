// One verified-price round from the terminal.
//   pnpm round "iphone 16"
import { rpcUrl } from "@fiyatmuhur/shared";
import { loadBuyer } from "./config";
import { short, tl } from "./format";
import { fetchProducts, findProduct } from "./market";
import { createPayingFetch } from "./pay";
import { queryRound, validQuotes } from "./round";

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

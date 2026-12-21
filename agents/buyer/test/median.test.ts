import assert from "node:assert/strict";
import { test } from "node:test";
import { deviationBps, median, wouldBeSlashed } from "../src/median";
import { findProduct, type Product } from "../src/market";

test("median matches the contract rule (lower middle for even counts)", () => {
  assert.equal(median([100_000n, 100_500n, 99_800n]), 100_000n);
  assert.equal(median([101_000n, 150_000n, 99_000n, 100_000n]), 100_000n);
  assert.equal(median([100_000n, 80_000n, 100_500n, 125_000n, 99_900n]), 100_000n);
});

test("threshold is exclusive, like the contract", () => {
  assert.equal(deviationBps(102_000n, 100_000n), 200n);
  assert.equal(wouldBeSlashed(102_000n, 100_000n), false);
  assert.equal(wouldBeSlashed(102_010n, 100_000n), true);
  assert.equal(wouldBeSlashed(80_000n, 100_000n), true);
});

const products: Product[] = [
  { productKey: `0x${"11".repeat(32)}`, site: "trendyol", name: "Apple iPhone 16 128 GB Siyah", aliases: ["iphone 16"] },
  { productKey: `0x${"22".repeat(32)}`, site: "hepsiburada", name: "Sony PlayStation 5 Slim", aliases: ["ps5", "playstation 5"] },
  { productKey: `0x${"33".repeat(32)}`, site: "hepsiburada", name: "Türk Kahvesi 1 kg", aliases: ["türk kahvesi", "kahve"] },
];

test("finds products by alias, sentence, Turkish text or productKey", () => {
  assert.equal(findProduct(products, "PS5")?.site, "hepsiburada");
  assert.equal(findProduct(products, "iphone 16 fiyatı ne kadar")?.aliases[0], "iphone 16");
  assert.equal(findProduct(products, "TÜRK KAHVESİ")?.aliases[0], "türk kahvesi");
  assert.equal(findProduct(products, `0x${"22".repeat(32)}`)?.aliases[0], "ps5");
  assert.equal(findProduct(products, "buzdolabı"), undefined);
});

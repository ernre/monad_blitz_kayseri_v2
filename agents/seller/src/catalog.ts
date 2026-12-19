import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Hex } from "viem";
import { productKey } from "@fiyatmuhur/shared";

export type CatalogEntry = {
  productKey: Hex;
  site: string;
  productCode: string;
  variant: string;
  name: string;
  aliases: string[];
  /** Reference price in kuruş. */
  priceKurus: bigint;
};

type RawProduct = Omit<CatalogEntry, "productKey" | "priceKurus"> & { priceKurus: number };

const DATA_FILE = resolve(import.meta.dirname, "../data/prices.json");

/** Loads the mock dataset and indexes it by productKey. */
export function loadCatalog(file: string = DATA_FILE): Map<Hex, CatalogEntry> {
  const raw = JSON.parse(readFileSync(file, "utf8")) as { products: RawProduct[] };
  const byKey = new Map<Hex, CatalogEntry>();
  for (const p of raw.products) {
    const key = productKey(p.site, p.productCode, p.variant);
    if (byKey.has(key)) throw new Error(`duplicate product ${p.site}:${p.productCode}:${p.variant}`);
    byKey.set(key, { ...p, productKey: key, priceKurus: BigInt(p.priceKurus) });
  }
  return byKey;
}

// Local HTTP API for one verified round, used by the dashboard's voice panel (and anything else local).
//   pnpm buyer:api        -> http://127.0.0.1:4000 (BUYER_API_PORT)
// It spends the buyer's USDC and MON, so it listens on 127.0.0.1 only and runs one round at a time.
import express, { type Express } from "express";
import { EXPLORER_URL, rpcUrl } from "@fiyatmuhur/shared";
import { loadBuyer, type Buyer } from "./config";
import { musdc, tl } from "./format";
import { fetchProducts, findProduct, type Product } from "./market";
import { createPayingFetch, type PayingFetch } from "./pay";
import { queryRound, validQuotes } from "./round";
import { submitBatch } from "./submit";

/** What the voice agent reads out: short, already formatted in Turkish lira. */
export type RoundSummary = {
  product: string;
  site: string;
  /** On-chain median ("doğrulanmış fiyat"). */
  verifiedPrice: string;
  verifiedPriceKurus: string;
  sellersAsked: number;
  sellersAgreed: number;
  slashed: { seller: string; amount: string; deviationPercent: string }[];
  compensation: string;
  tx: string;
  explorerUrl?: string;
  finalityMs: number;
};

export function createApi(deps: {
  buyer: Buyer;
  pay: PayingFetch;
  products: () => Promise<Product[]>;
}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "4kb" }));

  app.get("/products", async (_req, res, next) => {
    try {
      res.json((await deps.products()).map(({ productKey, site, name, aliases }) => ({ productKey, site, name, aliases })));
    } catch (err) {
      next(err);
    }
  });

  // One round at a time: rounds are paid and each sends a transaction from the same wallet.
  let queue: Promise<unknown> = Promise.resolve();

  app.post("/round", async (req, res) => {
    const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 200) : "";
    if (!query) {
      res.status(400).json({ error: "query is required, e.g. {\"query\": \"iphone 16\"}" });
      return;
    }
    const run = queue.then(() => verifiedRound(deps, query));
    queue = run.catch(() => undefined);
    try {
      res.json(await run);
    } catch (err) {
      const status = err instanceof RoundError ? err.status : 502;
      res.status(status).json({ error: err instanceof Error ? err.message.split("\n")[0] : String(err) });
    }
  });

  // e.g. /products while the seller agents are not running yet
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(502).json({ error: `seller agents unreachable: ${err instanceof Error ? err.message : String(err)}` });
  });

  return app;
}

class RoundError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function verifiedRound(
  deps: { buyer: Buyer; pay: PayingFetch; products: () => Promise<Product[]> },
  query: string,
): Promise<RoundSummary> {
  const products = await deps.products();
  const product = findProduct(products, query);
  if (!product) {
    const known = products.map((p) => p.aliases[0]).join(", ");
    throw new RoundError(`no product matches "${query}". Known products: ${known}`, 404);
  }
  const r = await queryRound(deps.buyer, deps.pay, product);
  const valid = validQuotes(r);
  if (r.offchainMedian === undefined) {
    throw new RoundError(`only ${valid.length} valid seller answers, at least 3 are needed; nothing was submitted`, 503);
  }
  const s = await submitBatch(
    deps.buyer,
    valid.map((q) => q.signed),
  );
  const onTestnet = rpcUrl().includes("monad");
  return {
    product: product.name,
    site: product.site,
    verifiedPrice: tl(s.median),
    verifiedPriceKurus: s.median.toString(),
    sellersAsked: r.quotes.length,
    sellersAgreed: Number(s.count) - s.slashes.length,
    slashed: s.slashes.map((x) => ({
      seller: x.seller,
      amount: musdc(x.amount),
      deviationPercent: (Number(x.deviationBps) / 100).toFixed(1),
    })),
    compensation: musdc(s.compensation),
    tx: s.hash,
    explorerUrl: onTestnet ? `${EXPLORER_URL}/tx/${s.hash}` : undefined,
    finalityMs: Math.round(s.confirmedMs),
  };
}

// Run as a program (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  const buyer = loadBuyer();
  const port = Number(process.env.BUYER_API_PORT || 4000);
  let cache: { at: number; list: Product[] } | undefined;
  const products = async () => {
    if (!cache || Date.now() - cache.at > 60_000) cache = { at: Date.now(), list: await fetchProducts(buyer.sellerUrls[0]!) };
    return cache.list;
  };
  createApi({ buyer, pay: createPayingFetch(buyer.account, buyer.paid), products }).listen(port, "127.0.0.1", () => {
    console.log(`buyer API ${buyer.account.address} on http://127.0.0.1:${port} | ${buyer.paid ? "x402" : "NO PAYMENT"}`);
  });
}

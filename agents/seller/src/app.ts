import express, { type Express, type Request, type RequestHandler } from "express";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { signPrice } from "./attest";
import type { CatalogEntry } from "./catalog";

export type SellerAppOptions = {
  account: PrivateKeyAccount;
  market: Address | null;
  chainId: number;
  catalog: Map<Hex, CatalogEntry>;
  /** Price this seller quotes for an entry (honest or lying). */
  quote: (entry: CatalogEntry) => bigint;
  /** Extra info for /health. */
  info?: Record<string, unknown>;
  /** Middleware run before /price (x402 payment). */
  paywall?: RequestHandler;
  /** Who paid for this request; when set, the `buyer` param must equal it (else 403, and nothing is settled). */
  payer?: (req: Request) => Address | undefined;
};

export function createApp(opts: SellerAppOptions): Express {
  const app = express();
  app.disable("x-powered-by");

  app.get("/health", (_req, res) => {
    res.json({ seller: opts.account.address, market: opts.market, products: opts.catalog.size, ...opts.info });
  });

  // Public catalog: what can be asked for (prices are the paid good, so they are not listed).
  app.get("/products", (_req, res) => {
    res.json(
      [...opts.catalog.values()].map(({ productKey, site, productCode, variant, name, aliases }) => ({
        productKey,
        site,
        productCode,
        variant,
        name,
        aliases,
      })),
    );
  });

  const checkRequest: RequestHandler = (req, res, next) => {
    const productKey = String(req.query.productKey ?? "");
    const buyer = String(req.query.buyer ?? "");
    if (!isHex(productKey) || productKey.length !== 66) {
      res.status(400).json({ error: "productKey must be a 32-byte hex string" });
      return;
    }
    // Accept any 20-byte hex address (lowercase too); it is checksummed with getAddress below.
    if (!isAddress(buyer, { strict: false })) {
      res.status(400).json({ error: "buyer must be an address" });
      return;
    }
    if (!opts.catalog.has(productKey as Hex)) {
      res.status(404).json({ error: "unknown product" });
      return;
    }
    if (!opts.market) {
      res.status(503).json({ error: "PriceMarket not deployed yet (no shared/deployments.json)" });
      return;
    }
    next();
  };

  // Validate before charging, so nobody pays for a request that cannot be answered.
  const handlers: RequestHandler[] = [checkRequest];
  if (opts.paywall) handlers.push(opts.paywall);

  app.get("/price", ...handlers, async (req, res, next) => {
    try {
      const buyer = getAddress(String(req.query.buyer));
      if (opts.payer) {
        const payer = opts.payer(req);
        if (!payer || payer !== buyer) {
          // >= 400: the paywall sends this without settling, so the buyer is not charged.
          res.status(403).json({ error: "buyer must be the paying address", payer: payer ?? null });
          return;
        }
      }
      const entry = opts.catalog.get(String(req.query.productKey) as Hex)!;
      const signed = await signPrice({
        account: opts.account,
        market: opts.market!,
        chainId: opts.chainId,
        entry,
        price: opts.quote(entry),
        buyer,
      });
      res.json(signed);
    } catch (err) {
      next(err);
    }
  });

  return app;
}
